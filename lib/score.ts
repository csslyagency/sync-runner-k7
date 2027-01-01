import { db } from "./db";
import { LEFT_OUT } from "./freshness";
import { jsonChunks } from "./batch";
import { isHosted } from "./hosted";
import { hasWord, type Verdict } from "./relevance/judge";
import { aiReadingOf, withAi } from "./relevance/ai-reading";
import { packParts } from "./relevance/weights";
import { READING } from "./relevance/read";
import { judgeJob, keptScore, readJob, readJobs, reasonLines, unpackReading, whoLooks, type JobLike } from "./relevance/regular";
import type { Seeker } from "./relevance/seeker";
import { putSetting } from "./settings";
import { knownSkill } from "./skills";
import type { CompanyRow, JobRow } from "./types";

/**
 * Compares every job with what its owner looks for (lib/relevance): whether it's for them at all, then
 * how well it suits them, 0 to 100, with the reasons. No AI, so thousands take seconds. What a job says
 * of itself was read once, in the catalogue, so its text isn't opened again here.
 */

/** When comparing last changed anything: totals kept from before it are out of date, on every server (lib/jobs.ts). */
export const COMPARED_AT = "jobs_compared_at";

/** What comparing writes down. */
const KEPT = ["rule_score", "rule_reasons", "verdict", "verdict_why", "verdict_code", "fit_parts", "access", "from_country"] as const;

interface Compared extends JobLike {
  id: number;
  company_id: number;
  reading: string | null;
  reading_v: number | null;
  ai_reading: string | null;
  rule_score: number | null;
  rule_reasons: string | null;
  verdict: string | null;
  verdict_why: string | null;
  verdict_code: string | null;
  fit_parts: string | null;
  access: string | null;
  from_country: string | null;
  company_name: string;
  company_country: string | null;
  company_place: string | null;
}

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

/**
 * Compares every open job again, then works out each company's best (plus a little for a founder who can be
 * written to). Only what changed is written, a thousand rows to a request, so it's quick from the website too.
 * `only`: just these jobs, after something about them alone changed.
 */
export function rescoreAll(at = Date.now(), only?: number[]): Rescored {
  const conn = db();
  if (!only) readJobs(isHosted() ? 300 : Infinity); // the few that didn't come from the catalogue; right after a release, as many as a click can wait for
  const some = only ? "AND j.id IN (SELECT value FROM json_each(?))" : "";
  const me = whoLooks(new Date(at));
  const jobs = conn
    .prepare(
      `SELECT j.id, j.company_id, j.title, j.location, j.source, j.salary, j.posted_at, j.contact_emails, j.apply_url, j.url, j.reading, j.reading_v, j.ai_reading, j.rule_score, j.rule_reasons, j.verdict, j.verdict_why, j.verdict_code, j.fit_parts, j.access, j.from_country,
              c.name AS company_name, c.country AS company_country, c.location AS company_place
       FROM jobs j JOIN companies c ON c.id = j.company_id WHERE j.closed_at IS NULL ${some}`,
    )
    .all(...(only ? [JSON.stringify(only)] : [])) as Compared[];
  // how many roles each company has on the shared boards: one pass over them, where a question for every job read a large company's jobs once for each of them
  const shared = new Map((conn.prepare("SELECT company_id, COUNT(*) AS n FROM jobs WHERE source IN ('himalayas','remoteok','remotive','wwr') GROUP BY company_id").all() as { company_id: number; n: number }[]).map((r) => [r.company_id, r.n]));
  const reach = new Map<number, { reachable: boolean; founder: boolean }>();
  for (const p of conn.prepare("SELECT company_id, email_status, is_founder FROM people").all() as { company_id: number; email_status: string; is_founder: number }[]) {
    const r = reach.get(p.company_id) ?? { reachable: false, founder: false };
    if (["public", "site", "verified"].includes(p.email_status)) r.reachable = true;
    if (p.is_founder) r.founder = true;
    reach.set(p.company_id, r);
  }
  const texts = textsWith(me);
  const changed: Record<string, unknown>[] = [];
  const sorted: Record<Verdict, number> = { fit: 0, review: 0, out: 0 };
  let waiting = 0;
  for (const j of jobs) {
    const read = unpackReading(j.reading);
    if (!read || (j.reading_v !== null && j.reading_v < READING)) {
      waiting++; // the next refresh reads it; until then nothing is done with it by itself
      continue;
    }
    // what the AI found in the few the rules couldn't place, each point with the listing's words (dropped when the listing changes)
    const reading = withAi(read, aiReadingOf(j.ai_reading));
    const d = judgeJob(j, reading, me, { companyName: j.company_name, companyCountry: j.company_country, companyPlace: j.company_place, boardRoles: shared.get(j.company_id) ?? 0, reachable: reach.get(j.company_id)?.reachable, text: texts.get(j.id) }, at);
    sorted[d.verdict]++;
    const next = { rule_score: keptScore(d), rule_reasons: JSON.stringify(reasonLines(d)), verdict: d.verdict, verdict_why: JSON.stringify(d.why), verdict_code: d.code, fit_parts: packParts(d.parts), access: d.access, from_country: d.from };
    if (KEPT.every((k) => next[k] === j[k])) continue;
    changed.push({ id: j.id, ...next });
  }
  const set = KEPT.map((k) => `${k} = x.v->>'${k}'`).join(", ");
  for (const part of jsonChunks(changed, { maxRows: 1000 })) conn.prepare(`UPDATE jobs SET ${set} FROM (SELECT value AS v FROM json_each(?)) AS x WHERE jobs.id = x.v->>'id'`).run(part);
  const theirs = only ? new Set(jobs.map((j) => j.company_id)) : null;
  const companies = (conn.prepare("SELECT id, best_score FROM companies").all() as Pick<CompanyRow, "id" | "best_score">[]).filter((c) => !theirs || theirs.has(c.id));
  const best = new Map(
    (conn.prepare("SELECT company_id, MAX(rule_score) AS m FROM jobs WHERE closed_at IS NULL GROUP BY company_id").all() as { company_id: number; m: number | null }[]).map((r) => [r.company_id, r.m]),
  );
  const bests: [number, number | null][] = [];
  for (const c of companies) {
    const top = best.get(c.id) ?? null;
    const m = top === LEFT_OUT ? null : top; // nothing but roles that aren't for you: as if it had none
    const r = reach.get(c.id);
    const next = m === null ? null : Math.min(100, m + (r?.reachable ? 6 : r?.founder ? 3 : 0)); // every role closed: drop out of the lists
    if (next !== c.best_score) bests.push([c.id, next]);
  }
  for (const part of jsonChunks(bests, { maxRows: 2000 })) conn.prepare("UPDATE companies SET best_score = x.v->>1 FROM (SELECT value AS v FROM json_each(?)) AS x WHERE companies.id = x.v->>0").run(part);
  if (changed.length) putSetting(COMPARED_AT, new Date().toISOString());
  return { jobs: changed.length, companies: companies.length, for: sorted, waiting };
}

/** One job, compared as rescoreAll does it: for a page that shows why. */
export const compareJob = (job: JobRow, me: Seeker, c: Parameters<typeof judgeJob>[3] = {}, at = Date.now()) => judgeJob(job, withAi(unpackReading(job.reading) ?? readJob(job), aiReadingOf(job.ai_reading)), me, { ...c, text: job.text }, at);
