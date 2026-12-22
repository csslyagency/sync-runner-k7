/** The job search's sources: their names, and how often each is meant to be read (minutes). Nothing heavy here: pages use it too. */
export type Source = "hn" | "yc" | "boards" | "ats" | "apis" | "funding" | "directory";
export const ALL_SOURCES: Source[] = ["hn", "yc", "boards", "ats", "apis", "funding", "directory"];
export const SOURCE_NAMES: Record<Source, string> = { hn: "Hacker News", yc: "Y Combinator", boards: "Remote job boards", ats: "Company job boards", apis: "Job APIs", funding: "Funding news", directory: "Board directory" };
export const SOURCE_EVERY: Record<Source, number> = { hn: 20, boards: 20, apis: 20, funding: 60, directory: 60, yc: 1440, ats: 1440 };
