import { dayBounds, dailyAllowance, type Allowance } from "./mailer";
import { zoneName } from "./day";
import { db } from "./db";
import { draftSql } from "./draft-sql";
import { tallyToday, type Tally } from "./sent-tally";

/** Today's emails, each in exactly one of these: what the Dashboard and the Outbox show. */
export interface MailToday extends Allowance {
  /** approved, without a time yet */
  pending: number;
  /** has its time, still to come (today or later) */
  scheduled: number;
  /** their time has come: being sent, tried again, or waiting for Gmail's answer */
  retrying: number;
  /** refused or bounced since midnight */
  failed: number;
  /** what Gmail's own Sent mail says about today; null: not asked since midnight */
  gmail: Tally | null;
  zone: string;
}

export function mailToday(t = Date.now()): MailToday {
  const { start } = dayBounds(t);
  const at = new Date(t).toISOString();
  const is = draftSql();
  const r = db()
    .prepare(
      `SELECT COALESCE(SUM(status = 'approved'), 0) AS pending, COALESCE(SUM(status = 'scheduled' AND sent_at > ?), 0) AS planned,
         COALESCE(SUM(status = 'sending' OR (status = 'scheduled' AND sent_at <= ?)), 0) AS again,
         COALESCE(SUM((status = 'failed' AND updated_at >= ?) OR (delivery IN ('bounced','blocked') AND COALESCE(delivery_at, updated_at) >= ?)), 0) AS failed
       FROM drafts WHERE NOT (${is.went}) OR delivery IN ('bounced','blocked')`,
    )
    .get(at, at, start, start) as { pending: number; planned: number; again: number; failed: number };
  return { ...dailyAllowance(t), pending: Number(r.pending), scheduled: Number(r.planned), retrying: Number(r.again), failed: Number(r.failed), gmail: tallyToday(t), zone: zoneName() };
}
