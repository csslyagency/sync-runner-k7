import { dayStart } from "./day";
import { db } from "./db";
import { pipelinePrefs } from "./pipeline";
import { getSettings } from "./settings";
import { nextJobsRun } from "./health";
import { multiUser, tenantBag } from "./tenant";

/** Dashboard → Job pipeline: what was found, how fresh it is, what's queued and how sending goes. */
export interface PipelineStats {
  jobs: { open: number; foundToday: number; postedHour: number; postedDay: number; matched: number; unknownTime: number };
  emails: { sentToday: number; pending: number; failed: number; held: number; sent30: number; bounced30: number; bounceRate: number | null; trusted: number };
  /** written, replied: companies emailed about a role from there in the last 30 days, and those that answered */
  sources: { source: string; open: number; new24h: number; newest: string | null; written: number; replied: number }[];
  lastFetch: { at: string; status: string } | null;
  nextFetch: string | null;
  mode: string;
  maxAgeHours: number;
}

const SENT = "status IN ('sent','replied','interview','closed')";

type GlobalWithJobStats = { __flJobStats?: { at: number; min: number; jobs: PipelineStats["jobs"]; sources: PipelineStats["sources"] } };
const JOBS_TTL_MS = 2 * 60_000; // these two read every open role; new ones arrive every 20 minutes at most

function jobStats(min: number): Pick<PipelineStats, "jobs" | "sources"> {
  const bag = tenantBag<GlobalWithJobStats>();
  if (bag.__flJobStats && bag.__flJobStats.min === min && Date.now() - bag.__flJobStats.at < JOBS_TTL_MS) return bag.__flJobStats;
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
  const today = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
  // dates are ISO text, so they compare as they are (working each one out took most of the time)
  const rows = db()
    .prepare(
      `SELECT source, COUNT(*) AS open, COALESCE(SUM(created_at >= ?), 0) AS new24h, MAX(posted_at) AS newest,
         COALESCE(SUM(created_at >= ?), 0) AS foundToday, COALESCE(SUM(posted_at >= ?), 0) AS postedHour, COALESCE(SUM(posted_at >= ?), 0) AS postedDay,
         COALESCE(SUM(rule_score >= ?), 0) AS matched, COALESCE(SUM(posted_at IS NULL OR posted_at NOT GLOB '[12][0-9][0-9][0-9]-*'), 0) AS unknownTime
       FROM jobs WHERE closed_at IS NULL GROUP BY source ORDER BY new24h DESC, open DESC`,
    )
    .all(ago(86_400_000), today, ago(3_600_000), ago(86_400_000), min) as (PipelineStats["sources"][number] & Omit<PipelineStats["jobs"], "open">)[];
  const brought = new Map(
    (
      db()
        .prepare(
          `SELECT j.source, COUNT(DISTINCT d.company_id) AS written,
             COUNT(DISTINCT CASE WHEN EXISTS (SELECT 1 FROM drafts r WHERE r.company_id = d.company_id AND r.reply_at IS NOT NULL AND COALESCE(r.reply_note, '') = '') THEN d.company_id END) AS replied
           FROM drafts d JOIN jobs j ON j.id = d.job_id
           WHERE d.kind = 'first' AND d.${SENT} AND d.sent_at >= ? AND d.sent_at <= ? GROUP BY j.source`,
        )
        .all(ago(30 * 86_400_000), ago(0)) as { source: string; written: number; replied: number }[]
    ).map((r) => [r.source, { written: Number(r.written), replied: Number(r.replied) }]),
  );
  const total = (k: "open" | "foundToday" | "postedHour" | "postedDay" | "matched" | "unknownTime") => rows.reduce((n, r) => n + Number(r[k]), 0);
  const value = {
    jobs: { open: total("open"), foundToday: total("foundToday"), postedHour: total("postedHour"), postedDay: total("postedDay"), matched: total("matched"), unknownTime: total("unknownTime") },
    sources: rows
      .map(({ source, open, new24h, newest }) => ({ source, open, new24h, newest, written: 0, replied: 0, ...brought.get(source) }))
      // the busiest ten, and every other one that brought somebody to write to
      .filter((r, i) => i < 10 || r.written > 0)
      .slice(0, 16),
  };
  bag.__flJobStats = { at: Date.now(), min, ...value };
  return value;
}

/** From how often the refresh has really been running; null when nothing's on record (or it's overdue). */
function nextFetch(): string | null {
  if (!multiUser()) return null;
  try {
    const next = nextJobsRun();
    return next && Date.parse(next) > Date.now() - 60 * 60_000 ? next : null;
  } catch {
    return null;
  }
}

/** `last`: the latest refresh, when the page has already read it. */
export function pipelineStats(last?: PipelineStats["lastFetch"]): PipelineStats {
  const conn = db();
  const s = getSettings();
  const { jobs, sources } = jobStats(s.min_score);
  const e = conn
    .prepare(
      `SELECT COALESCE(SUM(${SENT} AND julianday(sent_at) >= julianday('now', '-30 days') AND sent_at <= ?), 0) AS sent30,
         COALESCE(SUM(${SENT} AND sent_at >= ? AND sent_at <= ?), 0) AS sentToday,
         COALESCE(SUM(delivery IN ('bounced','blocked','spam') AND julianday(COALESCE(delivery_at, updated_at)) >= julianday('now', '-30 days')), 0) AS bounced30,
         COALESCE(SUM(status IN ('approved','scheduled')), 0) AS pending, COALESCE(SUM(status = 'failed'), 0) AS failed,
         COALESCE(SUM(status = 'draft' AND (error LIKE 'Held%' OR error LIKE 'Not sent:%')), 0) AS held,
         (SELECT COUNT(*) FROM people WHERE email IS NOT NULL AND email_status IN ('public','site','verified')) AS trusted
       FROM drafts`,
    )
    .get(new Date().toISOString(), new Date(dayStart()).toISOString(), new Date().toISOString()) as Omit<PipelineStats["emails"], "bounceRate">;
  const emails: PipelineStats["emails"] = {
    sentToday: Number(e.sentToday),
    pending: Number(e.pending),
    failed: Number(e.failed),
    held: Number(e.held),
    sent30: Number(e.sent30),
    bounced30: Number(e.bounced30),
    bounceRate: Number(e.sent30) ? Math.round((Number(e.bounced30) / Number(e.sent30)) * 1000) / 10 : null,
    trusted: Number(e.trusted),
  };
  const run =
    last !== undefined
      ? last
      : ((conn.prepare("SELECT status, COALESCE(finished_at, started_at) AS at FROM runs WHERE kind = 'ingest' ORDER BY id DESC LIMIT 1").get() as PipelineStats["lastFetch"] | undefined) ?? null);
  return { jobs, emails, sources, lastFetch: run, nextFetch: nextFetch(), mode: s.send_mode, maxAgeHours: pipelinePrefs().maxAgeHours };
}
