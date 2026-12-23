import { freelanceDb } from "./schema";
import type { SendState } from "./send-states";
import { sendFromRow, type Send, type SendRow } from "./sends";

/** The Outbox of a workspace of client work: every approval, what became of it, and finding one again. */

export const OUTBOX_VIEWS = {
  all: { label: "All", states: null },
  planned: { label: "Planned", states: ["scheduled", "sending"] },
  unsure: { label: "Not sure", states: ["unknown"] },
  sent: { label: "Sent", states: ["accepted", "confirmed"] },
  yours: { label: "Sent by you", states: ["manual", "submitted"] },
  answered: { label: "Answered", states: null },
  failed: { label: "Didn't go out", states: ["failed", "bounced", "cancelled"] },
  trial: { label: "Trial runs", states: ["dryrun"] },
} as const satisfies Record<string, { label: string; states: readonly SendState[] | null }>;
export type OutboxView = keyof typeof OUTBOX_VIEWS;
export const isOutboxView = (x: unknown): x is OutboxView => typeof x === "string" && Object.hasOwn(OUTBOX_VIEWS, x);

export interface OutboxFilter {
  view: OutboxView;
  /** in the client's name, the role or project, the subject or the address */
  q: string;
  source: string;
  /** the last so many days; 0: any time */
  days: number;
  page: number;
}

export interface OutboxLine extends Send {
  title: string;
  client: string | null;
  source: string | null;
}

export const OUTBOX_PAGE = 40;
const marks = (xs: readonly unknown[]) => xs.map(() => "?").join(", ");

function where(f: Omit<OutboxFilter, "page">, withView: boolean): { sql: string; args: (string | number)[] } {
  const parts: string[] = [];
  const args: (string | number)[] = [];
  const states = withView ? OUTBOX_VIEWS[f.view].states : null;
  if (states) (parts.push(`s.state IN (${marks(states)})`), args.push(...states));
  // a trial run isn't an email: it's only under its own tab
  else if (withView) parts.push(f.view === "answered" ? "s.replied_at IS NOT NULL" : "s.state <> 'dryrun'");
  const q = f.q.trim().toLowerCase().slice(0, 100);
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    parts.push("(lower(COALESCE(c.name, o.client, '')) LIKE ? ESCAPE '\\' OR lower(COALESCE(o.title, '')) LIKE ? ESCAPE '\\' OR lower(s.subject) LIKE ? ESCAPE '\\' OR lower(COALESCE(s.to_email, '')) LIKE ? ESCAPE '\\')");
    args.push(like, like, like, like);
  }
  if (f.source) (parts.push("o.source = ?"), args.push(f.source));
  if (f.days > 0) (parts.push("COALESCE(s.sent_at, s.due_at, s.created_at) >= ?"), args.push(new Date(Date.now() - f.days * 86_400_000).toISOString()));
  return { sql: parts.length ? `WHERE ${parts.join(" AND ")}` : "", args };
}
const FROM = "FROM proposal_sends s LEFT JOIN opportunities o ON o.id = s.opportunity_id LEFT JOIN clients c ON c.id = s.client_id";

export function listOutbox(f: OutboxFilter): { rows: OutboxLine[]; total: number; counts: Record<OutboxView, number>; sources: string[] } {
  const db = freelanceDb();
  const w = where(f, true);
  const any = where(f, false);
  const groups = db.prepare(`SELECT s.state, COUNT(*) AS n, SUM(s.replied_at IS NOT NULL) AS answered ${FROM} ${any.sql} GROUP BY s.state`).all(...any.args) as { state: SendState; n: number; answered: number }[];
  const byState = new Map(groups.map((r) => [r.state, Number(r.n)]));
  const counts = Object.fromEntries(
    Object.entries(OUTBOX_VIEWS).map(([k, v]) => [k, [...byState].reduce((n, [state, c]) => n + ((v.states as readonly SendState[] | null)?.includes(state) ?? state !== "dryrun" ? c : 0), 0)]),
  ) as Record<OutboxView, number>;
  counts.answered = groups.reduce((n, r) => n + Number(r.answered), 0);
  // what's next comes first among the planned; otherwise the newest
  const order = f.view === "planned" ? "s.due_at, s.id" : "COALESCE(s.sent_at, s.due_at, s.created_at) DESC, s.id DESC";
  const rows = db
    .prepare(`SELECT s.*, COALESCE(o.title, s.subject) AS o_title, COALESCE(c.name, NULLIF(o.client, '')) AS c_name, o.source AS o_source ${FROM} ${w.sql} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .all(...w.args, OUTBOX_PAGE, (Math.max(1, f.page) - 1) * OUTBOX_PAGE) as (SendRow & { o_title: string; c_name: string | null; o_source: string | null })[];
  const sources = (db.prepare("SELECT DISTINCT o.source FROM proposal_sends s JOIN opportunities o ON o.id = s.opportunity_id ORDER BY o.source LIMIT 60").all() as { source: string }[]).map((r) => r.source);
  return { rows: rows.map((r) => ({ ...sendFromRow(r), title: r.o_title, client: r.c_name, source: r.o_source })), total: counts[f.view], counts, sources };
}
