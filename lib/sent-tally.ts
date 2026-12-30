import type { ImapFlow } from "imapflow";
import { dayStart } from "./day";
import { db, parseJson } from "./db";
import { mailboxLetters } from "./mailbox-ledger";
import { gmailAddress } from "./gmail-account";
import { putSetting, setting } from "./settings";

/**
 * ColdDoor's own count of today, held against your Gmail's Sent mail (30 Dec 2026). Each time replies are
 * read, today's Sent mail is read too (addresses, times and Message-IDs, no text), so the Dashboard's
 * number is one Gmail agrees with: an email marked sent that isn't there isn't counted, and what you
 * sent yourself is shown beside it. Nothing is changed in the mailbox, and no email's status changes here.
 */
export interface Tally {
  /** when Gmail was asked, and the start of the day it was asked about */
  at: string;
  day: string;
  /** in Sent mail today, of any kind */
  inGmail: number;
  /** …of which this job search sent, and your client work */
  mine: number;
  work: number;
  /** emails marked sent here that Sent mail doesn't have */
  missing: number[];
}
const KEY = "gmail_tally";
/** A copy may take a moment to show up in Sent mail. */
const SETTLE_MS = 10 * 60_000;
const MOST = 400;

const plain = (id: string | null | undefined): string => (id ?? "").trim().toLowerCase();

/** Reads today's Sent mail over a connection that has All Mail open. */
export async function tallyIn(c: ImapFlow, t = Date.now()): Promise<Tally> {
  const day = dayStart(t);
  const found = ((await c.search({ gmraw: `in:sent after:${Math.floor(day / 1000)}` }, { uid: true })) || []).slice(-MOST);
  const there: { id: string; to: string[]; at: number }[] = [];
  if (found.length)
    for await (const m of c.fetch(found, { uid: true, envelope: true, internalDate: true }, { uid: true })) {
      const at = new Date(m.internalDate ?? m.envelope?.date ?? 0).getTime();
      if (at < day) continue;
      const all = [...(m.envelope?.to ?? []), ...(m.envelope?.cc ?? [])];
      there.push({ id: plain(m.envelope?.messageId), to: all.map((a) => plain(a.address)).filter(Boolean), at });
    }
  const rows = db()
    .prepare("SELECT id, message_id, lower(trim(to_email)) AS addr, sent_at FROM drafts WHERE provider = 'gmail' AND status IN ('sent','replied','interview','closed') AND sent_at >= ? AND sent_at <= ?")
    .all(new Date(day).toISOString(), new Date(t).toISOString()) as { id: number; message_id: string | null; addr: string | null; sent_at: string }[];
  const left = new Set(there);
  const missing: number[] = [];
  let mine = 0;
  for (const r of rows) {
    // by its Message-ID, else by its address: Gmail may give an email another ID
    const hit = [...left].find((m) => m.id && m.id === plain(r.message_id)) ?? [...left].find((m) => r.addr && m.to.includes(r.addr));
    if (hit) {
      left.delete(hit);
      mine++;
    } else if (found.length < MOST && t - Date.parse(r.sent_at) > SETTLE_MS) missing.push(r.id);
  }
  const work = mailboxLetters(gmailAddress(), [...left].map((m) => m.id).filter(Boolean)).size;
  const tally: Tally = { at: new Date(t).toISOString(), day: new Date(day).toISOString(), inGmail: there.length, mine, work, missing };
  putSetting(KEY, JSON.stringify(tally));
  return tally;
}

/** What Gmail said today, or null when it hasn't been asked since midnight. */
export function tallyToday(t = Date.now()): Tally | null {
  const r = parseJson<Tally | null>(setting(KEY), null);
  return r && r.day === new Date(dayStart(t)).toISOString() ? r : null;
}

/** Emails marked sent today that weren't in Sent mail when it was read. `start`: the day it's asked for. */
export function notInGmail(start: string): number[] {
  const r = parseJson<Tally | null>(setting(KEY), null);
  return r && r.day === start && Array.isArray(r.missing) ? r.missing : [];
}
