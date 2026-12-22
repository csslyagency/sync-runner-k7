import { gmailAddress } from "./gmail-account";
import { mailboxPause, pauseMailbox } from "./mailbox-ledger";
import { putSetting, setting } from "./settings";

/**
 * Gmail's own sending limit (22 Dec 2026). When a Gmail account has sent too much in a rolling 24
 * hours, Gmail still accepts an email and then bounces it back from mailer-daemon with "You have
 * reached a limit for sending mail. Your message was not sent." That isn't a bad address: the
 * address is fine and nothing went out. Google lifts the block within 1 to 24 hours, and people
 * report that more tries meanwhile can make it last longer. So ColdDoor sends nothing from that
 * Gmail for 24 hours after such a notice, plans the waiting emails after that, and never marks the
 * address as one that bounces. (support.google.com/mail/answer/22839)
 * The limit is the mailbox's, not the workspace's: when the same Gmail also sends for a contractor or
 * freelance workspace, a notice met in one place stops it in all of them (lib/mailbox-ledger.ts).
 */

export const LIMIT_PAUSE_MS = 24 * 3_600_000;

/** What ColdDoor writes on an email Gmail refused because of the limit. */
export const LIMIT_NOTE =
  "Not sent: your Gmail had reached its daily sending limit (the address is fine). Gmail lets you send again within 24 hours; to send this one, write to them yourself from Gmail then.";

/** Notices that say the account's sending limit was reached, not that the address is wrong. */
const LIMIT_TEXT =
  /reached a limit for sending mail|daily user sending (quota|limit)|sending (quota|limit) (was |has been )?(exceeded|reached)|exceeded (your|the) (daily )?(sending|message) (limit|quota)|\b5\.4\.5\b/i;

/** The readable text of the start of a notice: quoted-printable and base64 parts decoded. */
export function noticeText(raw: string): string {
  const qp = raw.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  const decoded: string[] = [qp];
  // base64 bodies: runs of long base64 lines
  for (const block of qp.match(/(?:^[A-Za-z0-9+/]{40,}={0,2}\r?\n?){2,}/gm) ?? []) {
    try {
      decoded.push(Buffer.from(block.replace(/\s+/g, ""), "base64").toString("utf8"));
    } catch {
      // not base64 after all
    }
  }
  return decoded.join("\n");
}

/** "Not delivered yet": Gmail keeps trying for days, and says so again if it fails for good. */
const DELAY_TEXT = /delivery status notification \(delay\)|^action:\s*delayed\b|\bwill (keep trying|retry)\b[^.\n]{0,40}\b(hours?|days?)\b|temporary problem delivering/im;
const FAILED_TEXT = /delivery status notification \(failure\)|^action:\s*failed\b/im;

/** "limit": the account's sending limit; "delay": nothing is wrong yet; "bounce": the address (or its server) refused it. */
export function noticeKind(raw: string): "limit" | "bounce" | "delay" {
  const t = noticeText(raw);
  if (LIMIT_TEXT.test(t)) return "limit";
  return DELAY_TEXT.test(t) && !FAILED_TEXT.test(t) ? "delay" : "bounce";
}

/** Until when this Gmail sends nothing (a limit notice less than 24 hours old), or null. */
export function gmailLimitUntil(at = Date.now()): number | null {
  const own = Date.parse(setting("gmail_limit_until") ?? "");
  const t = Math.max(Number.isFinite(own) ? own : 0, mailboxPause(gmailAddress(), at) ?? 0);
  return t > at ? t : null;
}

/** A limit notice arrived: nothing goes out until 24 hours after it (the later one wins). */
export function noteGmailLimit(noticeAt: string): void {
  const until = Date.parse(noticeAt) + LIMIT_PAUSE_MS;
  if (!Number.isFinite(until)) return;
  const current = Date.parse(setting("gmail_limit_until") ?? "");
  if (!Number.isFinite(current) || until > current) putSetting("gmail_limit_until", new Date(until).toISOString());
  pauseMailbox(gmailAddress(), until);
}
