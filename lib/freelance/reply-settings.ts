import { parseJson } from "../db";
import { mailboxKey } from "../mailbox-key";
import { isWorkAddress, setting } from "../settings";
import { currentTenant } from "../tenant";
import { boxOf, type Box, type MailboxKind } from "./mailbox";
import { ProposalError } from "./proposal-error";
import type { Cursor } from "./reply-reader";
import type { Letter } from "./reply-rules";
import { freelanceDb, putWorkSetting } from "./schema";

/**
 * Which mailboxes this workspace may look for answers in, and how far it got in each.
 *
 * Off until someone allows it, for one address at a time: being able to send from a mailbox doesn't
 * let this workspace read it, and signing in with Google never did. Your own Gmail can only be
 * allowed by you. Another address chosen or connected later isn't covered, and no mailbox ever
 * stands in for another: when one can't be read, that's said, and answers can be added by hand.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Answers are looked for this long after a letter went out. */
export const WATCH_DAYS = 90;

export interface ReplyConsent {
  kind: MailboxKind;
  address: string;
  /** who allowed it: whose own Gmail it is, when it's a personal one */
  user: number;
  at: string;
}

const FROM = "replies_from";
export const replyConsents = (): ReplyConsent[] =>
  parseJson<ReplyConsent[]>(setting(FROM), []).filter((c) => (c?.kind === "personal" || c?.kind === "business") && typeof c.address === "string" && c.address.includes("@") && Number.isInteger(c.user));

/** The mailbox behind a permission, or why it can't be read. */
export function readableBox(c: ReplyConsent): (Box & { password: string }) | string {
  const b = boxOf(c.kind, c.user);
  if (!b?.password) return `${c.address} isn't connected any more, so answers that arrive there aren't found.`;
  if (mailboxKey(b.address) !== mailboxKey(c.address)) return `${b.address} is connected now instead of ${c.address}. It isn't read unless you allow it.`;
  if (isWorkAddress(b.address)) return `${b.address} is a blocked (work) address: it's never read.`;
  return b as Box & { password: string };
}

/** You let this workspace look for answers in a mailbox. Its letters are looked for from the start. Returns the address. */
export function allowReading(kind: MailboxKind): string {
  const me = currentTenant()?.userId ?? 0;
  const b = boxOf(kind, me);
  if (!b?.password) throw new ProposalError(kind === "personal" ? "Your personal Gmail isn't connected in Regular Jobs (Settings there)." : "Connect the address first (Settings → Sending email).");
  if (isWorkAddress(b.address)) throw new ProposalError(`${b.address} is a blocked (work) address: it's never read.`);
  const key = mailboxKey(b.address);
  putWorkSetting(FROM, JSON.stringify([...replyConsents().filter((c) => mailboxKey(c.address) !== key), { kind, address: b.address, user: me, at: new Date().toISOString() } satisfies ReplyConsent]));
  noteRead(b.address, null);
  freelanceDb().prepare("UPDATE proposal_sends SET watched_at = NULL WHERE watched_at IS NOT NULL").run();
  return b.address;
}

/** Nothing is read there any more. What was found stays, unless you have it deleted (lib/freelance/replies.ts). */
export function stopReading(address: string): void {
  const key = mailboxKey(address);
  putWorkSetting(FROM, JSON.stringify(replyConsents().filter((c) => mailboxKey(c.address) !== key)));
  noteRead(address, null);
}

// ---------------------------------------------------------------- how far it got

export interface ReadState {
  cursor: Cursor | null;
  triedAt: string | null;
  okAt: string | null;
  error: string | null;
}
const STATE = "replies_state";
const states = (): Record<string, ReadState> => parseJson<Record<string, ReadState>>(setting(STATE), {});
export const readState = (address: string): ReadState => states()[mailboxKey(address)] ?? { cursor: null, triedAt: null, okAt: null, error: null };
/** `null`: it starts over. */
export function noteRead(address: string, s: ReadState | null): void {
  const all = states();
  if (s) all[mailboxKey(address)] = s;
  else delete all[mailboxKey(address)];
  putWorkSetting(STATE, JSON.stringify(all));
}

// ---------------------------------------------------------------- the letters it looks for answers to

export interface Watched extends Letter {
  /** null: you sent it yourself, so where from isn't known */
  from: string | null;
  replyTo: string | null;
  watchedAt: string | null;
}

/** Emails that went out in the last 90 days (or may have), newest first. Applications on a site's own page have no address to look for. */
export function watchedLetters(at = Date.now()): Watched[] {
  const rows = freelanceDb()
    .prepare(
      `SELECT id, to_email, subject, message_id, thread_ref, from_email, reply_to, watched_at, COALESCE(sent_at, claimed_at, created_at) AS went_at FROM proposal_sends
        WHERE channel = 'email' AND to_email IS NOT NULL AND state IN ('accepted', 'confirmed', 'unknown', 'manual', 'submitted') AND COALESCE(sent_at, claimed_at, created_at) > ?
        ORDER BY id DESC LIMIT 1000`,
    )
    .all(new Date(at - WATCH_DAYS * DAY).toISOString()) as { id: number; to_email: string; subject: string; message_id: string | null; thread_ref: string | null; from_email: string | null; reply_to: string | null; watched_at: string | null; went_at: string }[];
  return rows.map((r) => ({ id: r.id, to: r.to_email, subject: r.subject, messageId: r.message_id, thread: r.thread_ref, sentAt: r.went_at, from: r.from_email, replyTo: r.reply_to, watchedAt: r.watched_at }));
}

/** Where the answers to a letter arrive: at its reply address, or where it was sent from. One you sent yourself could be from any of yours. */
export function arrivesIn(l: Pick<Watched, "from" | "replyTo">, address: string): boolean {
  if (!l.from) return true;
  const key = mailboxKey(address);
  return mailboxKey(l.from) === key || (l.replyTo !== null && mailboxKey(l.replyTo) === key);
}

/** Letters whose answers aren't looked for anywhere, by the address they went from. */
export function notCovered(letters = watchedLetters()): { from: string; letters: number }[] {
  const ok = replyConsents().filter((c) => typeof readableBox(c) !== "string");
  const n = new Map<string, number>();
  for (const l of letters) if (!ok.some((c) => arrivesIn(l, c.address))) n.set(l.replyTo ?? l.from ?? "", (n.get(l.replyTo ?? l.from ?? "") ?? 0) + 1);
  return [...n].map(([from, count]) => ({ from, letters: count })).sort((a, b) => b.letters - a.letters);
}

/**
 * When to look next: about every half hour while something was sent in the last two weeks, every
 * three hours after that, and not at all once nothing is waited for. After a refusal (a changed
 * password, Gmail not answering) it waits two hours, and twelve once that has gone on for three
 * days, so it never hammers on the door.
 */
export function nextRead(at = Date.now()): number | null {
  const all = replyConsents();
  if (!all.length) return null;
  const newest = (
    freelanceDb()
      .prepare("SELECT MAX(COALESCE(sent_at, claimed_at)) AS t FROM proposal_sends WHERE channel = 'email' AND to_email IS NOT NULL AND state IN ('accepted', 'confirmed', 'unknown', 'manual', 'submitted') AND COALESCE(sent_at, claimed_at) > ?")
      .get(new Date(at - WATCH_DAYS * DAY).toISOString()) as { t: string | null }
  ).t;
  if (!newest) return null;
  const every = at - Date.parse(newest) < 14 * DAY ? 30 * MINUTE : 3 * HOUR;
  return Math.min(
    ...all.map((c) => {
      const s = readState(c.address);
      const wait = !s.error ? every : at - Date.parse(s.okAt ?? c.at) > 3 * DAY ? 12 * HOUR : Math.max(every, 2 * HOUR);
      return s.triedAt ? Date.parse(s.triedAt) + wait : at;
    }),
  );
}

// ---------------------------------------------------------------- for the pages

export interface ReadBox {
  kind: MailboxKind;
  address: string;
  on: boolean;
  /** another member's own Gmail, which they allowed */
  theirs: boolean;
  okAt: string | null;
  error: string | null;
}

/** The mailboxes this workspace looks in, and the ones you could allow; and whose answers aren't looked for anywhere. */
export function readingView(): { boxes: ReadBox[]; missing: { from: string; letters: number }[]; keep: number } {
  const me = currentTenant()?.userId ?? 0;
  const allowed = replyConsents();
  const boxes = allowed.map((c): ReadBox => {
    const b = readableBox(c);
    const s = readState(c.address);
    return { kind: c.kind, address: c.address, on: true, theirs: c.kind === "personal" && c.user !== me, okAt: s.okAt, error: typeof b === "string" ? b : s.error };
  });
  for (const kind of ["personal", "business"] as const) {
    const b = boxOf(kind, me);
    if (b?.password && !isWorkAddress(b.address) && !boxes.some((x) => mailboxKey(x.address) === mailboxKey(b.address))) boxes.push({ kind, address: b.address, on: false, theirs: false, okAt: null, error: null });
  }
  return { boxes, missing: notCovered(), keep: keepDays() };
}

// ---------------------------------------------------------------- how long the words are kept

export const KEEP_CHOICES = [30, 90, 180, 365] as const;
const KEEP = "replies_keep_days";
export const keepDays = (): number => {
  const n = Number(setting(KEEP));
  return (KEEP_CHOICES as readonly number[]).includes(n) ? n : 180;
};
export function setKeepDays(n: number): void {
  if (!(KEEP_CHOICES as readonly number[]).includes(n)) throw new ProposalError("Pick how long previews are kept.");
  putWorkSetting(KEEP, String(n));
}
/** What's still "to sort" after this long is let go. */
export const SORT_DAYS = 45;

/** When the next preview reaches its time, or the next one nobody sorted: also once nothing is read here any more. */
export function nextTidy(): number | null {
  const r = freelanceDb()
    .prepare("SELECT MIN(CASE WHEN snippet IS NOT NULL THEN at END) AS words, MIN(CASE WHEN send_id IS NULL AND dropped_at IS NULL THEN at END) AS unsorted FROM work_replies")
    .get() as { words: string | null; unsorted: string | null };
  const times = [r.words && Date.parse(r.words) + keepDays() * DAY, r.unsorted && Date.parse(r.unsorted) + SORT_DAYS * DAY].filter((t): t is number => Boolean(t));
  return times.length ? Math.min(...times) + MINUTE : null;
}
