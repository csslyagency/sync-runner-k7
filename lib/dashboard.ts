import { db } from "./db";
import { draftSql } from "./draft-sql";
import { getSettings } from "./settings";

/**
 * Everything the Dashboard shows, from the signed-in person's own database: what was sent,
 * what came back, what's planned, and how the automation is doing. A handful of small queries.
 */

const SENT = "status IN ('sent','replied','interview','closed')";
const REAL_REPLY = "reply_at IS NOT NULL AND COALESCE(reply_note, '') = ''";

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
    autoReplies: number;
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
  funnel: { label: string; value: number; hint: string }[];
  lastAutopilot: { status: string; message: string | null; at: string } | null;
  lastRefresh: { status: string; message: string | null; at: string } | null;
  followupDays: number;
}

export function dashboardData(): DashboardData {
  const conn = db();
  const s = getSettings();
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const nowIso = new Date().toISOString();

  const sent = conn
    .prepare(`SELECT sent_at AS at, CASE WHEN kind = 'first' THEN 'first' ELSE 'followup' END AS kind FROM drafts WHERE ${SENT} AND sent_at IS NOT NULL AND sent_at >= ? AND sent_at <= ? ORDER BY sent_at`)
    .all(since, nowIso) as DashboardData["sent"];
  const replies = (conn.prepare(`SELECT reply_at AS at FROM drafts WHERE ${REAL_REPLY} AND reply_at >= ? ORDER BY reply_at`).all(since) as { at: string }[]).map((r) => r.at);

  const t = conn
    .prepare(
      `SELECT
         COALESCE(SUM(${SENT} AND sent_at <= @now), 0) AS sent,
         COALESCE(SUM(${SENT} AND sent_at <= @now AND kind = 'first'), 0) AS firstSent,
         COALESCE(SUM(${SENT} AND sent_at <= @now AND kind != 'first'), 0) AS followupsSent,
         (SELECT COUNT(DISTINCT company_id) FROM drafts WHERE ${SENT} AND sent_at <= @now AND kind = 'first') AS contacted,
         (SELECT COUNT(DISTINCT company_id) FROM drafts WHERE ${REAL_REPLY}) AS replied,
         (SELECT COUNT(*) FROM drafts WHERE reply_at IS NOT NULL AND COALESCE(reply_note, '') != '') AS autoReplies,
         (SELECT COUNT(DISTINCT company_id) FROM drafts WHERE status = 'interview') AS interviews,
         COALESCE(SUM(delivery IN ('bounced','blocked','spam')), 0) AS bounced,
         COALESCE(SUM(${draftSql().toReview} AND COALESCE(delivery, '') NOT IN ('bounced','blocked','spam')), 0) AS toReview,
         COALESCE(SUM(${draftSql().approved}), 0) AS approved,
         COALESCE(SUM(status = 'scheduled' AND sent_at > @now), 0) AS scheduled,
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

  // first emails still waiting for an answer, and when their follow-up is due
  const waiting = conn
    .prepare(
      `SELECT c.name AS company, d.sent_at FROM drafts d JOIN companies c ON c.id = d.company_id
       WHERE d.kind = 'first' AND d.status = 'sent' AND d.sent_at IS NOT NULL
         AND COALESCE(d.delivery, '') NOT IN ('bounced', 'blocked', 'spam')
         AND NOT EXISTS (SELECT 1 FROM drafts f WHERE f.parent_id = d.id)
         AND NOT EXISTS (SELECT 1 FROM drafts r WHERE r.company_id = d.company_id AND (r.status IN ('replied', 'interview', 'closed') OR r.reply_at IS NOT NULL))
       ORDER BY d.sent_at`,
    )
    .all() as { company: string; sent_at: string }[];
  const dueOf = (sentAt: string) => new Date(Date.parse(sentAt) + s.followup_days * 86_400_000).toISOString();
  const overdue = waiting.filter((w) => dueOf(w.sent_at) <= nowIso).length;
  const next = waiting
    .map((w) => ({ company: w.company, due: dueOf(w.sent_at) }))
    .filter((w) => w.due > nowIso)
    .slice(0, 6);

  const matchCounts = conn
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM companies c WHERE COALESCE(c.ai_score, c.best_score, 0) >= @min AND c.status != 'skipped'
            AND EXISTS (SELECT 1 FROM jobs j WHERE j.company_id = c.id AND j.closed_at IS NULL)) AS matches,
         (SELECT COUNT(*) FROM companies c WHERE COALESCE(c.ai_score, c.best_score, 0) >= @min AND c.status != 'skipped'
            AND EXISTS (SELECT 1 FROM jobs j WHERE j.company_id = c.id AND j.closed_at IS NULL)
            AND EXISTS (SELECT 1 FROM people p WHERE p.company_id = c.id AND p.email_status IN ('public','site','verified'))) AS reachable`,
    )
    .get({ min: s.min_score }) as { matches: number; reachable: number };
  const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}% of the step before` : "");
  const funnel = [
    { label: "Good matches hiring now", value: matchCounts.matches, hint: `score ${s.min_score}+ with open roles` },
    { label: "With a founder's email", value: matchCounts.reachable, hint: pct(matchCounts.reachable, matchCounts.matches) },
    { label: "Written to", value: n("contacted"), hint: "every company you've emailed" },
    { label: "Replied", value: n("replied"), hint: pct(n("replied"), n("contacted")) },
    { label: "Interviews", value: n("interviews"), hint: pct(n("interviews"), n("replied")) },
  ];

  const run = (kind: string) =>
    (conn.prepare("SELECT status, message, COALESCE(finished_at, started_at) AS at FROM runs WHERE kind = ? ORDER BY id DESC LIMIT 1").get(kind) as DashboardData["lastAutopilot"]) ??
    null;

  return {
    sent,
    replies,
    totals: {
      sent: n("sent"),
      firstSent: n("firstSent"),
      followupsSent: n("followupsSent"),
      contacted: n("contacted"),
      replied: n("replied"),
      autoReplies: n("autoReplies"),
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
