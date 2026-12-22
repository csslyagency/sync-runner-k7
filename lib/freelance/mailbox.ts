import crypto from "node:crypto";
import { getUser, tenantOf } from "../accounts";
import { bouncedAddress } from "../delivery";
import { gmailAddress, gmailPassword } from "../gmail-account";
import { gmailLimitUntil, noteGmailLimit } from "../gmail-limit";
import { GMAIL_MAX, sentInLast24h } from "../mailer";
import { setting } from "../settings";
import { currentTenant, runAs } from "../tenant";
import { getBusinessProfile } from "./profile";
import { getProposal, markProposalSent, ProposalError } from "./proposals";
import { freelanceDb, putWorkSetting } from "./schema";

/**
 * Where a contractor or freelance workspace sends from (22 Dec 2026). Two choices:
 * - "personal": your personal Gmail, the one connected in Regular Jobs (read from there when a
 *   proposal is sent; nothing is copied). It shares that Gmail's daily limit with the job search.
 * - "business": a business address (Google Workspace or another Gmail) connected in this
 *   workspace only, with its own app password and its own limit.
 * Nothing is sent by itself: a proposal goes when you press Send, one at a time, and never while
 * Gmail's limit pause is on, to an address that bounced, or past about 100 a day.
 */

export type MailboxKind = "personal" | "business";

export function mailboxChoice(): MailboxKind | null {
  const v = setting("freelance_mailbox");
  return v === "personal" || v === "business" ? v : null;
}

export function setMailboxChoice(kind: MailboxKind | null): void {
  putWorkSetting("freelance_mailbox", kind ?? "");
}

export interface Mailbox {
  kind: MailboxKind;
  address: string;
  ready: boolean;
  /** Gmail's limit pause on that address, if one is on */
  pausedUntil: number | null;
  /** sent from that address in the last 24 hours (this workspace's proposals, and the job search's emails for "personal") */
  sent24: number;
}

/** The personal Gmail's details, read from the owner's Regular Jobs database. */
function personal(): { address: string; password: string | null; pausedUntil: number | null; sent24: number } | null {
  const t = currentTenant();
  const u = t ? getUser(t.userId) : undefined;
  if (!u) return null;
  return runAs(tenantOf(u), () => ({ address: gmailAddress(), password: gmailPassword(), pausedUntil: gmailLimitUntil(), sent24: sentInLast24h() }));
}

const proposalsSent24 = () =>
  (freelanceDb().prepare("SELECT COUNT(*) AS n FROM proposals WHERE status = 'sent' AND sent_via IS NOT NULL AND sent_at > ?").get(new Date(Date.now() - 86_400_000).toISOString()) as { n: number }).n;

/** What each choice would send from (for Settings), and the chosen one. */
export function mailboxes(): { personal: Mailbox | null; business: Mailbox | null; chosen: MailboxKind | null } {
  const p = personal();
  const mine = proposalsSent24();
  const bAddress = gmailAddress();
  return {
    personal: p && p.address ? { kind: "personal", address: p.address, ready: Boolean(p.password), pausedUntil: p.pausedUntil, sent24: p.sent24 + mine } : null,
    business: bAddress ? { kind: "business", address: bAddress, ready: Boolean(gmailPassword()), pausedUntil: gmailLimitUntil(), sent24: mine } : null,
    chosen: mailboxChoice(),
  };
}

export function activeMailbox(): Mailbox | null {
  const all = mailboxes();
  return all.chosen ? all[all.chosen] : null;
}

/** Gmail answers that mean the account can't send for now. */
const LIMIT = /\b(421|454|5\.4\.5)\b|daily user sending (quota|limit)|sending limit|reached a limit for sending/i;

/** Sends one proposal by email from the chosen mailbox, now. Returns the address it went from. */
export async function sendProposal(id: number): Promise<string> {
  const pr = getProposal(id);
  if (!pr) throw new ProposalError("That proposal isn't here any more.");
  if (pr.status === "sent") throw new ProposalError("It was sent already.");
  if (pr.channel !== "email" || !pr.toEmail) throw new ProposalError("This one goes on the project's own page, not by email.");
  const kind = mailboxChoice();
  if (!kind) throw new ProposalError("Choose where proposals are sent from first (Settings → Sending email).");
  const p = kind === "personal" ? personal() : { address: gmailAddress(), password: gmailPassword(), pausedUntil: gmailLimitUntil(), sent24: 0 };
  if (!p?.address || !p.password) throw new ProposalError(kind === "personal" ? "Your personal Gmail isn't connected in Regular Jobs (Settings there)." : "Connect the business address first (Settings → Sending email).");
  if (p.pausedUntil) throw new ProposalError(`Gmail's sending limit was reached on ${p.address}: it can send again after ${new Date(p.pausedUntil).toISOString().slice(0, 16).replace("T", " ")} UTC.`);
  if (p.sent24 + proposalsSent24() >= GMAIL_MAX) throw new ProposalError(`${p.address} has sent about ${GMAIL_MAX} emails in the last 24 hours, Gmail's safe limit. Send this one later.`);
  if (bouncedAddress(pr.toEmail)) throw new ProposalError(`${pr.toEmail} bounced before: check the address.`);
  const nodemailer = (await import("nodemailer")).default;
  const port = Number(process.env.GMAIL_SMTP_PORT || 465);
  const transport = nodemailer.createTransport({
    // GMAIL_SMTP_HOST/PORT only for local tests against a stand-in mail server
    host: process.env.GMAIL_SMTP_HOST || "smtp.gmail.com",
    port,
    secure: port === 465,
    auth: { user: p.address, pass: p.password },
    connectionTimeout: 20_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  const profile = getBusinessProfile();
  const messageId = `<${crypto.randomUUID()}@${p.address.split("@")[1] || "gmail.com"}>`;
  try {
    await transport.sendMail({ from: { name: profile.displayName || p.address, address: p.address }, to: pr.toEmail, subject: pr.subject, text: pr.body, messageId });
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    if (LIMIT.test(why)) {
      // the account's limit: nothing more from it for a day (in the database that owns that Gmail)
      const at = new Date().toISOString();
      if (kind === "personal") {
        const u = getUser(currentTenant()!.userId)!;
        runAs(tenantOf(u), () => noteGmailLimit(at));
      } else noteGmailLimit(at);
      throw new ProposalError(`Gmail says ${p.address} has reached its sending limit. Nothing was sent; try again tomorrow.`);
    }
    throw new ProposalError(`Gmail didn't take it: ${why.slice(0, 160)}`);
  } finally {
    transport.close();
  }
  freelanceDb().prepare("UPDATE proposals SET sent_via = ?, message_id = ? WHERE id = ?").run(`${kind}:${p.address}`, messageId, id);
  markProposalSent(id);
  return p.address;
}
