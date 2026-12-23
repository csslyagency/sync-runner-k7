import { BOARDS, SOURCE_EVERY, type BoardId, type Source } from "./ingest/names";
import { source, type FactsId, type SourceInfo } from "./source-facts";

/**
 * Where Regular Jobs finds permanent roles: the job search's side of lib/source-facts.ts. The ones it
 * reads keep the pace set in lib/ingest/names.ts. It keeps software roles only.
 */

/** What a source is called in the scheduled runs' records (lib/scheduler.ts), where that differs. */
export const HEALTH_ID: Partial<Record<FactsId, Source | BoardId>> = { weworkremotely: "wwr", boards: "directory", vcboards: "directory" };

const board = (id: BoardId) => ({ everyMinutes: BOARDS[id].everyMinutes });

export const JOB_SOURCES: SourceInfo[] = [
  // ---- read automatically
  source("boards", "integrated", "Software roles on about 47,000 companies' own careers pages: in India, remote, or with visa help", {
    everyMinutes: SOURCE_EVERY.directory,
    note: "A slice every hour: pages with roles about daily, quiet ones every two weeks.",
  }),
  source("hn", "integrated", "Founders' and engineers' own hiring posts, often with an address to write to, and YC startups' job ads", { everyMinutes: SOURCE_EVERY.hn }),
  source("himalayas", "integrated", "Remote software roles, worldwide and India", board("himalayas")),
  source("weworkremotely", "integrated", "Remote programming roles", board("wwr")),
  source("workablejobs", "integrated", "Software roles in India and remote", board("workablejobs")),
  source("fourdayweek", "integrated", "Remote engineering roles with shorter weeks", board("fourdayweek")),
  source("arbeitnow", "integrated", "English-friendly roles, remote or with visa help, mostly in Germany", board("arbeitnow")),
  source("remoteok", "integrated", "Remote software roles", board("remoteok")),
  source("workingnomads", "integrated", "Remote development roles", board("workingnomads")),
  source("jobicy", "integrated", "Remote engineering roles", board("jobicy")),
  source("vcboards", "integrated", "Engineering roles at startups backed by ten venture firms", { everyMinutes: SOURCE_EVERY.directory }),
  source("funding", "integrated", "Startups that have just raised money, before they post a role", { everyMinutes: SOURCE_EVERY.funding }),
  // ---- need something first
  source("linkedinalerts", "credentials", "The jobs in the alert emails LinkedIn already sends you"),
  source("jooble", "credentials", "India listings from many sites", board("jooble")),
  source("adzuna", "permission", "India listings from many sites", { ...board("adzuna"), note: "A key works, but whoever adds it must agree the licence with Adzuna first." }),
  source("ycpages", "permission", "Founders' names and roles at YC startups", { note: "YC startups' ads still come from Hacker News, and the startups ColdDoor knows are followed on their own careers pages." }),
  // ---- a search to open yourself
  source("linkedin", "links", "Jobs, and founders' hiring posts"),
  source("naukri", "links", "India roles"),
  source("indeed", "links", "All kinds of roles"),
  source("wellfound", "links", "Startup roles"),
  source("foundit", "links", "India roles"),
  source("hirist", "links", "India tech roles"),
  source("glassdoor", "links", "Roles, with reviews of the company"),
  source("instahyre", "links", "India tech roles"),
  source("cutshort", "links", "India tech roles"),
  source("x", "links", "Founders' hiring posts"),
  source("reddit", "links", "Hiring threads"),
  // ---- not read
  source("remotive", "restricted", "Remote roles"),
  source("smartrecruiters", "restricted", "Larger companies' careers pages"),
  source("personio", "restricted", "European companies' careers pages"),
];
