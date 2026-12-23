import { mailboxKey } from "../mailbox-key";
import { asksToMeet, INFO, isReceipt, OOO, POSITIVE, REJECTION } from "../replies";
import { bareSubject, FREEMAIL, isAutomatic } from "../reply-headers";
import { isCompanyHost } from "../text";
import type { MatchedBy, WorkReplyKind } from "./reply-kinds";

/**
 * Which letter an email answers, and what kind of answer it is. Rules only, no database and no mail
 * server, so each can be tried with made-up messages (tests/work-replies.test.ts).
 */

// ---------------------------------------------------------------- which letter

/** A letter that went out, as far as finding its answers needs it. */
export interface Letter {
  id: number;
  to: string;
  subject: string;
  messageId: string | null;
  /** Gmail's own number for the conversation; "": looked for, and not known */
  thread: string | null;
  sentAt: string;
}

export interface Message {
  uid: number;
  from: string;
  name: string;
  at: string;
  subject: string;
  headers: Record<string, string>;
  messageId: string | null;
  thread: string | null;
  /** Gmail has it under Sent: it's from you, whatever address it shows */
  mine: boolean;
}

export interface Match {
  message: Message;
  /** null: it could be about one of `maybe`, and only you can tell */
  letter: Letter | null;
  by: MatchedBy;
  maybe: number[];
  automatic: boolean;
}

const idsIn = (s: string | undefined): string[] => (s ?? "").match(/<[^<>\s]{1,300}>/g)?.map((x) => x.toLowerCase()) ?? [];
/** The emails a message answers, by their Message-IDs in lower case: the one it's a reply to, and the last 30 before that. */
export const refsOf = (m: Pick<Message, "headers">): string[] => [...new Set([...idsIn(m.headers["in-reply-to"]), ...idsIn(m.headers["references"]).slice(-30)])];

/** What else went out of the same mailbox: your job search's emails and other workspaces'. */
export interface Others {
  /** did they write to this person? Then a new email from them may be about that */
  wroteTo(address: string): boolean;
  /** is this Message-ID one of theirs? Then an answer to it is theirs too */
  sent(messageId: string): boolean;
}
const NOBODY_ELSE: Others = { wroteTo: () => false, sent: () => false };
/** The company's domain in an address, or "" where people of many companies have theirs (Gmail, a hiring platform). */
export const companyDomain = (a: string): string => {
  const d = a.split("@")[1]?.trim().toLowerCase() ?? "";
  return d && !FREEMAIL.test(d) && isCompanyHost(d) ? d : "";
};
/** Newsletters and lists: never an answer, unless they're in the letter's own thread. */
const isBulk = (h: Record<string, string>) => Boolean(h["list-id"] || h["list-unsubscribe"]) || /^(bulk|list|junk)$/i.test(h["precedence"] ?? "");

/**
 * Says for each message which letter it answers. Certain: it names the letter (In-Reply-To or
 * References) or sits in its Gmail conversation. Good enough: a new email from the very address, or
 * from the same company with the letter's subject. Anything else that could be about a letter is left
 * for you to say, and what isn't about any is dropped here, unseen. `mine`: your own addresses.
 */
export function matchLetters(letters: Letter[], messages: Message[], mine: (address: string) => boolean, others: Others = NOBODY_ELSE): Match[] {
  const byId = new Map(letters.filter((l) => l.messageId).map((l) => [l.messageId!.trim().toLowerCase(), l]));
  const out: Match[] = [];
  const newest = (list: Letter[]) => [...list].sort((a, b) => b.sentAt.localeCompare(a.sentAt) || b.id - a.id);
  for (const m of [...messages].sort((a, b) => a.at.localeCompare(b.at))) {
    if (m.mine || mine(m.from) || /^(mailer-daemon|postmaster)@/i.test(m.from)) continue;
    const before = letters.filter((l) => l.sentAt < m.at);
    if (!before.length) continue;
    const refs = refsOf(m);
    const automatic = isAutomatic(m.headers, m.subject);
    const say = (letter: Letter | null, by: MatchedBy, maybe: Letter[] = []) => void out.push({ message: m, letter, by, maybe: maybe.map((l) => l.id), automatic });

    const inThread = newest(before.filter((l) => refs.some((r) => byId.get(r) === l) || (l.thread && l.thread === m.thread)));
    if (inThread.length) {
      say(inThread[0], "thread");
      continue;
    }
    // it answers one of your job search's emails, or another workspace's: that's where it belongs
    if (isBulk(m.headers) || refs.some((r) => others.sent(r))) continue;
    // it answers an email that isn't one of these letters: one you wrote yourself, or another workspace's
    const answersAnother = refs.length > 0;
    const key = mailboxKey(m.from);
    const toThem = newest(before.filter((l) => mailboxKey(l.to) === key));
    if (toThem.length) {
      if (!answersAnother && !others.wroteTo(m.from)) say(toThem[0], "address");
      // a machine's answer to who knows what helps nobody
      else if (!automatic) say(null, "unsure", toThem);
      continue;
    }
    const domain = companyDomain(m.from);
    if (!domain) continue;
    const company = newest(before.filter((l) => companyDomain(l.to) === domain));
    if (!company.length || answersAnother) continue;
    const theirs = bareSubject(m.subject);
    const same = company.filter((l) => {
      const ours = bareSubject(l.subject);
      return ours.length >= 6 && theirs.length >= 6 && (theirs.includes(ours) || ours.includes(theirs));
    });
    if (same.length === 1) say(same[0], "subject");
    else if (!automatic) say(null, "unsure", same.length ? same : company);
  }
  return out;
}

/** Your own later messages in a letter's conversation: you've answered since. The last one of each. */
export function ownAnswers(letters: Letter[], messages: Message[], mine: (address: string) => boolean): Map<number, string> {
  const out = new Map<number, string>();
  for (const m of messages) {
    if (!m.mine && !mine(m.from)) continue;
    const refs = new Set(refsOf(m));
    for (const l of letters) {
      if (m.at <= l.sentAt || (l.messageId !== null && m.messageId?.toLowerCase() === l.messageId.toLowerCase())) continue;
      if (!((l.thread && l.thread === m.thread) || (l.messageId && refs.has(l.messageId.toLowerCase())))) continue;
      if (m.at > (out.get(l.id) ?? "")) out.set(l.id, m.at);
    }
  }
  return out;
}

// ---------------------------------------------------------------- what kind

const DECLINED =
  /\b(went with (someone else|another|a different)|(chosen|selected|hired|found) (someone else|another (freelancer|agency|contractor|developer|designer|candidate|team))|not interested|no (budget|need) (for|at)|(project|role|position) (is |has been |was )?(on hold|cancell?ed|put on hold|closed)|already (hired|found|filled|have someone)|(please )?(remove me|stop (emailing|contacting)|don'?t (email|contact)))\b/i;
const ACCEPTED =
  /\b((like|love|want|happy|ready|decided) to (go ahead|move forward|proceed|work) with (you|your)|let'?s (go ahead|get started|do (this|it))|you('re| are) hired|we (accept(ed)?|approved?|have (accepted|approved)) your (proposal|quote|offer|estimate|application)|your (proposal|quote|offer|estimate) (is|has been|was) (accepted|approved)|(send|share) (over )?(the|your|a) (contract|agreement|invoice)|(pleased|happy|delighted) to offer you|offer letter)\b/i;
const NEGOTIATION =
  /\b((lower|reduce|come down on|bring down|negotiate|match|better|best) (on )?(the |your )?(price|rate|quote|cost|fee|offer)|a? ?discount|counter[- ]?offer|(our|the|my) budget is|(over|above|beyond|outside|within) (our|the|my) budget|budget is (limited|tight|only|around|closer)|could you do it for)\b/i;
const PRICING =
  /\b(how much (would|will|do|does|is|are)|what (would|will|does|do) (it|this|that|you) (cost|charge)|what('s| is| are) your (rate|rates|price|pricing|hourly|daily|day rate|fee|fees)|(send|share|give) (me |us )?(a |an |your )?(quote|estimate|rates?|pricing|price list|ballpark)|(hourly|daily|day|monthly) rate|ballpark (figure|number|estimate|price))\b/i;

/** What kind of answer it is. When it says both yes and no, it's yours to sort. */
export function classifyWorkReply(subject: string, text: string, automatic = false): WorkReplyKind {
  const t = `${subject}\n${text}`.slice(0, 4000);
  if (OOO.test(t) && (automatic || OOO.test(subject) || text.length < 600)) return "ooo";
  const no = REJECTION.test(t) || DECLINED.test(t);
  const yes = ACCEPTED.test(t);
  // a "no" is a "no", also when a form letter says it
  if (!no && (automatic || (isReceipt(t) && !yes))) return "auto";
  if (no && yes) return "other";
  if (no) return "declined";
  if (yes) return "accepted";
  if (asksToMeet(t)) return "meeting";
  if (NEGOTIATION.test(t)) return "negotiation";
  if (PRICING.test(t)) return "pricing";
  if (INFO.test(t)) return "info";
  if (POSITIVE.test(t)) return "interested";
  return "other";
}
