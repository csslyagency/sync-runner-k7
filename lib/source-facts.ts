/**
 * What each platform's own pages say about reading it, and what ColdDoor may do there: the one list
 * behind both products' "Job sources" pages and docs/sources.md (written by `npm run sources-doc`; a
 * test keeps the two in step). Facts come from the pages in `docs`, read on the day in `checked`.
 * A page that couldn't be read says so: silence is never taken for permission.
 */

export type SourceStatus = "integrated" | "credentials" | "permission" | "links" | "manual" | "restricted";

export const SOURCE_STATUS_LABEL: Record<SourceStatus, string> = {
  integrated: "Read automatically",
  credentials: "Needs your credentials",
  permission: "Needs their permission",
  links: "Search links only",
  manual: "Manual only",
  restricted: "Not allowed",
};
export const STATUS_ORDER = Object.keys(SOURCE_STATUS_LABEL) as SourceStatus[];

export interface Facts {
  /** its official pages */
  docs: string[];
  /** the day they were read */
  checked: string;
  /** the permitted way to find work there */
  method: string;
  auth: string;
  cost: string;
  quota: string;
  /** what may be kept and shown */
  keep: string;
  /** how it must be named and linked */
  credit: string;
  /** how one applies, and whether ColdDoor may do any of it */
  applying: string;
  /** what was really tried, and when */
  tested: string;
}

const D22 = "2026-12-22";
const D23 = "2026-12-23";

const FORM = "On the employer's own page. The extension can fill the form in; a CAPTCHA and the decision to send stay with you.";
const SELF = "Yourself, there. ColdDoor only helps with the words.";
const PREPARED = "Prepared here, sent by you there. ColdDoor never sends a proposal or bid on a marketplace.";
const UNREAD = "Nothing is read, so there's nothing to test.";

/** A place ColdDoor doesn't read: only what differs is spelled out. */
const closed = (docs: string[], method: string, more: Partial<Facts> = {}): Facts => ({
  docs,
  checked: D23,
  method,
  auth: "Your own account there",
  cost: "As the site sets",
  quota: "Not used",
  keep: "Nothing is kept, except a listing you add yourself",
  credit: "A listing you add links back to where you found it",
  applying: SELF,
  tested: UNREAD,
  ...more,
});

export const FACTS = {
  // ------------------------------------------------------------ read automatically
  boards: {
    docs: [
      "https://docs.greenhouse.io/job-board.html",
      "https://github.com/lever/postings-api",
      "https://developers.ashbyhq.com/docs/public-job-posting-api",
      "https://docs.recruitee.com/reference/offers",
    ],
    checked: D23,
    method: "Each company's own public careers feed or page, on the hiring systems listed below. Found through Stapply's open directory (CC0), companies' own sites and job posts.",
    auth: "None",
    cost: "Free",
    quota: "No numbers given (Greenhouse and Comeet say they may slow a reader down). Lever gets one request a second.",
    keep: "Public job adverts. One that leaves the company's list is marked closed.",
    credit: "The company's careers page is named and linked",
    applying: FORM,
    tested: "Live run of 22 Dec 2026: 47,403 boards known, 38,171 read so far, 1,102 with roles. All 19 hiring systems answered a plain request on 23 Dec.",
  },
  openlist: {
    docs: ["https://www.stapply.ai/terms", "https://data.stapply.ai"],
    checked: "2027-01-01",
    method: "Its free list of open jobs, made anew each day. ColdDoor takes seven hiring systems of large companies from it that it doesn't read itself: Workday, Phenom, Oracle, Eightfold, Darwinbox, TalentBrew and Avature. Nothing is asked of those systems. Wellfound, Personio and SmartRecruiters are in the list too and aren't taken, as their own rules keep programs out.",
    auth: "None",
    cost: "Free. Its paid API isn't used.",
    quota: "None stated; looked at once an hour and read only when it has changed",
    keep: "Everything but the postings' own words is CC0 1.0, for job boards too. The words belong to the employers.",
    credit: "None asked for these systems; each opening links to the employer's own page",
    applying: "On the employer's own page, where many ask for an account first. The extension hasn't been tried on these forms yet.",
    tested: "Read in full on 1 January 2027 into a throwaway database: of 2.1 million openings in the seven files, 2,459 at 486 companies were kept for a made-up full-stack developer in India. The live site hasn't read it yet.",
  },
  hn: {
    docs: ["https://github.com/HackerNews/API", "https://hn.algolia.com/api"],
    checked: D23,
    method: "Its official public APIs: the monthly “Who is hiring?” thread and YC startups' job ads",
    auth: "None",
    cost: "Free",
    quota: "No limit stated",
    keep: "Public posts. A deleted one is marked closed.",
    credit: "Hacker News is named and each post linked",
    applying: "As the post says, often an email to the person who wrote it. Your own approval rules decide what ColdDoor sends.",
    tested: "Live run of 22 Dec 2026: 630 posts stored. The job ads were read once on 23 Dec (31 listed).",
  },
  himalayas: {
    docs: ["https://himalayas.app/docs/remote-jobs-api"],
    checked: D22,
    method: "Its public jobs API",
    auth: "None",
    cost: "Free",
    quota: "60 requests a minute; its search changes about once an hour",
    keep: "May be shown in your own app; expired roles must go; never passed on to other job sites",
    credit: "A visible link to Himalayas, and its own application link on Apply",
    applying: "Through the role's own application link",
    tested: "Live run of 22 Dec 2026: 389 roles for Regular Jobs, 40 for client work",
  },
  jobicy: {
    docs: ["https://jobicy.com/jobs-rss-feed", "https://github.com/Jobicy/remote-jobs-api"],
    checked: D22,
    method: "Its public jobs API: the last 7 days, about 3 hours late",
    auth: "None",
    cost: "Free (a paid key for direct application links exists; not used)",
    quota: "Once an hour at most, and not in the first minute of an hour",
    keep: "May be kept and shown with credit; closed roles are marked closed",
    credit: "Jobicy is named, and Apply goes to its job page",
    applying: "From Jobicy's job page",
    tested: "Live run of 22 Dec 2026: 3 roles for Regular Jobs, 100 for client work",
  },
  remoteok: {
    docs: ["https://remoteok.com/api"],
    checked: D22,
    method: "Its public API (the terms are the feed's first entry)",
    auth: "None",
    cost: "Free",
    quota: "None stated",
    keep: "May be shown when it links back",
    credit: "A followed link to Remote OK, named as the source; its logo isn't used",
    applying: "From Remote OK's job page",
    tested: "Live run of 22 Dec 2026: 13 roles for Regular Jobs, 99 for client work",
  },
  weworkremotely: {
    docs: ["https://weworkremotely.com/remote-job-rss-feed"],
    checked: D22,
    method: "Its public RSS feeds (its API is for partners only)",
    auth: "None",
    cost: "Free",
    quota: "None stated",
    keep: "May be shown when it links back",
    credit: "We Work Remotely is named and linked",
    applying: "From We Work Remotely's job page",
    tested: "Live run of 22 Dec 2026: 253 roles for Regular Jobs, 100 for client work",
  },
  workingnomads: {
    docs: ["https://www.workingnomads.com/robots.txt"],
    checked: D23,
    method: "Its public feed. No terms for it could be read (its terms page is gone); its robots.txt allows everything.",
    auth: "None",
    cost: "Free",
    quota: "None stated",
    keep: "Nothing stated. Shown with a link back, and marked closed when it goes.",
    credit: "Working Nomads is named and linked",
    applying: "From its job page",
    tested: "Live run of 22 Dec 2026: 8 roles. A plain request was answered on 23 Dec.",
  },
  workablejobs: {
    docs: ["https://jobs.workable.com/terms", "https://jobs.workable.com/robots.txt"],
    checked: D23,
    method: "Its public job search. Its terms don't mention programs; robots.txt allows the address read.",
    auth: "None",
    cost: "Free",
    quota: "None stated. It answers about ten requests from a server and refuses the rest, so ColdDoor makes nine at most and takes its searches in turn",
    keep: "Its terms allow use for finding and applying to jobs",
    credit: "Workable is named and the job page linked",
    applying: FORM,
    tested: "Read by the scheduled runs of 23 Dec 2026: about 32 developer roles each time, then refused. All 18 requests from a home connection: 119 roles.",
  },
  arbeitnow: {
    docs: ["https://www.arbeitnow.com/blog/job-board-api", "https://www.arbeitnow.com/terms"],
    checked: D23,
    method: "Its public jobs API, updated hourly",
    auth: "None",
    cost: "Free for now: a commercial product is asked to agree a monthly fee",
    quota: "None stated",
    keep: "May be shown when it links back",
    credit: "Arbeitnow is named and linked",
    applying: "From its job page",
    tested: "Live run of 22 Dec 2026: 53 roles. A plain request was answered on 23 Dec.",
  },
  fourdayweek: {
    docs: ["https://4dayweek.io/developers"],
    checked: D23,
    method: "Its public jobs API",
    auth: "None",
    cost: "Free",
    quota: "60 requests a minute; the list changes a few times a day",
    keep: "Nothing against it stated",
    credit: "A link back to 4dayweek.io",
    applying: "From the job's page on 4dayweek.io",
    tested: "Live run of 22 Dec 2026: 100 roles for Regular Jobs, 5 for client work",
  },
  opentrain: {
    docs: ["https://www.opentrain.ai/llms.txt"],
    checked: D23,
    method: "Its public jobs API, the newest 100",
    auth: "None",
    cost: "Free, for commercial sites too",
    quota: "600 requests a minute",
    keep: "Anyone may repost its open jobs; closed ones must go",
    credit: "“via OpenTrain”, with its own apply link",
    applying: "Through OpenTrain's apply link",
    tested: "Live run of 22 Dec 2026: 95 listings",
  },
  aitrainer: {
    docs: ["https://aitrainer.work/llms.txt", "https://aitrainer.work/open-data"],
    checked: D23,
    method: "Its open data",
    auth: "None",
    cost: "Free",
    quota: "None stated",
    keep: "Licensed CC BY 4.0: may be reused with credit",
    credit: "A link to aitrainer.work; each listing links to its page there, never to a referral link",
    applying: "From the gig's page on aitrainer.work",
    tested: "Live run of 22 Dec 2026: 200 listings",
  },
  wordpress: {
    docs: ["https://jobs.wordpress.net/feed/", "https://jobs.wordpress.net/faq/"],
    checked: "2026-12-29",
    method: "Its public RSS feed (the newest ten)",
    auth: "None",
    cost: "Free",
    quota: "None stated; robots.txt allows everything but its admin pages",
    keep: "Nothing stated about its feed. Shown with a link back",
    credit: "WordPress Jobs is named, and Apply goes to its job page",
    applying: "From its job page",
    tested: "Live read of 29 Dec 2026: 10 posts",
  },
  pythonorg: {
    docs: ["https://www.python.org/jobs/feed/rss/"],
    checked: "2026-12-29",
    method: "Its public RSS feed (the newest twenty, without dates)",
    auth: "None",
    cost: "Free",
    quota: "None stated; robots.txt allows it",
    keep: "Nothing stated about its feed. Shown with a link back",
    credit: "The Python Job Board is named, and Apply goes to its job page",
    applying: "From its job page",
    tested: "Live read of 29 Dec 2026: 20 posts",
  },
  remotejobs: {
    docs: ["https://remotejobs.org/developers"],
    checked: D23,
    method: "Its public jobs API",
    auth: "None",
    cost: "Free",
    quota: "200 requests an hour",
    keep: "May be shown with credit and its links kept; listings arrive about three days late",
    credit: "A visible “RemoteJobs.org”, with each listing's own link kept",
    applying: "Through the role's own application link",
    tested: "Live read of 29 Dec 2026, searched by title",
  },
  vcboards: {
    docs: ["https://www.getro.com/terms"],
    checked: D23,
    method: "Venture firms' public portfolio job boards, through their sitemaps. Getro, which runs them, doesn't let its terms be read by a program, so they're unconfirmed; the boards' robots.txt allows the pages at one a second.",
    auth: "None",
    cost: "Free",
    quota: "One page a second",
    keep: "Nothing stated. The role links to the company's own page.",
    credit: "The company's page is linked",
    applying: FORM,
    tested: "Live run of 22 Dec 2026: 15 pages read, 1 role stored",
  },
  funding: {
    docs: ["https://techcrunch.com/rss-terms-of-use/", "https://entrackr.com/rss", "https://yourstory.com/feed", "https://www.eu-startups.com/feed/", "https://www.thesaasnews.com/rss"],
    checked: D23,
    method: "Public news feeds: Entrackr, YourStory, Economic Times, TechCrunch, TheSaaSNews and EU-Startups. Only the feed is read, never the article. Google News, Inc42 and Crunchbase News are left out: their own terms rule it out.",
    auth: "None",
    cost: "Free",
    quota: "None stated",
    keep: "A startup's name, the round and a link to the article",
    credit: "The article is linked",
    applying: "Doesn't apply: it finds startups, not roles",
    tested: "Live run of 22 Dec 2026: 246 headlines in the 12 feeds read then. Five of today's seven are unchanged since; all answered on 23 Dec.",
  },
  // ------------------------------------------------------------ need something first
  jsearch: {
    docs: ["https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch"],
    checked: D22,
    method: "Google for Jobs through the JSearch API on RapidAPI, under that vendor's terms. The permitted way to see roles posted on LinkedIn, Naukri and Indeed.",
    auth: "Your own free RapidAPI key",
    cost: "Free plan, no card. ColdDoor never moves you to a paid one.",
    quota: "200 requests a month on the free plan. A workspace uses at most 6 a day, Regular Jobs 4, and both stop when RapidAPI says the plan is used up. One key used in both shares its month",
    keep: "Roles of the last three days, linked to where they were posted",
    credit: "“Google for Jobs”, and the site it was posted on",
    applying: "Where the job was posted",
    tested: "Against a stand-in only: no real key has been added yet",
  },
  adzuna: {
    docs: ["https://developer.adzuna.com/docs/terms_of_service"],
    checked: D23,
    method: "Its official API",
    auth: "Your own free key",
    cost: "Free for a personal search or a public, free site. Showing its listings behind a sign-in, as ColdDoor does, needs Adzuna's commercial licence.",
    quota: "Shown in your Adzuna account. ColdDoor makes at most 20 searches every 6 hours.",
    keep: "Refreshed regularly; closed ones go; everything goes with your key",
    credit: "An “Adzuna” label of at least 116 × 23 px, linked",
    applying: "From Adzuna's page",
    tested: "Against a stand-in only: no real key has been added yet",
  },
  jooble: {
    docs: ["https://in.jooble.org/api/about", "https://jooble.org/info/terms"],
    checked: D23,
    method: "Its official API. Its site itself may not be read by programs.",
    auth: "Your own free key, sent by Jooble on request",
    cost: "Free",
    quota: "None stated. ColdDoor makes at most 12 searches every 6 hours.",
    keep: "Its results may be shown on your own site, in your own design",
    credit: "Jooble is named and linked",
    applying: "From Jooble's page",
    tested: "Against a stand-in only: no real key has been added yet",
  },
  linkedinalerts: {
    docs: ["https://www.linkedin.com/legal/user-agreement"],
    checked: D23,
    method: "The job-alert emails LinkedIn sends to your own Gmail, once you switch it on. LinkedIn itself is never opened.",
    auth: "Your Gmail connection, and your say-so in Settings",
    cost: "Free",
    quota: "With each hourly run",
    keep: "What's in the email, in your own account only",
    credit: "LinkedIn is named and linked",
    applying: "On LinkedIn, yourself",
    tested: "With made-up alert emails in the tests",
  },
  upwork: closed(["https://www.upwork.com/developer/documentation/graphql/api/docs/index.html"], "Only its GraphQL API, with a key Upwork approves after review. Its job RSS feeds ended in 2024.", {
    checked: D22,
    auth: "An API key Upwork approves",
    cost: "The API is free; proposals cost Connects",
    keep: "Personal use only; nothing kept over 24 hours",
    applying: PREPARED,
  }),
  freelancer: closed(["https://www.freelancer.com/about/apiterms", "https://developers.freelancer.com/"], "Its API, and its user agreement wants written permission for automated access", {
    checked: D22,
    auth: "An app token and Freelancer.com's written permission",
    cost: "The API is free; a few free bids, then paid",
    keep: "Refreshed at least daily, stored encrypted, never republished",
    applying: PREPARED,
  }),
  discord: closed(["https://docs.discord.com/developers/events/gateway"], "Only a bot that a server's admins add, in the channels they allow. Reading messages is a permission Discord grants separately.", {
    checked: D22,
    auth: "A bot token, and each server's admins",
    cost: "Free",
  }),
  x: closed(["https://docs.x.com/x-api/getting-started/pricing"], "Its search API, paid for every post read", {
    checked: D22,
    auth: "A developer account",
    cost: "About $0.005 for each post read; nothing free. Off unless you approve the cost.",
    keep: "Deleted posts must go within 24 hours; no automated replies or messages without consent",
  }),
  producthunt: closed(["https://api.producthunt.com/v2/docs"], "Its API, for non-commercial use unless it agrees otherwise", {
    checked: D22,
    auth: "A developer token",
    cost: "Free",
    quota: "6,250 points every 15 minutes",
  }),
  ycpages: closed(["https://www.ycombinator.com/legal", "https://www.ycombinator.com/robots.txt"], "Nothing without YC's written permission: its terms rule out robots and scraping, though its robots.txt allows them. ColdDoor stopped reading them in December 2026.", {
    auth: "YC's written permission",
    cost: "Free",
    keep: "What was read before stays; roles nobody checks any more close after three weeks",
    applying: FORM,
    tested: "Off: the tests make sure no request goes there without that permission.",
  }),
  // ------------------------------------------------------------ search links, or nothing
  linkedin: closed(["https://www.linkedin.com/legal/user-agreement"], "None for reading: section 8.2 rules out robots, scripts and any other way of copying its pages. ColdDoor writes the search and you open it."),
  reddit: closed(["https://redditinc.com/policies/data-api-terms"], "New API access stopped in 2026, RSS ended, and the public API closes in 2027. Commercial use needs Reddit's agreement."),
  indeed: closed(["https://www.indeed.com/legal"], "No public job feed, and its terms rule out bots and scripts for applying"),
  naukri: closed(["https://www.naukri.com/termsconditions"], "No public job feed, and its terms rule out automated reading", { checked: D22 }),
  wellfound: closed(["https://wellfound.com/terms"], "None: its terms rule out collecting its content, by a program or by hand. Startups that use Greenhouse, Lever, Ashby or Workable are read there."),
  foundit: closed(["https://www.foundit.in"], "No public job feed; its terms couldn't be read by a program"),
  hirist: closed(["https://www.hirist.tech/terms"], "None: its terms say it keeps robots out. iimjobs is run by the same company."),
  glassdoor: closed(["https://www.glassdoor.com/about/terms.htm"], "None: its pages are for “humans only”"),
  instahyre: closed(["https://www.instahyre.com/terms/"], "No public job feed; its terms couldn't be read by a program"),
  cutshort: closed(["https://cutshort.io/terms"], "None: its terms rule out bots and scraping"),
  toptal: closed(["https://www.toptal.com/tos"], "None: its terms rule out scrapers, spiders and robots", { applying: "Screening, then inside Toptal" }),
  contra: closed(["https://contra.com/policies/terms"], "None: its terms rule out robots, crawlers and data mining", { applying: PREPARED }),
  arc: closed(["https://arc.dev/terms"], "None: its terms rule out scripts and robots", { applying: "Inside Arc, after vetting" }),
  braintrust: closed(["https://www.usebraintrust.com"], "None: its terms rule out unauthorised tools and mirroring", { checked: D22, applying: "Inside Braintrust" }),
  remotive: closed(["https://github.com/remotive-com/remote-jobs-api"], "Its free API may not be shown to collect sign-ups, and ColdDoor works behind one. It stopped reading it in December 2026."),
  getonbrd: closed(["https://www.getonbrd.com/api-doc"], "Its API wants listings shown unchanged and taken down within 24 hours, and had two remote freelance roles in 30 days", { checked: D22 }),
  smartrecruiters: closed(["https://developers.smartrecruiters.com/docs/posting-api"], "Its posting API needs the employer's key, and robots.txt turns every reader but LinkedIn away", { checked: D22, applying: FORM }),
  personio: closed(["https://developer.personio.de/"], "Its feed is for a company's own site, and robots.txt turns readers away", { checked: D22, applying: FORM }),
  fiverr: closed(["https://www.fiverr.com"], "No public feed: buyers find you, and briefs arrive inside Fiverr", { checked: D22, applying: "Inside Fiverr" }),
  guru: closed(["https://www.guru.com/terms-of-service/"], "No public feed or API", { applying: PREPARED }),
  malt: closed(["https://www.malt.com"], "No public feed for freelancers", { checked: D22, applying: "Inside Malt" }),
  workana: closed(["https://www.workana.com"], "No public feed", { checked: D22, applying: PREPARED }),
  truelancer: closed(["https://www.truelancer.com"], "No public feed", { checked: D22, applying: PREPARED }),
  twine: closed(["https://www.twine.net/terms"], "None: using its content commercially, or extracting data, needs a licence", { applying: "Inside Twine" }),
  pph: closed(["https://www.peopleperhour.com/static/terms"], "No public feed or API", { applying: PREPARED }),
  flexiple: closed(["https://flexiple.com"], "No public feed: screening first", { checked: D22, applying: "Inside Flexiple, after screening" }),
  lemon: closed(["https://lemon.io"], "No public feed: vetting first", { checked: D22, applying: "Matched after vetting" }),
  gunio: closed(["https://gun.io"], "No public feed: vetting first", { checked: D22, applying: "Matched after vetting" }),
  indiehackers: closed(["https://www.indiehackers.com"], "No official API or feed", { checked: D22 }),
} satisfies Record<string, Facts>;

export type FactsId = keyof typeof FACTS;

/** What each is called, and where it lives. */
const WHO: Record<FactsId, [name: string, site: string]> = {
  boards: ["Company job boards", "https://colddoor.vercel.app/jobs"],
  openlist: ["Large companies' job list (Stapply)", "https://data.stapply.ai"],
  hn: ["Hacker News", "https://news.ycombinator.com"],
  himalayas: ["Himalayas", "https://himalayas.app"],
  jobicy: ["Jobicy", "https://jobicy.com"],
  remoteok: ["Remote OK", "https://remoteok.com"],
  weworkremotely: ["We Work Remotely", "https://weworkremotely.com"],
  workingnomads: ["Working Nomads", "https://www.workingnomads.com"],
  workablejobs: ["Workable job search", "https://jobs.workable.com"],
  arbeitnow: ["Arbeitnow", "https://www.arbeitnow.com"],
  fourdayweek: ["4 Day Week", "https://4dayweek.io"],
  opentrain: ["OpenTrain AI", "https://www.opentrain.ai"],
  aitrainer: ["AI Trainer (aitrainer.work)", "https://aitrainer.work"],
  remotejobs: ["RemoteJobs.org", "https://remotejobs.org"],
  wordpress: ["WordPress Jobs", "https://jobs.wordpress.net"],
  pythonorg: ["Python Job Board", "https://www.python.org/jobs/"],
  vcboards: ["Venture firms' job boards", "https://www.getro.com"],
  funding: ["Funding news", "https://techcrunch.com/category/venture/"],
  jsearch: ["Google for Jobs (JSearch)", "https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch"],
  adzuna: ["Adzuna", "https://www.adzuna.in"],
  jooble: ["Jooble", "https://in.jooble.org"],
  linkedinalerts: ["LinkedIn job-alert emails", "https://www.linkedin.com/jobs/"],
  upwork: ["Upwork", "https://www.upwork.com"],
  freelancer: ["Freelancer.com", "https://www.freelancer.com"],
  discord: ["Discord", "https://discord.com"],
  x: ["X (Twitter)", "https://x.com"],
  producthunt: ["Product Hunt", "https://www.producthunt.com"],
  ycpages: ["Y Combinator's own pages", "https://www.ycombinator.com/jobs"],
  linkedin: ["LinkedIn", "https://www.linkedin.com"],
  reddit: ["Reddit", "https://www.reddit.com"],
  indeed: ["Indeed", "https://www.indeed.com"],
  naukri: ["Naukri", "https://www.naukri.com"],
  wellfound: ["Wellfound", "https://wellfound.com"],
  foundit: ["Foundit", "https://www.foundit.in"],
  hirist: ["hirist and iimjobs", "https://www.hirist.tech"],
  glassdoor: ["Glassdoor", "https://www.glassdoor.com"],
  instahyre: ["Instahyre", "https://www.instahyre.com"],
  cutshort: ["Cutshort", "https://cutshort.io"],
  toptal: ["Toptal", "https://www.toptal.com"],
  contra: ["Contra", "https://contra.com"],
  arc: ["Arc.dev", "https://arc.dev"],
  braintrust: ["Braintrust", "https://www.usebraintrust.com"],
  remotive: ["Remotive", "https://remotive.com"],
  getonbrd: ["Get on Board", "https://www.getonbrd.com"],
  smartrecruiters: ["SmartRecruiters", "https://www.smartrecruiters.com"],
  personio: ["Personio", "https://www.personio.com"],
  fiverr: ["Fiverr", "https://www.fiverr.com"],
  guru: ["Guru", "https://www.guru.com"],
  malt: ["Malt", "https://www.malt.com"],
  workana: ["Workana", "https://www.workana.com"],
  truelancer: ["Truelancer", "https://www.truelancer.com"],
  twine: ["Twine", "https://www.twine.net"],
  pph: ["PeoplePerHour", "https://www.peopleperhour.com"],
  flexiple: ["Flexiple", "https://flexiple.com"],
  lemon: ["Lemon.io", "https://lemon.io"],
  gunio: ["Gun.io", "https://gun.io"],
  indiehackers: ["Indie Hackers", "https://www.indiehackers.com"],
};

/** One platform as one of the products uses it. */
export interface SourceInfo {
  id: FactsId;
  name: string;
  site: string;
  /** what this product finds there */
  offers: string;
  status: SourceStatus;
  /** the ones it reads: at most this often */
  everyMinutes?: number;
  /** what else a reader should know */
  note?: string;
  /** holds nothing but this kind of work: only read while somebody looks for it (lib/relevance/fields.ts) */
  only?: "ai_training";
}
export const source = (id: FactsId, status: SourceStatus, offers: string, more: Pick<SourceInfo, "everyMinutes" | "note" | "only"> = {}): SourceInfo => ({ id, name: WHO[id][0], site: WHO[id][1], status, offers, ...more });
export const factsOf = (id: FactsId): Facts => FACTS[id];
export const nameOf = (id: FactsId): string => WHO[id][0];

/** The hiring systems whose public careers pages are read, and what each says about it (asked once each on 23 Dec 2026). */
export const HIRING_SYSTEMS: { name: string; docs: string | null; says: string }[] = [
  { name: "Greenhouse", docs: "https://docs.greenhouse.io/job-board.html", says: "Documented for reading without a key" },
  { name: "Lever", docs: "https://github.com/lever/postings-api", says: "Documented for reading without a key; one request a second" },
  { name: "Ashby", docs: "https://developers.ashbyhq.com/docs/public-job-posting-api", says: "Documented for reading without a key" },
  { name: "Workable", docs: "https://help.workable.com/hc/en-us/articles/115012771647", says: "Published jobs readable without a key" },
  { name: "Recruitee", docs: "https://docs.recruitee.com/reference/offers", says: "Documented for reading without a key" },
  { name: "Gem", docs: "https://api.gem.com/job_board/v0/reference", says: "A public job-board API; its page needs a browser" },
  { name: "Manatal", docs: "https://developers.manatal.com/reference/getting-started", says: "Has a documented career-page API, and that is what's read. The terms of the career pages themselves rule tools out, so the browser extension leaves their forms to you" },
  { name: "Comeet", docs: "https://developers.comeet.com/reference/careers-api-overview", says: "Its API needs the company's token, so the public careers page is read. Where it gives no posting day, the day on the opening's own page counts" },
  { name: "JOIN", docs: "https://docs.join.com/reference", says: "Its API needs the company's token, so the public careers page is read. The posting day comes from the opening's own page" },
  ...["Breezy HR", "Keka", "Zoho Recruit", "Workday", "Teamtailor", "BambooHR", "Rippling", "Jobvite", "Pinpoint", "JazzHR"].map((name) => ({
    name,
    docs: null,
    says: `Nothing found on reading its public careers pages by program; robots.txt allows the addresses read${
      name === "Breezy HR" ? ". Its feed renews the day of an old opening, so the day on the opening's own page counts when it's earlier" : name === "Pinpoint" || name === "JazzHR" ? ". Its feed gives no posting day, so it comes from the opening's own page, where that has one" : ""
    }`,
  })),
  { name: "Other companies' own careers pages", docs: null, says: "Openings marked up for search engines, where the site's robots.txt allows it" },
];
