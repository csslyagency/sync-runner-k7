import { gmailLimitUntil, noteGmailLimit, noticeKind } from "./gmail-limit";
import crypto from "node:crypto";
import { bouncedAddress } from "./delivery";
import { BrevoError, cachedSenders, cancelBrevo, sendBrevo } from "./brevo";
import { attachmentFile } from "./resume-versions";
import { HOSTED_BUDGET_S, isHosted } from "./hosted";
import { db, now } from "./db";
import { getSecret } from "./secrets";
import { startRun, sleep, type RunLogger } from "./runner";
import { getSettings, isWorkAddress, putSetting, setting, smtpConfig } from "./settings";
import { gmailAddress, gmailPassword, gmailReady } from "./gmail-account";
import { mailboxTimes, type LedgerState } from "./mailbox-ledger";
import { gasCancel, gasReady, syncGoogle } from "./gas";
import { cleanControl } from "./text";
import { comparedSql, HELD_PREFIX, holdStaleEmails, staleAtBrevo } from "./freshness";
import { checkEmail } from "./email-check";
import { pipelinePrefs, priorityRankSql } from "./pipeline";
import type { DraftRow, PersonRow, Settings } from "./types";
import { tenantBag } from "./tenant";
import { gmailSentFor, repeatProblem, sentIn } from "./repeat-guard";
import { noteDay } from "./send-days";
import { notInGmail } from "./sent-tally";
import { claimDraft, markUnsure, neverLeft, notReached, oneAtATime, settleClaim, settleUnsure } from "./send-state";
import { STOPPED_NOTE, stoppedForAll } from "./stop";
import { CHECK_FIRST } from "./text-checks";
import { Told } from "./told";
import { dayEnd, dayStart, knownTimeZone, myZone } from "./day";

export { guessTimeZone, knownTimeZone } from "./day";

/**
 * Sending rules (all enforced here, not just in the UI):
 * - only drafts you approved (or, in automatic mode, new drafts to addresses founders published)
 * - one first email per company and per address; never from a blocked (work) domain
 * - guessed addresses only if you allow them in Settings
 * - a daily cap (Brevo's free plan allows 300), ramped up over about ten days for a new sender
 * - with Brevo, emails are scheduled into the recipient's working hours, at least 90 s apart,
 *   so they arrive like a person's mail rather than a blast
 * - with Gmail, the same plan is made here and Google's own sender (lib/gas.ts) or the scheduled
 *   run sends whatever is due through your own Gmail (plain text, saved in your Sent folder), at
 *   most 100 in any 24 hours
 * - one process sends an email, once; one whose answer never came is settled before anything else
 *   happens to it (lib/send-state.ts)
 * - it goes from the address it was approved for: when another one is connected since, it waits for you
 */

type GlobalWithSend = { __founderlineStopSend?: boolean };

export type Provider = "brevo" | "smtp" | "gmail";
const SENT_LIKE = "('scheduled','sent','replied','interview','closed')";
/** What a sending limit counts: planned, being sent (or not sure), sent, and sent but bounced. */
const COUNTED = "(status IN ('scheduled','sending','sent','replied','interview','closed') OR (status = 'failed' AND delivery = 'bounced'))";
/** It really went out: Gmail or Brevo took it (some bounce later). */
const WENT = "(status IN ('sent','replied','interview','closed') OR (status = 'failed' AND delivery = 'bounced'))";
const DAY = 86_400_000;
const WARMUP_START = 30;
const WARMUP_STEP = 30;
/** Gmail itself blocks a personal account at about 500 a day; cold email from one stays far below that. */
export const GMAIL_MAX = 100; // what Google's own sender (Apps Script) allows a personal account a day
const GMAIL_WARMUP_START = 20;
const GMAIL_WARMUP_STEP = 10;

/** Which service sends: your choice in Settings (Gmail once it's connected), else Brevo, else SMTP. */
export function sendingProvider(): Provider | null {
  if (getSettings().send_via === "gmail") return gmailReady() ? "gmail" : null;
  if (getSecret("brevo_api_key")) return "brevo";
  if (smtpConfig()) return "smtp";
  return null;
}

// ---------------------------------------------------------------- daily allowance

/** The sending day begins at midnight where you are (lib/day.ts), the same on your Mac and on Vercel. */
export function dayBounds(t = Date.now()): { start: string; end: string } {
  return { start: new Date(dayStart(t)).toISOString(), end: new Date(dayEnd(t)).toISOString() };
}

/** When the current sender first sent (Gmail warms up on its own, from its first email), as part of a question about drafts. */
const firstSendSql = (gmail: boolean) => `MIN(CASE WHEN status IN ${SENT_LIKE}${gmail ? " AND provider = 'gmail'" : ""} THEN sent_at END)`;

function firstSendMs(): number | null {
  const r = db().prepare(`SELECT ${firstSendSql(getSettings().send_via === "gmail")} AS t FROM drafts`).get() as { t: string | null };
  return r.t ? Date.parse(r.t) : null;
}

/** The most a day once a sender has warmed up: your daily limit, and never more than 100 from Gmail. */
export const sendCeiling = (s: Settings): number => (s.send_via === "gmail" ? Math.min(s.daily_cap, GMAIL_MAX) : s.daily_cap);

/**
 * Cap for one day: your daily limit, or less while a new sender warms up (Brevo: 30, 60,
 * 90 … a day; Gmail: 20, 30, 40 … a day, and never more than 100).
 */
export function capForDay(s: Settings, day: number, first: number | null, zone: string): number {
  const gmail = s.send_via === "gmail";
  const ceiling = sendCeiling(s);
  if (!s.warmup) return ceiling;
  const firstDay = dayStart(first ?? day, zone);
  const idx = Math.max(0, Math.round((day - firstDay) / DAY));
  return Math.min(ceiling, (gmail ? GMAIL_WARMUP_START : WARMUP_START) + (gmail ? GMAIL_WARMUP_STEP : WARMUP_STEP) * idx);
}

/** Sent (or due to go) in the 24 hours before t: what Gmail's limit counts. */
export function sentInLast24h(t = Date.now()): number {
  const own = (
    db()
      .prepare(`SELECT COUNT(*) AS n FROM drafts WHERE ${COUNTED} AND sent_at > ? AND sent_at <= ?`)
      .get(new Date(t - DAY).toISOString(), new Date(t).toISOString()) as { n: number }
  ).n;
  return own + elsewhereFromGmail(t - DAY, t).length;
}

/** The most from one Gmail in any 24 hours: 100, and no more than the day's number while it warms up. */
const rollingCap = (s: Settings, cap: number): number => (s.warmup && cap < sendCeiling(s) ? cap : GMAIL_MAX);

/** What your contractor or freelance workspaces send from the same Gmail (lib/mailbox-ledger.ts): one mailbox has one limit. */
export function elsewhereFromGmail(from: number, to = Infinity, states?: LedgerState[]): number[] {
  if (getSettings().send_via !== "gmail" || !gmailAddress()) return [];
  return mailboxTimes(gmailAddress(), from, states).filter((x) => x <= to);
}

/** When this job search sent from its Gmail, or is going to, from `since` on: for client work that shares the mailbox. */
export function gmailSendTimes(since: number): number[] {
  const rows = db().prepare(`SELECT sent_at FROM drafts WHERE ${COUNTED} AND provider = 'gmail' AND sent_at > ? ORDER BY sent_at`).all(new Date(since).toISOString()) as { sent_at: string }[];
  return rows.map((r) => Date.parse(r.sent_at)).filter(Number.isFinite);
}

export interface Allowance {
  cap: number;
  /** went out since your midnight, each email once: this job search's and, from the same Gmail, your client work's */
  used: number;
  /** may still go today */
  left: number;
  warming: boolean;
  /** …of `used`, how many your client work sent */
  elsewhere: number;
  /** their time has come and nobody has said yet that they went: they hold a place, and aren't counted as sent */
  waiting: number;
  /** Gmail only: everything that left it, or was due to, in the last 24 hours, and the most there may be */
  last24: number | null;
  most24: number | null;
}

/**
 * Today's sending limit and what's left of it. The day is yours, from midnight to midnight, and only emails
 * that really went out count as sent. Gmail's own limit counts any 24 hours, so that's looked at as well:
 * it never shows as "today", it only makes `left` smaller.
 */
export function dailyAllowance(t = Date.now()): Allowance {
  const s = getSettings();
  const gmail = s.send_via === "gmail";
  const { start } = dayBounds(t);
  const at = new Date(t).toISOString();
  const missing = notInGmail(start);
  const r = db()
    .prepare(
      `SELECT ${firstSendSql(gmail)} AS began,
         COUNT(DISTINCT CASE WHEN ${WENT} AND sent_at >= ? AND sent_at <= ? AND id NOT IN (SELECT value FROM json_each(?)) THEN COALESCE(NULLIF(message_id, ''), 'd' || id) END) AS went,
         COALESCE(SUM((status = 'sending' OR (status = 'scheduled' AND sent_at <= ?)) AND sent_at >= ?), 0) AS waiting,
         COALESCE(SUM(${COUNTED} AND sent_at > ? AND sent_at <= ?), 0) AS day24 FROM drafts`,
    )
    .get(start, at, JSON.stringify(missing), at, start, new Date(t - DAY).toISOString(), at) as { began: string | null; went: number; waiting: number; day24: number };
  const cap = capForDay(s, dayStart(t), r.began ? Date.parse(r.began) : null, myZone());
  const from = Date.parse(start) - 1;
  const elsewhere = gmail ? elsewhereFromGmail(from, t, ["sent", "bounced"]).length : 0;
  const waiting = Number(r.waiting) + missing.length + (gmail ? elsewhereFromGmail(from, t, ["planned", "sending"]).length : 0);
  const used = Number(r.went) + elsewhere;
  const last24 = gmail ? Number(r.day24) + elsewhereFromGmail(t - DAY, t).length : null;
  const most24 = gmail ? rollingCap(s, cap) : null;
  const left = Math.min(cap - used - waiting, last24 === null ? Infinity : most24! - last24);
  return { cap, used, left: Math.max(0, left), warming: s.warmup && cap < sendCeiling(s), elsewhere, waiting, last24, most24 };
}

// ---------------------------------------------------------------- senders

export interface SenderOption {
  email: string;
  name: string;
  verified: boolean;
  provider: Provider;
}

/** Addresses you can send from: Brevo's verified senders, or your SMTP account. */
export function senderOptions(): SenderOption[] {
  const s = getSettings();
  if (sendingProvider() === "brevo") {
    return cachedSenders().map((x) => ({ email: x.email, name: x.name || s.sender_name, verified: x.active, provider: "brevo" as const }));
  }
  if (sendingProvider() === "gmail") return [{ email: gmailAddress(), name: s.sender_name || gmailAddress(), verified: true, provider: "gmail" as const }];
  const cfg = smtpConfig();
  return cfg ? [{ email: cfg.user.toLowerCase(), name: s.sender_name || cfg.user, verified: true, provider: "smtp" as const }] : [];
}

function senderFor(d: Pick<DraftRow, "sender_email" | "sender_name">, s: Settings): { email: string; name: string } {
  // Gmail sends only as your own Gmail address
  if (sendingProvider() === "gmail") return { email: gmailAddress(), name: d.sender_name || s.sender_name || gmailAddress() };
  const email = (d.sender_email || s.sender_email || smtpConfig()?.user || "").toLowerCase();
  const known = senderOptions().find((o) => o.email === email);
  return { email, name: d.sender_name || known?.name || s.sender_name || email };
}

// ---------------------------------------------------------------- checks

// nodemailer is loaded only when SMTP is actually used.
async function transport() {
  const cfg = smtpConfig();
  if (!cfg) return null;
  const nodemailer = (await import("nodemailer")).default;
  return nodemailer.createTransport({ host: cfg.host, port: cfg.port, secure: cfg.secure, auth: { user: cfg.user, pass: cfg.pass } });
}

export async function verifySmtp(): Promise<{ ok: boolean; detail: string }> {
  const t = await transport();
  if (!t) return { ok: false, detail: "SMTP_HOST, SMTP_USER and SMTP_PASS are not set" };
  try {
    await t.verify();
    return { ok: true, detail: `Connected to ${smtpConfig()!.host} as ${smtpConfig()!.user}` };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}

/** The resume attached to a first email: your version for the role type, the tailored one-pager or your main resume (lib/resume-versions). */
export function resumeAttachment(d: Parameters<typeof attachmentFile>[0]): { filename: string; content: Buffer; contentType: string } | null {
  const f = attachmentFile(d);
  return f ? { filename: f.filename, content: f.content, contentType: f.contentType } : null;
}

/** The address an email approved now goes from (null while nothing is connected): approving binds it. */
export function approvalSender(): string | null {
  const provider = sendingProvider();
  if (provider === "gmail") return gmailAddress() || null;
  return (getSettings().sender_email || (provider === "smtp" ? smtpConfig()?.user : "") || "").toLowerCase() || null;
}

/**
 * Approves emails and writes down where each goes from (your Gmail when that sends, else the sender picked for
 * it, or your usual one) and whose yes it is: yours, or ColdDoor's own, which is looked at again before it goes.
 */
export function approveDrafts(ids: number[], from: string[] = ["draft"], by: "you" | "auto" = "you"): number {
  if (!ids.length) return 0;
  const sender = approvalSender();
  const keep = sendingProvider() === "gmail" ? "COALESCE(?, sender_email)" : "COALESCE(NULLIF(sender_email, ''), ?)";
  return db()
    // a note about what to check first has done its work: you looked, and it goes
    .prepare(`UPDATE drafts SET status = 'approved', sender_email = ${keep}, delivery = NULL, delivery_at = NULL, delivery_note = NULL, error = CASE WHEN error LIKE '${CHECK_FIRST}%' THEN NULL ELSE error END,
      approved_by = ?, held_at = CASE WHEN error LIKE '${HELD_PREFIX}%' THEN COALESCE(held_at, updated_at) ELSE held_at END, updated_at = ? WHERE id IN (${ids.map(() => "?").join(",")}) AND status IN (${from.map(() => "?").join(",")})`)
    .run(sender, by, now(), ...ids, ...from).changes;
}

/** What stops sending as a whole (empty = ready). */
export function sendBlockers(): string[] {
  const s = getSettings();
  if (s.send_mode === "draft") return ["Draft-only mode is on: ColdDoor writes emails but never sends them. Change it in Settings → Sending."];
  if (s.send_mode === "dryrun") return ["Dry run is on: ColdDoor shows what it would send but sends nothing. Change it in Settings → Sending."];
  if (stoppedForAll()) return [STOPPED_NOTE];
  const provider = sendingProvider();
  const out: string[] = [];
  if (!provider) {
    out.push(
      s.send_via === "gmail"
        ? "Connect Gmail in Settings → Gmail to send from your Gmail. Until then emails wait in Approved."
        : "Connect Brevo in Settings (or set up SMTP) to send from the app. Until then use “Open in Gmail”.",
    );
    return out;
  }
  const from = (provider === "gmail" ? gmailAddress() : s.sender_email || (provider === "smtp" ? smtpConfig()?.user : "") || "").toLowerCase();
  if (!from) out.push("Choose the address you send from in Settings → Sending.");
  if (from && isWorkAddress(from)) out.push(`${from} is a blocked (work) address. Use a personal one.`);
  if (provider === "brevo" && from && !cachedSenders().some((x) => x.email === from && x.active))
    out.push(`${from} isn't a verified Brevo sender yet. Verify it in Settings → Senders.`);
  return out;
}

/** A repeat leaves the queue for good: approving it again wouldn't change the answer. */
function skipRepeat(d: DraftRow, why: string, log: RunLogger) {
  db().prepare("UPDATE drafts SET status = 'skipped', error = ?, updated_at = ? WHERE id = ?").run(why, now(), d.id);
  log(`  Not sent #${d.id} (${d.to_email}): ${why}`);
}

/** Why this one draft must not go out (empty = fine). */
function draftProblem(d: DraftRow): string | null {
  const s = getSettings();
  if (!d.to_email) return "No recipient email";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.to_email)) return "Recipient email looks invalid";
  if (/\[ADD:/.test(d.body)) return "Fill in the [ADD: …] placeholder first";
  const bounce = bouncedAddress(d.to_email);
  if (bounce) return `This address bounced on ${new Date(bounce.at).toDateString()}${bounce.reason ? ` (${bounce.reason})` : ""}: use a different one`;
  if (d.body.length < 80) return "Body is too short";
  const conn = db();
  if (d.person_id) {
    const p = conn.prepare("SELECT email, email_status FROM people WHERE id = ?").get(d.person_id) as Pick<PersonRow, "email" | "email_status"> | undefined;
    if (p && p.email === d.to_email && p.email_status === "guess" && !s.allow_guessed) return "Guessed address: allow guessed emails in Settings, or confirm it first";
  }
  // the same address (or mailbox) is checked by repeatProblem (lib/repeat-guard.ts) first
  if (d.kind === "first") {
    const sameCompany = conn
      .prepare(`SELECT 1 FROM drafts WHERE id != ? AND company_id = ? AND kind = 'first' AND status IN ${SENT_LIKE.replace(")", ",'sending')")}`)
      .get(d.id, d.company_id);
    if (sameCompany) return "You already emailed someone at this company";
  }
  const from = senderFor(d, s).email;
  if (!from) return "No sender address";
  if (isWorkAddress(from)) return `${from} is a blocked (work) address`;
  const bound = (d.sender_email ?? "").trim().toLowerCase();
  if (sendingProvider() === "gmail" && bound && bound !== from) return `It was approved to go from ${bound}, and ${from} is connected now. Approve it again to send it from ${from}`;
  if (sendingProvider() === "brevo" && !cachedSenders().some((x) => x.email === from && x.active)) return `${from} isn't a verified Brevo sender`;
  return null;
}

// ---------------------------------------------------------------- recipient time zones

/**
 * Whose working hours an email waits for: the founder's, when their location is known and you
 * chose smart timing; otherwise none (it goes as soon as the day's limit and spacing allow). An
 * unknown location is never assumed to be the US any more.
 */
export function planZone(text: string, s: Settings): string | null {
  return s.send_timing === "immediate" ? null : knownTimeZone(text);
}

const zoneWords = (tz: string | null) => (tz ? `${tz.split("/")[1]?.replace("_", " ")} working hours` : "as soon as the limits allow");

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function localParts(t: number, tz: string): { hour: number; minute: number; weekday: string } {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "numeric", weekday: "short", hourCycle: "h23" });
    fmtCache.set(tz, f);
  }
  const parts = Object.fromEntries(f.formatToParts(t).map((p) => [p.type, p.value]));
  return { hour: Number(parts.hour), minute: Number(parts.minute), weekday: parts.weekday };
}

export function inWindow(t: number, tz: string, s: Pick<Settings, "weekdays_only" | "send_window_start" | "send_window_end">): boolean {
  const { hour, minute, weekday } = localParts(t, tz);
  if (s.weekdays_only && (weekday === "Sat" || weekday === "Sun")) return false;
  const h = hour + minute / 60;
  return h >= s.send_window_start && h < s.send_window_end;
}

// ---------------------------------------------------------------- Brevo: schedule approved emails

const HORIZON_MS = 71 * 3_600_000; // Brevo schedules up to 72 hours ahead
const STEP_MS = 5 * 60_000;
const MIN_GAP_MS = 90_000;

export interface Slots {
  taken: number[]; // sorted
  perDay: Map<number, number>;
  first: number | null;
  /** whose midnight begins a day (UTC when it isn't said) */
  zone?: string;
  /** Gmail's limit pause of the mailbox these belong to, when that isn't this workspace's own (client work) */
  pausedUntil?: number | null;
}

/** The times a mailbox is taken, as findSlot reads them. */
export function slotsFrom(times: number[], pausedUntil: number | null = null): Slots {
  const taken = [...times].sort((a, b) => a - b);
  const perDay = new Map<number, number>();
  for (const t of taken) perDay.set(dayStart(t, "UTC"), (perDay.get(dayStart(t, "UTC")) ?? 0) + 1);
  return { taken, perDay, first: taken[0] ?? null, zone: "UTC", pausedUntil };
}

export function loadSlots(): Slots {
  // from the start of today, or 24 hours back if that's earlier (Gmail's limit counts any 24 hours)
  const since = new Date(Math.min(Date.parse(dayBounds().start), Date.now() - DAY)).toISOString();
  const rows = db()
    .prepare(`SELECT sent_at FROM drafts WHERE ${COUNTED} AND sent_at >= ?`)
    .all(since) as { sent_at: string }[];
  const taken = [...rows.map((r) => Date.parse(r.sent_at)).filter(Number.isFinite), ...elsewhereFromGmail(Date.parse(since))].sort((a, b) => a - b);
  const perDay = new Map<number, number>();
  const zone = myZone();
  for (const t of taken) perDay.set(dayStart(t, zone), (perDay.get(dayStart(t, zone)) ?? 0) + 1);
  return { taken, perDay, first: firstSendMs(), zone };
}

function nearestGapConflict(taken: number[], t: number): number | null {
  // binary search for neighbours within MIN_GAP_MS
  let lo = 0;
  let hi = taken.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (taken[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  for (const i of [lo - 1, lo]) if (i >= 0 && i < taken.length && Math.abs(taken[i] - t) < MIN_GAP_MS) return taken[i];
  return null;
}

/** How many of the sorted times fall in (from, to]: binary searches. */
function countIn(taken: number[], from: number, to: number): { n: number; first: number } {
  const at = (x: number) => {
    let lo = 0;
    let hi = taken.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (taken[mid] <= x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const a = at(from);
  return { n: at(to) - a, first: a };
}

/**
 * Earliest send time for one email: recipient's working hours, under the day's cap, 90 s+ from any
 * other. From Gmail also: never more than 100 in any 24 hours (Gmail's own limit counts a rolling
 * 24 hours, not a calendar day; while a new Gmail warms up, its day's number), and nothing while
 * Gmail's limit is reached.
 */
export function findSlot(slots: Slots, tz: string | null, s: Settings, from = Date.now()): number | null {
  const gmail = s.send_via === "gmail";
  const zone = slots.zone ?? "UTC";
  const pause = gmail ? (slots.pausedUntil === undefined ? gmailLimitUntil(from) : slots.pausedUntil) : null;
  const start = Math.max(from + 3 * 60_000, pause ?? 0);
  const limit = Math.max(from, pause ?? 0) + HORIZON_MS;
  let t = start + Math.floor(Math.random() * 60_000);
  while (t < limit) {
    if (tz && !inWindow(t, tz, s)) {
      t += STEP_MS;
      // back to the minute their hours begin: what's planned first must also go first
      while (inWindow(t, tz, s) && inWindow(t - 60_000, tz, s)) t -= 60_000;
      continue;
    }
    const day = dayStart(t, zone);
    const cap = capForDay(s, day, slots.first ?? dayStart(from, zone), zone);
    if ((slots.perDay.get(day) ?? 0) >= cap) {
      t = dayEnd(day, zone) + Math.floor(Math.random() * 60_000);
      continue;
    }
    if (gmail) {
      const w = countIn(slots.taken, t - DAY, t);
      const most = rollingCap(s, cap);
      if (w.n >= most) {
        // the earliest time the 24 hours before it hold one fewer
        t = slots.taken[w.first + (w.n - most)] + DAY + 1000 + Math.floor(Math.random() * 60_000);
        continue;
      }
    }
    const clash = nearestGapConflict(slots.taken, t);
    if (clash !== null) {
      t = clash + MIN_GAP_MS + Math.floor(Math.random() * 45_000);
      continue;
    }
    return t;
  }
  return null;
}

function takeSlot(slots: Slots, t: number) {
  const i = slots.taken.findIndex((x) => x > t);
  if (i < 0) slots.taken.push(t);
  else slots.taken.splice(i, 0, t);
  const day = dayStart(t, slots.zone ?? "UTC");
  slots.perDay.set(day, (slots.perDay.get(day) ?? 0) + 1);
  slots.first ??= t;
}

/** Brevo's answers about the account rather than one email: key or IP address refused, no credits left, too many calls. */
const NOT_NOW = new Set([401, 402, 403, 429]);
/** After this many hand-overs in a row without an answer the run stops, so an outage can't leave every email unsure. */
const SILENT_IN_A_ROW = 2;

/** Two runs planning at once would give the same minutes away twice: one plans, the other leaves it to that one. */
export const PLANNING = "Another run is planning emails right now";

/** Gives approved emails a send time each (Brevo gets them at once; no waiting between emails). */
/**
 * The last look before anything goes out (lib/freshness.ts), and where it already waits: Brevo gives back what
 * shouldn't go, and Google is told at once. For every run that plans, and for one that doesn't because the
 * autopilot is paused: what was planned before goes on waiting there either way.
 */
export async function lastLook(log: RunLogger = () => {}): Promise<number> {
  const back = new Set<number>();
  for (const d of staleAtBrevo()) {
    try {
      const ref = d.provider_ref || d.message_id;
      if (!ref) continue;
      await cancelBrevo(ref);
      back.add(d.id);
    } catch (err) {
      log(`  ${d.company}: it waits at Brevo and couldn't be taken back: ${err instanceof Error ? err.message : err}`);
    }
  }
  const atGoogle = db().prepare("SELECT id FROM drafts WHERE status = 'scheduled' AND provider_ref = 'gas'").all() as { id: number }[];
  const held = holdStaleEmails(log, back);
  const still = db().prepare("SELECT 1 FROM drafts WHERE id = ? AND status = 'scheduled' AND provider_ref = 'gas'");
  const off = atGoogle.filter((d) => !still.get(d.id)).map((d) => d.id);
  if (off.length && !(await gasCancel(off))) log("Google couldn't be reached to take them back; it's asked again with the next run");
  return held;
}

export async function scheduleApproved(log: RunLogger, ids?: number[]): Promise<string> {
  const blockers = sendBlockers();
  if (blockers.length) throw new Told(blockers.join(" "));
  return (await oneAtATime("plan", 10 * 60_000, () => planApproved(log, ids))) ?? PLANNING;
}

async function planApproved(log: RunLogger, ids?: number[]): Promise<string> {
  const conn = db();
  // picked one by one: that's your word for them, whoever approved them
  if (ids?.length) conn.prepare("UPDATE drafts SET approved_by = 'you' WHERE status = 'approved' AND id IN (SELECT value FROM json_each(?))").run(JSON.stringify(ids));
  await lastLook(log); // nothing goes out about a role that has gone old or closed, or isn't sure to be yours
  const s = getSettings();
  const p = pipelinePrefs();
  // Re-checked every time: planned emails not yet handed to Google go back in the queue, so a role
  // posted since can take an earlier slot (one handed over keeps its time)
  if (!ids?.length && sendingProvider() === "gmail") {
    const back = conn
      .prepare("UPDATE drafts SET status = 'approved', sent_at = NULL, updated_at = ? WHERE status = 'scheduled' AND provider = 'gmail' AND provider_ref IS NULL AND sent_at > ?")
      .run(now(), new Date(Date.now() + 15 * 60_000).toISOString()).changes;
    if (back) log(`  ${back} planned email${back === 1 ? "" : "s"} put back in the queue to be planned again, newest roles first`);
  }
  // latest jobs first (lib/pipeline.ts): follow-ups, then first emails by how recently the role was
  // posted (unknown last), then the better match
  const order = `d.kind = 'followup' DESC, ${priorityRankSql("j", p)}, COALESCE(c.ai_score, c.best_score) DESC, d.id`;
  const rows = (
    ids?.length
      ? conn
          .prepare(
            `SELECT d.* FROM drafts d JOIN companies c ON c.id = d.company_id LEFT JOIN jobs j ON j.id = d.job_id
             WHERE d.status = 'approved' AND d.id IN (${ids.map(() => "?").join(",")}) ORDER BY ${order}`,
          )
          .all(...ids)
      : conn
          .prepare(`SELECT d.* FROM drafts d JOIN companies c ON c.id = d.company_id LEFT JOIN jobs j ON j.id = d.job_id WHERE d.status = 'approved' AND ${comparedSql()} ORDER BY ${order}`)
          .all()
  ) as DraftRow[];
  const statusOf = conn.prepare("SELECT email_status FROM people WHERE id = ?");
  if (!rows.length) return "Nothing approved to schedule";
  const slots = loadSlots();
  const zoneText = conn.prepare(
    `SELECT COALESCE(c.location, '') || ' ' || COALESCE(c.regions, '') || ' ' || COALESCE(j.location, '') || ' ' || COALESCE(j.remote, '') AS t
     FROM companies c LEFT JOIN jobs j ON j.id = ? WHERE c.id = ?`,
  );
  const started = Date.now();
  let scheduled = 0;
  let waiting = 0;
  let repeats = 0;
  let silent = 0; // hand-overs in a row Brevo didn't answer
  let stopped = "";
  // Brevo takes each email now, so your Gmail's Sent mail is asked now; with Gmail it's asked
  // right before an email is handed to Google or sent (lib/gas.ts, sendDueGmail)
  const inGmail = sendingProvider() === "brevo" ? await gmailSentFor(rows, log) : null;
  for (const d of rows) {
    if (isHosted() && (Date.now() - started) / 1000 > HOSTED_BUDGET_S) {
      log("Stopped near Vercel's time limit; the rest stay approved. Press Schedule again.");
      break;
    }
    if (stoppedForAll()) {
      stopped = "by ColdDoor's owner"; // pressed while this run was at work
      break;
    }
    const repeat = repeatProblem(d, sentIn(inGmail, d.to_email));
    if (repeat) {
      skipRepeat(d, repeat, log);
      repeats++;
      continue;
    }
    let problem = draftProblem(d);
    if (!problem && p.verifyEmails && d.kind === "first") {
      // well-formed, a domain that takes email, not a throwaway inbox (your approval stands otherwise)
      const v = await checkEmail(d.to_email, (statusOf.get(d.person_id ?? -1) as { email_status: string } | undefined)?.email_status);
      if (!v.sendable) problem = `Not sent: ${v.reasons[0]}`;
    }
    if (problem) {
      conn.prepare("UPDATE drafts SET status = 'draft', error = ?, updated_at = ? WHERE id = ? AND status = 'approved'").run(problem, now(), d.id);
      log(`  Back to review #${d.id} (${d.to_email ?? "no email"}): ${problem}`);
      continue;
    }
    const tz = planZone((zoneText.get(d.job_id ?? -1, d.company_id) as { t: string } | undefined)?.t ?? "", s);
    const t = findSlot(slots, tz, s);
    if (t === null) {
      waiting++;
      continue;
    }
    const from = senderFor(d, s);
    if (sendingProvider() === "gmail") {
      const planned = conn
        .prepare(
          "UPDATE drafts SET status = 'scheduled', sent_at = ?, message_id = NULL, provider = 'gmail', provider_ref = NULL, sender_email = ?, sender_name = ?, error = NULL, updated_at = ? WHERE id = ? AND status = 'approved'",
        )
        .run(new Date(t).toISOString(), from.email, from.name, now(), d.id).changes;
      if (!planned) continue; // changed meanwhile (edited, skipped, taken back)
      takeSlot(slots, t);
      scheduled++;
      log(`  ${new Date(t).toISOString().slice(5, 16).replace("T", " ")} UTC → ${d.to_email} (${zoneWords(tz)}, from your Gmail)`);
      continue;
    }
    const batchId = crypto.randomUUID();
    const resume = d.kind === "first" ? resumeAttachment(d) : null;
    const at = new Date(t).toISOString();
    const claim = claimDraft(d, "approved", { provider: "brevo", sender: from, ref: batchId, at });
    if (!claim) continue; // another run has it
    try {
      const { messageId } = await sendBrevo({
        sender: { name: from.name, email: from.email },
        to: { email: d.to_email!, name: d.to_name && !/inbox|\(HN\)/i.test(d.to_name) ? d.to_name : undefined },
        replyTo: { email: from.email, name: from.name },
        bcc: s.bcc_me && from.email.toLowerCase() !== d.to_email!.toLowerCase() ? { email: from.email, name: from.name } : null,
        subject: cleanControl(d.subject),
        text: cleanControl(d.body),
        attachment: resume ? { name: resume.filename, content: resume.content } : null,
        scheduledAt: at,
        batchId,
        tags: ["founderline", d.kind],
        idempotencyKey: `fl-${d.id}-${batchId.slice(0, 8)}`,
      });
      takeSlot(slots, t);
      settleClaim(claim, "scheduled", { messageId });
      scheduled++;
      silent = 0;
      log(`  ${at.slice(5, 16).replace("T", " ")} UTC → ${d.to_email} (${zoneWords(tz)})`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const cause = (err as { cause?: unknown } | null)?.cause ?? err;
      if (err instanceof BrevoError ? NOT_NOW.has(err.status) : notReached(cause)) {
        // it's about Brevo or the account, not this email: it stays approved, and so do the rest
        settleClaim(claim, "approved", { error: `Waiting: ${msg.slice(0, 300)}`, sentAt: null, messageId: null, ref: null });
        stopped = msg;
        break;
      }
      if (err instanceof BrevoError ? err.status < 500 : neverLeft(cause)) {
        settleClaim(claim, "failed", { error: msg, sentAt: null, messageId: null, ref: null });
        log(`  Failed ${d.to_email}: ${msg}`);
        silent = 0;
        continue;
      }
      // Brevo may have it all the same: never handed over again until Brevo says (lib/send-state.ts)
      takeSlot(slots, t);
      markUnsure(claim, msg);
      log(`  Not sure about ${d.to_email}: Brevo didn't answer (${msg.slice(0, 120)})`);
      if (++silent >= SILENT_IN_A_ROW) {
        stopped = "Brevo isn't answering";
        break;
      }
    }
  }
  if (stopped) log(`  Stopped: ${stopped}. The rest stay approved and are tried again on the next run.`);
  if (waiting) noteDay({ no_slot: waiting });
  return `${scheduled} scheduled${stopped ? `, stopped (${stopped.slice(0, 160)}); the rest stay approved` : ""}${waiting ? `, ${waiting} wait for a free slot (they're scheduled on a later run)` : ""}${repeats ? `, ${repeats} not sent (you already emailed them)` : ""}`;
}

/** Takes a scheduled email back before it goes out. */
export async function cancelScheduled(draftId: number): Promise<void> {
  const d = db().prepare("SELECT * FROM drafts WHERE id = ?").get(draftId) as DraftRow | undefined;
  if (!d || d.status !== "scheduled") throw new Told("That email isn't scheduled");
  if (d.sent_at && Date.parse(d.sent_at) <= Date.now() + 60_000) throw new Told("It's already going out");
  if (d.provider === "gmail") {
    // waiting at Google: removed there first (or on the next sync, if Google can't be reached now)
    if (d.provider_ref === "gas") await gasCancel([d.id]);
    db().prepare("UPDATE drafts SET status = 'approved', sent_at = NULL, message_id = NULL, provider_ref = NULL, updated_at = ? WHERE id = ? AND status = 'scheduled'").run(now(), draftId);
    return;
  }
  const ref = d.provider_ref || d.message_id;
  if (!ref) throw new Told("No Brevo id saved for this email");
  await cancelBrevo(ref);
  db().prepare("UPDATE drafts SET status = 'approved', sent_at = NULL, message_id = NULL, provider_ref = NULL, updated_at = ? WHERE id = ? AND status = 'scheduled'").run(now(), draftId);
}

/**
 * The emergency stop (lib/stop.ts): every planned email comes back from where it waits and is
 * approved again, without a time. Nothing is lost, and one that went out before Google heard of it is
 * written down as sent by the next sync.
 */
export async function recallPlanned(log: RunLogger = () => {}): Promise<{ back: number; failed: number }> {
  const conn = db();
  const rows = conn
    .prepare("SELECT id, provider, provider_ref FROM drafts WHERE status = 'scheduled' AND sent_at > ? ORDER BY sent_at LIMIT 500")
    .all(new Date(Date.now() + 60_000).toISOString()) as Pick<DraftRow, "id" | "provider" | "provider_ref">[];
  const out = { back: 0, failed: 0 };
  // Google first, all at once: what it can't be told now, it's told with the next sync
  const atGoogle = rows.filter((r) => r.provider === "gmail" && r.provider_ref === "gas").map((r) => r.id);
  if (atGoogle.length && !(await gasCancel(atGoogle))) log("Google couldn't be reached to take the planned emails back; it's asked again with the next run");
  const mine = rows.filter((r) => r.provider === "gmail").map((r) => r.id);
  if (mine.length)
    out.back += conn
      .prepare("UPDATE drafts SET status = 'approved', sent_at = NULL, message_id = NULL, provider_ref = NULL, updated_at = ? WHERE status = 'scheduled' AND id IN (SELECT value FROM json_each(?))")
      .run(now(), JSON.stringify(mine)).changes;
  for (const r of rows.filter((x) => x.provider !== "gmail")) {
    try {
      await cancelScheduled(r.id);
      out.back++;
    } catch (err) {
      out.failed++;
      log(`  #${r.id} couldn't be taken back: ${err instanceof Error ? err.message : err}`);
    }
  }
  if (out.back) log(`${out.back} planned email${out.back === 1 ? "" : "s"} taken back; ${out.back === 1 ? "it waits" : "they wait"} as approved`);
  return out;
}

// ---------------------------------------------------------------- SMTP (your own mailbox)

async function sendSmtp(d: DraftRow, log: RunLogger): Promise<"sent" | "not sent" | "no answer" | "stop"> {
  const conn = db();
  const s = getSettings();
  const t = await transport();
  if (!t) throw new Told("SMTP not configured");
  const repeat = repeatProblem(d, sentIn(await gmailSentFor([d], log), d.to_email));
  if (repeat) {
    skipRepeat(d, repeat, log);
    return "not sent";
  }
  const problem = draftProblem(d);
  if (problem) {
    conn.prepare("UPDATE drafts SET status = 'draft', error = ?, updated_at = ? WHERE id = ? AND status = 'approved'").run(problem, now(), d.id);
    log(`  Back to review #${d.id} (${d.to_email ?? "no email"}): ${problem}`);
    return "not sent";
  }
  const parent = d.parent_id ? (conn.prepare("SELECT message_id FROM drafts WHERE id = ?").get(d.parent_id) as { message_id: string | null } | undefined) : undefined;
  const resume = d.kind === "first" ? resumeAttachment(d) : null;
  const from = senderFor(d, s);
  const claim = claimDraft(d, "approved", { provider: "smtp", sender: from, at: now() });
  if (!claim) return "not sent"; // another run has it
  try {
    const info = await t.sendMail({
      from: { name: from.name, address: from.email },
      to: d.to_name && !/inbox|\(HN\)/i.test(d.to_name) ? { name: d.to_name, address: d.to_email! } : d.to_email!,
      subject: cleanControl(d.subject),
      text: cleanControl(d.body),
      messageId: claim.messageId,
      ...(resume ? { attachments: [resume] } : {}),
      ...(parent?.message_id ? { inReplyTo: parent.message_id, references: [parent.message_id] } : {}),
    });
    settleClaim(claim, "sent", { sentAt: now(), messageId: info.messageId ?? claim.messageId });
    log(`  Sent to ${d.to_email} — “${d.subject}”`);
    return "sent";
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (notReached(err)) {
      settleClaim(claim, "approved", { error: `Waiting: the mail server couldn't be reached (${msg.slice(0, 200)})`, sentAt: null, messageId: null });
      log(`  Couldn't reach the mail server: ${msg}. The rest stay approved.`);
      return "stop";
    }
    if (neverLeft(err)) {
      settleClaim(claim, "failed", { error: msg, sentAt: null, messageId: null });
      log(`  Failed ${d.to_email}: ${msg}`);
      return "not sent";
    }
    markUnsure(claim, msg);
    log(`  Not sure about ${d.to_email}: ${msg}`);
    return "no answer";
  }
}

export function stopSending() {
  tenantBag<GlobalWithSend>().__founderlineStopSend = true;
}

async function smtpQueue(log: RunLogger): Promise<string> {
  holdStaleEmails(log);
  const conn = db();
  let sent = 0;
  let silent = 0;
  const started = Date.now();
  while (true) {
    if (isHosted() && (Date.now() - started) / 1000 > HOSTED_BUDGET_S) {
      log("Stopped near Vercel's time limit; the rest stay approved. Press Send again in a while.");
      break;
    }
    if (tenantBag<GlobalWithSend>().__founderlineStopSend) {
      log("Stopped by you");
      break;
    }
    const s = getSettings();
    if (dailyAllowance().left <= 0) {
      log("Today's limit is reached. Approved emails stay queued for tomorrow.");
      break;
    }
    const next = conn.prepare(`SELECT d.* FROM drafts d WHERE d.status = 'approved' AND ${comparedSql()} ORDER BY d.kind = 'followup' DESC, d.id LIMIT 1`).get() as DraftRow | undefined;
    if (!next) break;
    const r = await sendSmtp(next, log);
    const ok = r === "sent";
    if (ok) sent++;
    silent = r === "no answer" ? silent + 1 : 0;
    if (r === "stop" || silent >= SILENT_IN_A_ROW) {
      if (r !== "stop") log("  Stopped: the mail server isn't answering. The rest stay approved.");
      break;
    }
    const more = conn.prepare(`SELECT 1 FROM drafts d WHERE d.status = 'approved' AND ${comparedSql()} LIMIT 1`).get();
    if (ok && more) {
      // Vercel can't wait minutes between emails inside one run, so hosted runs pause 20–45 s.
      const [lo, hi] = isHosted() ? [20, 45] : [s.delay_min_s, s.delay_max_s];
      const wait = Math.round(lo + Math.random() * Math.max(0, hi - lo));
      log(`  Waiting ${wait}s before the next one…`);
      for (let i = 0; i < wait && !tenantBag<GlobalWithSend>().__founderlineStopSend; i++) await sleep(1000);
    }
  }
  return `${sent} sent`;
}

/** Brevo: schedules every approved email into working hours. SMTP: sends them one by one with pauses. */
export function startSendQueue(ids?: number[]): number {
  const blockers = sendBlockers();
  if (blockers.length) throw new Told(blockers.join(" "));
  tenantBag<GlobalWithSend>().__founderlineStopSend = false;
  const provider = sendingProvider();
  return startRun("send", async (log) => {
    await settleUnsure(log); // what the last run left without an answer first
    if (provider === "smtp") return smtpQueue(log);
    const planned = await scheduleApproved(log, ids);
    if (provider !== "gmail" || !gasReady()) return planned;
    const g = await syncGoogle(log, { wait: true }); // straight to Google, so they go out even if no computer is on later
    return `${planned}${g.note ? `; ${g.note}` : ""}`;
  });
}

// ---------------------------------------------------------------- Gmail: send what's due

/** The recipient's time zone when the company or the role names one (and you chose smart timing), else null. */
function zoneOf(d: Pick<DraftRow, "job_id" | "company_id">): string | null {
  const row = db()
    .prepare(
      `SELECT COALESCE(c.location, '') || ' ' || COALESCE(c.regions, '') || ' ' || COALESCE(j.location, '') || ' ' || COALESCE(j.remote, '') AS t
       FROM companies c LEFT JOIN jobs j ON j.id = ? WHERE c.id = ?`,
    )
    .get(d.job_id ?? -1, d.company_id) as { t: string } | undefined;
  return planZone(row?.t ?? "", getSettings());
}

async function gmailTransport() {
  const nodemailer = (await import("nodemailer")).default;
  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: gmailAddress(), pass: gmailPassword() ?? "" },
    connectionTimeout: 20_000,
    greetingTimeout: 15_000,
    socketTimeout: 60_000,
  });
}

/** Gmail answers that mean "stop for now" (sign-in, daily limit), not "this one address is wrong". */
const GMAIL_STOP = /\b(421|454|534|535)\b|daily user sending limit|sending limit exceeded|username and password not accepted|application-specific password|too many login|temporarily (rejected|blocked)/i;

/**
 * Sends the Gmail-planned emails that are due (the scheduled run, when Google's own sender isn't
 * connected; never from the website). Each must still fall in the recipient's working hours, since
 * the run may come late; one that doesn't goes back to Approved and is planned again.
 */
type MailTransport = { sendMail(o: object): Promise<{ messageId?: string }>; close(): void };

export async function sendDueGmail(
  log: RunLogger,
  { max = 12, transport, gapMs }: { max?: number; transport?: MailTransport; gapMs?: () => number } = {},
): Promise<{ sent: number; replanned: number; note: string }> {
  const none = { sent: 0, replanned: 0, note: "" };
  // with the Google sender connected, Google sends (lib/gas.ts); the Mac only uploads
  if (sendingProvider() !== "gmail" || isHosted() || gasReady() || sendBlockers().length) return none;
  holdStaleEmails(log);
  const conn = db();
  const s = getSettings();
  const due = conn
    .prepare("SELECT * FROM drafts WHERE status = 'scheduled' AND provider = 'gmail' AND sent_at <= ? ORDER BY sent_at LIMIT ?")
    .all(new Date(Date.now() + 5 * 60_000).toISOString(), max) as DraftRow[];
  if (!due.length) return none;
  log(`Sending ${due.length} due email${due.length === 1 ? "" : "s"} from your Gmail…`);
  const inGmail = await gmailSentFor(due, log);
  const t: MailTransport = transport ?? ((await gmailTransport()) as unknown as MailTransport);
  let sent = 0;
  let replanned = 0;
  let refused = 0;
  let unsure = 0;
  let silent = 0;
  let stopped = "";
  let away = false;
  let halted = false;
  try {
    for (const [i, d] of due.entries()) {
      const zone = zoneOf(d);
      if (zone && !inWindow(Date.now(), zone, s)) {
        replanned += conn.prepare("UPDATE drafts SET status = 'approved', sent_at = NULL, updated_at = ? WHERE id = ? AND status = 'scheduled'").run(now(), d.id).changes;
        continue;
      }
      const repeat = repeatProblem(d, sentIn(inGmail, d.to_email));
      if (repeat) {
        skipRepeat(d, repeat, log);
        continue;
      }
      const problem = draftProblem(d);
      if (problem) {
        conn.prepare("UPDATE drafts SET status = 'draft', error = ?, updated_at = ? WHERE id = ? AND status = 'scheduled'").run(problem, now(), d.id);
        log(`  Back to review #${d.id} (${d.to_email ?? "no email"}): ${problem}`);
        continue;
      }
      if (stoppedForAll()) {
        halted = true; // pressed while this run was at work: the rest keep their place
        break;
      }
      const from = senderFor(d, s);
      const parent = d.parent_id ? (conn.prepare("SELECT message_id FROM drafts WHERE id = ?").get(d.parent_id) as { message_id: string | null } | undefined) : undefined;
      const resume = d.kind === "first" && s.attach_resume ? resumeAttachment(d) : null;
      const claim = claimDraft(d, "scheduled", { provider: "gmail", sender: from });
      if (!claim) continue; // another run has it
      try {
        const info = await t.sendMail({
          from: { name: from.name, address: from.email },
          to: d.to_name && !/inbox|\(HN\)/i.test(d.to_name) ? { name: d.to_name, address: d.to_email! } : d.to_email!,
          subject: cleanControl(d.subject),
          text: cleanControl(d.body),
          messageId: claim.messageId,
          ...(resume ? { attachments: [{ filename: resume.filename, content: resume.content, contentType: resume.contentType }] } : {}),
          // a follow-up answers the first email, so it lands in the same thread
          ...(parent?.message_id ? { inReplyTo: parent.message_id, references: [parent.message_id] } : {}),
        });
        settleClaim(claim, "sent", { sentAt: now(), messageId: info.messageId ?? claim.messageId });
        sent++;
        silent = 0;
        log(`  Sent from your Gmail → ${d.to_email}: “${d.subject}”`);
      } catch (err) {
        const msg = (err instanceof Error ? err.message : String(err)).replace(/\s+/g, " ").slice(0, 220);
        if (GMAIL_STOP.test(msg)) {
          // nothing is lost: it stays planned and is tried again on the next run; after a limit, a day later
          settleClaim(claim, "scheduled", { error: `Gmail: ${msg}`, messageId: null });
          if (noticeKind(msg) === "limit") noteGmailLimit(now());
          stopped = msg;
          break;
        }
        if (notReached(err)) {
          settleClaim(claim, "scheduled", { messageId: null }); // it keeps its place for the next run
          away = true;
          break;
        }
        if (neverLeft(err)) {
          settleClaim(claim, "failed", { error: `Gmail refused it: ${msg}`, sentAt: null, messageId: null });
          refused++;
          silent = 0;
          log(`  Gmail refused ${d.to_email}: ${msg}`);
        } else {
          markUnsure(claim, msg);
          unsure++;
          log(`  Not sure about ${d.to_email}: the connection was lost (${msg})`);
          if (++silent >= SILENT_IN_A_ROW) {
            away = true;
            break;
          }
        }
      }
      if (i < due.length - 1) await sleep(gapMs ? gapMs() : 30_000 + Math.floor(Math.random() * 60_000)); // a person's pace, not a blast
    }
  } finally {
    t.close();
  }
  putSetting("gmail_send_error", stopped ? `Gmail stopped sending: ${stopped}` : "");
  if (stopped) log(`  Gmail stopped sending for now: ${stopped}`);
  if (away) log("  Couldn't get an answer from Gmail; the rest keep their place for the next run.");
  const note = [
    sent ? `${sent} sent from your Gmail` : "",
    replanned ? `${replanned} planned again (outside their working hours now)` : "",
    refused ? `${refused} refused by Gmail` : "",
    unsure ? `${unsure} not sure (in To review)` : "",
    stopped ? "Gmail paused sending (see Settings)" : "",
    away ? "Gmail couldn't be reached (tried again on the next run)" : "",
    halted ? "stopped by ColdDoor's owner" : "",
  ]
    .filter(Boolean)
    .join(", ");
  return { sent, replanned, note };
}
