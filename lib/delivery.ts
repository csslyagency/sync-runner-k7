import { brevoEvents, type BrevoEvent } from "./brevo";
import { db, now, parseJson } from "./db";
import { gmailAddress } from "./gmail-account";
import { mailboxBounces } from "./mailbox-ledger";
import { getSecret } from "./secrets";
import { getSettings, putSetting, saveSettings, setting } from "./settings";

/**
 * Delivery tracking: what Brevo reports for each email the app scheduled.
 * The app used to mark an email "sent" once its time passed; on 12 Dec one of the first
 * eleven bounced ("email account … does not exist") and the app never knew. Now a bounce
 * moves the draft back to review with Brevo's reason, and that address is never used again.
 */

export type Delivery = "sent" | "delayed" | "delivered" | "opened" | "clicked" | "spam" | "blocked" | "bounced";

const STATE: Record<string, Delivery> = {
  requests: "sent",
  deferred: "delayed",
  softBounces: "delayed",
  delivered: "delivered",
  opened: "opened",
  uniqueOpened: "opened",
  clicks: "clicked",
  spam: "spam",
  blocked: "blocked",
  hardBounces: "bounced",
  bounces: "bounced",
  invalid: "bounced",
  error: "bounced",
};
// a later, worse event wins: a bounce after "delivered" is still a bounce
const RANK: Record<Delivery, number> = { sent: 1, delayed: 2, delivered: 3, opened: 4, clicked: 5, spam: 6, blocked: 7, bounced: 8 };
export const FAILED: Delivery[] = ["bounced", "blocked"];

/** One email's state from its events (Apple's privacy proxy loads don't count as opens). */
export function deliveryOf(events: BrevoEvent[]): { state: Delivery; at: string; note: string | null } | null {
  let best: { state: Delivery; at: string; note: string | null } | null = null;
  for (const e of events) {
    const state = STATE[e.event];
    if (!state) continue;
    if (!best || RANK[state] > RANK[best.state] || (RANK[state] === RANK[best.state] && e.date > best.at)) best = { state, at: e.date, note: e.reason ?? null };
  }
  return best;
}

type Via = "brevo" | "gmail";
/** `via`: what sent it (missing on ones remembered before 23 Dec 2026: see viaOf). */
type Bounced = Record<string, { at: string; reason: string | null; via?: Via }>;
const GMAIL_NOTICE = "Gmail bounce notice";
const viaOf = (b: Bounced[string]): Via => b.via ?? (b.reason === GMAIL_NOTICE ? "gmail" : "brevo");

/** An address that bounced before (never send to it again). */
export function bouncedAddress(email: string | null | undefined): { at: string; reason: string | null } | null {
  if (!email) return null;
  return parseJson<Bounced>(setting("bounced_emails"), {})[email.trim().toLowerCase()] ?? null;
}

export function rememberBounce(email: string, at: string, reason: string | null, via: Via = "brevo") {
  const all = parseJson<Bounced>(setting("bounced_emails"), {});
  all[email.trim().toLowerCase()] = { at, reason, via };
  putSetting("bounced_emails", JSON.stringify(all));
}

/** Takes back a bounce remembered from one notice (it turned out not to be about the address). */
export function forgetBounce(email: string, at: string): boolean {
  const all = parseJson<Bounced>(setting("bounced_emails"), {});
  const key = email.trim().toLowerCase();
  if (all[key]?.at !== at) return false;
  delete all[key];
  putSetting("bounced_emails", JSON.stringify(all));
  return true;
}

const EVERY_MS = 10 * 60_000;

/** True when it's been a while and there are emails whose delivery Brevo may have news about. */
export function deliveryDue(): boolean {
  if (!getSecret("brevo_api_key")) return false;
  if (Date.now() - Number(setting("delivery_synced_at") ?? 0) < EVERY_MS) return false;
  const row = db()
    .prepare(
      `SELECT 1 AS ok FROM drafts WHERE provider = 'brevo' AND message_id IS NOT NULL AND sent_at IS NOT NULL
         AND julianday(sent_at) > julianday('now', '-30 days') AND julianday(sent_at) <= julianday('now')
         AND COALESCE(delivery, '') NOT IN ('bounced', 'blocked', 'clicked') LIMIT 1`,
    )
    .get();
  return Boolean(row);
}

/** Reads Brevo's events once (a single call for up to 2,500 events) and updates every email it knows about. */
export async function syncDeliveries({ force = false }: { force?: boolean } = {}): Promise<{ checked: number; changed: number; bounced: string[] }> {
  const none = { checked: 0, changed: 0, bounced: [] as string[] };
  if (!getSecret("brevo_api_key")) return none;
  if (!force && Date.now() - Number(setting("delivery_synced_at") ?? 0) < EVERY_MS) return none;
  const conn = db();
  const rows = conn
    .prepare(
      `SELECT d.id, d.message_id, d.status, d.to_email, d.delivery, d.sent_at, c.name AS company FROM drafts d JOIN companies c ON c.id = d.company_id
       WHERE d.provider = 'brevo' AND d.message_id IS NOT NULL AND d.sent_at IS NOT NULL
         AND julianday(d.sent_at) > julianday('now', '-30 days') AND julianday(d.sent_at) <= julianday('now')
         AND COALESCE(d.delivery, '') NOT IN ('bounced', 'blocked')`,
    )
    .all() as { id: number; message_id: string; status: string; to_email: string | null; delivery: string | null; sent_at: string; company: string }[];
  putSetting("delivery_synced_at", String(Date.now())); // also after a failure: Brevo limits how often this can be asked
  if (!rows.length) return none;
  const oldest = Math.min(...rows.map((r) => Date.parse(r.sent_at)));
  const events = await brevoEvents(Math.ceil((Date.now() - oldest) / 86_400_000) + 1);
  const byMessage = new Map<string, BrevoEvent[]>();
  for (const e of events) {
    const k = (e.messageId ?? "").trim().toLowerCase();
    if (k) byMessage.set(k, [...(byMessage.get(k) ?? []), e]);
  }
  let changed = 0;
  const bounced: string[] = [];
  for (const r of rows) {
    const d = deliveryOf(byMessage.get(r.message_id.trim().toLowerCase()) ?? []);
    if (!d || d.state === r.delivery) continue;
    conn.prepare("UPDATE drafts SET delivery = ?, delivery_at = ?, delivery_note = ?, updated_at = ? WHERE id = ?").run(d.state, d.at, d.note, now(), r.id);
    if (FAILED.includes(d.state) && ["scheduled", "sent"].includes(r.status)) {
      const why = d.note ?? "the address doesn't accept email";
      conn
        .prepare("UPDATE drafts SET status = 'failed', error = ? WHERE id = ?")
        .run(`${d.state === "blocked" ? "Blocked by Brevo" : "Bounced"}: ${why}. Change the address before sending again.`, r.id);
      if (r.to_email) rememberBounce(r.to_email, d.at, d.note);
      bounced.push(r.company);
    }
    changed++;
  }
  const why = bounceGuard();
  if (why && !getSettings().automation_paused) saveSettings({ automation_paused: true, automation_note: why });
  return { checked: rows.length, changed, bounced };
}

/** You switched the autopilot back on: bounces from before now were looked at, so they don't pause it again. */
export function noteResumed(): void {
  putSetting("automation_resumed_at", now());
}

/**
 * Too many bounces hurt the sender's standing (and can get a Brevo account suspended), so the
 * autopilot stops itself, counting the last 7 days or since you last switched it back on:
 * - through Brevo: 3 bounces or blocks, or more than 8% once 10+ emails went out;
 * - from your own Gmail (counted since 23 Dec 2026; before, only Brevo's were): the same 8%, or 3
 *   that are also more than 5% of what went out, since a full week from one mailbox is hundreds. What
 *   your contractor or freelance workspaces send from the same Gmail counts too: it's one mailbox.
 */
export function bounceGuard(): string | null {
  const from = Math.max(Date.now() - 7 * 86_400_000, Date.parse(setting("automation_resumed_at") ?? "") || 0);
  const remembered = Object.values(parseJson<Bounced>(setting("bounced_emails"), {})).filter((b) => Date.parse(b.at) > from);
  for (const via of ["brevo", "gmail"] as const) {
    const r = db()
      .prepare(
        `SELECT COUNT(*) AS sent, COALESCE(SUM(delivery IN ('bounced', 'blocked') AND julianday(COALESCE(delivery_at, sent_at)) > julianday(?)), 0) AS bad FROM drafts
         WHERE provider = ? AND sent_at IS NOT NULL AND julianday(sent_at) > julianday('now', '-7 days') AND julianday(sent_at) <= julianday('now')`,
      )
      .get(new Date(from).toISOString(), via) as { sent: number; bad: number };
    const also = via === "gmail" ? mailboxBounces(gmailAddress(), from) : { sent: 0, bad: 0 };
    const sent = Number(r.sent) + also.sent;
    // an email approved again with a corrected address no longer says it bounced, but the bounce happened
    const bad = Math.max(Number(r.bad), remembered.filter((b) => viaOf(b) === via).length) + also.bad;
    const share = bad / Math.max(1, sent);
    const tooMany = (bad >= 3 && (via === "brevo" || share > 0.05)) || (sent >= 10 && share > 0.08);
    if (tooMany) return `Paused automatically: ${bad} of ${sent} emails this week bounced${via === "gmail" ? " (from your Gmail)" : ""}. Check those addresses, then resume`;
  }
  return null;
}
