import { db } from "../db";
import { draftSql } from "../draft-sql";
import { putSetting, setting } from "../settings";
import { sourceLabel } from "../sources";
import type { JobRow } from "../types";
import { LEARN_EVERY, LEARNED_KEY, learnedFrom, learnFrom, traitsOf, type Attempt, type Result } from "./learning";
import { homeOf } from "./open";
import { unpackReading } from "./read";
import { hqOf, readJob, whoLooks } from "./regular";

/** What became of every job this account wrote about or applied to, as its own records have it. */

const DAY = 86_400_000;
/** No answer by then counts as none: emails are answered sooner than forms. */
export const WAIT = { email: 14 * DAY, form: 30 * DAY };

interface Row extends Pick<JobRow, "title" | "location" | "remote" | "visa" | "experience" | "text" | "source" | "posted_at" | "rule_score"> {
  at: string | null;
  via: "email" | "form" | "link";
  /** 2: a good answer, 1: answered, 0: nothing */
  back: number;
  /** 2: an offer, 1: an interview, 0: neither */
  far: number;
  reading: string | null;
  country: string | null;
  place: string | null;
}

/** One line a job: by email, else by the site's own form or a link. Emails that never arrived aren't tries. */
export function jobAttempts(at = Date.now(), days = 365): Attempt[] {
  const mine = draftSql("d");
  const any = draftSql("r");
  const back = `COALESCE((SELECT MAX(CASE WHEN ${any.interview} OR (${any.answered} AND r.reply_kind IN ('positive', 'info')) THEN 2 WHEN ${any.answered} THEN 1 ELSE 0 END) FROM drafts r WHERE r.company_id = j.company_id), 0)`;
  const talked = `COALESCE((SELECT MAX(${any.interview}) FROM drafts r WHERE r.company_id = j.company_id), 0)`;
  const far = "CASE m.status WHEN 'offer' THEN 2 WHEN 'interview' THEN 1 ELSE 0 END";
  const mark = "CASE m.status WHEN 'interview' THEN 2 WHEN 'offer' THEN 2 WHEN 'rejected' THEN 1 ELSE 0 END";
  const job = "j.title, j.location, j.remote, j.visa, j.experience, j.source, j.posted_at, j.rule_score, j.reading, CASE WHEN j.reading IS NULL THEN substr(j.text, 1, 7000) END AS text, c.country, c.location AS place";
  const since = new Date(at - days * DAY).toISOString();
  const rows = db()
    .prepare(
      `SELECT d.sent_at AS at, 'email' AS via, MAX(${back}, ${mark}) AS back, MAX(${talked}, ${far}) AS far, ${job}
         FROM drafts d JOIN jobs j ON j.id = d.job_id JOIN companies c ON c.id = j.company_id LEFT JOIN job_marks m ON m.job_id = j.id
        WHERE d.kind = 'first' AND ${mine.went} AND d.sent_at IS NOT NULL AND d.sent_at >= ? AND d.sent_at <= ? AND COALESCE(d.delivery, '') NOT IN ('bounced', 'blocked', 'spam')
       UNION ALL
       SELECT COALESCE(m.applied_at, m.updated_at), CASE WHEN EXISTS (SELECT 1 FROM apply_attempts a WHERE a.job_id = j.id AND a.state = 'confirmed') THEN 'form' ELSE 'link' END, ${mark}, ${far}, ${job}
         FROM job_marks m JOIN jobs j ON j.id = m.job_id JOIN companies c ON c.id = j.company_id
        WHERE m.status IN ('applied', 'interview', 'offer', 'rejected') AND COALESCE(m.applied_at, m.updated_at) >= ? AND NOT EXISTS (SELECT 1 FROM drafts d INDEXED BY idx_drafts_job WHERE d.job_id = j.id AND d.kind = 'first' AND ${mine.went})
       LIMIT 6000`,
    )
    .all(since, new Date(at).toISOString(), since) as Row[];
  const me = whoLooks(new Date(at));
  return rows.flatMap((r) => {
    const went = Date.parse(r.at ?? "");
    if (!Number.isFinite(went)) return [];
    const result: Result = r.back === 2 ? "good" : r.back === 1 ? "answered" : at - went < (r.via === "email" ? WAIT.email : WAIT.form) ? "waiting" : "none";
    const reading = unpackReading(r.reading) ?? readJob(r);
    const hq = hqOf(r.country, r.place);
    return [{ at: new Date(went).toISOString(), result, ...(r.far ? { got: r.far === 2 ? ("won" as const) : ("talk" as const) } : {}), from: homeOf(hq, reading.open), traits: traitsOf({ source: r.source, reading, hq, postedAt: r.posted_at, channel: r.via === "email" ? "direct" : r.via, maxYears: me.maxYears, home: me.where.home, score: r.rule_score !== null && r.rule_score >= 0 ? r.rule_score : null }, went) }];
  });
}

/** Works out again what the results show; true when that changed what's added to a fit. Needs the account's own database: a scheduled run's working copy has no record of what was sent. */
export function learnJobs(at = Date.now(), { now = false } = {}): boolean {
  const had = learnedFrom(setting(LEARNED_KEY));
  if (!now && had && at - Date.parse(had.at) < LEARN_EVERY) return false;
  const next = learnFrom(jobAttempts(at), new Date(at), sourceLabel);
  putSetting(LEARNED_KEY, JSON.stringify(next));
  return JSON.stringify(had?.lessons ?? []) !== JSON.stringify(next.lessons);
}
