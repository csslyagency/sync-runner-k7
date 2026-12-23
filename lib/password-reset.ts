import crypto from "node:crypto";
import { appSetting, dropExtensionKeys, findUserByEmail, forgetUser, hashPassword, homeDb, listUsers, passwordProblem, setAppSetting, tenantOf, type UserRow } from "./accounts";
import { gmailAddress, gmailPassword } from "./gmail-account";
import { runAs } from "./tenant";

/**
 * "Forgot password" for accounts (FOUNDERLINE_MULTI_USER=1).
 *
 * You ask with your email; ColdDoor emails a 6-digit code that works for 15 minutes and for 5
 * tries. Only an HMAC of the code is kept (table password_resets in the accounts database), keyed
 * with FOUNDERLINE_SESSION_SECRET, so the database alone can't be used to try codes offline.
 * A new code can be sent once a minute, at most 5 times an hour. Whoever asks gets the same answer,
 * just as fast, before anything is looked up or sent (app/api/forgot), so the page doesn't reveal
 * who has an account. A code that couldn't be sent is noted for the owner (Admin).
 *
 * Typing the code also proves that the email is theirs (users.email_proved_at). The first time
 * somebody proves it, a Google account under another address is disconnected as well: it was
 * connected by whoever had the account before.
 *
 * ColdDoor has no mail service of its own: the code goes out through a connected Gmail
 * (Settings → Gmail): the person's own if they connected one, else the owner's.
 */

/** The email a code was asked for, so the reset page can fill it in (kept out of the address bar). */
export const RESET_EMAIL_COOKIE = "fl_reset_email";

export const CODE_MINUTES = 15;
const MAX_TRIES = 5;
const RESEND_SECONDS = 60;
const SENDS_PER_HOUR = 5;

interface ResetRow {
  user_id: number;
  code_hash: string | null;
  expires_at: string | null;
  attempts: number;
  sent_at: string | null;
  sends: number;
  window_start: string | null;
}

// its table, password_resets, is made with the others in lib/accounts.ts (HOME_SCHEMA)

const rowOf = (userId: number) => homeDb().prepare("SELECT * FROM password_resets WHERE user_id = ?").get(userId) as ResetRow | undefined;

function codeHash(userId: number, code: string): string {
  const secret = process.env.FOUNDERLINE_SESSION_SECRET ?? "";
  if (secret.length < 32) throw new Error("FOUNDERLINE_SESSION_SECRET is missing or too short");
  return crypto.createHmac("sha256", secret).update(`password-reset-v1:${userId}:${code}`).digest("hex");
}

const sameHash = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// ---------------------------------------------------------------- sending the code

export class ResetMailError extends Error {}

interface Sender {
  address: string;
  password: string;
}

/** A connected Gmail to send from: the person's own first, then an owner's. */
function senderFor(user: UserRow): Sender | null {
  const owners = listUsers().filter((u) => u.role === "admin" && u.status === "active" && u.id !== user.id);
  for (const u of [user, ...owners]) {
    try {
      const s = runAs(tenantOf(u), () => ({ address: gmailAddress(), password: gmailPassword() ?? "" }));
      if (s.address && s.password) return s;
    } catch {
      // that account's database or key couldn't be read: try the next one
    }
  }
  return null;
}

async function sendCode(user: UserRow, code: string): Promise<void> {
  const from = senderFor(user);
  if (!from) throw new ResetMailError("No Gmail is connected in ColdDoor to send the code from.");
  const nodemailer = (await import("nodemailer")).default;
  // GMAIL_SMTP_HOST/PORT only for local tests against a stand-in mail server
  const port = Number(process.env.GMAIL_SMTP_PORT || 465);
  const transport = nodemailer.createTransport({
    host: process.env.GMAIL_SMTP_HOST || "smtp.gmail.com",
    port,
    secure: port === 465,
    auth: { user: from.address, pass: from.password },
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
  try {
    await transport.sendMail({
      from: { name: "ColdDoor", address: from.address },
      to: user.email,
      subject: `${spaced} is your ColdDoor code`,
      text: [
        `Hi${user.name ? ` ${user.name.split(" ")[0]}` : ""},`,
        "",
        `Your code to set a new ColdDoor password: ${spaced}`,
        "",
        `It works for ${CODE_MINUTES} minutes. If you didn't ask for it, ignore this email: your password stays the same.`,
        "",
        "ColdDoor",
      ].join("\n"),
      html: `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:15px;color:#1c1917;line-height:1.5">
<p>Hi${user.name ? ` ${escapeHtml(user.name.split(" ")[0])}` : ""},</p>
<p>Your code to set a new ColdDoor password:</p>
<p style="font-size:30px;font-weight:700;letter-spacing:6px;margin:8px 0 16px">${spaced}</p>
<p style="color:#57534e">It works for ${CODE_MINUTES} minutes. If you didn't ask for it, ignore this email: your password stays the same.</p>
<p style="color:#57534e">ColdDoor</p></div>`,
    });
  } catch (e) {
    console.error("[reset] sending the code failed:", (e as Error).message);
    throw new ResetMailError("The email with your code couldn't be sent.");
  } finally {
    transport.close();
  }
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---------------------------------------------------------------- the two steps

/**
 * Step 1: email a code. Returns "sent" for unknown emails too (nothing is sent), "wait" if one
 * went out in the last minute or the hourly limit is used up, or throws ResetMailError.
 */
export async function requestReset(email: string): Promise<"sent" | "wait"> {
  const user = findUserByEmail(email);
  if (!user || user.status !== "active") return "sent";
  const at = (ms: number) => new Date(Date.now() + ms).toISOString();
  const now = at(0);
  const hourAgo = at(-3_600_000);
  // The turn is taken before the email goes, in one step: asked for ten times in the same moment, one goes.
  const turn = homeDb()
    .prepare(
      `INSERT INTO password_resets (user_id, attempts, sent_at, sends, window_start) VALUES (?, 0, ?, 1, ?)
       ON CONFLICT(user_id) DO UPDATE SET sent_at = excluded.sent_at,
         sends = CASE WHEN window_start > ? THEN sends + 1 ELSE 1 END,
         window_start = CASE WHEN window_start > ? THEN window_start ELSE excluded.window_start END
       WHERE (sent_at IS NULL OR sent_at <= ?) AND (window_start IS NULL OR window_start <= ? OR sends < ?)`,
    )
    .run(user.id, now, now, hourAgo, hourAgo, at(-RESEND_SECONDS * 1000), hourAgo, SENDS_PER_HOUR);
  if (!turn.changes) return "wait";

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  try {
    await sendCode(user, code);
  } catch (e) {
    // it didn't go: the turn is given back, so they can ask again at once (a code from before stays good)
    homeDb().prepare("UPDATE password_resets SET sent_at = NULL, sends = MAX(sends - 1, 0) WHERE user_id = ? AND sent_at = ?").run(user.id, now);
    throw e;
  }
  homeDb().prepare("UPDATE password_resets SET code_hash = ?, expires_at = ?, attempts = 0 WHERE user_id = ?").run(codeHash(user.id, code), at(CODE_MINUTES * 60_000), user.id);
  return "sent";
}

const TROUBLE = "reset_mail_trouble";

/** What /api/forgot does once it has answered: the outcome is for the owner, never for whoever asked. */
export async function sendResetCode(email: string): Promise<void> {
  try {
    const before = appSetting(TROUBLE, "");
    if ((await requestReset(email)) === "sent" && before && findUserByEmail(email)) setAppSetting(TROUBLE, "");
  } catch (e) {
    console.error("[reset] request failed:", (e as Error).message.slice(0, 200));
    setAppSetting(TROUBLE, new Date().toISOString());
  }
}

/** Since when codes haven't been going out, or null (for the Admin page). */
export const resetTrouble = (): string | null => appSetting(TROUBLE, "") || null;

export const RESET_MESSAGES = {
  code: "That code isn't right. Check the email and try again.",
  expired: "That code has run out (or was tried too many times). Ask for a new one.",
  email: "Enter the email you signed up with.",
} as const;
export type ResetError = keyof typeof RESET_MESSAGES | "weak";

/** Step 2: the code and a new password. Success ends every other session and unlocks the account. */
export function completeReset(email: string, code: string, password: string): { user: UserRow } | { error: ResetError; detail?: string } {
  const user = findUserByEmail(email);
  if (!email.trim()) return { error: "email" };
  const row = user ? rowOf(user.id) : undefined;
  if (!user || user.status !== "active" || !row?.code_hash) return { error: "expired" };
  if (!row.expires_at || Date.parse(row.expires_at) < Date.now() || row.attempts >= MAX_TRIES) return { error: "expired" };
  const weak = passwordProblem(password);
  if (weak) return { error: "weak", detail: weak };

  // the try is counted before the code is looked at: many sent in the same moment share the same five
  const mine = homeDb().prepare("UPDATE password_resets SET attempts = attempts + 1 WHERE user_id = ? AND code_hash = ? AND attempts < ?").run(user.id, row.code_hash, MAX_TRIES);
  if (!mine.changes) return { error: "expired" };
  const typed = code.replace(/\D/g, "");
  if (typed.length !== 6 || !sameHash(codeHash(user.id, typed), row.code_hash)) return { error: "code" };
  // one use: take the code away before changing anything
  const used = homeDb().prepare("UPDATE password_resets SET code_hash = NULL, expires_at = NULL WHERE user_id = ? AND code_hash = ?").run(user.id, row.code_hash);
  if (!used.changes) return { error: "expired" };
  const strangers = !user.email_proved_at && user.google_sub && user.google_email?.toLowerCase() !== user.email.toLowerCase();
  homeDb()
    .prepare(
      `UPDATE users SET password_hash = ?, session_version = session_version + 1, failed_logins = 0, locked_until = NULL,
         email_proved_at = COALESCE(email_proved_at, ?)${strangers ? ", google_sub = NULL, google_email = NULL" : ""} WHERE id = ?`,
    )
    .run(hashPassword(password), new Date().toISOString(), user.id);
  dropExtensionKeys(user.id); // the browser extension connects again
  forgetUser(user.id);
  const fresh = findUserByEmail(email);
  return fresh ? { user: fresh } : { error: "expired" };
}
