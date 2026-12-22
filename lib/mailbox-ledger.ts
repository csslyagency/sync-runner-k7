import crypto from "node:crypto";
import { homeDb } from "./accounts";
import { mailboxKey } from "./mailbox-key";
import { multiUser } from "./tenant";

/**
 * One mailbox, one record of what client work sent from it (23 Dec 2026).
 *
 * The same Gmail can be chosen in more than one place: the job search's own Gmail for a contractor's
 * applications, or one business address in two workspaces. Each workspace keeps its emails in its own
 * database, so none of them could see that the mailbox had used up its day, was paused by Gmail, or
 * had already written to that person. These two tables, in the accounts database, say so. Both
 * addresses are kept only as keyed hashes, with a time and a state: no name, no subject, nothing that
 * says what the work was. Whoever asks learns "this mailbox already wrote to that address", never
 * which workspace did or why.
 *
 * Regular Jobs' own emails aren't copied here: client work that uses that Gmail asks that person's
 * own Regular Jobs workspace (lib/freelance/mailbox.ts).
 */

export type LedgerState = "planned" | "sending" | "sent" | "bounced";

type GlobalWithLedger = typeof globalThis & { __flMailSalt?: { url: string; salt: string }; __flMailPause?: Map<string, { at: number; until: number | null }> };
const g = globalThis as GlobalWithLedger;

/** The key of the hashes: made once, kept in the accounts database, so the website and the scheduled runs hash alike. */
function salt(): string {
  const url = process.env.FOUNDERLINE_HOME_DB_URL ?? "";
  if (g.__flMailSalt?.url === url) return g.__flMailSalt.salt;
  homeDb().prepare(`INSERT INTO app_settings ("key", value) VALUES ('mailbox_salt', ?) ON CONFLICT ("key") DO NOTHING`).run(crypto.randomBytes(32).toString("hex"));
  const r = homeDb().prepare(`SELECT value FROM app_settings WHERE "key" = 'mailbox_salt'`).get() as { value: string };
  g.__flMailSalt = { url, salt: r.value };
  return r.value;
}

const hash = (what: "from" | "to", address: string): string => crypto.createHmac("sha256", salt()).update(`${what}:${mailboxKey(address)}`).digest("hex").slice(0, 40);
const on = (address: string): boolean => multiUser() && address.includes("@");

/** Writes down one email of client work, before it goes and after. `ref` names it for good: "w<workspace>:<send>". */
export function noteMailboxSend(ref: string, m: { from: string; to: string; at: string; state: LedgerState }): void {
  if (!on(m.from)) return;
  homeDb()
    .prepare(
      `INSERT INTO mailbox_sends (ref, mailbox, recipient, at, state) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (ref) DO UPDATE SET mailbox = excluded.mailbox, recipient = excluded.recipient, at = excluded.at, state = excluded.state`,
    )
    .run(ref, hash("from", m.from), hash("to", m.to), m.at, m.state);
}

/** It never went out (taken back, refused): the mailbox didn't write to them after all. */
export function forgetMailboxSend(ref: string): void {
  if (multiUser()) homeDb().prepare("DELETE FROM mailbox_sends WHERE ref = ?").run(ref);
}

/** When client work sent from this mailbox, or is going to, from `since` on: what its daily limit counts. */
export function mailboxTimes(address: string, since: number): number[] {
  if (!on(address)) return [];
  const rows = homeDb().prepare("SELECT at FROM mailbox_sends WHERE mailbox = ? AND at > ? ORDER BY at").all(hash("from", address), new Date(since).toISOString()) as { at: string }[];
  return rows.map((r) => Date.parse(r.at)).filter(Number.isFinite);
}

/** Which of these addresses client work already wrote to from this mailbox, or is about to (in lower case). `except`: this email itself. */
export function mailboxWroteTo(address: string, to: string[], except = ""): Set<string> {
  const list = [...new Set(to.map((a) => a.trim().toLowerCase()).filter((a) => a.includes("@")))];
  if (!on(address) || !list.length) return new Set();
  const by = new Map(list.map((a) => [hash("to", a), a]));
  const rows = homeDb()
    .prepare("SELECT DISTINCT recipient FROM mailbox_sends WHERE mailbox = ? AND recipient IN (SELECT value FROM json_each(?)) AND ref <> ?")
    .all(hash("from", address), JSON.stringify([...by.keys()]), except) as { recipient: string }[];
  const hit = new Set(rows.map((r) => r.recipient));
  return new Set(list.filter((a) => hit.has(hash("to", a))));
}

/** What client work sent from this mailbox in the last week, and how many of those sent since `from` bounced. */
export function mailboxBounces(address: string, from: number): { sent: number; bad: number } {
  if (!on(address)) return { sent: 0, bad: 0 };
  const r = homeDb()
    .prepare("SELECT COUNT(*) AS sent, COALESCE(SUM(state = 'bounced' AND at > ?), 0) AS bad FROM mailbox_sends WHERE mailbox = ? AND at > ? AND at <= ? AND state IN ('sent', 'bounced')")
    .get(new Date(from).toISOString(), hash("from", address), new Date(Date.now() - 7 * 86_400_000).toISOString(), new Date().toISOString()) as { sent: number; bad: number };
  return { sent: Number(r.sent), bad: Number(r.bad) };
}

/** Gmail said this account has reached its limit: nothing goes from it until then, whoever asks. */
export function pauseMailbox(address: string, until: number): void {
  if (!on(address) || !Number.isFinite(until)) return;
  homeDb()
    .prepare("INSERT INTO mailbox_pauses (mailbox, until) VALUES (?, ?) ON CONFLICT (mailbox) DO UPDATE SET until = MAX(until, excluded.until)")
    .run(hash("from", address), new Date(until).toISOString());
  g.__flMailPause?.clear();
}

/** Until when this mailbox is paused, or null. Asked again after 15 seconds: planning a day's emails asks for each. */
export function mailboxPause(address: string, at = Date.now()): number | null {
  if (!on(address)) return null;
  const memo = (g.__flMailPause ??= new Map());
  const key = `${process.env.FOUNDERLINE_HOME_DB_URL}|${mailboxKey(address)}`;
  let hit = memo.get(key);
  if (!hit || Date.now() - hit.at > 15_000) {
    const r = homeDb().prepare("SELECT until FROM mailbox_pauses WHERE mailbox = ?").get(hash("from", address)) as { until: string } | undefined;
    hit = { at: Date.now(), until: r ? Date.parse(r.until) : null };
    memo.set(key, hit);
  }
  return hit.until !== null && hit.until > at ? hit.until : null;
}
