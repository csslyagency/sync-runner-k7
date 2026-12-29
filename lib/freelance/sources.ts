import { source, type SourceInfo } from "../source-facts";

/**
 * Where freelance, contract and consulting work is found. What each place allows, and how it's known,
 * is in lib/source-facts.ts (shared with Regular Jobs; written out in docs/sources.md). Only the ones
 * marked "integrated" are read, and only the way their terms allow: their own link on every listing,
 * their name as the source, no more often than they ask.
 */

export { SOURCE_STATUS_LABEL, type SourceInfo, type SourceStatus } from "../source-facts";

export const SOURCES: SourceInfo[] = [
  // ---- read automatically: free public feeds whose terms allow it
  source("boards", "integrated", "Contract, freelance and part-time roles on companies' own careers pages, when the page labels them so or their title says it", { everyMinutes: 60 }),
  source("himalayas", "integrated", "Remote contractor roles, searched by your titles, page by page: open worldwide or to your countries", { everyMinutes: 60 }),
  source("jobicy", "integrated", "Remote contract roles, in your field's categories and your part of the world", { everyMinutes: 120 }), // once an hour at most, and Regular Jobs reads it too
  source("remoteok", "integrated", "Remote roles; a few are contract or part-time", { everyMinutes: 60 }),
  source("weworkremotely", "integrated", "Remote roles; about a fifth are contract", { everyMinutes: 60 }),
  source("hn", "integrated", "Contract, freelance and part-time posts in the monthly “Who is hiring?” thread, and SEEKING FREELANCER posts", { everyMinutes: 360 }),
  source("opentrain", "integrated", "Paid AI-training and data work: remote, contract and part-time", { everyMinutes: 60, only: "ai_training", note: "Only read while somebody looks for AI-training work (Opportunity preferences → Other fields)." }),
  source("aitrainer", "integrated", "AI-training gigs (coding, writing, expert review, languages) gathered from 20+ platforms", { everyMinutes: 720, only: "ai_training", note: "Only read while somebody looks for AI-training work (Opportunity preferences → Other fields)." }),
  source("remotejobs", "integrated", "Remote contract, part-time and temporary roles", { everyMinutes: 180, note: "They arrive about three days after they're posted, so most show under “Show older ones too”." }),
  source("wordpress", "integrated", "Site owners who need a WordPress site built, fixed or looked after", { everyMinutes: 180 }),
  source("pythonorg", "integrated", "The few project contracts on the Python community's own job board", { everyMinutes: 360, note: "Its feed has no dates, so they show as “Posting time unknown”." }),
  source("fourdayweek", "integrated", "Contract, freelance and part-time roles at companies with shorter weeks", { everyMinutes: 180 }),
  // ---- need something first
  source("jsearch", "credentials", "Contract and part-time roles posted on LinkedIn, Naukri, Indeed and companies' own sites", { everyMinutes: 720 }),
  source("upwork", "credentials", "Hourly and fixed-price projects"),
  source("discord", "credentials", "Job channels in communities"),
  source("x", "credentials", "Hiring posts from founders and teams"),
  source("producthunt", "credentials", "New launches (possible clients), no job listings"),
  source("freelancer", "permission", "Fixed and hourly projects, contests"),
  // ---- a search to open yourself
  source("linkedin", "links", "Jobs and posts", { note: "Its listings also reach you through Google for Jobs (JSearch) and, in Regular Jobs, through its own alert emails." }),
  source("reddit", "links", "[Hiring] posts in r/forhire and similar"),
  source("indeed", "links", "All kinds of roles", { note: "Some of its listings reach you through Google for Jobs (JSearch)." }),
  // ---- look there yourself
  source("fiverr", "manual", "Your gigs, and buyer briefs sent to matched sellers"),
  source("guru", "manual", "Fixed, hourly and task jobs"),
  source("malt", "manual", "Freelance missions (Europe)"),
  source("workana", "manual", "Projects (Latin America)"),
  source("truelancer", "manual", "Projects (mostly India)"),
  source("pph", "manual", "Projects (mostly UK)"),
  source("twine", "manual", "Creative, tech and marketing jobs"),
  source("flexiple", "manual", "Vetted freelance roles"),
  source("lemon", "manual", "Vetted contract developer roles"),
  source("gunio", "manual", "Vetted contract developer roles"),
  source("indiehackers", "manual", "Founders' posts"),
  source("instahyre", "manual", "India tech roles"),
  source("arbeitnow", "manual", "Jobs in Germany and Europe", { note: "Regular Jobs reads it. Only about 3 in 600 of its listings were remote contract or part-time work, so client work doesn't." }),
  source("getonbrd", "manual", "Tech roles in Latin America"),
  // ---- their terms rule it out
  source("toptal", "restricted", "Vetted freelance contracts"),
  source("contra", "restricted", "Projects"),
  source("arc", "restricted", "Remote contract and full-time roles"),
  source("braintrust", "restricted", "Freelance and contract roles"),
  source("wellfound", "restricted", "Startup roles"),
  source("naukri", "restricted", "India roles", { note: "Some of its listings reach you through Google for Jobs (JSearch)." }),
  source("cutshort", "restricted", "India tech roles"),
  source("remotive", "restricted", "Remote roles"),
];

export const integratedSources = () => SOURCES.filter((s) => s.status === "integrated");
