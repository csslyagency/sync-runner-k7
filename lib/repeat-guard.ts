import { db } from "./db";
import { gmailReady } from "./gmail-account";
import { explainGmailError, sentCounts } from "./gmail-imap";
import type { RunLogger } from "./runner";
import type { DraftRow } from "./types";

/**
 * One email per person. Before a first email is written, planned, handed to Google or sent,
 * ColdDoor checks that its address never got an email from you (any company, any time, any
 * spelling of the same mailbox). A follow-up is the only second email, and only to someone who
 * got exactly one email from you (the one it follows) and hasn't written back.
 * With Gmail connected, your Gmail's Sent mail is checked too (lib/gmail-imap.ts sentCounts),
 * so people you wrote to yourself are left alone; the Google sender looks once more right before
 * it sends (lib/gas-script.ts).
 */

/** The mailbox an address delivers to: case, spaces and "+tags" don't matter, and Gmail ignores dots. */
export function mailboxKey(address: string | null | undefined): string {
  const a = String(address ?? "")
    .trim()
    .toLowerCase()
    .replace(/^mailto:/, "")
    .replace(/^<+|>+$/g, "");
  const at = a.lastIndexOf("@");
  if (at < 1) return a;
  const local = a.slice(0, at).replace(/\+.*$/, "");
  let domain = a.slice(at + 1).replace(/\.+$/, "");
  if (domain === "googlemail.com") domain = "gmail.com";
  return `${domain === "gmail.com" ? local.replace(/\./g, "") : local}@${domain}`;
}

/** Gone out, or on its way (planned, being sent, waiting at Google). */
const OUT = ["scheduled", "sending", "sent", "replied", "interview", "closed"];
const OUT_SQL = `(${OUT.map((s) => `'${s}'`).join(",")})`;
/** They wrote back on it. */
const ANSWERED = new Set(["replied", "interview", "closed"]);

type Other = Pick<DraftRow, "id" | "kind" | "status" | "sent_at" | "parent_id" | "provider_ref"> & { to_email: string };

/** Other emails to the same mailbox that went out or are on their way; with `open`, unsent drafts too. */
function emailsTo(address: string, { except = 0, open = false }: { except?: number; open?: boolean } = {}): Other[] {
  const key = mailboxKey(address);
  const domain = key.split("@")[1];
  if (!domain) return [];
  const domains = domain === "gmail.com" ? ["gmail.com", "googlemail.com"] : [domain];
  const rows = db()
    .prepare(
      `SELECT id, kind, status, to_email, sent_at, parent_id, provider_ref FROM drafts
       WHERE id != ? AND to_email IS NOT NULL AND (${domains.map(() => "lower(trim(to_email)) LIKE ?").join(" OR ")})
         AND (status IN ${OUT_SQL} OR provider_ref LIKE 'gas:%'${open ? " OR status IN ('draft','approved')" : ""})`,
    )
    .all(except, ...domains.map((x) => `%@${x}`)) as Other[];
  return rows.filter((r) => mailboxKey(r.to_email) === key);
}

/** Every mailbox that has an email from you, one on its way, or one waiting in a draft: read once, for looking through many companies. */
export function usedMailboxes(): Set<string> {
  const rows = db()
    .prepare(`SELECT DISTINCT lower(trim(to_email)) AS a FROM drafts WHERE to_email IS NOT NULL AND (status IN ${OUT_SQL} OR status IN ('draft','approved') OR provider_ref LIKE 'gas:%')`)
    .all() as { a: string }[];
  return new Set(rows.map((r) => mailboxKey(r.a)));
}

/** For a new first email: does this address already have an email from you, on its way, or waiting in another draft? */
export function addressUsed(address: string): boolean {
  return emailsTo(address, { open: true }).length > 0;
}

const day = (iso: string | null) => (iso ? ` on ${iso.slice(0, 10)}` : "");

/**
 * Why sending this email would repeat one (null: it wouldn't). gmailSent: how many emails your
 * Gmail's Sent mail has to this address, when it was asked.
 */
export function repeatProblem(
  d: Pick<DraftRow, "id" | "kind" | "status" | "to_email" | "parent_id" | "sent_at" | "provider_ref">,
  gmailSent: number | null = null,
): string | null {
  if (!d.to_email) return null;
  // Two emails planned here for the same person and neither handed over yet: the earlier one goes.
  const planned = d.status === "scheduled" && !d.provider_ref;
  const counts = (o: Other) =>
    o.status !== "scheduled" || Boolean(o.provider_ref) || !planned || (o.sent_at ?? "") < (d.sent_at ?? "") || ((o.sent_at ?? "") === (d.sent_at ?? "") && o.id < d.id);
  const others = emailsTo(d.to_email, { except: d.id }).filter(counts);
  if (d.kind !== "followup") {
    const gone = others.filter((o) => o.status !== "scheduled" && o.status !== "sending").sort((a, b) => (a.sent_at ?? "").localeCompare(b.sent_at ?? ""));
    if (gone.length) return `Not sent: you already emailed this address${day(gone[0].sent_at)}`;
    if (others.length) return "Not sent: another email to this address is already on its way";
    if (gmailSent && gmailSent > 0) return "Not sent: your Gmail's Sent mail already has an email to this address";
    return null;
  }
  // a follow-up: only after exactly one email to this person (the one it follows), with no answer
  const parent = d.parent_id
    ? (db().prepare("SELECT id, status, to_email, provider_ref FROM drafts WHERE id = ?").get(d.parent_id) as
        | Pick<DraftRow, "id" | "status" | "to_email" | "provider_ref">
        | undefined)
    : undefined;
  if (!parent || !(OUT.includes(parent.status) || /^gas:/.test(parent.provider_ref ?? ""))) return "Not sent: the email it follows up on never went out";
  if (mailboxKey(parent.to_email) !== mailboxKey(d.to_email)) return "Not sent: it would go to a different address than the first email";
  if (ANSWERED.has(parent.status)) return "Not sent: they wrote back";
  if (others.some((o) => o.id !== parent.id)) return "Not sent: this address already got more than one email from you";
  if (gmailSent && gmailSent > 1) return "Not sent: your Gmail's Sent mail already has more than one email to this address";
  return null;
}

/** Your Gmail's Sent mail, asked once for these emails' addresses (null when Gmail isn't connected or can't be asked; the reason is logged). */
export async function gmailSentFor(drafts: Pick<DraftRow, "to_email">[], log: RunLogger): Promise<Map<string, number> | null> {
  const addresses = drafts.map((d) => d.to_email ?? "").filter(Boolean);
  if (!addresses.length || !gmailReady()) return null;
  try {
    return await sentCounts(addresses);
  } catch (err) {
    log(`  Couldn't look in your Gmail's Sent mail (${explainGmailError(err)}); checked ColdDoor's own records only`);
    return null;
  }
}

/** One address's count from gmailSentFor (null when unknown). */
export function sentIn(counts: Map<string, number> | null, address: string | null): number | null {
  return counts && address ? (counts.get(address.trim().toLowerCase()) ?? null) : null;
}
