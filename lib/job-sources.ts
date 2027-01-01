import { BOARDS, SOURCE_EVERY, type BoardId, type Source } from "./ingest/names";
import { source, type FactsId, type SourceInfo } from "./source-facts";

/**
 * Where Regular Jobs finds permanent roles: the job search's side of lib/source-facts.ts. The ones it
 * reads keep the pace set in lib/ingest/names.ts, and are searched for the roles and countries people
 * here look for (lib/relevance/asking.ts).
 */

/** What a source is called in the scheduled runs' records (lib/scheduler.ts), where that differs. */
export const HEALTH_ID: Partial<Record<FactsId, Source | BoardId>> = { weworkremotely: "wwr", boards: "directory", vcboards: "directory" };

const board = (id: BoardId) => ({ everyMinutes: BOARDS[id].everyMinutes });

export const JOB_SOURCES: SourceInfo[] = [
  // ---- read automatically
  source("boards", "integrated", "Roles like yours on about 47,000 companies' own careers pages: in your country, remote, or with visa help", {
    everyMinutes: SOURCE_EVERY.directory,
    note: "A slice every hour: pages with roles about daily, quiet ones every two weeks.",
  }),
  source("openlist", "integrated", "Roles like yours at large companies, in your country or remote", { everyMinutes: SOURCE_EVERY.openlist, note: "The list itself is new once a day." }),
  source("hn", "integrated", "Founders' and engineers' own hiring posts, often with an address to write to, and YC startups' job ads", { everyMinutes: SOURCE_EVERY.hn }),
  source("himalayas", "integrated", "Remote roles like yours, open worldwide or to your country", board("himalayas")),
  source("weworkremotely", "integrated", "Remote roles, from the categories of your field", board("wwr")),
  source("workablejobs", "integrated", "Roles like yours, remote and in your country", board("workablejobs")),
  source("fourdayweek", "integrated", "Remote roles with shorter weeks", board("fourdayweek")),
  source("arbeitnow", "integrated", "English-friendly roles, remote or with visa help, mostly in Germany", board("arbeitnow")),
  source("remoteok", "integrated", "Remote roles like yours", board("remoteok")),
  source("workingnomads", "integrated", "Remote roles like yours", board("workingnomads")),
  source("jobicy", "integrated", "Remote roles, from your field's categories and your part of the world", board("jobicy")),
  source("vcboards", "integrated", "Roles like yours at startups backed by ten venture firms", { everyMinutes: SOURCE_EVERY.directory }),
  source("funding", "integrated", "Startups that have just raised money, before they post a role", { everyMinutes: SOURCE_EVERY.funding }),
  // ---- need something first
  source("linkedinalerts", "credentials", "The jobs in the alert emails LinkedIn already sends you"),
  source("jooble", "credentials", "Listings from many sites, in your country", board("jooble")),
  source("jsearch", "credentials", "Full-time roles posted on LinkedIn, Naukri, Indeed and companies' own sites", board("jsearch")),
  source("adzuna", "permission", "Listings from many sites, in your country", { ...board("adzuna"), note: "A key works, but whoever adds it must agree the licence with Adzuna first." }),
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
