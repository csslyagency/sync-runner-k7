/** The job search's sources: their names, and how often each is meant to be read (minutes). Nothing heavy here: pages use it too. */
export type Source = "hn" | "yc" | "boards" | "ats" | "apis" | "funding" | "directory" | "openlist";
export const ALL_SOURCES: Source[] = ["hn", "yc", "boards", "ats", "apis", "funding", "directory", "openlist"];
/**
 * YC's terms of use forbid robots on its site (its robots.txt allows them; checked 23 Dec 2026), so its
 * pages are read only with its written permission: docs/sources.md. Its startups' job ads come from
 * Hacker News's official API (hn-jobs.ts), and the startups' own careers pages are read as ever.
 */
export const ycPagesAllowed = (): boolean => process.env.COLDDOOR_YC_PERMISSION?.trim() === "1";
export const SOURCE_NAMES: Record<Source, string> = { hn: "Hacker News", yc: "Y Combinator", boards: "Remote job boards", ats: "Company job boards", apis: "Job APIs", funding: "Funding news", directory: "Board directory", openlist: "Open job list" };
/**
 * How long a company's own board waits for its next look, in hours (1 Jan 2027: it was 20 for one with roles for
 * somebody here, and 14 days for one without, so a company that began hiring was seen up to two weeks late).
 * hot: put up a suitable role in the last week. warm: has suitable roles, none of them new. quiet: hires, but for
 * other work. empty: lists nothing at all. How many are read in one run, and of one system, stays capped.
 */
export const BOARD_HOURS = { hot: 3, warm: 8, quiet: 3 * 24, empty: 7 * 24 } as const;
export type BoardMood = keyof typeof BOARD_HOURS;
export const moodOf = (r: { kept: number; recent: number; touched: boolean; total: number }): BoardMood => (r.recent > 0 ? "hot" : r.kept > 0 || r.touched ? "warm" : r.total > 0 ? "quiet" : "empty");

/** "boards" and "apis" are looked at every 20 minutes for one that's due; each has an interval of its own below. */
export const SOURCE_EVERY: Record<Source, number> = { hn: 20, boards: 20, apis: 20, funding: 60, directory: 60, openlist: 60, yc: 1440, ats: 1440 };

export type BoardId = "himalayas" | "remoteok" | "wwr" | "jobicy" | "workingnomads" | "workablejobs" | "arbeitnow" | "fourdayweek" | "adzuna" | "jooble" | "jsearch";
export interface BoardPlan {
  name: string;
  /** which of the sources above reads it */
  of: "boards" | "apis";
  /** no more often than it asks, or than its list changes (docs/sources.md) */
  everyMinutes: number;
}
export const BOARDS: Record<BoardId, BoardPlan> = {
  himalayas: { name: "Himalayas", of: "boards", everyMinutes: 60 }, // its search is refreshed about once an hour
  remoteok: { name: "Remote OK", of: "boards", everyMinutes: 60 },
  wwr: { name: "We Work Remotely", of: "boards", everyMinutes: 60 },
  jobicy: { name: "Jobicy", of: "boards", everyMinutes: 120 }, // once an hour at most, and client work reads it too
  workingnomads: { name: "Working Nomads", of: "boards", everyMinutes: 120 },
  workablejobs: { name: "Workable job search", of: "boards", everyMinutes: 120 },
  arbeitnow: { name: "Arbeitnow", of: "boards", everyMinutes: 60 }, // updated hourly
  fourdayweek: { name: "4 Day Week", of: "boards", everyMinutes: 180 },
  adzuna: { name: "Adzuna", of: "apis", everyMinutes: 360 }, // free keys have a monthly allowance
  jooble: { name: "Jooble", of: "apis", everyMinutes: 360 },
  jsearch: { name: "Google for Jobs", of: "apis", everyMinutes: 720 }, // two searches a time: about 124 of a free key's 200 a month
};
export const BOARD_IDS = Object.keys(BOARDS) as BoardId[];
