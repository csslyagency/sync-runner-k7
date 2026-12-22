import { gmailLimitUntil } from "./gmail-limit";
import { db } from "./db";
import { firstDraftsToday } from "./drafts";
import { freshJobSql } from "./freshness";
import { dailyAllowance, GMAIL_MAX } from "./mailer";
import { getSettings } from "./settings";
import { tenantBag } from "./tenant";

/**
 * How many emails can go out today, and what holds the day back. Several limits stack up:
 * - the autopilot writes at most `auto_drafts_per_day` new first emails a day (Settings → Autopilot);
 * - the day's send cap: your daily limit, lower while a new sender warms up, and for Gmail never
 *   above 100 (Google allows about 100 a day from a personal Gmail, about 1,500 from Workspace);
 * - and above all, how many companies are ready for a first email: a recent role that scores at
 *   least your minimum, a trusted founder address, and no email from you yet.
 * On 18–20 Dec the last one was the limit (most hourly runs: "No new matches to write to"); before
 * that it was the 30 a day the autopilot writes.
 */

export type Binding = "gmail-limit" | "send-cap" | "write-cap" | "matches" | "none";

export interface Capacity {
  /** sending through Gmail (its limit counts any 24 hours) */
  gmail: boolean;
  writtenToday: number;
  writeCap: number;
  sentToday: number;
  sendCap: number;
  warming: boolean;
  ceiling: number;
  /** companies ready for a first email now (counted up to 500) */
  ready: number;
  /** good recent matches with no trusted address yet */
  noAddress: number;
  /** …of which ColdDoor knows no website for, so it can't look one up */
  noWebsite: number;
  binding: Binding;
  headline: string;
  advice: string[];
}

const TTL_MS = 5 * 60_000; // a page view shouldn't run these counts every time
type GlobalWithCapacity = { __flCapacity?: { at: number; value: Capacity } };

/** Companies that could get a first email: fresh good role, not emailed, not skipped; with or without a trusted address. */
function readiness(minScore: number, trusted: string[]): { ready: number; noAddress: number; noWebsite: number } {
  const conn = db();
  const good = `c.status != 'skipped'
    AND NOT EXISTS (SELECT 1 FROM drafts d WHERE d.company_id = c.id AND d.kind = 'first')
    AND EXISTS (SELECT 1 FROM jobs j WHERE j.company_id = c.id AND ${freshJobSql("j")} AND (j.rule_score >= ? OR c.ai_score >= ?))`;
  const has = `EXISTS (SELECT 1 FROM people p WHERE p.company_id = c.id AND p.email IS NOT NULL AND p.email_status IN (${trusted.map(() => "?").join(",")}))`;
  const one = (sql: string, ...args: unknown[]) => Number((conn.prepare(sql).get(...args) as { n: number }).n);
  const ready = one(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM companies c WHERE ${good} AND ${has} LIMIT 500)`, minScore, minScore, ...trusted);
  const noAddress = one(`SELECT COUNT(*) AS n FROM companies c WHERE ${good} AND NOT ${has}`, minScore, minScore, ...trusted);
  const noWebsite = one(`SELECT COUNT(*) AS n FROM companies c WHERE ${good} AND NOT ${has} AND (c.domain IS NULL OR c.domain = '')`, minScore, minScore, ...trusted);
  return { ready, noAddress, noWebsite };
}

export function sendingCapacity({ fresh = false }: { fresh?: boolean } = {}): Capacity {
  const g = tenantBag<GlobalWithCapacity>();
  if (!fresh && g.__flCapacity && Date.now() - g.__flCapacity.at < TTL_MS) return g.__flCapacity.value;
  const s = getSettings();
  const gmail = s.send_via === "gmail";
  const allowance = dailyAllowance();
  const ceiling = gmail ? Math.min(s.daily_cap, GMAIL_MAX) : s.daily_cap;
  const trusted = ["public", "site", "verified", ...(s.allow_guessed ? ["guess"] : [])];
  const r = readiness(s.min_score, trusted);
  const writtenToday = firstDraftsToday();
  const writeCap = Math.max(0, Math.min(300, s.auto_drafts_per_day));
  const paused = gmail ? gmailLimitUntil() : null;
  const binding: Binding =
    paused ? "gmail-limit" : allowance.left <= 0 ? "send-cap" : writtenToday >= writeCap ? "write-cap" : r.ready === 0 ? "matches" : "none";
  const advice: string[] = [];
  let headline: string;
  if (binding === "gmail-limit") {
    headline = `Gmail's own sending limit was reached, so ColdDoor sends nothing from your Gmail until ${new Date(paused!).toISOString().slice(11, 16)} UTC on ${new Date(paused!).toISOString().slice(0, 10)}. Waiting emails go out after that.`;
    advice.push("Gmail blocks sending for up to 24 hours once an account has sent too much in 24 hours; trying again sooner can make it last longer.");
    advice.push(`Emails it refused are back in To review, marked "Not sent": their addresses are fine. Lowering "new emails a day" for a few days helps, and so do fewer bounces.`);
  } else if (binding === "send-cap") {
    const span = gmail ? "The limit for any 24 hours" : "Today's send limit";
    headline = allowance.warming ? `${span} (${allowance.cap}) is reached: your Gmail is still warming up.` : `${span} (${allowance.cap}) is reached.`;
    if (allowance.warming) advice.push(`A new sender starts low and grows by 10 a day up to ${ceiling}, so Gmail doesn't flag a sudden burst.`);
    if (gmail) advice.push("A personal Gmail can send about 100 emails a day (Google Workspace about 1,500). ColdDoor never goes past Google's limit.");
  } else if (binding === "write-cap") {
    headline = `The autopilot wrote today's ${writeCap} new emails. More come tomorrow.`;
    advice.push(`You can raise "new emails a day" (Settings → Autopilot). Your send limit today is ${allowance.cap}, with follow-ups counted in it.`);
  } else if (binding === "matches") {
    headline = "No company is ready for a first email right now.";
    advice.push(`A first email needs a role from the last 3 weeks (45 days on a company's own board) scoring ${s.min_score} or more, a trusted founder address, and no email from you yet.`);
    if (r.noAddress)
      advice.push(
        `${r.noAddress} good recent matches have no trusted address yet${r.noWebsite ? `; for ${r.noWebsite} of them ColdDoor knows no website, and now finds it from their job pages` : ""}. New addresses arrive with each hourly run.`,
      );
    if (s.min_score > 35) advice.push(`Lowering the minimum score (now ${s.min_score}) lets in more roles that fit less well.`);
    if (!s.allow_guessed) advice.push("Allowing guessed addresses adds more, but some bounce, which hurts your Gmail's standing.");
  } else {
    headline = `${r.ready >= 500 ? "500+" : r.ready} compan${r.ready === 1 ? "y is" : "ies are"} ready for a first email; ${Math.max(0, writeCap - writtenToday)} more can be written today.`;
  }
  const value: Capacity = {
    gmail,
    writtenToday,
    writeCap,
    sentToday: allowance.used,
    sendCap: allowance.cap,
    warming: allowance.warming,
    ceiling,
    ready: r.ready,
    noAddress: r.noAddress,
    noWebsite: r.noWebsite,
    binding,
    headline,
    advice,
  };
  g.__flCapacity = { at: Date.now(), value };
  return value;
}
