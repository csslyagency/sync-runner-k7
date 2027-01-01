import crypto from "node:crypto";
import { db, parseJson } from "./db";
import { COMPARE_DUE, LEFT_OUT } from "./freshness";
import { jsonChunks } from "./batch";
import { isHosted } from "./hosted";
import type { Verdict } from "./relevance/judge";
import { hasWord } from "./text";
import { aiReadingOf, withAi } from "./relevance/ai-reading";
import { packParts } from "./relevance/weights";
import { READING } from "./relevance/read";
import { judgeJob, keptScore, readJob, readJobs, reasonLines, unpackReading, whoLooks, type JobLike } from "./relevance/regular";
import type { Seeker } from "./relevance/seeker";
import { takeLease } from "./scheduler";
import { invalidateSettings, putSetting, setting } from "./settings";
import { knownSkill } from "./skills";
import { currentTenant, multiUser } from "./tenant";
import type { CompanyRow, JobRow } from "./types";

/**
 * Compares every job with what its owner looks for (lib/relevance): whether it's for them at all, then
 * how well it suits them, 0 to 100, with the reasons. No AI, so thousands take seconds. What a job says
 * of itself was read once, in the catalogue, so its text isn't opened again here.
 */

/** When comparing last changed anything: totals kept from before it are out of date, on every server (lib/jobs.ts). */
export const COMPARED_AT = "jobs_compared_at";

/** What comparing writes down. The three long ones are known again by their sum (kept_sum), so they needn't be read to see whether they changed. */
const SHORT = ["rule_score", "verdict", "verdict_code", "access", "from_country"] as const;
const LONG = ["rule_reasons", "verdict_why", "fit_parts"] as const;
const KEPT = [...SHORT, ...LONG, "kept_sum"] as const;
const sumOf = (next: Record<(typeof LONG)[number], unknown>): string => crypto.createHash("sha1").update(LONG.map((k) => String(next[k] ?? "")).join("\u0001")).digest("base64url").slice(0, 12);

interface Compared extends JobLike {
  id: number;
  company_id: number;
  reading: string | null;
  reading_v: number | null;
  ai_reading: string | null;
  rule_score: number | null;
  verdict: string | null;
  verdict_code: string | null;
  access: string | null;
  from_country: string | null;
  kept_sum: string | null;
  company_name: string;
  company_country: string | null;
  company_place: string | null;
}
/** Each job comes as one text: Turso wraps every single value in words of its own, which made half of what was sent. */
const COLS = ["id", "company_id", "title", "location", "source", "salary", "posted_at", "contact_emails", "apply_url", "url", "reading", "reading_v", "ai_reading", ...SHORT, "kept_sum"] as const;
const PAGE = 1500;

/** Words only this person has (skills the list doesn't know, words they leave out) are looked for in the texts: only those that have one are read. */
function textsWith(me: Seeker): Map<number, string> {
  const words = [...new Set([...me.own, ...me.leaveWords, ...[...me.required, ...me.preferred].filter((s) => !knownSkill(s))])].filter((w) => w.trim().length > 1).slice(0, 80);
  if (!words.length) return new Map();
  const rows = db()
    .prepare(`SELECT id, text FROM jobs WHERE closed_at IS NULL AND text IS NOT NULL AND EXISTS (SELECT 1 FROM json_each(?) AS w WHERE instr(lower(jobs.text), w.value) > 0)`)
    .all(JSON.stringify(words.map((w) => w.trim().toLowerCase().split(/\s+/)[0]))) as { id: number; text: string }[];
  return new Map(rows.filter((r) => words.some((w) => hasWord(r.text, w))).map((r) => [r.id, r.text]));
}

/** `for`: how many are for you, to check first, and left out; `waiting`: not read yet, so not compared. */
export interface Rescored {
  jobs: number;
  companies: number;
  for: Record<Verdict, number>;
  waiting: number;
}

interface Comparing {
  at: number;
  me: Seeker;
  reach: Map<number, { reachable: boolean; founder: boolean }>;
  /** how many roles each company has on the shared boards: one pass over them, where a question for every job read a large company's jobs once for each of them */
  shared: Map<number, number>;
  texts: Map<number, string>;
  sorted: Record<Verdict, number>;
  waiting: number;
  changed: number;
  /** whose jobs were compared, when it's only some */
  theirs: Set<number> | null;
}

function begin(at: number, only?: number[]): Comparing {
  if (!only) readJobs(isHosted() ? 300 : Infinity); // the few that didn't come from the catalogue; right after a release, as many as a click can wait for
  const me = whoLooks(new Date(at));
  const shared = new Map((db().prepare("SELECT company_id, COUNT(*) AS n FROM jobs WHERE source IN ('himalayas','remoteok','remotive','wwr') GROUP BY company_id").all() as { company_id: number; n: number }[]).map((r) => [r.company_id, r.n]));
  const reach: Comparing["reach"] = new Map();
  for (const p of db().prepare("SELECT company_id, email_status, is_founder FROM people").all() as { company_id: number; email_status: string; is_founder: number }[]) {
    const r = reach.get(p.company_id) ?? { reachable: false, founder: false };
    if (["public", "site", "verified"].includes(p.email_status)) r.reachable = true;
    if (p.is_founder) r.founder = true;
    reach.set(p.company_id, r);
  }
  return { at, me, reach, shared, texts: textsWith(me), sorted: { fit: 0, review: 0, out: 0 }, waiting: 0, changed: 0, theirs: only ? new Set() : null };
}

/** The next open jobs after this one, compared, and what changed written down. The last one's id, or null when there are no more. */
function comparePage(c: Comparing, after: number, only?: number[]): number | null {
  const conn = db();
  const rows = conn
    .prepare(
      `SELECT json_array(${COLS.map((k) => `j.${k}`).join(", ")}, c.name, c.country, c.location) AS r
       FROM jobs j JOIN companies c ON c.id = j.company_id WHERE j.closed_at IS NULL AND j.id > ? ${only ? "AND j.id IN (SELECT value FROM json_each(?))" : ""} ORDER BY j.id LIMIT ${PAGE}`,
    )
    .all(after, ...(only ? [JSON.stringify(only)] : [])) as { r: string }[];
  const changed: Record<string, unknown>[] = [];
  let last = after;
  for (const { r } of rows) {
    const v = JSON.parse(r) as unknown[];
    const j = Object.fromEntries([...COLS, "company_name", "company_country", "company_place"].map((k, i) => [k, v[i]])) as unknown as Compared;
    last = j.id;
    c.theirs?.add(j.company_id);
    const read = unpackReading(j.reading);
    if (!read || (j.reading_v !== null && j.reading_v < READING)) {
      c.waiting++; // the next refresh reads it; until then nothing is done with it by itself
      continue;
    }
    // what the AI found in the few the rules couldn't place, each point with the listing's words (dropped when the listing changes)
    const reading = withAi(read, aiReadingOf(j.ai_reading));
    const d = judgeJob(j, reading, c.me, { companyName: j.company_name, companyCountry: j.company_country, companyPlace: j.company_place, boardRoles: c.shared.get(j.company_id) ?? 0, reachable: c.reach.get(j.company_id)?.reachable, text: c.texts.get(j.id) }, c.at);
    c.sorted[d.verdict]++;
    const next = { rule_score: keptScore(d), rule_reasons: JSON.stringify(reasonLines(d)), verdict: d.verdict, verdict_why: JSON.stringify(d.why), verdict_code: d.code, fit_parts: packParts(d.parts), access: d.access, from_country: d.from };
    const kept_sum = sumOf(next);
    if (j.kept_sum === kept_sum && SHORT.every((k) => next[k] === j[k])) continue;
    changed.push({ id: j.id, ...next, kept_sum });
  }
  const set = KEPT.map((k) => `${k} = x.v->>'${k}'`).join(", ");
  for (const part of jsonChunks(changed, { maxRows: 1000 })) conn.prepare(`UPDATE jobs SET ${set} FROM (SELECT value AS v FROM json_each(?)) AS x WHERE jobs.id = x.v->>'id'`).run(part);
  c.changed += changed.length;
  return rows.length < PAGE ? null : last;
}

function end(c: Comparing): Rescored {
  const conn = db();
  const companies = (conn.prepare("SELECT id, best_score FROM companies").all() as Pick<CompanyRow, "id" | "best_score">[]).filter((x) => !c.theirs || c.theirs.has(x.id));
  const best = new Map(
    (conn.prepare("SELECT company_id, MAX(rule_score) AS m FROM jobs WHERE closed_at IS NULL GROUP BY company_id").all() as { company_id: number; m: number | null }[]).map((r) => [r.company_id, r.m]),
  );
  const bests: [number, number | null][] = [];
  for (const x of companies) {
    const top = best.get(x.id) ?? null;
    const m = top === LEFT_OUT ? null : top; // nothing but roles that aren't for you: as if it had none
    const r = c.reach.get(x.id);
    const next = m === null ? null : Math.min(100, m + (r?.reachable ? 6 : r?.founder ? 3 : 0)); // every role closed: drop out of the lists
    if (next !== x.best_score) bests.push([x.id, next]);
  }
  for (const part of jsonChunks(bests, { maxRows: 2000 })) conn.prepare("UPDATE companies SET best_score = x.v->>1 FROM (SELECT value AS v FROM json_each(?)) AS x WHERE companies.id = x.v->>0").run(part);
  if (c.changed) putSetting(COMPARED_AT, new Date().toISOString());
  const out: Rescored = { jobs: c.changed, companies: companies.length, for: c.sorted, waiting: c.waiting };
  // who it was compared for: a save that changes none of it has nothing to compare
  if (!c.theirs) putSetting(COMPARED_AS, JSON.stringify({ as: printOf(c.me), for: c.sorted, waiting: c.waiting }));
  return out;
}

/**
 * Compares every open job again, then works out each company's best (plus a little for a founder who can be
 * written to). Only what changed is written, a thousand rows to a request.
 * `only`: just these jobs, after something about them alone changed.
 */
export function rescoreAll(at = Date.now(), only?: number[]): Rescored {
  const c = begin(at, only);
  for (let after: number | null = 0; after !== null; ) after = comparePage(c, after, only);
  return end(c);
}

// ------------------------------------------------------------ after a save, on the website

const COMPARED_AS = "compared_as";
/** Everything comparing goes by that's the person's, as one short text. */
const printOf = (me: Seeker): string => crypto.createHash("sha1").update(JSON.stringify([READING, me], (_k, v: unknown) => (v instanceof Set ? [...v].sort() : v))).digest("base64url");

/** What the jobs were last compared by is what it would be now, and none waits: then this is the answer already. */
export function sameAsCompared(): Rescored | null {
  const was = parseJson<{ as: string; for: Record<Verdict, number>; waiting: number } | null>(setting(COMPARED_AS), null);
  return was && !was.waiting && !setting(COMPARE_DUE) && was.as === printOf(whoLooks()) ? { jobs: 0, companies: 0, for: was.for, waiting: 0 } : null;
}

/** They have to be compared again. Until that's done nothing is shown, counted or done by the old answers (comparedNow, lib/freshness.ts). */
export const askToCompare = (at = Date.now()): void => putSetting(COMPARE_DUE, `${new Date(at).toISOString()} ${crypto.randomUUID().slice(0, 8)}`);

/**
 * Does what was asked, a page of jobs at a time with a breath in between, as the website answers other
 * requests from the same process. One at a time for each account; asked again meanwhile (another save),
 * it starts over. A server that stops halfway leaves it due: the next page or the hourly refresh goes on.
 */
export async function compareWhatsDue(): Promise<Rescored | null> {
  const t = currentTenant();
  const lease = multiUser() ? takeLease(`compare:${t?.userId ?? 0}`, 3 * 60_000) : null;
  if (multiUser() && !lease) return null;
  try {
    let out: Rescored | null = null;
    for (let round = 0; round < 5; round++) {
      invalidateSettings();
      const due = setting(COMPARE_DUE);
      if (!due) return out;
      const c = begin(Date.now());
      for (let after: number | null = 0; after !== null; ) {
        after = comparePage(c, after);
        await new Promise((r) => setImmediate(r));
      }
      out = end(c);
      db().prepare(`DELETE FROM settings WHERE "key" = ? AND value = ?`).run(COMPARE_DUE, due);
      invalidateSettings();
    }
    return out;
  } finally {
    lease?.release();
  }
}

/** One job, compared as rescoreAll does it: for a page that shows why. */
export const compareJob = (job: JobRow, me: Seeker, c: Parameters<typeof judgeJob>[3] = {}, at = Date.now()) => judgeJob(job, withAi(unpackReading(job.reading) ?? readJob(job), aiReadingOf(job.ai_reading)), me, { ...c, text: job.text }, at);
