import { ITS_JOBS, wantedSql } from "./freshness";
import { db } from "./db";
import { draftSql, INTERVIEWS } from "./draft-sql";
import { COMPARED_AT } from "./score";
import { getSettings, setting } from "./settings";
import { tenantBag } from "./tenant";

/**
 * Everything the Dashboard shows, from the signed-in person's own database: what was sent,
 * what came back, what's planned, and how the automation is doing. A handful of small queries.
 */

type Matches = { matches: number; reachable: number };
const MATCHES_MS = 10 * 60_000;
/** These two go through every company with a good score: kept for ten minutes, or until the jobs are compared again. */
function keptMatches(min: number, count: () => Matches): Matches {
  const bag = tenantBag<{ __flMatches?: { at: number; by: string; value: Matches } }>();
  const by = `${min}|${setting(COMPARED_AT) ?? ""}`;
  if (bag.__flMatches && bag.__flMatches.by === by && Date.now() - bag.__flMatches.at < MATCHES_MS) return bag.__flMatches.value;
  const value = count();
  bag.__flMatches = { at: Date.now(), by, value };
  return value;
}

const { went: SENT, answered: REAL_REPLY } = draftSql();

export interface DashboardData {
  /** every email that went out in the last 60 days (the chart buckets them by the viewer's own day) */
  sent: { at: string; kind: "first" | "followup" }[];
  /** real replies (not out-of-office) in the last 60 days */
  replies: string[];
  totals: {
    sent: number; // all time
    firstSent: number;
    followupsSent: number;
    contacted: number; // companies written to
    replied: number; // companies that answered (not counting automatic answers)
    interviews: number;
    bounced: number;
    toReview: number;
    approved: number;
    scheduled: number;
    atGoogle: number;
  };
  upcoming: { id: number; company: string; kind: string; at: string; toName: string | null }[];
  recentReplies: { id: number; company: string; at: string; auto: boolean; subject: string | null }[];
  followups: { overdue: number; next: { company: string; due: string }[] };
  funnel: { label: string; value: number; hint?: string; apart?: boolean; mixed?: boolean }[];
  lastAutopilot: { status: string; message: string | null; at: string } | null;
  lastRefresh: { status: string; message: string | null; at: string } | null;
  followupDays: number;
}

export function dashboardData(): DashboardData {
  const conn = db();
  const s = getSettings();
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const nowIso = new Date().toISOString();

  // the chart's two rows, in one question
  const went = conn
    .prepare(
      `SELECT sent_at AS at, CASE WHEN kind = 'first' THEN 'first' ELSE 'followup' END AS kind FROM drafts WHERE ${SENT} AND sent_at >= @since AND sent_at <= @now
       UNION ALL SELECT reply_at, 'reply' FROM drafts WHERE ${REAL_REPLY} AND reply_at >= @since
       ORDER BY 1`,
    )
    .all({ since, now: nowIso }) as { at: string; kind: "first" | "followup" | "reply" }[];
  const sent = went.filter((r): r is DashboardData["sent"][number] => r.kind !== "reply").map(({ at, kind }) => ({ at, kind }));
  const replies = went.filter((r) => r.kind === "reply").map((r) => r.at);

  const t = conn
    .prepare(
      `SELECT
         COALESCE(SUM(${SENT} AND sent_at <= @now), 0) AS sent,
         COALESCE(SUM(${SENT} AND sent_at <= @now AND kind = 'first'), 0) AS firstSent,
         COALESCE(SUM(${SENT} AND sent_at <= @now AND kind != 'first'), 0) AS followupsSent,
         COUNT(DISTINCT CASE WHEN ${SENT} AND sent_at <= @now AND kind = 'first' THEN company_id END) AS contacted,
         COUNT(DISTINCT CASE WHEN ${REAL_REPLY} THEN company_id END) AS replied,
         ${INTERVIEWS} AS interviews,
         COALESCE(SUM(delivery IN ('bounced','blocked','spam')), 0) AS bounced,
         COALESCE(SUM(${draftSql().toReview}), 0) AS toReview,
         COALESCE(SUM(${draftSql().approved}), 0) AS approved,
         COALESCE(SUM(${draftSql().planned}), 0) AS scheduled,
         COALESCE(SUM(status = 'scheduled' AND provider_ref = 'gas'), 0) AS atGoogle
       FROM drafts`,
    )
    .get({ now: nowIso }) as Record<string, number | null>;
  const n = (k: string) => Number(t[k] ?? 0);

  const upcoming = conn
    .prepare(
      `SELECT d.id, c.name AS company, d.kind, d.sent_at AS at, d.to_name AS toName
       FROM drafts d JOIN companies c ON c.id = d.company_id
       WHERE d.status = 'scheduled' AND d.sent_at > ? ORDER BY d.sent_at LIMIT 8`,
    )
    .all(nowIso) as DashboardData["upcoming"];

  const recentReplies = (
    conn
      .prepare(
        `SELECT d.id, c.name AS company, d.reply_at AS at, COALESCE(d.reply_note, '') != '' AS auto, d.reply_subject AS subject
         FROM drafts d JOIN companies c ON c.id = d.company_id
         WHERE d.reply_at IS NOT NULL ORDER BY d.reply_at DESC LIMIT 6`,
      )
      .all() as { id: number; company: string; at: string; auto: number; subject: string | null }[]
  ).map((r) => ({ ...r, auto: Boolean(r.auto) }));

  // first emails still waiting for an answer: how many are due a follow-up, and which come next
  const cut = new Date(Date.now() - s.followup_days * 86_400_000).toISOString();
  const waiting = conn
    .prepare(
      `WITH waiting AS (
         SELECT d.company_id, d.sent_at FROM drafts d
         WHERE d.kind = 'first' AND d.status = 'sent' AND d.sent_at IS NOT NULL
           AND COALESCE(d.delivery, '') NOT IN ('bounced', 'blocked', 'spam')
           AND NOT EXISTS (SELECT 1 FROM drafts f WHERE f.parent_id = d.id)
           AND NOT EXISTS (SELECT 1 FROM drafts r WHERE r.company_id = d.company_id AND (r.status IN ('replied', 'interview', 'closed') OR r.reply_at IS NOT NULL)))
       SELECT c.name AS company, w.sent_at, (SELECT COUNT(*) FROM waiting WHERE sent_at <= @cut) AS overdue
       FROM (SELECT * FROM waiting WHERE sent_at > @cut ORDER BY sent_at LIMIT 6) w JOIN companies c ON c.id = w.company_id
       UNION ALL SELECT NULL, NULL, COUNT(*) FROM waiting WHERE sent_at <= @cut
       ORDER BY 2`,
    )
    .all({ cut }) as { company: string | null; sent_at: string | null; overdue: number }[];
  const overdue = Number(waiting[0]?.overdue ?? 0);
  const next = waiting
    .filter((w): w is { company: string; sent_at: string; overdue: number } => w.company !== null && w.sent_at !== null)
    .map((w) => ({ company: w.company, due: new Date(Date.parse(w.sent_at) + s.followup_days * 86_400_000).toISOString() }));

  const matchCounts = keptMatches(s.min_score, () => conn
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM companies c WHERE COALESCE(c.ai_score, c.best_score, 0) >= @min AND c.status != 'skipped'
            AND EXISTS (SELECT 1 FROM ${ITS_JOBS} WHERE j.company_id = c.id AND j.closed_at IS NULL AND ${wantedSql("j")})) AS matches,
         (SELECT COUNT(*) FROM companies c WHERE COALESCE(c.ai_score, c.best_score, 0) >= @min AND c.status != 'skipped'
            AND EXISTS (SELECT 1 FROM ${ITS_JOBS} WHERE j.company_id = c.id AND j.closed_at IS NULL AND ${wantedSql("j")})
            AND EXISTS (SELECT 1 FROM people p WHERE p.company_id = c.id AND p.email_status IN ('public','site','verified'))) AS reachable`,
    )
    .get({ min: s.min_score }) as { matches: number; reachable: number });
  const funnel = [
    { label: "Good matches hiring now", value: matchCounts.matches, hint: `score ${s.min_score}+ with open roles` },
    { label: "With a founder's email", value: matchCounts.reachable },
    { label: "Written to", value: n("contacted"), hint: "every company you've emailed, also ones no longer hiring", apart: true },
    { label: "Replied", value: n("replied") },
    { label: "Interviews", value: n("interviews"), hint: "from emails and from jobs you applied to", mixed: true },
  ];

  const runs = conn
    .prepare(
      `SELECT kind, status, message, COALESCE(finished_at, started_at) AS at FROM runs
       WHERE id IN ((SELECT MAX(id) FROM runs WHERE kind = 'autopilot'), (SELECT MAX(id) FROM runs WHERE kind = 'ingest'))`,
    )
    .all() as (NonNullable<DashboardData["lastAutopilot"]> & { kind: string })[];
  const run = (kind: string) => {
    const r = runs.find((x) => x.kind === kind);
    return r ? { status: r.status, message: r.message, at: r.at } : null;
  };

  return {
    sent,
    replies,
    totals: {
      sent: n("sent"),
      firstSent: n("firstSent"),
      followupsSent: n("followupsSent"),
      contacted: n("contacted"),
      replied: n("replied"),
      interviews: n("interviews"),
      bounced: n("bounced"),
      toReview: n("toReview"),
      approved: n("approved"),
      scheduled: n("scheduled"),
      atGoogle: n("atGoogle"),
    },
    upcoming,
    recentReplies,
    followups: { overdue, next },
    funnel,
    lastAutopilot: run("autopilot"),
    lastRefresh: run("ingest"),
    followupDays: s.followup_days,
  };
}
