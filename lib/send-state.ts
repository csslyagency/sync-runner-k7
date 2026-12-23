import crypto from "node:crypto";
import { brevoHas } from "./brevo";
import { db, now } from "./db";
import { gmailAddress, gmailReady } from "./gmail-account";
import { findSent } from "./gmail-imap";
import type { RunLogger } from "./runner";
import { putSetting, setting } from "./settings";
import type { DraftRow, DraftStatus } from "./types";

/**
 * One email, one process, one outcome (23 Dec 2026).
 *
 * - **Claimed first.** Before an email is handed to a mail server or to Brevo, the process that has
 *   it moves it to "sending", and only if it's still where this process found it. Two runs at once
 *   (the website's button and the scheduled run) can both see an approved email; only one gets it.
 *   Its Message-ID (or Brevo's batch id) is written down at the same moment, before anything leaves.
 * - **Refused** means the other side said no, or was never reached: nothing went out.
 * - **Unknown** is everything else: the email was handed over and the connection dropped or timed
 *   out before an answer. It may have gone out, so it's never sent again by itself. It's looked for
 *   in your Gmail's Sent mail (which keeps a copy of everything Gmail sends) or at Brevo; until
 *   that settles it, it waits in To review as "not sure it went out".
 */

export interface Claim {
  id: number;
  token: string;
  messageId: string;
}

/** A process that hasn't finished with an email after this long has died. */
const DEAD_AFTER_MS = 15 * 60_000;
/** "It isn't there" counts only this long after the hand-over: the copy in Sent mail may take a moment. */
const LOOK_AGAIN_MS = 10 * 60_000;

export const messageIdFor = (address: string): string => `<${crypto.randomUUID()}@${address.split("@")[1] || "gmail.com"}>`;

/**
 * Takes one email in hand, if nobody else has. `from`: the state it was read in. Null: another
 * process has it, or it was changed meanwhile.
 */
export function claimDraft(
  d: Pick<DraftRow, "id">,
  from: "approved" | "scheduled",
  o: { provider: "brevo" | "smtp" | "gmail"; sender: { email: string; name: string }; ref?: string; at?: string },
): Claim | null {
  const token = crypto.randomUUID();
  const messageId = messageIdFor(o.sender.email);
  const t = now();
  const mine = db()
    .prepare(
      `UPDATE drafts SET status = 'sending', claim = ?, claimed_at = ?, outcome = NULL, provider = ?, provider_ref = ?, message_id = ?,
              sender_email = ?, sender_name = ?, sent_at = COALESCE(?, sent_at), error = NULL, updated_at = ?
        WHERE id = ? AND status = ?${from === "scheduled" ? " AND provider_ref IS NULL" : ""}`,
    )
    .run(token, t, o.provider, o.ref ?? null, messageId, o.sender.email, o.sender.name, o.at ?? null, t, d.id, from).changes;
  return mine === 1 ? { id: d.id, token, messageId } : null;
}

/** What became of it. Only the process that has it may say so. */
export function settleClaim(c: Claim, status: DraftStatus, o: { sentAt?: string | null; messageId?: string | null; ref?: string | null; error?: string | null } = {}): boolean {
  const set: string[] = ["status = ?", "claim = NULL", "outcome = NULL", "error = ?", "updated_at = ?"];
  const args: unknown[] = [status, o.error ?? null, now()];
  if ("sentAt" in o) (set.push("sent_at = ?"), args.push(o.sentAt ?? null));
  if ("messageId" in o) (set.push("message_id = ?"), args.push(o.messageId ?? null));
  if ("ref" in o) (set.push("provider_ref = ?"), args.push(o.ref ?? null));
  return db().prepare(`UPDATE drafts SET ${set.join(", ")} WHERE id = ? AND claim = ?`).run(...args, c.id, c.token).changes === 1;
}

export const UNSURE_NOTE = "Not sure it went out: the connection was lost before the answer came. It isn't sent again until that's settled.";

/** Handed over, no answer: it stays out of every queue until it's settled. */
export function markUnsure(c: Claim, why: string): void {
  db()
    .prepare("UPDATE drafts SET outcome = 'unknown', error = ?, updated_at = ? WHERE id = ? AND claim = ?")
    .run(`${UNSURE_NOTE} (${why.replace(/\s+/g, " ").slice(0, 160)})`, now(), c.id, c.token);
}

/** Codes of a mail server that was never reached, or never got as far as the message. */
const BEFORE = new Set(["EAUTH", "EENVELOPE", "ETLS", "EREQUIRETLS", "ENOAUTH", "EOAUTH2", "EMESSAGE", "ESTREAM", "ECONFIG"]);
const NOT_REACHED = new Set(["EDNS", "ECONNREFUSED", "ENOTFOUND", "EHOSTUNREACH", "ENETUNREACH", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"]);
type SendError = { responseCode?: number; code?: string; originalCode?: string; timeoutType?: string; message?: string };

/** The mail service couldn't be reached at all: nothing went out, and the next email would fare the same. */
export function notReached(err: unknown): boolean {
  const e = err as SendError | null;
  if (!e || typeof e !== "object" || typeof e.responseCode === "number") return false;
  if (NOT_REACHED.has(e.code ?? "") || NOT_REACHED.has(e.originalCode ?? "")) return true;
  return e.code === "ETIMEDOUT" && Boolean(e.timeoutType) && e.timeoutType !== "SOCKET_TIMEOUT"; // while connecting, before the login
}

/** Certain that nothing left: the server said no (a 4xx or 5xx answer), or it was never reached. */
export function neverLeft(err: unknown): boolean {
  const e = err as SendError | null;
  if (!e || typeof e !== "object") return false;
  if (typeof e.responseCode === "number" && e.responseCode >= 400) return true;
  if (BEFORE.has(e.code ?? "") || notReached(err)) return true;
  return /^\s*[45]\d\d[\s-]/.test(e.message ?? "");
}

export interface Settled {
  /** went out after all */
  went: number;
  /** didn't: back in To review */
  didnt: number;
  /** still not known */
  unsure: number;
}

/**
 * Finds out what became of emails whose outcome isn't known, and of ones a process that died had in
 * hand. Never sends anything: what didn't go out waits for you in To review.
 */
export async function settleUnsure(log: RunLogger = () => {}): Promise<Settled> {
  const out: Settled = { went: 0, didnt: 0, unsure: 0 };
  const conn = db();
  const rows = conn
    .prepare(
      `SELECT id, to_email, sender_email, provider, provider_ref, message_id, claimed_at, sent_at, updated_at FROM drafts
        WHERE status = 'sending' AND (outcome = 'unknown' OR COALESCE(claimed_at, updated_at) < ?) ORDER BY id LIMIT 60`,
    )
    .all(new Date(Date.now() - DEAD_AFTER_MS).toISOString()) as Pick<DraftRow, "id" | "to_email" | "sender_email" | "provider" | "provider_ref" | "message_id" | "claimed_at" | "sent_at" | "updated_at">[];
  putSetting("unsure_checked_at", now());
  if (!rows.length) return out;
  const set = (id: number, status: DraftStatus, error: string | null, sentAt: string | null) =>
    conn
      .prepare("UPDATE drafts SET status = ?, outcome = NULL, claim = NULL, error = ?, sent_at = COALESCE(?, CASE WHEN ? = 'failed' THEN NULL ELSE sent_at END), updated_at = ? WHERE id = ? AND status = 'sending'")
      .run(status, error, sentAt, status, now(), id).changes;
  const leave = (id: number) => {
    conn.prepare("UPDATE drafts SET outcome = 'unknown', claimed_at = COALESCE(claimed_at, updated_at), error = COALESCE(error, ?), updated_at = ? WHERE id = ? AND status = 'sending'").run(UNSURE_NOTE, now(), id);
    out.unsure++;
  };

  const handedOver = (r: (typeof rows)[number]) => r.claimed_at ?? r.updated_at;
  const longAgo = (r: (typeof rows)[number]) => Date.now() - Date.parse(handedOver(r)) > LOOK_AGAIN_MS;

  // your own mailbox: Gmail keeps a copy of everything it sends
  const box = rows.filter((r) => r.provider !== "brevo");
  const askable = box.filter((r) => r.to_email && (r.sender_email ?? "").toLowerCase() === gmailAddress());
  let found: Map<string, string> | null = null;
  if (askable.length && gmailReady()) {
    try {
      found = await findSent(askable.map((r) => ({ key: String(r.id), messageId: r.message_id, to: r.to_email!, since: handedOver(r) })));
    } catch (err) {
      log(`  Couldn't look in your Gmail's Sent mail: ${err instanceof Error ? err.message : err}`);
    }
  }
  for (const r of box) {
    const at = found?.get(String(r.id));
    if (at) out.went += set(r.id, "sent", null, at);
    else if (found && askable.includes(r) && longAgo(r))
      out.didnt += set(r.id, "failed", "It didn't go out: your Gmail's Sent mail has no such email (it keeps a copy of everything it sends). Approve it again to send it.", null);
    else leave(r.id);
  }

  for (const r of rows.filter((x) => x.provider === "brevo")) {
    const has = r.provider_ref ? await brevoHas(r.provider_ref).catch(() => null) : null;
    if (has === true) out.went += set(r.id, r.sent_at && Date.parse(r.sent_at) > Date.now() ? "scheduled" : "sent", null, null);
    else if (has === false && longAgo(r)) out.didnt += set(r.id, "failed", "Brevo never got it, so it didn't go out. Approve it again to send it.", null);
    else leave(r.id);
  }
  if (out.went || out.didnt || out.unsure)
    log(
      `Emails without an answer from last time: ${[out.went ? `${out.went} did go out` : "", out.didnt ? `${out.didnt} didn't (back in To review)` : "", out.unsure ? `${out.unsure} still not sure (in To review)` : ""].filter(Boolean).join(", ")}`,
    );
  return out;
}

/** Long enough since the last look to look again when you open the Outbox. */
export const settleDue = (): boolean => Date.now() - Date.parse(setting("unsure_checked_at") ?? "1970-01-01") > LOOK_AGAIN_MS;

/** You looked yourself: it's in your Sent mail, or it isn't. */
export function settleByHand(id: number, went: boolean): boolean {
  return (
    db()
      .prepare(
        `UPDATE drafts SET status = ?, outcome = NULL, claim = NULL, error = NULL, sent_at = CASE WHEN ? THEN COALESCE(sent_at, claimed_at, ?) ELSE NULL END, updated_at = ?
          WHERE id = ? AND status = 'sending'`,
      )
      .run(went ? "sent" : "draft", went ? 1 : 0, now(), now(), id).changes === 1
  );
}

/**
 * One at a time, across every process that uses this database: a row that runs out by itself, so a
 * run that died holds nobody up for long. Null when another one is at it.
 */
export async function oneAtATime<T>(name: string, ms: number, work: () => Promise<T>): Promise<T | null> {
  const key = `lock:${name}`;
  const value = `${new Date(Date.now() + ms).toISOString()}|${crypto.randomUUID()}`;
  const got = db()
    .prepare('INSERT INTO settings ("key", value) VALUES (?, ?) ON CONFLICT ("key") DO UPDATE SET value = excluded.value WHERE settings.value < ?')
    .run(key, value, now()).changes;
  if (got !== 1) return null;
  try {
    return await work();
  } finally {
    try {
      db().prepare('DELETE FROM settings WHERE "key" = ? AND value = ?').run(key, value);
    } catch {
      // it runs out by itself
    }
  }
}
