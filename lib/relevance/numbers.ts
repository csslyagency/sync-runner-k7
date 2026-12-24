import { db } from "../db";
import { freelanceDb } from "../freelance/schema";
import { countryName, myCountries, type Country } from "../places";
import { currentTenant, tenantBag } from "../tenant";
import { isReason, REASONS, type Reason } from "./judge";
import type { Attempt } from "./learning";
import { isAccess, type Access } from "./open";

/**
 * What came in and whom it was for, and what became of what was sent: counted from an account's or a
 * workspace's own records. The first is what the rules found of each listing; the second is what
 * really happened. They're kept apart: a high fit is no result.
 */

/** Countries to look at, beside your own: the company's, or the only one a listing names. */
export const PLACES: [value: string, label: string][] = [["US", "United States"], ["GB", "United Kingdom"], ["CA", "Canada"], ["europe", "Europe"], ["AU", "Australia"], ["AE", "United Arab Emirates"], ["SG", "Singapore"], ["IN", "India"]];
export const placeChoices = (mine: Country[]): [string, string][] => [["", "Every country"], ["world", "Open to people anywhere"], ...PLACES, ...mine.filter((c) => !PLACES.some(([v]) => v === c)).slice(0, 12).map((c): [string, string] => [c, countryName(c)])];
/** From an address: only what's offered, or a country's own code. */
export const tidyPlace = (x: unknown): string => (typeof x === "string" && (x === "world" || PLACES.some(([v]) => v === x) || /^[A-Z]{2}$/.test(x)) ? x : "");
const codesOf = (place: string): Set<string> => new Set(/^[A-Z]{2}$/.test(place) ? [place] : myCountries([place]).countries);

export interface Cell {
  source: string;
  verdict: "fit" | "review" | "out" | null;
  code: Reason | null;
  access: Access | null;
  from: string;
  high: boolean;
  n: number;
}

/** Another profession, another corner of yours, or something you leave out: not your kind of work. */
const NOT_WORK = new Set<Reason>(["profession", "corner", "training", "left_out"]);

export interface Found {
  all: number;
  /** came in and hasn't been compared yet */
  waiting: number;
  /** your kind of work, or not clear yet */
  work: number;
  /** of those: open to you by the listing's own words, not open, and the ones that don't say */
  open: number;
  shut: number;
  unsaid: number;
  /** open to you at a company abroad, or to people anywhere */
  abroad: number;
  fit: number;
  review: number;
  high: number;
  /** why the rest was left out, the most first */
  out: { code: Reason; n: number }[];
  access: { access: Access; n: number }[];
  countries: { from: string; n: number; fit: number; high: number }[];
  sources: { source: string; n: number; work: number; fit: number; high: number }[];
}

export function foundFrom(cells: Cell[], home: Country[], place = ""): Found {
  const codes = place && place !== "world" ? codesOf(place) : null;
  const f: Found = { all: 0, waiting: 0, work: 0, open: 0, shut: 0, unsaid: 0, abroad: 0, fit: 0, review: 0, high: 0, out: [], access: [], countries: [], sources: [] };
  const out = new Map<Reason, number>();
  const access = new Map<Access, number>();
  const countries = new Map<string, Found["countries"][number]>();
  const sources = new Map<string, Found["sources"][number]>();
  for (const c of cells) {
    if (place === "world" ? c.access !== "world" : codes && !codes.has(c.from)) continue;
    const s = sources.get(c.source) ?? sources.set(c.source, { source: c.source, n: 0, work: 0, fit: 0, high: 0 }).get(c.source)!;
    f.all += c.n;
    s.n += c.n;
    if (!c.verdict) {
      f.waiting += c.n;
      continue;
    }
    if (c.verdict === "out" && c.code) out.set(c.code, (out.get(c.code) ?? 0) + c.n);
    if (c.verdict === "out" && c.code && NOT_WORK.has(c.code)) continue;
    f.work += c.n;
    s.work += c.n;
    const a = c.access ?? "unsaid";
    access.set(a, (access.get(a) ?? 0) + c.n);
    if (a === "no") f.shut += c.n;
    else if (a === "unsaid") f.unsaid += c.n;
    else f.open += c.n;
    if (a === "world" || ((a === "country" || a === "office" || a === "move") && c.from && !home.includes(c.from))) f.abroad += c.n;
    if (c.verdict === "review") f.review += c.n;
    const line = countries.get(c.from) ?? countries.set(c.from, { from: c.from, n: 0, fit: 0, high: 0 }).get(c.from)!;
    line.n += c.n;
    if (c.verdict !== "fit") continue;
    f.fit += c.n;
    s.fit += c.n;
    line.fit += c.n;
    if (c.high) (f.high += c.n), (s.high += c.n), (line.high += c.n);
  }
  const order = Object.keys(REASONS);
  f.out = [...out].map(([code, n]) => ({ code, n })).sort((a, b) => b.n - a.n || order.indexOf(a.code) - order.indexOf(b.code));
  f.access = (["world", "country", "office", "move", "unsaid", "no"] as Access[]).filter((a) => access.has(a)).map((a) => ({ access: a, n: access.get(a)! }));
  f.countries = [...countries.values()].sort((a, b) => b.fit - a.fit || b.n - a.n || a.from.localeCompare(b.from));
  f.sources = [...sources.values()].sort((a, b) => b.fit - a.fit || b.work - a.work || b.n - a.n);
  return f;
}

type Bag = { __flCells?: Map<string, { at: number; cells: Cell[] }> };
const KEEP_MS = 10 * 60_000;
/** Everything that came in since `day` (UTC), by what it was found to be. Kept a few minutes: it reads every line of the period. */
export function cellsSince(day: string, highFit: number, at = Date.now()): Cell[] {
  const bag = (tenantBag<Bag>().__flCells ??= new Map());
  const key = `${day}|${highFit}`;
  const had = bag.get(key);
  if (had && at - had.at < KEEP_MS) return had.cells;
  const work = currentTenant()?.workspace?.kind === "freelance";
  type R = { source: string; verdict: string | null; code: string | null; access: string | null; from_country: string | null; high: number; n: number };
  const rows = (
    work
      ? freelanceDb().prepare("SELECT source, can AS verdict, code, access, from_country, high, SUM(n) AS n FROM arrived_as WHERE day >= ? GROUP BY 1, 2, 3, 4, 5, 6").all(day)
      : db()
          .prepare("SELECT source, verdict, verdict_code AS code, access, from_country, (verdict = 'fit' AND COALESCE(rule_score, 0) >= ?) AS high, COUNT(*) AS n FROM jobs WHERE created_at >= ? GROUP BY 1, 2, 3, 4, 5, 6")
          .all(highFit, day)
  ) as R[];
  const SAME: Record<string, Cell["verdict"]> = { fit: "fit", yes: "fit", review: "review", check: "review", out: "out", no: "out" };
  const cells = rows.map((r): Cell => ({ source: r.source, verdict: SAME[r.verdict ?? ""] ?? null, code: isReason(r.code) ? r.code : null, access: isAccess(r.access) ? r.access : null, from: r.from_country ?? "", high: Boolean(r.high), n: Number(r.n) }));
  bag.set(key, { at, cells });
  return cells;
}

// ---------------------------------------------------------------- what became of what was sent

export const inPlace = (a: Attempt, place: string): boolean => (!place ? true : place === "world" ? Boolean(a.traits.open?.includes("anywhere")) : codesOf(place).has(a.from ?? ""));

export interface Results {
  sent: number;
  /** too early to say */
  waiting: number;
  answered: number;
  good: number;
  /** an interview or a meeting, and beyond */
  talk: number;
  /** an offer, or work won */
  won: number;
}
export const resultsOf = (xs: Attempt[]): Results => ({
  sent: xs.length,
  waiting: xs.filter((a) => a.result === "waiting").length,
  answered: xs.filter((a) => a.result === "good" || a.result === "answered").length,
  good: xs.filter((a) => a.result === "good").length,
  talk: xs.filter((a) => a.got).length,
  won: xs.filter((a) => a.got === "won").length,
});

/** Month by month, by when each went out; the last `most` months with anything in them, the oldest first. */
export function byMonth(xs: Attempt[], most = 12): ({ month: string } & Results)[] {
  const by = new Map<string, Attempt[]>();
  for (const a of xs) by.set(a.at.slice(0, 7), [...(by.get(a.at.slice(0, 7)) ?? []), a]);
  return [...by].sort(([a], [b]) => a.localeCompare(b)).slice(-most).map(([month, list]) => ({ month, ...resultsOf(list) }));
}
