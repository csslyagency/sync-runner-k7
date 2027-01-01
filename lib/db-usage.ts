import { appSetting, setAppSetting, tursoUsage } from "./accounts";
import { parseJson } from "./db";

/**
 * How much of the database plan this month has used, by the provider's own count (30 Dec 2026). The free plan
 * has a limit of rows read a month, and past it every database answers nothing at all until the month is over.
 * The refresh used to add up only the rows it copied itself: that said 22 million on the day the real count
 * passed 500 million, so nothing slowed down. Now the website asks Turso (it has the key for that; the scheduled
 * runs don't), writes the answer down, and every run goes by it.
 */
export const READ_LIMIT = Number(process.env.FOUNDERLINE_READ_LIMIT || 500_000_000);
const KEY = "db_usage";
const HOUR = 3_600_000;
const ASK_EVERY = 30 * 60_000;

export interface DbUsage {
  /** when Turso was asked, and about which month ("2026-12") */
  at: string;
  month: string;
  read: number;
  written: number;
  /** the count as it stood when it was first asked on this UTC day: what today has used is counted from here */
  from?: { at: string; read: number };
  /** what the days before used, newest first (a week of them) */
  days?: { day: string; read: number }[];
}
/**
 * fine: as usual. careful: today has used more than its share of what's left, so the big copies are made less
 * often until tomorrow. last: nearly used up. stop: nothing in the background any more, so that what's left is
 * for the website and the emails that are planned.
 */
export type ReadLevel = "fine" | "careful" | "last" | "stop";
/** Of the month's limit: background work slows right down here, and ends here. */
const LAST_AT = 0.9;
const STOP_AT = 0.97;
export interface ReadPlan {
  level: ReadLevel;
  /** hours between two updates of every account, and between two looks for client work (0: as usual) */
  every: number;
  read: number | null;
  /** at this pace, by the end of the month */
  projected: number | null;
  /** when the count starts again */
  resets: string;
  /** what today has used, and its share of what's left; null while that isn't known */
  today: { used: number; share: number } | null;
}

/** Turso counts by the calendar month, in UTC. */
export const resetsAt = (t = Date.now()): string => {
  const d = new Date(t);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString();
};
const monthOf = (t: number): string => new Date(t).toISOString().slice(0, 7);

/** What was last written down; null when nothing is known about this month. */
export function knownUsage(t = Date.now()): DbUsage | null {
  const u = parseJson<DbUsage | null>(appSetting(KEY, ""), null);
  return u && u.month === monthOf(t) && Number.isFinite(u.read) ? u : null;
}

type GlobalWithAsk = typeof globalThis & { __flUsageAsked?: number };
/** Asks Turso and writes it down, at most every half hour. Only where the key is (the website); never a reason for anything to fail. */
export async function noteUsage(t = Date.now(), ask: typeof tursoUsage = tursoUsage): Promise<DbUsage | null> {
  const g = globalThis as GlobalWithAsk;
  if (g.__flUsageAsked && t - g.__flUsageAsked < ASK_EVERY && t >= g.__flUsageAsked) return knownUsage(t);
  g.__flUsageAsked = t;
  const had = knownUsage(t);
  if (had && t - Date.parse(had.at) < ASK_EVERY) return had;
  const x = await ask();
  if (!x) return had;
  const now = new Date(t).toISOString();
  const day = now.slice(0, 10);
  // the first count of a day closes the one before it; a new month starts from nothing
  const same = had?.from && had.from.at.slice(0, 10) === day;
  const from = same ? had!.from! : { at: now, read: x.rowsRead };
  const days = had?.from && !same ? [{ day: had.from.at.slice(0, 10), read: Math.max(0, x.rowsRead - had.from.read) }, ...(had.days ?? [])].slice(0, 7) : had?.days;
  const u: DbUsage = { at: now, month: monthOf(t), read: x.rowsRead, written: x.rowsWritten, from, ...(days ? { days } : {}) };
  setAppSetting(KEY, JSON.stringify(u));
  return u;
}

/** What that means for the next run. `own`: the rows the refresh knows it read, for when Turso's count isn't known. */
export function readPlan(u: DbUsage | null, own = 0, t = Date.now(), limit = READ_LIMIT): ReadPlan {
  const start = Date.parse(`${monthOf(t)}-01T00:00:00Z`);
  const resets = resetsAt(t);
  const all = Date.parse(resets) - start;
  // its own rows are under half of what's read in all (measured on a full-size copy, 30 Dec): counted threefold, to be safe
  const read = u ? u.read : own * 3;
  const gone = Math.max(24 * HOUR, (u ? Date.parse(u.at) : t) - start);
  const plan = (level: ReadLevel, every: number, projected: number, today: ReadPlan["today"]): ReadPlan => ({ level, every, read: u ? u.read : null, projected: u ? projected : null, resets, today });
  const left = (pace: number) => read + (pace * Math.max(0, Date.parse(resets) - t)) / (24 * HOUR);
  const from = u?.from && u.from.at.slice(0, 10) === new Date(t).toISOString().slice(0, 10) ? u.from : null;
  if (u && from) {
    // by the day: what's left of the month, over the days that are left. One bad day makes that day slow, not the rest of the month.
    const began = Date.parse(`${from.at.slice(0, 10)}T00:00:00Z`);
    const share = Math.max(0, limit * LAST_AT - from.read) / Math.max(1, (Date.parse(resets) - began) / (24 * HOUR));
    const used = Math.max(0, read - from.read);
    const today = { used, share };
    const hours = (Date.parse(u.at) - Date.parse(from.at)) / HOUR;
    const pace = hours >= 6 ? (used / hours) * 24 : u.days?.length ? u.days.slice(0, 3).reduce((a, d) => a + d.read, 0) / Math.min(3, u.days.length) : (read / gone) * 24 * HOUR;
    if (read >= limit * STOP_AT) return plan("stop", Math.ceil((Date.parse(resets) - t) / HOUR), left(pace), today);
    if (read >= limit * LAST_AT) return plan("last", 12, left(pace), today);
    // a morning's start may use a good part of the day's share (the daily round comes early); after that it has to keep to the clock
    const due = share * Math.min(1, 0.4 + (t - began) / (24 * HOUR));
    return used > share ? plan("careful", 6, left(pace), today) : used > due ? plan("careful", 3, left(pace), today) : plan("fine", 0, left(pace), today);
  }
  const projected = (read / gone) * all;
  const level: ReadLevel = read >= limit * STOP_AT && u ? "stop" : read >= limit * LAST_AT ? "last" : projected > limit * LAST_AT && read > limit * 0.1 ? "careful" : "fine";
  return plan(level, level === "stop" ? Math.ceil((Date.parse(resets) - t) / HOUR) : level === "last" ? 12 : level === "careful" ? 3 : 0, projected, null);
}
const READS_STOP = "reads_stop";
/** The owner's own switch (Admin): nothing in the background reads the databases while it's on. Since when; null when it's off. */
export const readsStopped = (): string | null => appSetting(READS_STOP, "") || null;
export const stopReads = (on: boolean): void => setAppSetting(READS_STOP, on ? new Date().toISOString() : "");

/** FOUNDERLINE_READ_BUDGET: an own, lower limit for a month; at a pace past it the runs go carefully too. */
export function planNow(own = 0, t = Date.now()): ReadPlan {
  const p = readPlan(knownUsage(t), own, t);
  if (readsStopped()) return { ...p, level: "stop", every: Math.ceil((Date.parse(p.resets) - t) / HOUR) };
  const budget = process.env.FOUNDERLINE_READ_BUDGET;
  return budget !== undefined && budget !== "" && p.level === "fine" && (p.projected ?? own) >= Number(budget) ? { ...p, level: "careful", every: 3 } : p;
}

const millions = (n: number) => `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)}M`;
export const sayPlan = (p: ReadPlan, limit = READ_LIMIT): string =>
  p.read === null ? `Database reads: not known from Turso this month${p.level === "fine" ? "" : `; ${p.level === "stop" ? "stopped" : `going ${p.level === "last" ? "very " : ""}slowly to be safe`}`}` : `Database reads: ${millions(p.read)} of ${millions(limit)} this month by Turso's count, ${millions(p.projected!)} at this pace${p.level === "fine" ? "" : p.level === "stop" ? "; nothing more in the background" : `; accounts and client work every ${p.every} hours until it's enough`}${p.today ? `; today ${millions(p.today.used)} of ${millions(p.today.share)}` : ""}`;

// ---------------------------------------------------------------- who is here

const SEEN = (id: number) => `seen:${id}`;
type GlobalWithSeen = typeof globalThis & { __flSeen?: Map<number, number> };
/** Somebody opened a page, or their browser extension asked for something: written down a few times a day at most. */
export function noteSeen(id: number, t = Date.now()): void {
  const memo = ((globalThis as GlobalWithSeen).__flSeen ??= new Map());
  if (t - (memo.get(id) ?? -Infinity) < 6 * HOUR) return;
  memo.set(id, t);
  setAppSetting(SEEN(id), new Date(t).toISOString());
}
/** An account counts as away after this long. */
export const AWAY_AFTER = 3 * 24 * HOUR;
/** Not opened for days. Nobody knows yet about an account from before this was written down: it starts as here. */
export function awayFor(id: number, t = Date.now()): boolean {
  const at = Date.parse(appSetting(SEEN(id), ""));
  if (!Number.isFinite(at)) {
    setAppSetting(SEEN(id), new Date(t).toISOString());
    return false;
  }
  return t - at > AWAY_AFTER;
}
