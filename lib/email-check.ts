import dns from "node:dns/promises";
import { now, parseJson } from "./db";
import { putSetting, setting } from "./settings";

/**
 * Is this address worth sending to? Checked before anything is planned (lib/mailer.ts) and before
 * automatic mode approves an email (lib/drafts.ts):
 * - well-formed, lower-cased, no "mailto:" or trailing dots;
 * - not a throwaway inbox (a short list of the common disposable-mail domains);
 * - its domain takes email: it has MX records, or at least an address (RFC 5321 falls back to
 *   the A record). Answers are kept for 7 days per domain; a DNS hiccup doesn't block anything.
 * - a confidence score from where the address came from: published in the post (90), on the
 *   company's site (85), confirmed by you (95), guessed from a name pattern (35). A guess is
 *   never more than a guess: a pattern that fits doesn't make the address real.
 */

const DISPOSABLE = new Set([
  "mailinator.com",
  "guerrillamail.com",
  "guerrillamail.net",
  "sharklasers.com",
  "10minutemail.com",
  "10minutemail.net",
  "tempmail.com",
  "temp-mail.org",
  "tempmailo.com",
  "throwawaymail.com",
  "yopmail.com",
  "yopmail.net",
  "getnada.com",
  "nada.email",
  "dispostable.com",
  "maildrop.cc",
  "mailnesia.com",
  "trashmail.com",
  "trashmail.de",
  "fakeinbox.com",
  "emailondeck.com",
  "mintemail.com",
  "mohmal.com",
  "moakt.com",
  "spamgourmet.com",
  "mytemp.email",
  "tempinbox.com",
  "burnermail.io",
  "inboxkitten.com",
  "mail.tm",
  "tmail.ws",
]);

/** Personal mailboxes: fine when the person published it in the post, not otherwise. */
const FREE_MAIL = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.in",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "yandex.com",
  "zoho.com",
  "rediffmail.com",
]);

const SYNTAX = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,}$/;

export function normalizeEmail(raw: string | null | undefined): string | null {
  const e = (raw ?? "")
    .trim()
    .replace(/^mailto:/i, "")
    .replace(/[.,;:)>\]]+$/, "")
    .replace(/^[<(\[]+/, "")
    .toLowerCase();
  if (e.length > 254 || !SYNTAX.test(e) || e.includes("..") || e.split("@")[0].length > 64) return null;
  return e;
}

const domainOf = (email: string) => email.split("@")[1] ?? "";
export const isDisposable = (email: string) => DISPOSABLE.has(domainOf(email));
export const isFreeMail = (email: string) => FREE_MAIL.has(domainOf(email));

const MX_DAYS = 7;
type MxCache = Record<string, { ok: boolean; at: string }>;

/** True: the domain takes email. False: it doesn't exist or has no mail server. Null: DNS didn't answer. */
export async function domainTakesMail(domain: string, { timeoutMs = 5000 }: { timeoutMs?: number } = {}): Promise<boolean | null> {
  const d = domain.toLowerCase();
  const cache = parseJson<MxCache>(setting("mx_cache"), {});
  const hit = cache[d];
  if (hit && Date.now() - Date.parse(hit.at) < MX_DAYS * 86_400_000) return hit.ok;
  const withTimeout = <T>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error("timeout")), timeoutMs))]);
  let ok: boolean | null;
  try {
    const mx = await withTimeout(dns.resolveMx(d));
    ok = mx.some((r) => r.exchange && r.exchange !== "."); // "." is a null MX: the domain takes no mail (RFC 7505)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOTFOUND" || code === "ENODATA") {
      // no MX: mail may still go to the domain's own address, if it has one
      try {
        ok = (await withTimeout(dns.resolve4(d))).length > 0;
      } catch (e2) {
        const c2 = (e2 as NodeJS.ErrnoException).code;
        ok = c2 === "ENOTFOUND" || c2 === "ENODATA" ? false : null;
      }
    } else ok = null; // timeout or server failure: don't decide on a hiccup
  }
  if (ok !== null) {
    cache[d] = { ok, at: now() };
    // keep the cache small: the 500 most recent domains
    const entries = Object.entries(cache).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, 500);
    putSetting("mx_cache", JSON.stringify(Object.fromEntries(entries)));
  }
  return ok;
}

export interface EmailVerdict {
  email: string | null;
  /** 0–100 */
  confidence: number;
  /** false: never send to it (malformed, throwaway, or the domain takes no mail) */
  sendable: boolean;
  reasons: string[];
  /** its mail server didn't answer just now: worth asking again later, not a verdict on the address */
  unanswered?: boolean;
}

/** What a card says while a domain's mail server doesn't answer, and what that takes off the confidence. */
export const NO_ANSWER = "the mail server couldn't be checked just now";
export const NO_ANSWER_COSTS = 10;

const BY_STATUS: Record<string, number> = { verified: 95, public: 90, site: 85, guess: 35, none: 0 };

/** How sure ColdDoor is that this address reaches the right person. */
export async function checkEmail(raw: string | null | undefined, status: string | null | undefined, { mx = true }: { mx?: boolean } = {}): Promise<EmailVerdict> {
  const email = normalizeEmail(raw);
  if (!email) return { email: null, confidence: 0, sendable: false, reasons: ["the address isn't a valid email"] };
  const reasons: string[] = [];
  let unanswered = false;
  let confidence = BY_STATUS[status ?? "none"] ?? 50;
  reasons.push(
    status === "public"
      ? "published in the post"
      : status === "site"
        ? "found on the company's site"
        : status === "verified"
          ? "confirmed by you"
          : status === "guess"
            ? "guessed from a name pattern"
            : "source unknown",
  );
  if (isDisposable(email)) return { email, confidence: 0, sendable: false, reasons: ["a throwaway inbox"] };
  if (isFreeMail(email) && status !== "public" && status !== "verified") {
    confidence = Math.min(confidence, 40);
    reasons.push("a personal mailbox the person didn't publish");
  }
  if (mx) {
    const ok = await domainTakesMail(email.split("@")[1]);
    if (ok === false) return { email, confidence: 0, sendable: false, reasons: [`${email.split("@")[1]} takes no email (no mail server)`] };
    if (ok === null) {
      unanswered = true;
      confidence -= NO_ANSWER_COSTS;
      reasons.push(NO_ANSWER);
    } else reasons.push("its domain takes email");
  }
  return { email, confidence: Math.max(0, Math.min(100, confidence)), sendable: true, reasons, ...(unanswered ? { unanswered } : {}) };
}
