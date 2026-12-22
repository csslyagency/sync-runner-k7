import { brevoEvents, type BrevoEvent } from "./brevo";
import { db, now, parseJson } from "./db";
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

type Bounced = Record<string, { at: string; reason: string | null }>;

/** An address that bounced before (never send to it again). */
export function bouncedAddress(email: string | null | undefined): { at: string; reason: string | null } | null {
  if (!email) return null;
  return parseJson<Bounced>(setting("bounced_emails"), {})[email.trim().toLowerCase()] ?? null;
}

export function rememberBounce(email: string, at: string, reason: string | null) {
  const all = parseJson<Bounced>(setting("bounced_emails"), {});
  all[email.trim().toLowerCase()] = { at, reason };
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

/**
 * Too many bounces hurt the sender's reputation and can get a Brevo account suspended, so the
 * autopilot stops itself: 3 bounces or blocks in a week, or more than 8% once 10+ emails went out.
 */
export function bounceGuard(): string | null {
  const r = db()
    .prepare(
      `SELECT COUNT(*) AS sent, COALESCE(SUM(delivery IN ('bounced', 'blocked')), 0) AS bad FROM drafts
       WHERE provider = 'brevo' AND sent_at IS NOT NULL AND julianday(sent_at) > julianday('now', '-7 days') AND julianday(sent_at) <= julianday('now')`,
    )
    .get() as { sent: number; bad: number };
  if (r.bad >= 3 || (r.sent >= 10 && r.bad / r.sent > 0.08)) return `Paused automatically: ${r.bad} of ${r.sent} emails this week bounced. Check those addresses, then resume`;
  return null;
}
