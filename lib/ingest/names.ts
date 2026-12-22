/** The job search's sources: their names, and how often each is meant to be read (minutes). Nothing heavy here: pages use it too. */
export type Source = "hn" | "yc" | "boards" | "ats" | "apis" | "funding" | "directory";
export const ALL_SOURCES: Source[] = ["hn", "yc", "boards", "ats", "apis", "funding", "directory"];
/**
 * YC's terms of use forbid robots on its site (its robots.txt allows them; checked 23 Dec 2026), so its
 * pages are read only with its written permission: docs/sources.md. Its startups' job ads come from
 * Hacker News's official API (hn-jobs.ts), and the startups' own careers pages are read as ever.
 */
export const ycPagesAllowed = (): boolean => process.env.COLDDOOR_YC_PERMISSION?.trim() === "1";
export const SOURCE_NAMES: Record<Source, string> = { hn: "Hacker News", yc: "Y Combinator", boards: "Remote job boards", ats: "Company job boards", apis: "Job APIs", funding: "Funding news", directory: "Board directory" };
/** "boards" and "apis" are looked at every 20 minutes for one that's due; each has an interval of its own below. */
export const SOURCE_EVERY: Record<Source, number> = { hn: 20, boards: 20, apis: 20, funding: 60, directory: 60, yc: 1440, ats: 1440 };

export type BoardId = "himalayas" | "remoteok" | "wwr" | "jobicy" | "workingnomads" | "workablejobs" | "arbeitnow" | "fourdayweek" | "adzuna" | "jooble";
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
};
export const BOARD_IDS = Object.keys(BOARDS) as BoardId[];
