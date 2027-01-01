import { dayKey, daySql, zoneName } from "./day";
import { db } from "./db";
import { draftSql } from "./draft-sql";
import { firstDraftsToday } from "./drafts";
import { freshJobSql, ITS_JOBS, mayActSql, yearsMaySql } from "./freshness";
import { gmailLimitUntil } from "./gmail-limit";
import { dailyAllowance, sendCeiling } from "./mailer";
import { dayNotes, today, type DayNotes } from "./send-days";
import { getSettings } from "./settings";
import { tenantBag } from "./tenant";

/**
 * How many emails go out a day, step by step, and which step holds the day back. Several limits
 * stack up, and the smallest one decides:
 * - companies ready for a first email: a recent role that scores at least your minimum, an address
 *   ColdDoor may use by itself, no email from you yet, and a post that asks applicants nothing special;
 * - the AI: what it can write (its free quota, or your budget);
 * - `auto_drafts_per_day` new first emails a day (Settings → Automatic sending);
 * - approval, and a time in the reader's working hours;
 * - the send limit: your daily limit, lower while a new sender warms up, never above 100 from Gmail.
 *   Follow-ups count in it, new emails don't count twice.
 *
 * Measured on a week of real runs (16–22 Dec 2026): about 50 a day went out because the 30 new
 * emails a day were used up by the day's first run, plus 22 to 24 follow-ups. The limit of 100 was
 * never reached. The same sum is made here from each account's own days (`typical`, `days`).
 */

export type Binding = "gmail-limit" | "send-cap" | "write-cap" | "matches" | "none";

export interface DayLine {
  day: string;
  written: number;
  followups: number;
  sent: number;
  bounced: number;
  aiRefused: number;
  /** what held it back, in a few words; null when nothing was noted that day */
  held: string | null;
  tone: "full" | "short" | "quiet";
}

export interface Capacity {
  /** sending through Gmail (its limit counts any 24 hours) */
  gmail: boolean;
  writtenToday: number;
  writeCap: number;
  sentToday: number;
  /** everything from this Gmail in the last 24 hours, and the most there may be (null: not Gmail) */
  last24: number | null;
  most24: number | null;
  /** whose midnight a day ends at, for the small print */
  zone: string;
  /** …of which client work sent, or is about to, from the same Gmail (it has one limit) */
  elsewhere: number;
  sendCap: number;
  warming: boolean;
  ceiling: number;
  /** companies ready for a first email now (counted up to 500) */
  ready: number;
  /** good recent matches with no trusted address yet */
  noAddress: number;
  /** …of which ColdDoor knows no website for, so it can't look one up */
  noWebsite: number;
  /** good matches left for you: the post asks applicants for something (seen by the last run that looked) */
  forYou: number;
  /** drafts waiting for you, approved without a time yet, planned for the next 24 hours, no answer yet */
  toReview: number;
  approved: number;
  planned: number;
  unsure: number;
  binding: Binding;
  headline: string;
  advice: string[];
  /** the last 7 days, newest first */
  days: DayLine[];
  /** an average working day lately (null: too few days with emails) */
  typical: { first: number; followups: number; total: number; days: number; line: string } | null;
  /** new emails a day that would fill the send limit together with their follow-ups, when that's more than you have now */
  suggested: number | null;
}

const TTL_MS = 5 * 60_000; // a page view shouldn't run these counts every time
type GlobalWithCapacity = { __flCapacity?: { at: number; value: Capacity } };
const DAY = 86_400_000;

/** Companies that could get a first email: fresh good role, not emailed, not skipped; with or without a trusted address. */
function readiness(minScore: number, trusted: string[]): { ready: number; noAddress: number; noWebsite: number } {
  const conn = db();
  const good = `c.status != 'skipped'
    AND NOT EXISTS (SELECT 1 FROM drafts d WHERE d.company_id = c.id AND d.kind = 'first')
    AND EXISTS (SELECT 1 FROM ${ITS_JOBS} WHERE j.company_id = c.id AND ${freshJobSql("j")} AND ${mayActSql("j")} AND ${yearsMaySql("j")} AND (j.rule_score >= ? OR c.ai_score >= ?))`;
  const has = `EXISTS (SELECT 1 FROM people p WHERE p.company_id = c.id AND p.email IS NOT NULL AND p.email_status IN (${trusted.map(() => "?").join(",")}))`;
  const one = (sql: string, ...args: unknown[]) => Number((conn.prepare(sql).get(...args) as { n: number }).n);
  const ready = one(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM companies c WHERE ${good} AND ${has} LIMIT 500)`, minScore, minScore, ...trusted);
  const rest = conn
    .prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(c.domain IS NULL OR c.domain = ''), 0) AS bare FROM companies c WHERE ${good} AND NOT ${has}`)
    .get(minScore, minScore, ...trusted) as { n: number; bare: number };
  return { ready, noAddress: Number(rest.n), noWebsite: Number(rest.bare) };
}

/** Notes for days from before they were kept: from what each autopilot run said it did. */
function notesFromRuns(since: string): Map<string, DayNotes> {
  const out = new Map<string, DayNotes>();
  const rows = db().prepare("SELECT started_at AS at, message FROM runs WHERE kind = 'autopilot' ORDER BY id DESC LIMIT 250").all() as { at: string; message: string | null }[];
  for (const { at, message } of rows) {
    const day = dayKey(Date.parse(at));
    if (day < since || !message) continue;
    const n = out.get(day) ?? { runs: 0, full_runs: 0, no_match: 0, ai_waiting: 0, ai_stopped: 0, held: 0, paused: 0, no_slot: 0, for_you: 0 };
    n.runs++;
    if (/^Paused/.test(message)) n.paused++;
    if (/already written/.test(message)) n.full_runs++;
    if (/^No new matches/.test(message)) n.no_match++;
    if (/isn't connected/.test(message)) n.ai_stopped++;
    n.ai_waiting += Number(/(\d+) waiting for the AI/.exec(message)?.[1] ?? 0);
    out.set(day, n);
  }
  return out;
}

const weekend = (day: string) => [0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay());

function lastDays(o: { writeCap: number; sendCap: number; weekdaysOnly: boolean }): { all: DayLine[]; perDay: Map<string, { first: number; followups: number }>; notes: Map<string, DayNotes> } {
  const conn = db();
  const since = today(Date.now() - 13 * DAY);
  const nowIso = new Date().toISOString();
  const sent = new Map(
    (
      conn
        .prepare(
          `SELECT ${daySql("sent_at")} AS d, COALESCE(SUM(kind = 'first'), 0) AS n_first, COALESCE(SUM(kind != 'first'), 0) AS n_follow,
                  COALESCE(SUM(delivery IN ('bounced','blocked')), 0) AS n_bad
             FROM drafts WHERE sent_at >= ? AND sent_at <= ? AND (status IN ('sent','replied','interview','closed') OR (status = 'failed' AND delivery = 'bounced'))
            GROUP BY ${daySql("sent_at")}`,
        )
        .all(since, nowIso) as { d: string; n_first: number; n_follow: number; n_bad: number }[]
    ).map((r) => [r.d, { first: Number(r.n_first), followups: Number(r.n_follow), bounced: Number(r.n_bad) }]),
  );
  const written = new Map(
    (
      conn
        .prepare(`SELECT ${daySql("created_at")} AS d, COALESCE(SUM(kind = 'first'), 0) AS n_first, COALESCE(SUM(kind != 'first'), 0) AS n_follow FROM drafts WHERE created_at >= ? GROUP BY ${daySql("created_at")}`)
        .all(since) as { d: string; n_first: number; n_follow: number }[]
    ).map((r) => [r.d, { first: Number(r.n_first), followups: Number(r.n_follow) }]),
  );
  const notes = dayNotes(7);
  const missing = notes.size < 7 ? notesFromRuns(today(Date.now() - 6 * DAY)) : new Map<string, DayNotes>();
  const all: DayLine[] = [];
  for (let i = 0; i < 7; i++) {
    const day = today(Date.now() - i * DAY);
    const s = sent.get(day) ?? { first: 0, followups: 0, bounced: 0 };
    const w = written.get(day) ?? { first: 0, followups: 0 };
    const n = notes.get(day) ?? missing.get(day);
    const total = s.first + s.followups;
    const line: DayLine = { day, written: w.first, followups: w.followups, sent: total, bounced: s.bounced, aiRefused: n?.ai_waiting ?? 0, held: null, tone: "quiet" };
    const say = (held: string, tone: DayLine["tone"]) => ((line.held = held), (line.tone = tone));
    if (total >= o.sendCap && total > 0) say("The send limit was reached", "full");
    else if (n && n.paused === n.runs) say("Automation was paused", "short");
    else if (o.weekdaysOnly && weekend(day) && total < 5) say("Weekend: planned for Monday", "quiet");
    else if (n?.full_runs || (w.first > 0 && w.first >= o.writeCap)) say(`All ${w.first || o.writeCap} new emails for the day were written`, "full");
    else if (n && n.ai_waiting > Math.max(5, w.first)) say("The AI refused most of them (its quota)", "short");
    else if (n?.ai_stopped) say("The AI's quota or budget ran out", "short");
    else if (n?.no_match) say("No more companies were ready", "short");
    all.push(line);
  }
  return { all, notes, perDay: new Map([...sent].map(([d, v]) => [d, { first: v.first, followups: v.followups }])) };
}

/** An average day lately, over the working days on which something went out (today isn't over yet). */
function typicalDay(perDay: Map<string, { first: number; followups: number }>): Capacity["typical"] {
  const days = [...perDay].filter(([d, v]) => d !== today() && !weekend(d) && v.first + v.followups > 0).map(([, v]) => v);
  if (days.length < 2) return null;
  const avg = (pick: (v: { first: number; followups: number }) => number) => Math.round(days.reduce((a, v) => a + pick(v), 0) / days.length);
  const first = avg((v) => v.first);
  const followups = avg((v) => v.followups);
  return {
    first,
    followups,
    total: first + followups,
    days: days.length,
    line: `On an average working day lately, ${first + followups} emails went out: ${first} new and ${followups} follow-up${followups === 1 ? "" : "s"}.`,
  };
}

/**
 * New emails a day that fill the limit once their follow-ups come due. Each new email leads to at
 * most one follow-up later (nobody who answered gets one), so the share is taken from your own days.
 */
export function newEmailsToFill(cap: number, first: number, followups: number): number {
  const share = first > 0 ? Math.min(1, followups / first) : 0.8;
  return Math.max(1, Math.floor(cap / (1 + share)));
}

export function sendingCapacity({ fresh = false }: { fresh?: boolean } = {}): Capacity {
  const g = tenantBag<GlobalWithCapacity>();
  if (!fresh && g.__flCapacity && Date.now() - g.__flCapacity.at < TTL_MS) return g.__flCapacity.value;
  const s = getSettings();
  const gmail = s.send_via === "gmail";
  const allowance = dailyAllowance();
  const ceiling = sendCeiling(s);
  const trusted = ["public", "site", "verified", ...(s.allow_guessed ? ["guess"] : [])];
  const r = readiness(s.min_score, trusted);
  const writtenToday = firstDraftsToday();
  const writeCap = Math.max(0, Math.min(300, s.auto_drafts_per_day));
  const paused = gmail ? gmailLimitUntil() : null;
  const q = db()
    .prepare(
      `SELECT COALESCE(SUM(${draftSql().toReview}), 0) AS review, COALESCE(SUM(${draftSql().approved}), 0) AS approved,
              COALESCE(SUM(status = 'scheduled' AND sent_at > ? AND sent_at <= ?), 0) AS planned, COALESCE(SUM(${draftSql().unsure}), 0) AS unsure
         FROM drafts WHERE status IN ('draft','failed','approved','scheduled','sending')`,
    )
    .get(new Date().toISOString(), new Date(Date.now() + DAY).toISOString()) as Record<string, number>;
  const { all: days, perDay, notes } = lastDays({ writeCap, sendCap: ceiling, weekdaysOnly: s.weekdays_only });
  const typical = typicalDay(perDay);
  const forYou = notes.get(today())?.for_you || notes.get(today(Date.now() - DAY))?.for_you || 0;
  const binding: Binding =
    paused ? "gmail-limit" : allowance.left <= 0 ? "send-cap" : writtenToday >= writeCap ? "write-cap" : r.ready === 0 ? "matches" : "none";
  // is the daily number what usually ends the day? Then say which one would fill the limit
  const usedUp = days.slice(1).filter((d) => /^All \d+ new emails/.test(d.held ?? "")).length >= 2 || binding === "write-cap";
  const fill = newEmailsToFill(ceiling, typical?.first ?? 0, typical?.followups ?? 0);
  // never more than twice today's number at once: a sudden jump looks like spam to mailbox providers
  const step = Math.min(fill, Math.max(20, writeCap * 2));
  const suggested = usedUp && !paused && !allowance.warming && step > writeCap ? step : null;

  const advice: string[] = [];
  let headline: string;
  if (binding === "gmail-limit") {
    headline = `Gmail's own sending limit was reached, so ColdDoor sends nothing from your Gmail until ${new Date(paused!).toISOString().slice(11, 16)} UTC on ${new Date(paused!).toISOString().slice(0, 10)}. Waiting emails go out after that.`;
    advice.push("Gmail blocks sending for up to 24 hours once an account has sent too much in 24 hours; trying again sooner can make it last longer.");
    advice.push(`Emails it refused are back in To review, marked "Not sent": their addresses are fine. Lowering "new emails a day" for a few days helps, and so do fewer bounces.`);
  } else if (binding === "send-cap") {
    const byDay = allowance.cap - allowance.used - allowance.waiting <= 0;
    const span = byDay ? `Today's send limit (${allowance.cap})` : `The limit for any 24 hours (${allowance.most24})`;
    headline = allowance.warming ? `${span} is reached: your ${gmail ? "Gmail" : "sender"} is still warming up.` : `${span} is reached.`;
    if (allowance.warming) advice.push(`A new sender starts low and grows by ${gmail ? 10 : 30} a day up to ${ceiling}, so mailbox providers don't flag a sudden burst.`);
    if (gmail) advice.push("ColdDoor stops at 100 in any 24 hours from one Gmail: that's what Google's own sender allows a personal account, and far below the 500 at which Gmail blocks an account.");
  } else if (binding === "write-cap") {
    headline = `The autopilot wrote today's ${writeCap} new emails. More come tomorrow.`;
  } else if (binding === "matches") {
    headline = "No company is ready for a first email right now.";
    advice.push(`A first email needs a role from the last 3 weeks (45 days on a company's own board) scoring ${s.min_score} or more, a trusted founder address, and no email from you yet.`);
    if (r.noAddress)
      advice.push(
        `${r.noAddress} good recent matches have no trusted address yet${r.noWebsite ? `; for ${r.noWebsite} of them ColdDoor knows no website` : ""}. New addresses are looked up with each refresh.`,
      );
    if (s.min_score > 35) advice.push(`Lowering the minimum score (now ${s.min_score}) lets in more roles that fit less well.`);
    if (!s.allow_guessed) advice.push(`Allowing guessed addresses adds more, but some bounce, which hurts your ${gmail ? "Gmail's" : "sender's"} standing.`);
  } else {
    headline = `${r.ready >= 500 ? "500+" : r.ready} compan${r.ready === 1 ? "y is" : "ies are"} ready for a first email; ${Math.max(0, writeCap - writtenToday)} more can be written today.`;
  }
  if (suggested)
    advice.push(
      `The number you set, ${writeCap} new emails a day, is what usually ends the day, not a sending limit. ${
        suggested === fill ? `About ${suggested} a day would fill the ${ceiling} once their follow-ups come due` : `You could go up to about ${suggested} next, then further in steps (about ${fill} would fill the ${ceiling})`
      }, as long as enough companies are ready (now ${r.ready >= 500 ? "500+" : r.ready}).`,
    );
  if (days.some((d) => d.aiRefused > Math.max(5, d.written)))
    advice.push("The AI refused to write on some of these days. A paid Gemini plan or the Claude backup writes those emails, but neither changes how many may be sent.");
  if (forYou) advice.push(`${forYou} good match${forYou === 1 ? " is" : "es are"} left for you to write to: their posts ask applicants for something a person has to answer.`);

  const value: Capacity = {
    gmail,
    writtenToday,
    writeCap,
    sentToday: allowance.used,
    elsewhere: allowance.elsewhere,
    last24: allowance.last24,
    most24: allowance.most24,
    zone: zoneName(),
    sendCap: allowance.cap,
    warming: allowance.warming,
    ceiling,
    ready: r.ready,
    noAddress: r.noAddress,
    noWebsite: r.noWebsite,
    forYou,
    toReview: Number(q.review),
    approved: Number(q.approved),
    planned: Number(q.planned),
    unsure: Number(q.unsure),
    binding,
    headline,
    advice,
    days,
    typical,
    suggested,
  };
  g.__flCapacity = { at: Date.now(), value };
  return value;
}
