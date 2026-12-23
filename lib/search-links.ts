import { countryName } from "./places";
import { HIRING_PHRASES, onceEach, PROJECT_PRESETS, WORK_PHRASES } from "./roles";
import type { WorkspaceMode } from "./workspace-types";

/**
 * Searches to open yourself, on sites that don't allow automated reading (LinkedIn, X, Reddit,
 * Upwork…). ColdDoor only writes the address: roles, the words people hiring use, and a place. It
 * never opens it, and never puts anything about you in it: no name, email, employer or rate.
 */

export interface SearchLink {
  site: string;
  label: string;
  url: string;
}
export interface RoleLinks {
  role: string;
  links: SearchLink[];
}

const q = (params: Record<string, string>) =>
  Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
const quote = (s: string) => `"${s.replace(/["\\]/g, " ").replace(/\s+/g, " ").trim()}"`;
const anyOf = (xs: string[]) => (xs.length === 1 ? quote(xs[0]) : `(${xs.map(quote).join(" OR ")})`);

/** The ways one search is asked: what a post must have one of. */
export function phrasesFor(mode: WorkspaceMode): string[] {
  const contractor = ["contract", "contractor", "fixed term", "B2B", "consulting", "part-time", "immediate requirement", "send CV"];
  const freelance = ["freelancer", "freelance", "paid project", "looking for", "development partner", "agency", "consulting"];
  if (mode === "contractor") return contractor;
  if (mode === "freelance") return freelance;
  return [...new Set([...freelance, "contract", "contractor", "part-time", ...WORK_PHRASES])];
}
export const DEFAULT_HIRING = HIRING_PHRASES;

export interface LinkOptions {
  mode: WorkspaceMode;
  phrases: string[];
  /** a country for the job searches; empty: anywhere */
  place: string;
  remoteOnly: boolean;
}

/** LinkedIn posts from the last day that name the role and any of the phrases, newest first. */
export const linkedInPosts = (role: string, phrases: string[]): string =>
  `https://www.linkedin.com/search/results/content/?${q({ keywords: phrases.length ? `${quote(role)} AND ${anyOf(phrases)}` : quote(role), datePosted: '"past-24h"', sortBy: '"date_posted"' })}`;

/** One role on every site, for contract or freelance work. */
export function roleLinks(role: string, o: LinkOptions): RoleLinks {
  const words = o.phrases.slice(0, 10);
  const short = words.slice(0, 5);
  const contractor = o.mode !== "freelance";
  const freelance = o.mode !== "contractor";
  const links: SearchLink[] = [
    { site: "LinkedIn", label: "LinkedIn posts", url: linkedInPosts(role, words) },
    {
      site: "LinkedIn",
      label: "LinkedIn jobs",
      // f_JT: contract, part-time, temporary. f_WT 2: remote.
      url: `https://www.linkedin.com/jobs/search/?${q({ keywords: role, ...(o.place ? { location: o.place } : { location: "Worldwide" }), f_TPR: "r86400", f_JT: contractor ? "C,P,T" : "C,P", ...(o.remoteOnly ? { f_WT: "2" } : {}), sortBy: "DD" })}`,
    },
    { site: "X", label: "X", url: `https://x.com/search?${q({ q: `${quote(role)} ${anyOf(["hiring", "looking for", ...short.slice(0, 3)])} -"for hire" -"hire me" -filter:replies`, f: "live" })}` },
    { site: "Google", label: "Google, last 24 h", url: `https://www.google.com/search?${q({ q: `${quote(role)} ${anyOf(short)} -"for hire" -"hire me"${o.place ? ` ${o.place}` : ""}`, tbs: "qdr:d" })}` },
  ];
  if (freelance)
    links.push(
      { site: "Upwork", label: "Upwork", url: `https://www.upwork.com/nx/search/jobs/?${q({ q: role, sort: "recency" })}` },
      { site: "Freelancer.com", label: "Freelancer", url: `https://www.freelancer.com/jobs/?${q({ keyword: role })}` },
      { site: "Reddit", label: "Reddit r/forhire", url: `https://www.reddit.com/r/forhire/search/?${q({ q: `title:"[Hiring]" ${role}`, restrict_sr: "1", sort: "new", t: "week" })}` },
    );
  if (contractor) links.push({ site: "Indeed", label: "Indeed", url: `https://www.indeed.com/jobs?${q({ q: `${role} contract`, l: o.place || "Remote", fromage: "1", sort: "date" })}` });
  return { role, links };
}

/** What a project preset is searched by: a client's words for it, not a job title. */
const PROJECT_WORDS: Record<string, string> = { "paid-project": "paid project developer", mvp: "build an MVP", "website-saas": "website developer needed", chatbot: "AI chatbot developer", "ai-automation": "AI automation", dashboard: "dashboard developer", "app-development": "app developer needed", subcontracting: "agency subcontractor" };
export const projectSearch = (id: string): string => PROJECT_WORDS[id] ?? PROJECT_PRESETS.find((p) => p.id === id)?.titles[0] ?? id;

/** Every role and project looked for, with its links; near-same titles once ("SDE 1" and "Software engineer 1"). */
export function allLinks(roles: string[], projects: string[], o: LinkOptions, most = 10): RoleLinks[] {
  return onceEach([...roles, ...projects.map(projectSearch)])
    .slice(0, most)
    .map((r) => roleLinks(r, o));
}

// ---------------------------------------------------------------- Regular Jobs

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/\.(?=js\b)/g, "-")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Indeed's own site for a country, where it has one (looked up 23 Dec 2026). */
const INDEED: Record<string, string> = {
  ...Object.fromEntries("AE AR AT AU BE BR CA CH CL CO CZ DE DK EG ES FI FR GR HK HU ID IE IL IN IT JP KW LU MA MX NG NL NO NZ OM PE PH PK PL PT QA RO SA SE SG TH TR TW UA VN ZA".split(" ").map((c) => [c, c.toLowerCase()])),
  GB: "uk",
  MY: "malaysia",
  US: "www",
};

/** One role on the job sites ColdDoor can't read, newest first: for Daily searches. Without a country it's India. */
export function jobSiteLinks(role: string, country: string | null, remoteOnly = false): RoleLinks {
  const at = country ?? "IN";
  const where = countryName(at);
  const near = remoteOnly ? "Remote" : where;
  const site = INDEED[at];
  return {
    role,
    links: [
      ...(at === "IN" ? [{ site: "Naukri", label: "Naukri", url: `https://www.naukri.com/${slug(role)}-jobs?${q({ k: role, jobAge: "1", ...(remoteOnly ? { wfhType: "2" } : {}) })}` }] : []),
      { site: "Indeed", label: "Indeed", url: `https://${site ?? "www"}.indeed.com/jobs?${q({ q: role, l: site ? near : "Remote", fromage: "1", sort: "date" })}` },
      ...(at === "IN" ? [{ site: "Foundit", label: "Foundit", url: `https://www.foundit.in/srp/results?${q({ query: role, locations: remoteOnly ? "Remote" : "India" })}` }] : []),
      { site: "X", label: "X", url: `https://x.com/search?${q({ q: `${quote(role)} ${anyOf(["hiring", "join our team", "looking for"])}${remoteOnly ? " remote" : ""} -"for hire" -"hire me"`, f: "live" })}` },
      { site: "Google", label: "Google, last 24 h", url: `https://www.google.com/search?${q({ q: `${quote(role)} ${anyOf(["hiring", "join our team", "send CV", "immediate requirement"])} ${remoteOnly ? `remote ${where}` : where}`, tbs: "qdr:d" })}` },
    ],
  };
}

/** Every role looked for on those sites, near-same titles once. */
export function jobSiteList(roles: string[], country: string | null, remoteOnly = false, most = 12): RoleLinks[] {
  return onceEach(roles)
    .slice(0, most)
    .map((r) => jobSiteLinks(r, country, remoteOnly));
}
