/** Display names for where a job came from (client-safe). */
export const SOURCE_LABEL: Record<string, string> = {
  hn: "HN Who is hiring",
  yc: "YC jobs",
  himalayas: "Himalayas",
  remoteok: "Remote OK",
  remotive: "Remotive",
  wwr: "We Work Remotely",
  jobicy: "Jobicy",
  workingnomads: "Working Nomads",
  workablejobs: "Workable job search",
  arbeitnow: "Arbeitnow",
  fourdayweek: "4 Day Week",
  greenhouse: "Careers page (Greenhouse)",
  lever: "Careers page (Lever)",
  ashby: "Careers page (Ashby)",
  workable: "Careers page (Workable)",
  recruitee: "Careers page (Recruitee)",
  smartrecruiters: "Careers page (SmartRecruiters)",
  breezy: "Careers page (Breezy)",
  keka: "Careers page (Keka)",
  zohorecruit: "Careers page (Zoho Recruit)",
  personio: "Careers page (Personio)",
  workday: "Careers page (Workday)",
  teamtailor: "Careers page (Teamtailor)",
  bamboohr: "Careers page (BambooHR)",
  rippling: "Careers page (Rippling)",
  gem: "Careers page (Gem)",
  jobvite: "Careers page (Jobvite)",
  pinpoint: "Careers page (Pinpoint)",
  comeet: "Careers page (Comeet)",
  join: "Careers page (JOIN)",
  manatal: "Careers page (Manatal)",
  jazzhr: "Careers page (JazzHR)",
  phenom: "Careers page (Phenom)",
  oracle: "Careers page (Oracle)",
  eightfold: "Careers page (Eightfold)",
  darwinbox: "Careers page (Darwinbox)",
  talentbrew: "Careers page (TalentBrew)",
  avature: "Careers page (Avature)",
  vcboard: "VC portfolio job board",
  careers: "Company careers page",
  adzuna: "Adzuna",
  jooble: "Jooble",
  jsearch: "Google for Jobs",
};

export const BOARD_SOURCES = ["himalayas", "remoteok", "remotive", "wwr", "jobicy", "workingnomads", "workablejobs", "arbeitnow", "fourdayweek", "vcboard", "adzuna", "jooble", "jsearch"];
export const ATS_SOURCE_LIST = [
  "greenhouse",
  "lever",
  "ashby",
  "workable",
  "recruitee",
  "smartrecruiters",
  "breezy",
  "keka",
  "zohorecruit",
  "personio",
  "workday",
  "teamtailor",
  "bamboohr",
  "rippling",
  "gem",
  "jobvite",
  "pinpoint",
  "comeet",
  "join",
  "manatal",
  "jazzhr",
  "phenom",
  "oracle",
  "eightfold",
  "darwinbox",
  "talentbrew",
  "avature",
  "careers",
];

export function sourceLabel(source: string | null | undefined): string {
  return (source && SOURCE_LABEL[source]) || source || "";
}

export function postLinkLabel(source: string | null | undefined): string {
  if (source === "hn") return "Read their post ↗";
  if (source === "yc") return "Job page ↗";
  // VC-board roles link to the company's own page, not the VC's board
  if (source && (ATS_SOURCE_LIST.includes(source) || source === "vcboard")) return "Their careers page ↗";
  return `On ${sourceLabel(source)} ↗`;
}

/** Where to credit a board, as several boards' terms ask (a followed link back to them). */
export const SOURCE_HOME: Record<string, string> = {
  hn: "https://news.ycombinator.com",
  yc: "https://news.ycombinator.com/jobs",
  himalayas: "https://himalayas.app",
  remoteok: "https://remoteok.com",
  remotive: "https://remotive.com",
  wwr: "https://weworkremotely.com",
  jobicy: "https://jobicy.com",
  workingnomads: "https://www.workingnomads.com",
  workablejobs: "https://jobs.workable.com",
  arbeitnow: "https://www.arbeitnow.com",
  fourdayweek: "https://4dayweek.io",
  adzuna: "https://www.adzuna.in",
  jooble: "https://in.jooble.org",
  jsearch: "https://www.google.com/search?q=jobs",
};

