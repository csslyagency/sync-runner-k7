import type { Reading } from "./read";

/**
 * Years of experience a listing asks for, for the filters and for what may go out without you. Three
 * different things, kept apart: what the listing requires (Reading.years, .yearsTo), what it would only
 * like (.yearsSoft), and what you have (your résumé's dates or your own word). The most years you want
 * to be asked for is a filter; it says nothing about what you have.
 */

/** The most years a listing may require, for somebody who set no limit. */
export const USUAL_MOST_YEARS = 4;
/** …unless what they have already is more than that: then a little over it, as it always was. */
export const mostYears = (own: number | null): number => (own !== null && own > USUAL_MOST_YEARS ? Math.ceil(own) + 2 : USUAL_MOST_YEARS);

/** The chips. A listing is under the one its fewest years fall in, and under those its range reaches into. */
export const YEAR_BANDS = { "0-1": [0, 1], "1-2": [1, 2], "2-3": [2, 3], "3-5": [3, 5], "5+": [5, 99] } as const;
export type YearBand = keyof typeof YEAR_BANDS | "unknown";
export const YEAR_LABEL: Record<YearBand, string> = { "0-1": "0–1", "1-2": "1–2", "2-3": "2–3", "3-5": "3–5", "5+": "5+", unknown: "Not said" };
export const YEAR_CHIPS = Object.keys(YEAR_LABEL) as YearBand[];
/** "3-5,unknown" as an address has it ("5 " is what a plus sign becomes there). */
export const bandsOf = (x: string | undefined): YearBand[] => {
  const on = (x ?? "").split(",").map((b) => b.trim()).map((b) => (b === "5" ? "5+" : b));
  return YEAR_CHIPS.filter((b) => on.includes(b));
};

/** SQL for "in one of these bands"; `years` and `to` are SQL for a listing's own two numbers. Every word of it is ours. */
export function bandsSql(bands: YearBand[], years: string, to: string): string {
  const one = (b: YearBand) => {
    if (b === "unknown") return `${years} IS NULL`;
    const [from, until] = YEAR_BANDS[b];
    return `(${years} >= ${from} AND ${years} < ${until}) OR (${years} < ${from} AND ${to} > ${from})`;
  };
  return `(${bands.map(one).join(" OR ")})`;
}

type Asked = Pick<Reading, "years"> & Partial<Pick<Reading, "yearsTo" | "yearsSoft">>;

/** "3–5 years", "4+ years", "up to 2 years, 5+ years preferred"; "" when it says nothing. */
export function sayYears(r: Asked): string {
  const to = r.yearsTo ?? null;
  const hard = r.years === null ? "" : to !== null ? (r.years === 0 ? `up to ${to} years` : to === r.years ? `${to} years` : `${r.years}–${to} years`) : r.years === 0 ? "any experience" : `${r.years}+ years`;
  return [hard, r.yearsSoft ? `${r.yearsSoft}+ years preferred, not required` : ""].filter(Boolean).join(", ");
}

/**
 * Why nothing may go out by itself for a listing, by its years, or null. `own`: the years you're known to
 * have; `unsaid`: you allowed listings that don't say how many they want. A listing you looked at yourself
 * and saved needs no such leave, but nobody applies by itself for more than they have.
 */
export function yearsBar(r: Asked, own: number | null, unsaid: boolean): string | null {
  if (r.years === null) return unsaid ? null : "it doesn't say how many years of experience it needs";
  if (r.years === 0 && (r.yearsTo ?? null) === null) return null;
  if (own === null) return `it asks for ${sayYears({ ...r, yearsSoft: null })}, and your own years of experience aren't known yet`;
  if (own < r.years) return `it asks for ${sayYears({ ...r, yearsSoft: null })}, and you have ${own}`;
  if (r.years === 0 && own > r.yearsTo!) return `it's for people with up to ${r.yearsTo} years, and you have ${own}`;
  return null;
}

/** The same in SQL. `saved`: SQL that's true for one you saved. */
export function yearsBarSql(years: string, to: string, own: number | null, unsaid: boolean, saved = "0"): string {
  const has = own === null ? `(${years} = 0 AND ${to} IS NULL)` : `(${years} <= ${Number(own)} AND NOT (${years} = 0 AND ${to} IS NOT NULL AND ${to} < ${Number(own)}))`;
  return `CASE WHEN ${years} IS NULL THEN ${unsaid ? "1" : saved} ELSE ${has} END`;
}
