import { db, now, parseJson } from "./db";

/**
 * Every time Submit was pressed on a form for you, and what became of it. Kept apart from the jobs
 * you marked applied: a press isn't an application until the site says so in its own words, or you
 * say it arrived. One nobody confirmed stays here until you've looked.
 */

export type AttemptState = "pressed" | "confirmed" | "unknown" | "failed";

/** What the page looked like afterwards: a few facts about it, never what was typed into it. */
export interface AttemptEvidence {
  /** the page's address without its query */
  page?: string;
  title?: string;
  /** what stood for or against it having gone */
  signs?: string[];
  /** the site's reference number */
  reference?: string;
  errors?: string[];
}

export interface Attempt {
  id: number;
  job_id: number;
  state: AttemptState;
  auto: 0 | 1;
  written_by: string | null;
  host: string | null;
  resume: string | null;
  answers: { label: string; answer: string }[];
  /** the site's own words */
  proof: string | null;
  evidence: AttemptEvidence | null;
  started_at: string;
  settled_at: string | null;
  /** site: its own words; you: you said so; mailbox: a confirmation email you had looked up */
  settled_by: "site" | "you" | "mailbox" | null;
}

type Row = Omit<Attempt, "answers" | "evidence"> & { answers: string; evidence: string | null };
const toAttempt = (r: Row): Attempt => ({ ...r, answers: parseJson<Attempt["answers"]>(r.answers, []), evidence: parseJson<AttemptEvidence | null>(r.evidence, null) });

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** Emails, phone numbers and long codes out of what's kept about a page. */
const noDetails = (s: string) => s.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "(email)").replace(/\+?\d[\d\s().-]{8,}\d/g, "(number)");

/** The evidence as it came from the browser, cut down to what's safe and useful to keep. */
export function cleanEvidence(raw: unknown): AttemptEvidence | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => noDetails(text(x, 160))).filter(Boolean).slice(0, 6) : []);
  let page = "";
  try {
    const u = new URL(String(o.page ?? ""));
    if (/^https?:$/.test(u.protocol)) page = `${u.origin}${u.pathname}`.slice(0, 300);
  } catch {
    // no address, or not one
  }
  const reference = /^[\w#/-]{3,40}$/.test(text(o.reference, 40)) ? text(o.reference, 40) : "";
  const out: AttemptEvidence = { ...(page && { page }), ...(text(o.title, 160) && { title: noDetails(text(o.title, 160)) }), ...(list(o.signs).length && { signs: list(o.signs) }), ...(reference && { reference }), ...(list(o.errors).length && { errors: list(o.errors) }) };
  return Object.keys(out).length ? out : null;
}

export function startAttempt(jobId: number, a: { auto: boolean; by: string | null; host: string | null; resume: string | null; answers: Attempt["answers"] }): number {
  const r = db()
    .prepare("INSERT INTO apply_attempts (job_id, state, auto, written_by, host, resume, answers, started_at) VALUES (?, 'pressed', ?, ?, ?, ?, ?, ?)")
    .run(jobId, a.auto ? 1 : 0, a.by, a.host, a.resume, JSON.stringify(a.answers), now());
  return Number(r.lastInsertRowid);
}

export function lastAttempt(jobId: number): Attempt | null {
  const r = db().prepare("SELECT * FROM apply_attempts WHERE job_id = ? ORDER BY id DESC LIMIT 1").get(jobId) as Row | undefined;
  return r ? toAttempt(r) : null;
}

export function getAttempt(id: number): Attempt | null {
  const r = db().prepare("SELECT * FROM apply_attempts WHERE id = ?").get(id) as Row | undefined;
  return r ? toAttempt(r) : null;
}

/** Settles one; a confirmed one stays confirmed whatever comes later. */
export function settleAttempt(id: number, state: Exclude<AttemptState, "pressed">, o: { by: Attempt["settled_by"]; proof?: string | null; evidence?: AttemptEvidence | null }): boolean {
  return (
    db()
      .prepare("UPDATE apply_attempts SET state = ?, proof = COALESCE(?, proof), evidence = COALESCE(?, evidence), settled_at = ?, settled_by = ? WHERE id = ? AND state != 'confirmed'")
      .run(state, o.proof ?? null, o.evidence ? JSON.stringify(o.evidence) : null, now(), o.by, id).changes > 0
  );
}

/** You marked it applied: that's your word that it arrived, if nobody had confirmed it. */
export function saidApplied(jobId: number): void {
  db()
    .prepare("UPDATE apply_attempts SET state = 'confirmed', settled_at = ?, settled_by = 'you' WHERE id = (SELECT MAX(id) FROM apply_attempts WHERE job_id = ?) AND state IN ('pressed', 'unknown')")
    .run(now(), jobId);
}

/** Pressed this long ago with no word since: the browser was closed or lost its connection halfway. */
const LEFT_HANGING_MS = 5 * 60_000;

/** The ones to look at: Submit was pressed, and nothing says whether it arrived. Newest first. */
export function unconfirmedAttempts(limit = 50): Attempt[] {
  const rows = db()
    .prepare(
      `SELECT a.* FROM apply_attempts a WHERE (a.state = 'unknown' OR (a.state = 'pressed' AND a.started_at < ?))
         AND NOT EXISTS (SELECT 1 FROM apply_attempts b WHERE b.job_id = a.job_id AND b.id > a.id)
       ORDER BY a.id DESC LIMIT ?`,
    )
    .all(new Date(Date.now() - LEFT_HANGING_MS).toISOString(), limit) as Row[];
  return rows.map(toAttempt);
}

/** One of them as the pages show it. */
export interface OpenPress {
  job: number;
  title: string;
  company: string;
  url: string | null;
  at: string;
  auto: boolean;
  /** what the page looked like afterwards */
  signs: string[];
}

/** With their names, from the jobs (or client work's listings) `find` knows; one that's gone is left out. */
export function openPresses(find: (ids: number[]) => { id: number; title: string; company: string; url: string | null }[], limit = 20): OpenPress[] {
  const list = unconfirmedAttempts(limit);
  if (!list.length) return [];
  const named = new Map(find(list.map((a) => a.job_id)).map((j) => [j.id, j]));
  return list.flatMap((a) => {
    const j = named.get(a.job_id);
    return j ? [{ job: j.id, title: j.title, company: j.company, url: j.url && /^https?:/i.test(j.url) ? j.url : null, at: a.started_at, auto: a.auto === 1, signs: a.evidence?.signs ?? [] }] : [];
  });
}

/** Jobs that may have gone out, being sent right now included: not filled or suggested again until that's settled. */
export function jobsInTheAir(): Set<number> {
  const rows = db()
    .prepare("SELECT DISTINCT a.job_id AS id FROM apply_attempts a WHERE a.state IN ('unknown', 'pressed') AND NOT EXISTS (SELECT 1 FROM apply_attempts b WHERE b.job_id = a.job_id AND b.id > a.id)")
    .all() as { id: number }[];
  return new Set(rows.map((r) => r.id));
}

export interface AttemptCounts {
  /** times Submit was pressed */
  pressed: number;
  confirmed: number;
  unknown: number;
  failed: number;
}

export function attemptCounts(since: string | null = null): AttemptCounts {
  const rows = db().prepare("SELECT state, COUNT(*) AS n FROM apply_attempts WHERE started_at >= ? GROUP BY state").all(since ?? "") as { state: AttemptState; n: number }[];
  const n = (s: AttemptState) => rows.find((r) => r.state === s)?.n ?? 0;
  return { pressed: rows.reduce((a, r) => a + r.n, 0), confirmed: n("confirmed"), unknown: n("unknown") + n("pressed"), failed: n("failed") };
}
