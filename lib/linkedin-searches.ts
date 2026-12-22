import { parseJson } from "./db";
import { countryName, myCountries } from "./places";
import { getProfile } from "./profile";
import { deleteSetting, putSetting, setting } from "./settings";
import { wishesOf, wishRoles } from "./wishes";

/**
 * LinkedIn hiring posts and jobs, your way (Daily searches). LinkedIn's terms forbid automated
 * collection and it offers no API for this, so ColdDoor never reads LinkedIn: it builds the
 * searches (every role in your lists, each combined with your hiring phrases) and you open them
 * in your own LinkedIn, newest first.
 *
 * Posts:  linkedin.com/search/results/content/?keywords="React Developer" AND ("hiring" OR …)
 * Jobs:   linkedin.com/jobs/search/?keywords=React Developer&location=India&f_TPR=r86400&f_WT=…&f_E=…
 */

export interface LinkedInGroup {
  name: string;
  roles: string[];
}

export interface LinkedInPrefs {
  groups: LinkedInGroup[];
  phrases: string[];
  /** for job searches; posts can't be filtered by place */
  location: string;
  /** posts must also mention one of these (empty: any) */
  postPlaces: string;
  /** technologies posts must also mention (empty: any) */
  stack: string;
  posted: "past-24h" | "past-week" | "past-month";
  workplace: ("onsite" | "remote" | "hybrid")[];
  experience: ("internship" | "entry" | "associate" | "mid")[];
}

export const DEFAULT_LINKEDIN: LinkedInPrefs = {
  groups: [
    { name: "Software engineering", roles: ["Software Engineer", "Software Developer", "SDE 1", "SDE 2"] },
    { name: "Frontend", roles: ["Frontend Engineer", "Frontend Developer", "React Developer", "Next.js Developer", "UI Engineer", "JavaScript Developer", "TypeScript Developer"] },
    { name: "AI engineering", roles: ["AI Engineer", "Generative AI Engineer", "LLM Engineer", "Applied AI Engineer", "AI Developer", "RAG Engineer", "AI Agent Developer"] },
    { name: "Full stack", roles: ["Full Stack Engineer", "Full Stack Developer", "MERN Stack Developer", "React Node.js Developer", "Fullstack Engineer"] },
    { name: "Backend", roles: ["Backend Engineer", "Backend Developer", "Golang Developer", "Go Developer", "Node.js Developer"] },
  ],
  phrases: [
    "hiring",
    "we're hiring",
    "we are hiring",
    "join our team",
    "looking for developers",
    "open positions",
    "hiring immediately",
    "immediate opening",
    "send your resume",
    "share your CV",
    "DM me",
    "email your resume",
    "hiring alert",
    "job opportunity",
    "referral opportunity",
  ],
  location: "India",
  postPlaces: "",
  stack: "",
  posted: "past-24h",
  workplace: ["onsite", "remote", "hybrid"],
  experience: ["entry", "associate", "mid"],
};

/** The suggested searches: for the roles you say you look for (Profile), else the usual developer ones. */
export function suggestedLinkedIn(raw = getProfile().preferences.wishes): LinkedInPrefs {
  const w = wishesOf(raw);
  const roles = wishRoles(w);
  if (!roles.length) return DEFAULT_LINKEDIN;
  const [first] = myCountries(w.places).countries;
  return {
    ...DEFAULT_LINKEDIN,
    groups: [{ name: "What you look for", roles: roles.slice(0, 40) }],
    location: first ? countryName(first) : DEFAULT_LINKEDIN.location,
    workplace: w.modes.length ? [...w.modes] : DEFAULT_LINKEDIN.workplace,
  };
}

export function linkedInPrefs(): LinkedInPrefs {
  const p = { ...suggestedLinkedIn(), ...parseJson<Partial<LinkedInPrefs>>(setting("linkedin_searches"), {}) };
  return { ...p, groups: (p.groups ?? []).filter((g) => g.roles?.length) };
}

export function saveLinkedInPrefs(p: LinkedInPrefs): void {
  putSetting("linkedin_searches", JSON.stringify(p));
}
/** Back to the suggested ones, which follow what you look for. */
export const resetLinkedInPrefs = (): void => deleteSetting("linkedin_searches");

/** "Frontend: React Developer, UI Engineer" per line ⇄ groups. */
export const groupsToText = (groups: LinkedInGroup[]) => groups.map((g) => `${g.name}: ${g.roles.join(", ")}`).join("\n");

export function textToGroups(text: string): LinkedInGroup[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 20)
    .map((line, i) => {
      const [name, rest] = line.includes(":") ? [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1)] : [`Group ${i + 1}`, line];
      return {
        name: name.trim().slice(0, 40) || `Group ${i + 1}`,
        roles: rest
          .split(",")
          .map((r) => r.trim().replace(/"/g, "").slice(0, 60))
          .filter(Boolean)
          .slice(0, 15),
      };
    })
    .filter((g) => g.roles.length);
}

const quote = (s: string) => `"${s.replace(/"/g, "")}"`;
const anyOf = (list: string[]) => (list.length === 1 ? quote(list[0]) : `(${list.map(quote).join(" OR ")})`);
const words = (s: string) =>
  s
    .split(",")
    .map((w) => w.trim())
    .filter(Boolean);

/** Spaces as %20, as LinkedIn's own links write them (its search page may not read "+" as a space). */
const query = (params: Record<string, string>) =>
  Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");

const TPR: Record<LinkedInPrefs["posted"], number> = { "past-24h": 86_400, "past-week": 604_800, "past-month": 2_592_000 };
const WT: Record<string, number> = { onsite: 1, remote: 2, hybrid: 3 };
const EXP: Record<string, number> = { internship: 1, entry: 2, associate: 3, mid: 4 };

/** Hiring posts for one role, combined with your phrases (and places/stack when set). */
export function postsUrl(role: string, p: LinkedInPrefs): string {
  const parts = [quote(role)];
  if (p.phrases.length) parts.push(anyOf(p.phrases));
  if (words(p.postPlaces).length) parts.push(anyOf(words(p.postPlaces)));
  if (words(p.stack).length) parts.push(anyOf(words(p.stack)));
  return `https://www.linkedin.com/search/results/content/?${query({ keywords: parts.join(" AND "), datePosted: JSON.stringify(p.posted), sortBy: JSON.stringify("date_posted") })}`;
}

/** Job listings for one role, newest first, with your place, time, workplace and experience filters. */
export function jobsUrl(role: string, p: LinkedInPrefs): string {
  const q: Record<string, string> = { keywords: role };
  if (p.location.trim()) q.location = p.location.trim();
  q.f_TPR = `r${TPR[p.posted]}`;
  const wt = p.workplace.map((w) => WT[w]).filter(Boolean);
  if (wt.length && wt.length < 3) q.f_WT = wt.join(",");
  const e = p.experience.map((x) => EXP[x]).filter(Boolean);
  if (e.length) q.f_E = e.join(",");
  q.sortBy = "DD";
  return `https://www.linkedin.com/jobs/search/?${query(q)}`;
}
