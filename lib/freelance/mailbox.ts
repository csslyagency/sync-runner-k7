import { getUser, tenantOf } from "../accounts";
import { bouncedAddress } from "../delivery";
import { gmailAddress, gmailPassword } from "../gmail-account";
import { gmailLimitUntil, noteGmailLimit } from "../gmail-limit";
import { normalizeEmail } from "../email-check";
import { mailboxKey } from "../mailbox-key";
import { mailboxLetters, mailboxTimes, mailboxWroteTo, othersWroteTo } from "../mailbox-ledger";
import { GMAIL_MAX, gmailSendTimes } from "../mailer";
import { lettersAmong, wroteTo } from "../repeat-guard";
import { isWorkAddress, setting } from "../settings";
import { currentTenant, runAs } from "../tenant";
import { cleanControl } from "../text";
import { getBusinessProfile } from "./profile";
import { ProposalError } from "./proposal-error";
import { putWorkSetting } from "./schema";

/**
 * Where a contractor or freelance workspace sends from. Two choices, and none until one is made:
 * - "personal": the Gmail of the person who chose it, the one connected in their Regular Jobs. It's
 *   read from there when an email is sent (nothing is copied), and only that person may use it.
 * - "business": a business address (Google Workspace or another Gmail) connected in this workspace
 *   only, with its own app password.
 * One never stands in for the other. A mailbox has one daily limit, one pause and one email per
 * person wherever it's used, so what the job search and other workspaces send from the same address
 * counts here too, and the other way round (lib/mailbox-ledger.ts).
 */

export type MailboxKind = "personal" | "business";

export function mailboxChoice(): MailboxKind | null {
  const v = setting("freelance_mailbox");
  return v === "personal" || v === "business" ? v : null;
}

/** Whose personal Gmail was chosen (before 23 Dec 2026 it wasn't written down: the person at hand). */
export const chosenBy = (): number => Number(setting("freelance_mailbox_user")) || (currentTenant()?.userId ?? 0);

export function setMailboxChoice(kind: MailboxKind | null): void {
  const me = currentTenant()?.userId ?? 0;
  if (kind) {
    const address = boxOf(kind, me)?.address;
    if (address && isWorkAddress(address)) throw new ProposalError(`${address} is a blocked (work) address. Use a personal or business one of your own.`);
  }
  putWorkSetting("freelance_mailbox", kind ?? "");
  putWorkSetting("freelance_mailbox_user", kind === "personal" ? String(me) : "");
}

/** Something in this person's own Regular Jobs workspace. Null: there's no such account (any more). */
function inJobs<T>(userId: number, fn: () => T): T | null {
  const u = getUser(userId);
  return u && u.status === "active" ? runAs(tenantOf(u), fn) : null;
}

/** A mailbox with what's needed to sign in to it: on the server only, never shown. */
export interface Box {
  kind: MailboxKind;
  /** whose Regular Jobs it's read from, and whose job search may share it */
  userId: number;
  address: string;
  password: string | null;
  pausedUntil: number | null;
}

export function boxOf(kind: MailboxKind, userId: number): Box | null {
  const read = () => ({ kind, userId, address: gmailAddress(), password: gmailPassword(), pausedUntil: gmailLimitUntil() });
  const b = kind === "personal" ? inJobs(userId, read) : read();
  return b?.address ? b : null;
}

/** When this mailbox sent, or is going to, from `since` on: this workspace, others that use it, and the job search. */
export function sendTimes(b: Pick<Box, "address" | "userId">, since: number): number[] {
  const jobs = inJobs(b.userId, () => (mailboxKey(gmailAddress()) === mailboxKey(b.address) ? gmailSendTimes(since) : [])) ?? [];
  return [...mailboxTimes(b.address, since), ...jobs].sort((x, y) => x - y);
}

const DAY = 86_400_000;
export const sent24 = (b: Pick<Box, "address" | "userId">, at = Date.now()): number => sendTimes(b, at - DAY).filter((t) => t <= at).length;

export interface Mailbox {
  kind: MailboxKind;
  address: string;
  ready: boolean;
  /** an employer's domain: nothing is sent from it */
  blocked: boolean;
  /** Gmail's limit pause on that address, if one is on */
  pausedUntil: number | null;
  /** sent from that address in the last 24 hours, wherever from */
  sent24: number;
}

const shown = (b: Box | null): Mailbox | null => b && { kind: b.kind, address: b.address, ready: Boolean(b.password), blocked: isWorkAddress(b.address), pausedUntil: b.pausedUntil, sent24: sent24(b) };

/** What each choice would send from (for Settings), and the chosen one. */
export function mailboxes(): { personal: Mailbox | null; business: Mailbox | null; chosen: MailboxKind | null; someoneElses: boolean } {
  const me = currentTenant()?.userId ?? 0;
  const chosen = mailboxChoice();
  return { personal: shown(boxOf("personal", me)), business: shown(boxOf("business", me)), chosen, someoneElses: chosen === "personal" && chosenBy() !== me };
}

/** The mailbox proposals go from, for the person at hand; null when none is chosen, or it's another member's own Gmail. */
export function chosenBox(): Box | null {
  const kind = mailboxChoice();
  const me = currentTenant()?.userId ?? 0;
  if (!kind || (kind === "personal" && chosenBy() !== me)) return null;
  return boxOf(kind, me);
}

export const activeMailbox = (): Mailbox | null => shown(chosenBox());

/** For the light in the menu: is there something to send from? A page never fails over it. */
export function senderReady(): boolean {
  try {
    return Boolean(chosenBox()?.password);
  } catch {
    return false;
  }
}

/** The chosen mailbox, or why nothing can be sent from it. */
export function readyBox(): Box & { password: string } {
  const kind = mailboxChoice();
  if (!kind) throw new ProposalError("Choose where proposals are sent from first (Settings → Sending email).");
  if (kind === "personal" && chosenBy() !== (currentTenant()?.userId ?? 0)) throw new ProposalError("Another member of this workspace chose their own Gmail here, and only they can send from it. Choose one of yours in Settings → Sending email.");
  const b = chosenBox();
  if (!b?.password) throw new ProposalError(kind === "personal" ? "Your personal Gmail isn't connected in Regular Jobs (Settings there)." : "Connect the business address first (Settings → Sending email).");
  return b as Box & { password: string };
}

export const pausedNote = (b: Box): string | null =>
  b.pausedUntil ? `Gmail's sending limit was reached on ${b.address}: it can send again after ${new Date(b.pausedUntil).toISOString().slice(0, 16).replace("T", " ")} UTC.` : null;
export const fullNote = (b: Box): string | null => (sent24(b) >= GMAIL_MAX ? `${b.address} has sent about ${GMAIL_MAX} emails in the last 24 hours, Gmail's safe limit. Send this one later.` : null);

/** Gmail said this account has reached its limit: nothing more from it for a day, wherever it's used. */
export function noteLimit(b: Pick<Box, "kind" | "userId">, at: string): void {
  if (b.kind === "personal") inJobs(b.userId, () => noteGmailLimit(at));
  else noteGmailLimit(at);
}

/** It bounced before: here, or in the job search that uses the same Gmail. */
export const bouncedFor = (b: Pick<Box, "address" | "userId">, to: string): boolean =>
  Boolean(bouncedAddress(to)) || Boolean(inJobs(b.userId, () => mailboxKey(gmailAddress()) === mailboxKey(b.address) && bouncedAddress(to)));

/** Did this mailbox already write to them, or is it about to: from the job search, or from another workspace that uses it? */
export function wroteFrom(b: Pick<Box, "address" | "userId">, to: string, ref: string): boolean {
  if (mailboxWroteTo(b.address, [to], ref).size) return true;
  return Boolean(inJobs(b.userId, () => mailboxKey(gmailAddress()) === mailboxKey(b.address) && wroteTo(to)));
}

/** Did anything but this workspace write to them from this mailbox: another workspace, or the job search? An answer from them may be to that. */
export const wroteElsewhere = (b: Pick<Box, "address" | "userId">, to: string): boolean =>
  othersWroteTo(b.address, to, `w${currentTenant()?.workspace?.id ?? 0}:`) || Boolean(inJobs(b.userId, () => mailboxKey(gmailAddress()) === mailboxKey(b.address) && wroteTo(to)));

/** Of these Message-IDs, the ones another workspace or the job search sent from this mailbox: an answer to one of them belongs there. */
export function sentElsewhere(b: Pick<Box, "address" | "userId">, messageIds: string[]): Set<string> {
  if (!messageIds.length) return new Set();
  const out = mailboxLetters(b.address, messageIds, `w${currentTenant()?.workspace?.id ?? 0}:`);
  for (const id of inJobs(b.userId, () => (mailboxKey(gmailAddress()) === mailboxKey(b.address) ? lettersAmong(messageIds) : [])) ?? []) out.add(id);
  return out;
}

// ---------------------------------------------------------------- who it's from, as the reader sees it

export interface Identity {
  /** the sender's name; the profile's, unless you wrote another */
  name: string;
  /** where answers go, when that isn't the sending address */
  replyTo: string;
}

export const identity = (): Identity => ({ name: setting("send_from_name") || getBusinessProfile().displayName, replyTo: setting("send_reply_to") ?? "" });

/** Settings: the sender's name and the address answers go to. Null: saved. */
export function saveIdentity(input: { name: unknown; replyTo: unknown }): string | null {
  const name = cleanControl(String(input.name ?? "")).replace(/[<>"\s]+/g, " ").trim().slice(0, 80);
  const raw = String(input.replyTo ?? "").trim();
  const replyTo = raw ? normalizeEmail(raw) : "";
  if (replyTo === null) return "That reply address doesn't look right.";
  if (replyTo && isWorkAddress(replyTo)) return `${replyTo} is a blocked (work) address. Use one of your own.`;
  putWorkSetting("send_from_name", name === getBusinessProfile().displayName ? "" : name);
  putWorkSetting("send_reply_to", replyTo && replyTo !== chosenBox()?.address ? replyTo : "");
  return null;
}
