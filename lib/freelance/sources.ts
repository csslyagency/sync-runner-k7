/**
 * Where freelance, contract and consulting work can be found, and what each place allows
 * (checked 22 Dec 2026 against each platform's own API pages and terms; docs/workspaces.md has the
 * sources). Only the ones marked "integrated" are read, and only the way their terms allow: their
 * own link on every listing, their name as the source, no more often than they ask.
 */

export type SourceStatus = "integrated" | "credentials" | "manual" | "restricted";

export interface SourceInfo {
  id: string;
  name: string;
  site: string;
  /** what's found there */
  offers: string;
  status: SourceStatus;
  /** how it's read, or why it isn't */
  access: string;
  /** how you apply there */
  apply: string;
  /** integrated ones: read at most this often (their own guidance), and credited like this */
  everyMinutes?: number;
  credit?: string;
}

export const SOURCE_STATUS_LABEL: Record<SourceStatus, string> = {
  integrated: "Read automatically",
  credentials: "Needs your credentials",
  manual: "Manual only",
  restricted: "Not allowed",
};

export const SOURCES: SourceInfo[] = [
  // ---- read automatically: free public feeds whose terms allow it
  {
    id: "boards",
    name: "Company job boards",
    site: "https://colddoor.vercel.app/jobs",
    offers: "Contract, freelance and part-time roles on companies' own careers pages (Greenhouse, Lever, Ashby, Workable and others)",
    status: "integrated",
    access: "The ~56,000 company boards ColdDoor already reads for Regular Jobs; a role counts when the board labels it contract, freelance or part-time, or its title says so.",
    apply: "The company's own job page",
    everyMinutes: 60,
    credit: "the company's careers page",
  },
  {
    id: "himalayas",
    name: "Himalayas",
    site: "https://himalayas.app",
    offers: "Remote contractor and part-time roles",
    status: "integrated",
    access: "Its public jobs API. Shown with its own application link and a link to Himalayas; expired roles are removed.",
    apply: "The role's own application link",
    everyMinutes: 60,
    credit: "Himalayas",
  },
  {
    id: "jobicy",
    name: "Jobicy",
    site: "https://jobicy.com",
    offers: "Remote contract roles",
    status: "integrated",
    access: "Its public jobs API, every 2 hours (it asks for once an hour at most, and Regular Jobs reads it too). Credited with a link; every Apply goes to Jobicy's job page.",
    apply: "Jobicy's job page",
    everyMinutes: 120,
    credit: "Jobicy",
  },
  {
    id: "remoteok",
    name: "Remote OK",
    site: "https://remoteok.com",
    offers: "Remote roles (a few are contract or part-time)",
    status: "integrated",
    access: "Its public API. Every listing links back to Remote OK, which is named as the source (its logo isn't used).",
    apply: "Remote OK's job page",
    everyMinutes: 60,
    credit: "Remote OK",
  },
  {
    id: "weworkremotely",
    name: "We Work Remotely",
    site: "https://weworkremotely.com",
    offers: "Remote contract roles",
    status: "integrated",
    access: "Its public RSS feed, which may be used when listings link back to it.",
    apply: "We Work Remotely's job page",
    everyMinutes: 60,
    credit: "We Work Remotely",
  },
  {
    id: "hn",
    name: "Hacker News",
    site: "https://news.ycombinator.com",
    offers: "Contract, freelance and part-time posts in the monthly Who is hiring? thread; SEEKING FREELANCER posts",
    status: "integrated",
    access: "Its official public APIs (Firebase and Algolia).",
    apply: "As the post says (usually an email or a link)",
    everyMinutes: 360,
    credit: "Hacker News",
  },
  {
    id: "opentrain",
    name: "OpenTrain AI",
    site: "https://www.opentrain.ai",
    offers: "Paid AI-training and data work, remote, contract and part-time",
    status: "integrated",
    access: "Its public jobs API, the newest 100 every hour. Shown with “via OpenTrain” and its own apply link; a job it closes goes within about a day, as it asks.",
    apply: "OpenTrain's apply link",
    everyMinutes: 60,
    credit: "OpenTrain",
  },
  {
    id: "aitrainer",
    name: "AI Trainer (aitrainer.work)",
    site: "https://aitrainer.work",
    offers: "AI-training gigs (coding, writing, expert review, languages) gathered from 20+ platforms",
    status: "integrated",
    access: "Its open data, licensed CC BY 4.0 (data from aitrainer.work): the newest 200 gigs twice a day, each linked to its page there. A gig that's no longer listed goes within three days.",
    apply: "From the gig's page on aitrainer.work",
    everyMinutes: 720,
    credit: "aitrainer.work",
  },
  {
    id: "remotejobs",
    name: "RemoteJobs.org",
    site: "https://remotejobs.org",
    offers: "Remote contract, part-time and temporary roles",
    status: "integrated",
    access: "Its free API (powered by RemoteJobs.org) every 3 hours, with each job's own application link kept. Its listings arrive about three days after they're posted, so most show under “Show older ones too”.",
    apply: "The role's own application link",
    everyMinutes: 180,
    credit: "RemoteJobs.org",
  },
  {
    id: "fourdayweek",
    name: "4 Day Week",
    site: "https://4dayweek.io",
    offers: "Contract, freelance and part-time roles at companies with shorter weeks",
    status: "integrated",
    access: "Its free API every 3 hours, each listing linked back to its page on 4dayweek.io.",
    apply: "From the job's page on 4dayweek.io",
    everyMinutes: 180,
    credit: "4 Day Week",
  },
  // ---- need something from you first
  {
    id: "jsearch",
    name: "Google for Jobs (JSearch)",
    site: "https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch",
    offers: "Contract and part-time roles listed on Google for Jobs: posted on LinkedIn, Naukri, Indeed and companies' own sites",
    status: "credentials",
    access:
      "Through the JSearch API on RapidAPI with your own free key (200 requests a month, no card), added in Settings. Searched twice a day within that limit. It's the permitted way to LinkedIn's listings: LinkedIn has no job API and forbids scrapers.",
    apply: "Where the job was posted (LinkedIn, Naukri, the company's site…)",
    everyMinutes: 720,
    credit: "Google for Jobs",
  },
  {
    id: "upwork",
    name: "Upwork",
    site: "https://www.upwork.com",
    offers: "Hourly and fixed-price projects",
    status: "credentials",
    access: "Only through its API, with a key Upwork approves after review (its job RSS feeds ended in 2024). Personal use only; no caching over 24 hours.",
    apply: "A proposal on Upwork (costs Connects): prepared here, sent by you there",
  },
  {
    id: "freelancer",
    name: "Freelancer.com",
    site: "https://www.freelancer.com",
    offers: "Fixed and hourly projects, contests",
    status: "credentials",
    access: "Its API needs an app token, and its user agreement wants Freelancer's written permission for automated access.",
    apply: "A bid on Freelancer.com (limited free bids, paid upgrades): prepared here, sent by you there",
  },
  {
    id: "discord",
    name: "Discord",
    site: "https://discord.com",
    offers: "Job channels in communities",
    status: "credentials",
    access: "Only with a bot that each server's admins add, reading only the channels they allow.",
    apply: "As the post says, yourself",
  },
  {
    id: "x",
    name: "X (Twitter)",
    site: "https://x.com",
    offers: "Hiring posts from founders and teams",
    status: "credentials",
    access: "Its search API is paid per post read, and commercial use needs its enterprise plan. Off unless you approve the cost.",
    apply: "As the post says, yourself",
  },
  {
    id: "producthunt",
    name: "Product Hunt",
    site: "https://www.producthunt.com",
    offers: "New launches (possible clients), no job listings",
    status: "credentials",
    access: "Its API needs a developer token and is non-commercial by default.",
    apply: "Contact the makers yourself",
  },
  // ---- manual: no permitted feed
  { id: "fiverr", name: "Fiverr", site: "https://www.fiverr.com", offers: "Your gigs; buyer briefs sent to matched sellers", status: "manual", access: "No public feed; briefs reach sellers inside Fiverr.", apply: "Inside Fiverr" },
  { id: "guru", name: "Guru", site: "https://www.guru.com", offers: "Fixed, hourly and task jobs", status: "manual", access: "No public feed.", apply: "A quote on Guru (limited free bids)" },
  { id: "malt", name: "Malt", site: "https://www.malt.com", offers: "Freelance missions (Europe)", status: "manual", access: "No public feed for freelancers.", apply: "Inside Malt" },
  { id: "workana", name: "Workana", site: "https://www.workana.com", offers: "Projects (Latin America)", status: "manual", access: "No public feed.", apply: "A proposal on Workana" },
  { id: "truelancer", name: "Truelancer", site: "https://www.truelancer.com", offers: "Projects (mostly India)", status: "manual", access: "No public feed.", apply: "A proposal on Truelancer" },
  { id: "twine", name: "Twine", site: "https://www.twine.net", offers: "Creative, tech and marketing jobs", status: "manual", access: "Its terms need a licence for data extraction.", apply: "Inside Twine" },
  { id: "flexiple", name: "Flexiple", site: "https://flexiple.com", offers: "Vetted freelance roles", status: "manual", access: "Screening first; no public feed.", apply: "Inside Flexiple after screening" },
  { id: "lemon", name: "Lemon.io", site: "https://lemon.io", offers: "Vetted contract developer roles", status: "manual", access: "Invite-only vetting; no public feed.", apply: "Matched after vetting" },
  { id: "gunio", name: "Gun.io", site: "https://gun.io", offers: "Vetted contract developer roles", status: "manual", access: "Vetting first; no public feed.", apply: "Matched after vetting" },
  { id: "indiehackers", name: "Indie Hackers", site: "https://www.indiehackers.com", offers: "Founder posts", status: "manual", access: "No official API or feed.", apply: "Yourself" },
  { id: "arbeitnow", name: "Arbeitnow", site: "https://www.arbeitnow.com", offers: "Jobs in Germany and Europe, a few remote contract or part-time", status: "manual", access: "Its free API asks commercial users for a monthly fee, and only about 3 in 600 of its listings were remote contract or part-time work, so ColdDoor doesn't read it.", apply: "On Arbeitnow" },
  { id: "getonbrd", name: "Get on Board", site: "https://www.getonbrd.com", offers: "Tech roles in Latin America, a few remote freelance or part-time", status: "manual", access: "Its API terms want listings shown unchanged and taken down within 24 hours, and only 2 remote freelance or part-time roles were posted in 30 days, so ColdDoor doesn't read it.", apply: "On Get on Board" },
  { id: "instahyre", name: "Instahyre", site: "https://www.instahyre.com", offers: "India tech roles", status: "manual", access: "No documented feed.", apply: "Inside Instahyre" },
  // ---- not allowed (terms forbid automated reading, or the access is closing)
  { id: "reddit", name: "Reddit", site: "https://www.reddit.com", offers: "[Hiring] posts in r/forhire and similar", status: "restricted", access: "Reddit stopped new API access in 2026, ended RSS and is closing its public API in 2027.", apply: "Reply or message yourself, following each community's rules" },
  { id: "linkedin", name: "LinkedIn", site: "https://www.linkedin.com", offers: "Jobs and posts", status: "restricted", access: "No search API; its terms forbid scrapers and bots. Its listings reach you through Google for Jobs (JSearch, above) and the LinkedIn job-alert emails ColdDoor reads in Regular Jobs.", apply: "On LinkedIn" },
  { id: "toptal", name: "Toptal", site: "https://www.toptal.com", offers: "Vetted freelance contracts", status: "restricted", access: "Its terms forbid scrapers and robots.", apply: "Screening, then inside Toptal" },
  { id: "contra", name: "Contra", site: "https://contra.com", offers: "Projects", status: "restricted", access: "Its terms forbid robots and data mining.", apply: "A proposal on Contra" },
  { id: "pph", name: "PeoplePerHour", site: "https://www.peopleperhour.com", offers: "Projects", status: "restricted", access: "Its terms forbid crawling and scraping.", apply: "A proposal on PeoplePerHour (limited free credits)" },
  { id: "arc", name: "Arc.dev", site: "https://arc.dev", offers: "Remote contract and full-time roles", status: "restricted", access: "Its terms forbid scripts that scrape or monitor it.", apply: "Inside Arc after vetting" },
  { id: "braintrust", name: "Braintrust", site: "https://www.usebraintrust.com", offers: "Freelance and contract roles", status: "restricted", access: "Its terms forbid unauthorised tools and mirroring.", apply: "Inside Braintrust" },
  { id: "wellfound", name: "Wellfound", site: "https://wellfound.com", offers: "Startup roles", status: "restricted", access: "Its terms forbid scraping and automated access. Startups that use Greenhouse, Lever, Ashby or Workable have the same roles on those boards, which ColdDoor reads (Company job boards).", apply: "On Wellfound" },
  { id: "indeed", name: "Indeed", site: "https://www.indeed.com", offers: "All kinds of roles", status: "restricted", access: "Its terms forbid bots and scrapers. Some of its listings reach you through Google for Jobs (JSearch).", apply: "On Indeed or the employer's site" },
  { id: "naukri", name: "Naukri", site: "https://www.naukri.com", offers: "India roles", status: "restricted", access: "Its terms forbid automated crawling. Some of its listings reach you through Google for Jobs (JSearch).", apply: "On Naukri" },
  { id: "cutshort", name: "Cutshort", site: "https://cutshort.io", offers: "India tech roles", status: "restricted", access: "Its terms forbid automated data collection (an API only for its customers).", apply: "On Cutshort" },
  { id: "remotive", name: "Remotive", site: "https://remotive.com", offers: "Remote roles", status: "restricted", access: "Its free API may not be shown behind a sign-in (ColdDoor needs one), and listed only a handful of roles.", apply: "On Remotive" },
];

export const integratedSources = () => SOURCES.filter((s) => s.status === "integrated");
export const sourceById = (id: string) => SOURCES.find((s) => s.id === id) ?? null;
