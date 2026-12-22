import type { ImapFlow } from "imapflow";
import { noticesOf, textsOf, type Notice } from "../gmail";
import { allMail, GmailError, withGmail } from "../gmail-imap";
import { bareSubject, parseHeaders, REPLY_HEADERS } from "../reply-headers";
import { cleanControl } from "../text";
import { companyDomain, type Letter, type Message } from "./reply-rules";

/**
 * Looking for answers in a mailbox: read-only, and only at messages from the people and companies
 * these letters went to, in the letters' own Gmail conversations, and Gmail's notices about mail that
 * came back. Nothing is marked read, moved or deleted, and no other message is opened.
 *
 * It goes on where it stopped: Gmail numbers every message (its UID), so only what's newer than the
 * last look is searched. A letter that wasn't looked for before gets a look back to the day it was
 * sent, and so does everything when Gmail starts its numbers over (another UIDVALIDITY) or the
 * mailbox was connected anew.
 */

const DAY = 86_400_000;
/** Headers read in one look; more than this is only met on a first look at a very busy company. */
const MOST = 400;
/** Texts read in one look, the newest: each is a download of its own. */
const MOST_TEXTS = 120;

export interface Cursor {
  validity: string;
  uid: number;
}

/** A letter's own copy in Sent mail. */
export interface Located {
  messageId: string | null;
  /** "": it isn't there */
  thread: string;
  at: string | null;
}

export interface Look {
  /** the letters that were looked up in Sent mail this time */
  located: Map<number, Located>;
  messages: Message[];
  notices: Notice[];
  /** the text of those that were asked for, by uid (at most 120, the last ones asked for) */
  texts: Map<number, string>;
  cursor: Cursor;
  /** there was more than one look reads: the oldest were left out */
  cut: boolean;
}

const plain = /^[^\s@"()<>,;:\\{}]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/i;
const inTens = <T>(list: T[], n: number): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const gmailDay = (t: number): string => {
  const d = new Date(t);
  return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
};

type Search = (q: Parameters<ImapFlow["search"]>[0]) => Promise<number[]>;

/**
 * Finds letters in Sent mail that weren't looked up yet, at most 60 a time: for Gmail's number of their
 * conversation, and for the Message-ID and the real time of one you sent yourself. Yours counts only
 * when it's the only email to that person around then, or has the same subject.
 */
async function locate(c: ImapFlow, search: Search, letters: Letter[]): Promise<Map<number, Located>> {
  const out = new Map<number, Located>();
  for (const l of letters.filter((x) => x.thread === null).slice(0, 60)) {
    const id = /^<([^<>\s"\\()]+)>$/.exec(l.messageId ?? "")?.[1];
    const sent = Date.parse(l.sentAt);
    const uids = id ? await search({ gmraw: `in:sent rfc822msgid:${id}` }) : plain.test(l.to) ? await search({ gmraw: `in:sent to:${l.to.toLowerCase()} after:${gmailDay(sent - 14 * DAY)}` }) : [];
    const copies: (Located & { subject: string })[] = [];
    if (uids.length)
      for await (const m of c.fetch(uids.slice(-20), { uid: true, envelope: true, internalDate: true, threadId: true }, { uid: true })) {
        const at = m.internalDate ? new Date(m.internalDate).toISOString() : null;
        if (id || (at && Date.parse(at) < sent + DAY)) copies.push({ messageId: m.envelope?.messageId?.trim() || null, thread: m.threadId ?? "", at, subject: bareSubject(m.envelope?.subject ?? "") });
      }
    const same = copies.filter((x) => x.subject === bareSubject(l.subject));
    const it = same.at(-1) ?? (copies.length === 1 ? copies[0] : null);
    out.set(l.id, it ? { messageId: it.messageId, thread: it.thread, at: it.at } : { messageId: null, thread: "", at: null });
  }
  return out;
}

/**
 * One sign-in, one look. `fresh`: letters that were never looked for. `wanted` picks, from the headers,
 * the messages whose own words are needed: no other text is downloaded.
 */
export async function lookForAnswers(
  box: { address: string; password: string },
  known: Letter[],
  fresh: ReadonlySet<number>,
  was: Cursor | null,
  wanted: (letters: Letter[], messages: Message[], validity: string) => number[],
): Promise<Look> {
  return withGmail(async (c) => {
    const lock = await c.getMailboxLock(await allMail(c), { readOnly: true });
    try {
      const open = c.mailbox;
      if (!open) throw new GmailError("Gmail closed the mailbox before it could be read. Try again in a minute.");
      const validity = String(open.uidValidity);
      const last = was?.validity === validity ? was.uid : null;
      const search: Search = async (q) => (await c.search(q, { uid: true })) || [];
      if ((await search({ gmraw: `from:nobody-${Date.now()}@colddoor.invalid` })).length) throw new GmailError("Gmail's search found mail from an address nobody has, so its answers can't be trusted");

      const located = await locate(c, search, known);
      const letters = known.map((l): Letter => {
        const x = located.get(l.id);
        return x?.thread ? { ...l, messageId: l.messageId ?? x.messageId, thread: x.thread, sentAt: x.at && x.at < l.sentAt ? x.at : l.sentAt } : l;
      });

      const uids = new Set<number>();
      const noticeUids = new Set<number>();
      const look = async (list: Letter[], past: number | null) => {
        if (!list.length) return;
        // "123:*" also gives the newest message when there's nothing past 123
        const range = past === null ? {} : { uid: `${past + 1}:*` };
        const keep = (into: Set<number>, found: number[]) => found.forEach((u) => (past === null || u > past) && into.add(u));
        const after = `after:${gmailDay(Math.min(...list.map((l) => Date.parse(l.sentAt))) - DAY)}`;
        const from = [...new Set(list.flatMap((l) => [l.to.toLowerCase(), companyDomain(l.to)]).filter((x) => plain.test(x) || (x && !x.includes("@"))))];
        for (const some of inTens(from, 25)) keep(uids, await search({ ...range, gmraw: `from:(${some.join(" OR ")}) ${after}` }));
        const threads = [...new Set(list.map((l) => l.thread).filter((t): t is string => Boolean(t)))];
        for (const some of inTens(threads, 40)) keep(uids, await search({ ...range, or: some.map((threadId) => ({ threadId })) }));
        keep(noticeUids, await search({ ...range, gmraw: `from:(mailer-daemon OR postmaster) ${after}` }));
      };
      if (last === null) await look(letters, null);
      else {
        await look(letters.filter((l) => fresh.has(l.id)), null);
        await look(letters.filter((l) => !fresh.has(l.id)), last);
      }

      const list = [...uids].filter((u) => !noticeUids.has(u)).sort((a, b) => b - a);
      const messages: Message[] = [];
      if (list.length)
        for await (const m of c.fetch(list.slice(0, MOST), { uid: true, envelope: true, internalDate: true, labels: true, threadId: true, headers: REPLY_HEADERS }, { uid: true })) {
          const who = m.envelope?.from?.[0];
          const from = who?.address?.trim().toLowerCase();
          const when = m.internalDate ?? m.envelope?.date;
          if (!from || !when || !m.uid) continue;
          messages.push({
            uid: m.uid,
            from: from.slice(0, 254),
            name: cleanControl(who?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 120),
            at: new Date(when).toISOString(),
            subject: cleanControl(m.envelope?.subject ?? "").replace(/\s+/g, " ").trim().slice(0, 300),
            headers: parseHeaders(m.headers),
            messageId: m.envelope?.messageId?.trim().slice(0, 500) || null,
            thread: m.threadId ?? null,
            mine: m.labels?.has("\\Sent") ?? false,
          });
        }
      const notices = await noticesOf(c, [...noticeUids]);
      const texts = new Map<number, string>();
      for (const some of inTens(wanted(letters, messages, validity).slice(-MOST_TEXTS), 40)) for (const [u, t] of await textsOf(c, some)) texts.set(u, t);
      // as it was when the mailbox was opened: what came in meanwhile is met again next time, and known by its id
      const upTo = open.uidNext ? open.uidNext - 1 : Math.max(0, ...uids, ...noticeUids);
      return { located, messages, notices, texts, cursor: { validity, uid: Math.max(last ?? 0, upTo) }, cut: list.length > MOST };
    } finally {
      lock.release();
    }
  }, box);
}

/** The words of one message, by its Message-ID (you said which letter it answers). Null: it isn't there, or has no text. */
export async function readOne(box: { address: string; password: string }, messageId: string): Promise<string | null> {
  const id = /^<?([^<>\s"\\()]{1,480})>?$/.exec(messageId)?.[1];
  if (!id) return null;
  return withGmail(async (c) => {
    const lock = await c.getMailboxLock(await allMail(c), { readOnly: true });
    try {
      const found = (await c.search({ gmraw: `rfc822msgid:${id}` }, { uid: true })) || [];
      if (found.length !== 1) return null;
      return (await textsOf(c, found)).get(found[0]) || null;
    } finally {
      lock.release();
    }
  }, box);
}
