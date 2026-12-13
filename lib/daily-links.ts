/**
 * Sites whose terms forbid automated collection. The app never scrapes them; these links
 * open each one already filtered (newest first, last day) so checking them takes minutes.
 */
export interface LinkGroup {
  site: string;
  note: string;
  links: { label: string; url: string }[];
}

const li = (keywords: string, extra = "location=India", window = 86400) =>
  `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(keywords)}&${extra}&f_TPR=r${window}&sortBy=DD`;

export const DAILY_LINKS: LinkGroup[] = [
  {
    site: "LinkedIn — founders posting “we're hiring”",
    note: "The best source of founder contacts LinkedIn has: posts, not job ads. Comment or DM the poster.",
    links: [
      { label: "“hiring” + full stack, last 24 h", url: "https://www.linkedin.com/search/results/content/?keywords=%22hiring%22%20%22full%20stack%22&datePosted=%22past-24h%22&sortBy=%22date_posted%22" },
      { label: "“hiring” + founding engineer, last 24 h", url: "https://www.linkedin.com/search/results/content/?keywords=%22hiring%22%20%22founding%20engineer%22&datePosted=%22past-24h%22&sortBy=%22date_posted%22" },
      { label: "“hiring” + Next.js, last week", url: "https://www.linkedin.com/search/results/content/?keywords=%22hiring%22%20%22next.js%22&datePosted=%22past-week%22&sortBy=%22date_posted%22" },
    ],
  },
  {
    site: "LinkedIn Jobs (last 24 h, newest first)",
    note: "Apply within the first hours; ~20 earliest applicants get read.",
    links: [
      { label: "Full stack developer, India", url: li("full stack developer") },
      { label: "Full stack, remote, India", url: li("full stack developer", "location=India&f_WT=2") },
      { label: "Full stack, remote, worldwide", url: li("full stack engineer", "geoId=92000000&f_WT=2") },
      { label: "Next.js developer, India", url: li("next.js") },
      { label: "AI full stack engineer, India", url: li("AI full stack engineer") },
      { label: "Founding engineer, remote, worldwide (last week)", url: li("founding engineer", "geoId=92000000&f_WT=2", 604800) },
    ],
  },
  {
    site: "Naukri (2+ years, posted in the last day)",
    note: "Refresh one small thing on your Naukri profile each morning; recruiters sort by freshness.",
    links: [
      { label: "Full stack developer", url: "https://www.naukri.com/full-stack-developer-jobs?k=full%20stack%20developer&experience=2&jobAge=1" },
      { label: "React.js developer", url: "https://www.naukri.com/react-js-developer-jobs?k=react%20js%20developer&experience=2&jobAge=1" },
      { label: "Next.js developer", url: "https://www.naukri.com/next-js-developer-jobs?k=next%20js%20developer&experience=2&jobAge=1" },
      { label: "Node.js developer", url: "https://www.naukri.com/node-js-developer-jobs?k=node%20js%20developer&experience=2&jobAge=1" },
    ],
  },
  {
    site: "Wellfound (startups)",
    note: "Startup roles with the team listed; message the founder from the company page.",
    links: [
      { label: "Full stack, India", url: "https://wellfound.com/role/l/full-stack-engineer/india" },
      { label: "Full stack, remote", url: "https://wellfound.com/role/r/full-stack-engineer" },
      { label: "Software engineer, Bengaluru", url: "https://wellfound.com/role/l/software-engineer/bangalore" },
    ],
  },
  {
    site: "Foundit, hirist, iimjobs (India)",
    note: "Where many Indian product companies and GCCs post first. These sites don't allow automated reading, so open them here.",
    links: [
      { label: "Foundit: full stack, 2–5 years", url: "https://www.foundit.in/srp/results?query=full%20stack%20developer&locations=India&experienceRanges=2~5" },
      { label: "Foundit: React developer, 2–5 years", url: "https://www.foundit.in/srp/results?query=react%20developer&locations=India&experienceRanges=2~5" },
      { label: "hirist: full stack developer", url: "https://www.hirist.tech/k/full-stack-developer-jobs" },
      { label: "hirist: React developer", url: "https://www.hirist.tech/k/react-developer-jobs" },
      { label: "iimjobs: full stack developer", url: "https://www.iimjobs.com/k/full-stack-developer-jobs" },
    ],
  },
  {
    site: "Indeed, Glassdoor, Instahyre, Cutshort",
    note: "Mid-size product companies and Indian startups.",
    links: [
      { label: "Indeed: full stack, last 24 h", url: "https://in.indeed.com/jobs?q=full+stack+developer&l=India&fromage=1&sort=date" },
      { label: "Indeed: remote, last 3 days", url: "https://in.indeed.com/jobs?q=full+stack+developer&l=remote&fromage=3&sort=date" },
      { label: "Glassdoor: full stack, last day", url: "https://www.glassdoor.co.in/Job/india-full-stack-developer-jobs-SRCH_IL.0,5_IN115_KO6,26.htm?fromAge=1" },
      { label: "Cutshort: full stack developer", url: "https://cutshort.io/jobs/full-stack-developer-jobs" },
      { label: "Instahyre (sign in, then search)", url: "https://www.instahyre.com/search-jobs/" },
    ],
  },
  {
    site: "Founders on X and Reddit",
    note: "Early-stage founders often post here before any job board.",
    links: [
      { label: "X: “we're hiring” full stack, latest", url: "https://x.com/search?q=%22we%27re%20hiring%22%20%22full%20stack%22&f=live" },
      { label: "X: “founding engineer” hiring, latest", url: "https://x.com/search?q=%22founding%20engineer%22%20hiring&f=live" },
      { label: "r/developersIndia hiring threads", url: "https://www.reddit.com/r/developersIndia/search/?q=hiring&sort=new" },
    ],
  },
  {
    site: "Remote talent networks (start once; pays off in weeks)",
    note: "Vetting takes days, then roles come to you.",
    links: [
      { label: "Uplers", url: "https://www.uplers.com/" },
      { label: "Turing", url: "https://www.turing.com/jobs" },
      { label: "Arc.dev", url: "https://arc.dev/remote-jobs" },
      { label: "Index.dev", url: "https://www.index.dev/" },
    ],
  },
];
