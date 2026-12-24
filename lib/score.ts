import { db } from "./db";
import { LEFT_OUT } from "./freshness";
import { hasWord } from "./relevance/judge";
import { packParts } from "./relevance/weights";
import { judgeJob, keptScore, readJob, readJobs, reasonLines, unpackReading, whoLooks, type JobLike } from "./relevance/regular";
import type { Seeker } from "./relevance/seeker";
import { knownSkill } from "./skills";
import type { CompanyRow, JobRow } from "./types";

/**
 * Compares every job with what its owner looks for (lib/relevance): whether it's for them at all, then
 * how well it suits them, 0 to 100, with the reasons. No AI, so thousands take seconds. What a job says
 * of itself was read once, in the catalogue, so its text isn't opened again here.
 */

interface Compared extends JobLike {
  id: number;
  company_id: number;
  reading: string | null;
  rule_score: number | null;
  rule_reasons: string | null;
  verdict: string | null;
  verdict_why: string | null;
  fit_parts: string | null;
  company_name: string;
  company_country: string | null;
  company_place: string | null;
  board_roles: number;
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

/** Compares every job again, then works out each company's best (plus a little for a founder who can be written to). Only what changed is written. */
export function rescoreAll(at = Date.now()): { jobs: number; companies: number } {
  const conn = db();
  readJobs(); // the few that didn't come from the catalogue
  const me = whoLooks(new Date(at));
  const jobs = conn
    .prepare(
      `SELECT j.id, j.company_id, j.title, j.location, j.source, j.salary, j.posted_at, j.contact_emails, j.apply_url, j.url, j.reading, j.rule_score, j.rule_reasons, j.verdict, j.verdict_why, j.fit_parts,
              c.name AS company_name, c.country AS company_country, c.location AS company_place,
              (SELECT COUNT(*) FROM jobs b WHERE b.company_id = j.company_id AND b.source IN ('himalayas','remoteok','remotive','wwr')) AS board_roles
       FROM jobs j JOIN companies c ON c.id = j.company_id`,
    )
    .all() as Compared[];
  const reach = new Map<number, { reachable: boolean; founder: boolean }>();
  for (const p of conn.prepare("SELECT company_id, email_status, is_founder FROM people").all() as { company_id: number; email_status: string; is_founder: number }[]) {
    const r = reach.get(p.company_id) ?? { reachable: false, founder: false };
    if (["public", "site", "verified"].includes(p.email_status)) r.reachable = true;
    if (p.is_founder) r.founder = true;
    reach.set(p.company_id, r);
  }
  const texts = textsWith(me);
  const upd = conn.prepare("UPDATE jobs SET rule_score = ?, rule_reasons = ?, verdict = ?, verdict_why = ?, fit_parts = ? WHERE id = ?");
  let changed = 0;
  conn.transaction(() => {
    for (const j of jobs) {
      const reading = unpackReading(j.reading) ?? readJob({ title: j.title, location: j.location, remote: null, text: "", experience: null });
      const d = judgeJob(j, reading, me, { companyName: j.company_name, companyCountry: j.company_country, companyPlace: j.company_place, boardRoles: j.board_roles, reachable: reach.get(j.company_id)?.reachable, text: texts.get(j.id) }, at);
      const next = [keptScore(d), JSON.stringify(reasonLines(d)), d.verdict, JSON.stringify(d.why), packParts(d.parts)] as const;
      if (next[0] === j.rule_score && next[1] === j.rule_reasons && next[2] === j.verdict && next[3] === j.verdict_why && next[4] === j.fit_parts) continue;
      upd.run(...next, j.id);
      changed++;
    }
  })();
  const companies = conn.prepare("SELECT id, best_score FROM companies").all() as Pick<CompanyRow, "id" | "best_score">[];
  const best = new Map(
    (conn.prepare("SELECT company_id, MAX(rule_score) AS m FROM jobs WHERE closed_at IS NULL GROUP BY company_id").all() as { company_id: number; m: number | null }[]).map((r) => [r.company_id, r.m]),
  );
  const updC = conn.prepare("UPDATE companies SET best_score = ? WHERE id = ?");
  conn.transaction(() => {
    for (const c of companies) {
      const top = best.get(c.id) ?? null;
      const m = top === LEFT_OUT ? null : top; // nothing but roles that aren't for you: as if it had none
      const r = reach.get(c.id);
      const next = m === null ? null : Math.min(100, m + (r?.reachable ? 6 : r?.founder ? 3 : 0)); // every role closed: drop out of the lists
      if (next !== c.best_score) updC.run(next, c.id);
    }
  })();
  return { jobs: changed, companies: companies.length };
}

/** One job, compared as rescoreAll does it: for a page that shows why. */
export const compareJob = (job: JobRow, me: Seeker, c: Parameters<typeof judgeJob>[3] = {}, at = Date.now()) => judgeJob(job, unpackReading(job.reading) ?? readJob(job), me, { ...c, text: job.text }, at);
