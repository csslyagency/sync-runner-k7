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
}
/**
 * fine: as usual. careful: at this pace the month won't be enough, so the big copies are made less often.
 * last: nearly used up, so only what keeps the website and planned emails going.
 */
export type ReadLevel = "fine" | "careful" | "last";
export interface ReadPlan {
  level: ReadLevel;
  /** hours between two updates of every account, and between two looks for client work (0: as usual) */
  every: number;
  read: number | null;
  /** at this pace, by the end of the month */
  projected: number | null;
  /** when the count starts again */
  resets: string;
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
  const u: DbUsage = { at: new Date(t).toISOString(), month: monthOf(t), read: x.rowsRead, written: x.rowsWritten };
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
  const projected = (read / gone) * all;
  const level: ReadLevel = read >= limit * 0.9 ? "last" : projected > limit * 0.9 && read > limit * 0.1 ? "careful" : "fine";
  return { level, every: level === "last" ? 12 : level === "careful" ? 3 : 0, read: u ? u.read : null, projected: u ? projected : null, resets };
}
/** FOUNDERLINE_READ_BUDGET: an own, lower limit for a month; at a pace past it the runs go carefully too. */
export function planNow(own = 0, t = Date.now()): ReadPlan {
  const p = readPlan(knownUsage(t), own, t);
  const budget = process.env.FOUNDERLINE_READ_BUDGET;
  return budget !== undefined && budget !== "" && p.level === "fine" && (p.projected ?? own) >= Number(budget) ? { ...p, level: "careful", every: 3 } : p;
}

const millions = (n: number) => `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)}M`;
export const sayPlan = (p: ReadPlan, limit = READ_LIMIT): string =>
  p.read === null ? `Database reads: not known from Turso this month${p.level === "fine" ? "" : `; going ${p.level === "last" ? "very " : ""}slowly to be safe`}` : `Database reads: ${millions(p.read)} of ${millions(limit)} this month by Turso's count, ${millions(p.projected!)} at this pace${p.level === "fine" ? "" : `; accounts and client work every ${p.every} hours until it's enough`}`;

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
