import { pickFor, stillCurrent, wantsNoFiles } from "../tailored";
import { normalizeEmail } from "../email-check";
import { rememberBounce } from "../delivery";
import { findSentCopies, GmailError, sentCounts, type SentCopy } from "../gmail-imap";
import { LIMIT_PAUSE_MS, noticeKind } from "../gmail-limit";
import { mailboxKey } from "../mailbox-key";
import { forgetMailboxSend, noteMailboxSend, type LedgerState } from "../mailbox-ledger";
import { findSlot, GMAIL_MAX, inWindow, knownTimeZone, slotsFrom } from "../mailer";
import { sleep, type RunLogger } from "../runner";
import { messageIdFor, neverLeft, notReached } from "../send-state";
import { getSettings, isWorkAddress, setting } from "../settings";
import { currentTenant } from "../tenant";
import { cleanControl } from "../text";
import type { Client } from "./crm";
import { bouncedFor, boxOf, fullNote, identity, mailboxChoice, noteLimit, pausedNote, readyBox, sendTimes, wroteFrom, type Box } from "./mailbox";
import { ProposalError } from "./proposal-error";
import { getProposal, holdProposal, proposalEvent, recordCameBack, recordSent, type Proposal } from "./proposals";
import { freelanceDb, putWorkSetting } from "./schema";
import { claimSend, getSend, insertSend, liveSend, lookedFor, moveSend, noteThread, sendFromRow, settleSend, type Send, type SendRow } from "./sends";
import { yearsBar } from "../relevance/years";
import { yearsInAll } from "../skill-facts";
import { getWorkSearch } from "./search";
import { byPresentRules, getOpportunity, getWorkPrefs, RULES_NOW, type Opportunity } from "./store";
import { leftNote } from "../text-checks";
import { touchWork } from "./work-next";
import { noteWorkDay } from "./work-days";
import { approvedFile, workFile } from "./work-file";

/**
 * Sending in a contractor or freelance workspace (23 Dec 2026).
 *
 * - **An approval is a copy.** Address, sender, reply address, text and file are written down as
 *   they were approved (proposal_sends). That's what goes, or nothing does: another mailbox chosen
 *   since, a changed file or a listing that was taken down sends it back to you.
 * - **Checked again right before it goes**: blocked addresses, Gmail's limit and pause (over
 *   everything that uses this mailbox), an address that bounced, and one email per person, by this
 *   workspace, the others that use the mailbox, its job search and the mailbox's own Sent mail.
 * - **Taken first, sent once.** One process takes it; its Message-ID is written down before anything
 *   leaves. A refusal means nothing went. No answer means "not sure": it's never sent again by
 *   itself, and Sent mail settles it.
 * - **Accepted isn't confirmed.** "Sent" is Gmail's word; "confirmed" is its copy in Sent mail.
 *
 * Nothing here writes a second email to anyone: there are no follow-ups in client work.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** A process that hasn't finished with an email after this long has died. */
const DEAD_AFTER_MS = 15 * MINUTE;
/** "It isn't in Sent mail" counts only this long after the hand-over. */
const LOOK_AGAIN_MS = 10 * MINUTE;
/** Approved this long ago and still here: the world has moved on, so it's yours to look at again. */
const STALE_MS = 4 * DAY;

export const refOf = (sendId: number): string => `w${currentTenant()?.workspace?.id ?? 0}:${sendId}`;
const now = () => new Date().toISOString();
const oneLine = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/\s+/g, " ").trim().slice(0, 200);

const ledger = (s: Pick<Send, "id" | "from" | "to">, at: string, state: LedgerState, messageId: string | null = null) => {
  if (s.from && s.to) noteMailboxSend(refOf(s.id), { from: s.from, to: s.to, at, state, messageId });
};

// ---------------------------------------------------------------- when

export interface Hours {
  start: number;
  end: number;
  weekdays: boolean;
}
export const OFFICE_HOURS: Hours = { start: 9, end: 17, weekdays: true };

const place = (zone: string): string => (zone.split("/").pop() ?? zone).replace(/_/g, " ");

/** Whose working hours an email waits for, and why those: only from what the listing or you said, never guessed. */
export function hoursFor(o: Pick<Opportunity, "location"> | null): { zone: string | null; why: string } {
  const said = o?.location.trim() ?? "";
  const theirs = said ? knownTimeZone(said) : null;
  if (theirs) return { zone: theirs, why: `Working hours in ${place(theirs)}: the listing says “${said.slice(0, 60)}”.` };
  const mine = getWorkSearch().zone;
  if (mine) return { zone: mine, why: `Your own working hours (${place(mine)}): the listing doesn't say where they are.` };
  return { zone: null, why: "As soon as the mailbox's limits allow: neither the listing nor What you look for names a time zone." };
}

const asSettings = (h: Hours) => ({ ...getSettings(), send_via: "gmail" as const, warmup: false, daily_cap: GMAIL_MAX, send_window_start: h.start, send_window_end: h.end, weekdays_only: h.weekdays });

/** The next good moment for one more email from this mailbox. Null: none within three days. */
export function planTime(b: Box, o: Pick<Opportunity, "location"> | null, { hours = OFFICE_HOURS, at = Date.now(), fits = () => true }: { hours?: Hours; at?: number; fits?: (t: number) => boolean } = {}): { at: string; why: string } | null {
  const { zone, why } = hoursFor(o);
  const slots = slotsFrom(sendTimes(b, at - DAY), b.pausedUntil);
  let from = at;
  for (let i = 0; i < 5; i++) {
    const t = findSlot(slots, zone, asSettings(hours), from);
    if (t === null) return null;
    if (fits(t)) return { at: new Date(t).toISOString(), why: b.pausedUntil && t >= b.pausedUntil ? `${why} Gmail's limit was reached, so not before that ends.` : why };
    from = t - (t % DAY) + DAY; // that day is full: the next one
  }
  return null;
}

// ---------------------------------------------------------------- may it go?

/** back: it's yours to look at. wait: nothing's wrong with it, but not now. */
interface Obstacle {
  kind: "back" | "wait";
  why: string;
  until?: number;
}
const back = (why: string): Obstacle => ({ kind: "back", why });

export const onePerPerson = (to: string, from: string): string => `${from} has written to ${to} before, and nobody gets a second email from here. Answer in that thread yourself, in Gmail.`;

interface Letter {
  to: string;
  replyTo: string | null;
  subject: string;
  body: string;
}

/** Everything that can stop an email, without asking Gmail. */
function obstacle(m: Letter, b: Box, ref: string, hand: boolean): Obstacle | null {
  if (isWorkAddress(b.address)) return back(`${b.address} is a blocked (work) address. Choose one of your own in Settings.`);
  if (m.replyTo && isWorkAddress(m.replyTo)) return back(`Answers would go to ${m.replyTo}, a blocked (work) address. Change it in Settings.`);
  if (isWorkAddress(m.to)) return back(`${m.to} is at a blocked (work) domain: nothing is sent there.`);
  const all = `${m.subject}\n${m.body}`;
  const note = hand ? (/\[ADD:[^\]\n]{0,300}\]?/i.exec(all)?.[0] ?? null) : leftNote(all);
  if (note) return back(`Fill in or delete this note first: ${note.slice(0, 160)}`);
  const paused = pausedNote(b);
  if (paused) return { kind: "wait", why: paused, until: b.pausedUntil! + 5 * MINUTE };
  const full = fullNote(b);
  if (full) return { kind: "wait", why: full, until: Date.now() + HOUR };
  if (bouncedFor(b, m.to)) return back(`${m.to} bounced before: check the address.`);
  if (wroteFrom(b, m.to, ref)) return back(onePerPerson(m.to, b.address));
  return null;
}

/** Did this mailbox ever write to them, by its own Sent mail? Null: it couldn't be asked. */
async function everWrote(b: Box, to: string, log: RunLogger): Promise<boolean | null> {
  try {
    const n = (await sentCounts([to], { address: b.address, password: b.password! })).get(to.trim().toLowerCase());
    return n === undefined ? null : n > 0;
  } catch (err) {
    log(`Couldn't look in Sent mail first: ${err instanceof GmailError ? err.message : oneLine(err)}`);
    return null;
  }
}

/** The same, with Gmail asked too. By hand an unreachable Gmail doesn't stop you; by itself it waits. */
async function obstacleNow(m: Letter, b: Box, ref: string, hand: boolean, log: RunLogger): Promise<Obstacle | null> {
  const o = obstacle(m, b, ref, hand);
  if (o) return o;
  const wrote = await everWrote(b, m.to, log);
  if (wrote) return back(onePerPerson(m.to, b.address));
  if (wrote === null && !hand) return { kind: "wait", why: "Gmail couldn't be asked whether you've written to them before.", until: Date.now() + 30 * MINUTE };
  return null;
}

/** What would stop this proposal from going by itself just now, in words, or null. Approves nothing. */
export async function inTheWay(pr: Proposal, b: Box, log: RunLogger = () => {}): Promise<{ kind: "back" | "wait"; why: string } | null> {
  const to = normalizeEmail(pr.toEmail);
  if (!to) return back("There's no address to send it to.");
  if (freelanceDb().prepare("SELECT 1 AS ok FROM proposal_sends WHERE to_key = ? LIMIT 1").get(mailboxKey(to))) return back(onePerPerson(to, "This workspace"));
  return obstacleNow({ to, replyTo: identity().replyTo || null, subject: pr.subject, body: pr.body }, b, "", false, log);
}

// ---------------------------------------------------------------- approving

/** The file that goes along with this one, if one does: this workspace's own, unless you left it off. */
export function fileFor(pr: Pick<Proposal, "attach" | "channel" | "opportunityId">): { ref: string; name: string; hash: string } | null {
  if (pr.channel !== "email" || pr.attach === false) return null;
  const own = workFile();
  if (!own || pr.opportunityId === null) return own;
  if (wantsNoFiles(getOpportunity(pr.opportunityId)?.description ?? "")) return null;
  // the version made for this very listing, under the same clean name
  const pick = pickFor("work", pr.opportunityId);
  return pick.use === "tailored" ? { ref: pick.file.ref, name: own.name, hash: pick.file.hash } : own;
}

export interface ApproveOptions {
  /** now: it goes right away. later: at the next good moment */
  when: "now" | "later";
  /** by the rules its owner switched on (lib/freelance/automation.ts), from the mailbox they allowed */
  auto?: { box: Box & { password: string }; hours: Hours; fits: (t: number) => boolean };
  log?: RunLogger;
}

/**
 * Approves a proposal for sending by email: everything about it is written down as it is now. Throws
 * a ProposalError that says what's in the way.
 */
export async function approve(id: number, { when, auto, log = () => {} }: ApproveOptions): Promise<Send> {
  const pr = getProposal(id);
  if (!pr) throw new ProposalError("That proposal isn't here any more.");
  const live = liveSend(id);
  if (live) throw new ProposalError(live.state === "scheduled" ? "It's approved and planned already." : live.state === "unknown" || live.state === "sending" ? "It isn't sure yet whether it went out. Settle that first." : "It was sent already.");
  if (pr.status !== "draft") throw new ProposalError(pr.status === "sent" ? "It was sent already." : "It was put away.");
  const to = pr.channel === "email" ? normalizeEmail(pr.toEmail) : null;
  if (!to) throw new ProposalError(pr.channel === "email" && pr.toEmail ? "That address doesn't look right." : "This one goes on the project's own page, not by email.");
  const b = auto?.box ?? readyBox();
  const who = identity();
  const letter: Letter = { to, replyTo: who.replyTo || null, subject: cleanControl(pr.subject), body: cleanControl(pr.body) };
  const o = pr.opportunityId ? getOpportunity(pr.opportunityId) : null;
  const inTheWay = await obstacleNow(letter, b, "", !auto, log);
  // a pause or a full day only matters to an email that would go now: a planned one is given a later time
  if (inTheWay && (inTheWay.kind === "back" || when === "now" || !inTheWay.until)) throw new ProposalError(inTheWay.why);
  const plan = when === "now" ? { at: now(), why: "You sent it right away." } : planTime(b, o, auto ? { hours: auto.hours, fits: auto.fits } : {});
  if (!plan) throw new ProposalError(`There's no free moment for it in the next three days: ${b.address} is full, or its limit was reached. Try again later.`);
  const f = fileFor(pr);
  if (f) approvedFile(f); // it has to be there, and be the one that's shown
  const s = insertSend({
    proposalId: id, opportunityId: pr.opportunityId, clientId: pr.clientId, channel: "email", state: "scheduled", auto: Boolean(auto),
    mailbox: b.kind, mailboxUser: b.userId, from: b.address, fromName: who.name || null, replyTo: letter.replyTo, to, subject: letter.subject, body: letter.body,
    file: f && { ref: f.ref, name: f.name, hash: f.hash }, dueAt: plan.at, dueWhy: plan.why,
  });
  if (!s) throw new ProposalError(liveSend(id) ? "It's approved already." : onePerPerson(to, "This workspace"));
  try {
    ledger(s, plan.at, "planned");
    // written down first, looked up second: two workspaces at the same moment can't both miss the other
    if (wroteFrom(b, to, refOf(s.id))) throw new ProposalError(onePerPerson(to, b.address));
  } catch (err) {
    undo(s, oneLine(err));
    throw err;
  }
  holdProposal(id, null);
  if (when === "later") {
    noteWorkDay({ planned: 1 });
    proposalEvent(pr.clientId, `Proposal ${auto ? "approved by your automation" : "approved"}, planned for ${plan.at.slice(0, 16).replace("T", " ")} UTC: ${pr.subject}`);
    touchWork();
  }
  return s;
}

function undo(s: Send, why: string): void {
  moveSend(s.id, ["scheduled"], "cancelled", { error: why });
  try {
    forgetMailboxSend(refOf(s.id));
  } catch {
    // the accounts database is away: at worst the mailbox counts one email that never went
  }
}

/** You take a planned one back: it's a draft again. False: too late, it's on its way. */
export function takeBack(proposalId: number, why: string | null = null): boolean {
  const s = liveSend(proposalId);
  if (!s || !moveSend(s.id, ["scheduled"], "cancelled", { error: why })) return false;
  forgetMailboxSend(refOf(s.id));
  if (why) holdProposal(proposalId, why);
  proposalEvent(s.clientId, `Taken back before it was sent: ${s.subject}`);
  touchWork();
  return true;
}

// ---------------------------------------------------------------- sending

export interface Went {
  did: "sent" | "unsure" | "waits" | "back";
  line: string;
  send: Send;
  /** Gmail can't be reached, or has stopped this mailbox: the others that go from it would fare the same */
  stop?: boolean;
}

/** Answers about the account rather than this one email: its sign-in, or too much at once. */
const ACCOUNT = /\b(421|454|534|535)\b|username and password not accepted|application-specific password|too many login|temporarily (?:rejected|blocked)|EAUTH/i;

async function transportFor(b: Box) {
  const nodemailer = (await import("nodemailer")).default;
  const port = Number(process.env.GMAIL_SMTP_PORT || 465);
  return nodemailer.createTransport({
    // GMAIL_SMTP_HOST/PORT only for local tests against a stand-in mail server
    host: process.env.GMAIL_SMTP_HOST || "smtp.gmail.com",
    port,
    secure: port === 465,
    auth: { user: b.address, pass: b.password! },
    connectionTimeout: 20_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
}

function isDraftAgain(s: Send, why: string): void {
  forgetMailboxSend(refOf(s.id));
  holdProposal(s.proposalId, why);
  noteWorkDay({ failed: 1 });
}

/** Not sent, and it won't be by itself: a draft again, with the reason on it. */
function giveBack(s: Send, why: string, from: ("scheduled" | "sending" | "unknown")[] = ["scheduled"]): Went {
  if (moveSend(s.id, from, "failed", { error: why })) isDraftAgain(s, why);
  return { did: "back", line: why, send: getSend(s.id) ?? s };
}

/** Why the years a listing asks for keep it from going by itself, or null (lib/relevance/years.ts). Your years: this workspace's preferences, else its own profile. */
export function yearsAgainst(o: Pick<Opportunity, "facts" | "status">): string | null {
  const why = yearsBar(o.facts?.reading ?? { years: null }, getWorkSearch().years ?? yearsInAll(), o.status === "saved" || getWorkPrefs().unsaidYears);
  return why && `${why.charAt(0).toUpperCase()}${why.slice(1)}.`;
}

/** Why its listing isn't one to write to. */
export function notForYou(opportunityId: number): string {
  const o = getOpportunity(opportunityId);
  return `The listing isn't for you by your preferences${o?.canWhy.length ? `: ${o.canWhy[0]}` : "."} If you want to write anyway, approve it again.`;
}

/** Nothing wrong with it: another time. */
function later(s: Send, until: number, why: string, stop = false): Went {
  const at = new Date(until).toISOString();
  if (moveSend(s.id, ["scheduled"], "scheduled", { error: why, dueAt: at })) ledger(s, at, "planned");
  return { did: "waits", line: why, send: getSend(s.id) ?? s, stop };
}

/** The mailbox it was approved for, if it's still the chosen one and still that address. */
function boundBox(s: Send): Box | string {
  if (!s.mailbox || !s.from) return "It has no sender written down. Approve it again.";
  if (mailboxChoice() !== s.mailbox) return `It was approved to go from ${s.from}, and another address was chosen since. Approve it again.`;
  const b = boxOf(s.mailbox, s.mailboxUser ?? currentTenant()?.userId ?? 0);
  if (!b?.password) return `${s.from} isn't connected any more. Connect it and approve this again.`;
  if (b.address !== s.from) return `It was approved to go from ${s.from}, and ${b.address} is connected now. Approve it again.`;
  return b;
}

/**
 * Sends one approved email. `hand`: you pressed the button just now. `checked`: everything was looked
 * at a moment ago. `halted`: asked again right before it's taken.
 */
async function dispatch(id: number, hand: boolean, log: RunLogger, { checked = false, halted = () => false }: { checked?: boolean; halted?: () => boolean } = {}): Promise<Went> {
  const s = getSend(id);
  if (!s || s.state !== "scheduled" || !s.to || !s.from) throw new ProposalError("It isn't waiting to be sent any more.");
  const bound = boundBox(s);
  if (typeof bound === "string") return giveBack(s, bound);
  const b = bound;
  if (!hand) {
    const o = s.opportunityId ? getOpportunity(s.opportunityId) : null;
    if (o?.closedAt) return giveBack(s, "The listing was taken down before this went out. Send it by hand if you still want to.");
    if (Date.now() - Date.parse(s.approvedAt ?? s.createdAt) > STALE_MS) return giveBack(s, `It couldn't go out for ${Math.round(STALE_MS / DAY)} days${s.error ? ` (${s.error})` : ""}. Look at it again.`);
  }
  if (!checked) {
    const inTheWay = await obstacleNow({ to: s.to, replyTo: s.replyTo, subject: s.subject, body: s.body }, b, refOf(s.id), hand, log);
    if (inTheWay?.kind === "back") return giveBack(s, inTheWay.why);
    // by hand it keeps the time it had; by itself it gets a later one
    if (inTheWay) return hand ? { did: "waits", line: inTheWay.why, send: s } : later(s, inTheWay.until!, inTheWay.why, true);
  }
  if (s.auto && s.opportunityId) {
    // approved by itself a while ago: it still has to be for you, by what's known now
    const o = getOpportunity(s.opportunityId);
    const no = !o ? null : o.can !== "yes" ? notForYou(o.id) : yearsAgainst(o);
    if (no) return giveBack(s, no);
  }
  let file: ReturnType<typeof approvedFile> | null = null;
  if (s.file)
    try {
      if (!stillCurrent(s.file.ref, "work", s.opportunityId)) throw new ProposalError("The listing or this workspace's PDF changed since its tailored version was made. Look at it and approve it again.");
      file = approvedFile(s.file);
    } catch (err) {
      return giveBack(s, oneLine(err));
    }
  if (halted()) return { did: "waits", line: "Everything automatic was stopped, so it keeps waiting.", send: s, stop: true };
  const messageId = messageIdFor(b.address);
  const claim = claimSend(s.id, messageId);
  if (!claim) return { did: "waits", line: "It's being sent right now.", send: getSend(s.id) ?? s };
  const t = await transportFor(b);
  try {
    ledger(s, now(), "sending", messageId);
    const info = await t.sendMail({
      from: { name: s.fromName || b.address, address: b.address },
      to: s.to,
      ...(s.replyTo && s.replyTo !== b.address ? { replyTo: s.replyTo } : {}),
      subject: s.subject,
      text: s.body,
      messageId,
      ...(file ? { attachments: [file] } : {}),
    });
    const at = now();
    settleSend(claim, "accepted", { sentAt: at, said: cleanControl(String(info.response ?? "")).slice(0, 160) || null });
    arrived(s, at, messageId);
    return { did: "sent", line: `Sent from ${b.address}.`, send: getSend(s.id)! };
  } catch (err) {
    const why = oneLine(err);
    // planned: it keeps waiting, with a new time. By hand: you're looking, so it's a draft again at once
    const nothingWent = (line: string, until: number | null, stop: boolean): Went => {
      if (!hand && until !== null) {
        const at = new Date(until).toISOString();
        if (settleSend(claim, "scheduled", { error: line, dueAt: at })) ledger(s, at, "planned");
        return { did: "waits", line, send: getSend(s.id)!, stop };
      }
      if (settleSend(claim, "failed", { error: line })) isDraftAgain(s, line);
      return { did: "back", line, send: getSend(s.id)!, stop };
    };
    if (noticeKind(why) === "limit") {
      noteLimit(b, now());
      return nothingWent(`Gmail says ${b.address} has reached its sending limit. Nothing was sent; try again tomorrow.`, Date.now() + LIMIT_PAUSE_MS + 5 * MINUTE, true);
    }
    if (ACCOUNT.test(why)) return nothingWent(`Gmail didn't accept ${b.address} just now, so nothing was sent: ${why}`, Date.now() + HOUR, true);
    if (notReached(err)) return nothingWent("Gmail couldn't be reached, so nothing was sent. Try again in a minute.", Date.now() + 15 * MINUTE, true);
    if (neverLeft(err)) return nothingWent(`Gmail didn't take it: ${why}`, null, false);
    settleSend(claim, "unknown", { error: `The connection was lost before Gmail answered (${why.slice(0, 120)}).` });
    noteWorkDay({ unsure: 1 });
    return { did: "unsure", line: "Not sure it went out: the connection was lost before Gmail answered. It isn't sent again until that's settled; ColdDoor looks in Sent mail for it.", send: getSend(s.id)!, stop: true };
  } finally {
    t.close();
  }
}

/** It went: the proposal, its listing, the client's card, the mailbox's record and the day's count. */
function arrived(s: Send, at: string, messageId: string | null): Client | null {
  const card = recordSent(s.proposalId, { at, via: s.mailbox && s.from ? `${s.mailbox}:${s.from}` : null, messageId, line: `Proposal sent${s.auto ? " by your automation" : ""} from ${s.from} to ${s.to}: ${s.subject}`, why: "the proposal was sent" });
  try {
    ledger(s, at, "sent");
    noteWorkDay({ sent: 1 });
  } catch {
    // it went all the same; the mailbox's record still has it as being sent, which counts too
  }
  return card;
}

/** "Send now": your press is what sends it. One that's planned goes now instead of at its time. */
export async function sendNow(id: number, log: RunLogger = () => {}): Promise<Went> {
  const planned = liveSend(id);
  const w = planned?.state === "scheduled" ? await dispatch(planned.id, true, log) : await dispatch((await approve(id, { when: "now", log })).id, true, log, { checked: true });
  touchWork();
  return w;
}

/** The same, for whoever only wants to know it went: the address it went from. Anything else is thrown, in words. */
export async function sendProposal(id: number): Promise<string> {
  const w = await sendNow(id);
  if (w.did !== "sent") throw new ProposalError(w.line);
  return w.send.from!;
}

export interface DueResult {
  sent: number;
  back: number;
  waits: number;
  unsure: number;
}

/**
 * Sends what's due, a few at a time, a person's pace apart. One that comes due outside the hours it
 * was planned for (a run may be late) is given another time instead. `may`: is this one still
 * allowed to go by itself? `halted`: has everything been stopped meanwhile? Then the rest keep their place.
 */
export async function sendDue({ log = () => {}, max = 3, until = Infinity, hours = () => OFFICE_HOURS, may = () => null, halted = () => false, gapMs = () => 8000 + Math.random() * 12_000 }: { log?: RunLogger; max?: number; until?: number; hours?: (s: Send) => Hours; may?: (s: Send) => string | null; halted?: () => boolean; gapMs?: () => number } = {}): Promise<DueResult> {
  const r: DueResult = { sent: 0, back: 0, waits: 0, unsure: 0 };
  // planned before listings were checked for being yours and open to you: one that isn't comes back, once, and says why
  byPresentRules();
  if (setting("fit_checked") !== RULES_NOW) {
    const planned = (freelanceDb().prepare("SELECT s.* FROM proposal_sends s JOIN opportunities o ON o.id = s.opportunity_id WHERE s.state = 'scheduled' AND o.can = 'no'").all() as SendRow[]).map(sendFromRow);
    for (const s of planned) if (giveBack(s, notForYou(s.opportunityId!)).did === "back") r.back++;
    putWorkSetting("fit_checked", RULES_NOW);
  }
  const due = (freelanceDb().prepare("SELECT * FROM proposal_sends WHERE state = 'scheduled' AND due_at <= ? ORDER BY due_at, id LIMIT 30").all(new Date(Date.now() + MINUTE).toISOString()) as SendRow[]).map(sendFromRow);
  const stopped = new Set<string>();
  let first = true;
  for (const s of due) {
    if (r.sent + r.unsure >= max || Date.now() > until || halted()) break;
    const box = mailboxKey(s.from);
    if (stopped.has(box)) continue;
    const no = may(s);
    if (no) {
      giveBack(s, no);
      r.back++;
      continue;
    }
    const o = s.opportunityId ? getOpportunity(s.opportunityId) : null;
    const h = hours(s);
    const { zone } = hoursFor(o);
    if (zone && !inWindow(Date.now(), zone, { send_window_start: h.start, send_window_end: h.end, weekdays_only: h.weekdays })) {
      const b = boundBox(s);
      const plan = typeof b === "string" ? null : planTime(b, o, { hours: h });
      if (typeof b === "string" || !plan) r.back += giveBack(s, typeof b === "string" ? b : "There was no free moment for it in the next three days.").did === "back" ? 1 : 0;
      else {
        later(s, Date.parse(plan.at), "The run came after their working hours, so it was given another time.");
        r.waits++;
      }
      continue;
    }
    if (!first) await sleep(gapMs());
    first = false;
    const w = await dispatch(s.id, false, log, { halted });
    if (w.did === "sent") r.sent++;
    else if (w.did === "unsure") r.unsure++;
    else if (w.did === "back") r.back++;
    else r.waits++;
    if (w.stop) stopped.add(box);
  }
  return r;
}

// ---------------------------------------------------------------- what became of it

export interface Looked {
  /** unsure ones that did go out */
  went: number;
  /** unsure ones that didn't: drafts again */
  didnt: number;
  unsure: number;
  /** accepted ones whose copy was found */
  confirmed: number;
}

/** Something that Sent mail would settle, or confirm. */
const TO_LOOK = `(state = 'unknown' OR (state = 'sending' AND claimed_at < ?) OR (state = 'accepted' AND channel = 'email' AND mailbox IS NOT NULL AND sent_at > ? AND COALESCE(looked_at, '') < ?))`;
const lookArgs = (every: number) => [new Date(Date.now() - DEAD_AFTER_MS).toISOString(), new Date(Date.now() - 3 * DAY).toISOString(), new Date(Date.now() - every).toISOString()];

/**
 * Looks in the mailbox's Sent mail for emails whose outcome isn't known and for the copy of ones
 * Gmail accepted. Sends nothing: what didn't go out is a draft again. `now`: you asked, so accepted
 * ones looked for a moment ago are looked for again.
 */
export async function lookInSent(log: RunLogger = () => {}, { force = false }: { force?: boolean } = {}): Promise<Looked> {
  const r: Looked = { went: 0, didnt: 0, unsure: 0, confirmed: 0 };
  const rows = (freelanceDb().prepare(`SELECT * FROM proposal_sends WHERE ${TO_LOOK} ORDER BY id LIMIT 60`).all(...lookArgs(force ? 0 : 50 * MINUTE)) as SendRow[]).map(sendFromRow);
  const boxes = new Map<string, Send[]>();
  for (const s of rows) {
    const key = `${s.mailbox}:${s.mailboxUser}:${s.from}`;
    boxes.set(key, [...(boxes.get(key) ?? []), s]);
  }
  for (const list of boxes.values()) {
    const [{ mailbox, mailboxUser, from }] = list;
    const b = mailbox ? boxOf(mailbox, mailboxUser ?? currentTenant()?.userId ?? 0) : null;
    let found: Map<string, SentCopy> | null = null;
    if (b?.password && b.address === from) {
      try {
        found = await findSentCopies(list.filter((s) => s.to).map((s) => ({ key: String(s.id), messageId: s.messageId, to: s.to!, since: s.claimedAt ?? s.sentAt ?? s.createdAt })), { address: b.address, password: b.password });
        lookedFor(list.map((s) => s.id));
      } catch (err) {
        log(`Couldn't look in Sent mail: ${err instanceof GmailError ? err.message : oneLine(err)}`);
      }
    }
    for (const s of list) {
      const copy = found?.get(String(s.id));
      const at = copy?.at;
      if (copy?.thread) noteThread(s.id, copy.thread);
      if (s.state === "accepted") {
        if (at && moveSend(s.id, ["accepted"], "confirmed", { confirmedAt: at })) r.confirmed++;
      } else if (at) {
        if (!moveSend(s.id, ["unknown", "sending"], "confirmed", { sentAt: at, confirmedAt: at })) continue;
        arrived(s, at, s.messageId);
        r.went++;
      } else if (found && Date.now() - Date.parse(s.claimedAt ?? s.updatedAt) > LOOK_AGAIN_MS) {
        giveBack(s, "It didn't go out: Sent mail has no such email (Gmail keeps a copy of everything it sends). Send it again when you're ready.", ["unknown", "sending"]);
        r.didnt++;
      } else {
        moveSend(s.id, ["unknown", "sending"], "unknown", { error: s.error ?? "Whatever was sending it stopped before Gmail's answer was written down." });
        r.unsure++;
      }
    }
  }
  return r;
}

/**
 * Gmail's notice about one that had gone. "bounce": the address refused it, so it's never written to
 * again. "limit": the mailbox had sent too much, the address is fine. Either way it didn't arrive:
 * the proposal is a draft again, and it's yours to decide what next.
 */
export function cameBack(s: Send, kind: "bounce" | "limit", at: string): boolean {
  const from: Send["state"][] = ["accepted", "confirmed", "unknown", "sending", "manual"];
  const mailbox = s.from ?? "your Gmail";
  if (kind === "limit") {
    const why = `It didn't go out: Gmail's sending limit was reached on ${mailbox} (the address is fine). Send it again after the pause.`;
    if (!moveSend(s.id, from, "failed", { error: why })) return false;
    forgetMailboxSend(refOf(s.id));
    recordCameBack(s.proposalId, why, `Not delivered: Gmail's sending limit was reached on ${mailbox}`);
  } else {
    const why = `It came back: ${s.to} doesn't exist or takes no email. It isn't written to again; find another address, or apply another way.`;
    if (!moveSend(s.id, from, "bounced", { error: why })) return false;
    ledger(s, at, "bounced");
    if (s.to) rememberBounce(s.to, at, "Gmail bounce notice", "gmail");
    recordCameBack(s.proposalId, why, `Came back: ${s.to} doesn't take email`);
  }
  noteWorkDay({ failed: 1 });
  return true;
}

/** Someone answered it, so it did go out, whatever became of the mail server's own answer. */
export function answeredSo(s: Send): void {
  const at = s.claimedAt ?? s.createdAt;
  if (moveSend(s.id, ["unknown", "sending"], "confirmed", { sentAt: at, confirmedAt: now() })) arrived(s, at, s.messageId);
}

/** You looked yourself: it's in your Sent mail, or it isn't. */
export function settleByHand(sendId: number, went: boolean): boolean {
  const s = getSend(sendId);
  if (!s || (s.state !== "unknown" && s.state !== "sending")) return false;
  // one in someone's hands this minute isn't yours to settle yet
  if (s.state === "sending" && Date.now() - Date.parse(s.claimedAt ?? s.updatedAt) < DEAD_AFTER_MS) return false;
  if (!went) return giveBack(s, "You said it didn't go out.", ["unknown", "sending"]).send.state === "failed";
  const at = s.claimedAt ?? now();
  if (!moveSend(s.id, ["unknown", "sending"], "confirmed", { sentAt: at, confirmedAt: now() })) return false;
  arrived(s, at, s.messageId);
  return true;
}

/** How many are waiting to be settled, for the page. */
export const unsettled = (): number => (freelanceDb().prepare("SELECT COUNT(*) AS n FROM proposal_sends WHERE state = 'unknown'").get() as { n: number }).n;
