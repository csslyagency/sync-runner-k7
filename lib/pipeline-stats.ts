import { db } from "./db";
import { pipelinePrefs } from "./pipeline";
import { getSettings } from "./settings";

/** Dashboard → Job pipeline: what was found, how fresh it is, what's queued and how sending goes. */
export interface PipelineStats {
  jobs: { open: number; foundToday: number; postedHour: number; postedDay: number; matched: number; unknownTime: number };
  emails: { sentToday: number; pending: number; failed: number; held: number; sent30: number; bounced30: number; bounceRate: number | null; trusted: number };
  sources: { source: string; open: number; new24h: number; newest: string | null }[];
  lastFetch: { at: string; status: string } | null;
  nextFetch: string;
  mode: string;
  maxAgeHours: number;
}

const SENT = "status IN ('sent','replied','interview','closed')";

export function pipelineStats(): PipelineStats {
  const conn = db();
  const s = getSettings();
  const n = (sql: string, ...args: (string | number)[]) => (conn.prepare(sql).get(...args) as { n: number | null }).n ?? 0;
  const jobs = conn
    .prepare(
      `SELECT COUNT(*) AS open,
         COALESCE(SUM(julianday(created_at) >= julianday('now', 'start of day')), 0) AS foundToday,
         COALESCE(SUM(julianday(posted_at) >= julianday('now', '-1 hour')), 0) AS postedHour,
         COALESCE(SUM(julianday(posted_at) >= julianday('now', '-1 day')), 0) AS postedDay,
         COALESCE(SUM(rule_score >= ?), 0) AS matched,
         COALESCE(SUM(julianday(posted_at) IS NULL), 0) AS unknownTime
       FROM jobs WHERE closed_at IS NULL`,
    )
    .get(s.min_score) as PipelineStats["jobs"];
  const sent30 = n(`SELECT COUNT(*) AS n FROM drafts WHERE ${SENT} AND julianday(sent_at) >= julianday('now', '-30 days') AND sent_at <= ?`, new Date().toISOString());
  const bounced30 = n(`SELECT COUNT(*) AS n FROM drafts WHERE delivery IN ('bounced','blocked','spam') AND julianday(COALESCE(delivery_at, updated_at)) >= julianday('now', '-30 days')`);
  const emails: PipelineStats["emails"] = {
    sentToday: n(`SELECT COUNT(*) AS n FROM drafts WHERE ${SENT} AND julianday(sent_at) >= julianday('now', 'start of day') AND sent_at <= ?`, new Date().toISOString()),
    pending: n("SELECT COUNT(*) AS n FROM drafts WHERE status IN ('approved','scheduled')"),
    failed: n("SELECT COUNT(*) AS n FROM drafts WHERE status = 'failed'"),
    held: n("SELECT COUNT(*) AS n FROM drafts WHERE status = 'draft' AND (error LIKE 'Held%' OR error LIKE 'Not sent:%')"),
    sent30,
    bounced30,
    bounceRate: sent30 ? Math.round((bounced30 / sent30) * 1000) / 10 : null,
    trusted: n("SELECT COUNT(*) AS n FROM people WHERE email IS NOT NULL AND email_status IN ('public','site','verified')"),
  };
  const sources = conn
    .prepare(
      `SELECT source, COUNT(*) AS open, COALESCE(SUM(julianday(created_at) >= julianday('now', '-1 day')), 0) AS new24h, MAX(posted_at) AS newest
       FROM jobs WHERE closed_at IS NULL GROUP BY source ORDER BY new24h DESC, open DESC LIMIT 10`,
    )
    .all() as PipelineStats["sources"];
  const run = conn.prepare("SELECT status, COALESCE(finished_at, started_at) AS at FROM runs WHERE kind = 'ingest' ORDER BY id DESC LIMIT 1").get() as
    | { status: string; at: string }
    | undefined;
  // the hourly refresh is started at 5 minutes past each hour (UTC)
  const next = new Date();
  next.setUTCMinutes(5, 0, 0);
  if (next.getTime() <= Date.now()) next.setUTCHours(next.getUTCHours() + 1);
  return { jobs, emails, sources, lastFetch: run ?? null, nextFetch: next.toISOString(), mode: s.send_mode, maxAgeHours: pipelinePrefs().maxAgeHours };
}
