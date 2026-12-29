import type { Learned } from "../relevance/learning";
import { parseJson } from "../db";
import { line, lines, number } from "../form-text";
import { countryName, myCountries, offsetOf, type Country } from "../places";
import { OTHER_ROLE_PRESETS, presetById, PROJECT_PRESETS, ROLE_PRESETS, tidyPresets } from "../roles";
import { setting } from "../settings";
import type { WorkspaceMode } from "../workspace-types";
import { NO_PREFS, type OpportunityPrefs } from "../relevance/prefs";
import type { Per } from "./facts";
import type { BusinessProfile } from "./profile";
import { putWorkSetting } from "./schema";

/**
 * What a workspace of client work looks for: roles and projects, words to leave out, where you work
 * from, the least you'd take, hours, length and terms. Everything is optional; an empty search
 * limits nothing. It decides what's shown first and what "isn't open to you", never what's true of
 * a listing (lib/freelance/facts.ts reads that, lib/freelance/match.ts compares the two).
 */

export type ApplyAs = "individual" | "company" | "both";
export const PAY_PER = ["hour", "day", "month", "project"] as const;

export interface WorkSearch {
  presets: string[];
  /** titles of your own, for any profession */
  titles: string[];
  /** a listing with one of these in its title or tags is left out */
  exclude: string[];
  /** countries and regions you work from, as you typed them */
  places: string[];
  /** countries where you may work for a local employer without needing a visa */
  allowed: string[];
  remoteOnly: boolean;
  /** your time zone (IANA), and how many hours apart a client's working day may be (null: any) */
  zone: string;
  apart: number | null;
  /** applying as one person, as a business, or either */
  as: ApplyAs;
  least: number | null;
  leastPer: (typeof PAY_PER)[number];
  /** the smallest project, in the same currency */
  leastProject: number | null;
  currency: string;
  /** hours a week you can give at most */
  hours: number | null;
  /** contract length in months */
  shortest: number | null;
  longest: number | null;
  /** years you've done this for */
  years: number | null;
}

export const EMPTY_SEARCH: WorkSearch = { presets: [], titles: [], exclude: [], places: [], allowed: [], remoteOnly: false, zone: "", apart: null, as: "both", least: null, leastPer: "hour", leastProject: null, currency: "", hours: null, shortest: null, longest: null, years: null };

const KEY = "work_search";

export function getWorkSearch(): WorkSearch {
  return { ...EMPTY_SEARCH, ...parseJson<Partial<WorkSearch>>(setting(KEY), {}) };
}
export function saveWorkSearch(s: WorkSearch): void {
  putWorkSetting(KEY, JSON.stringify(s));
}
/** Has its owner said anything about what they want yet? */
export const searchIsSet = (s: WorkSearch): boolean => JSON.stringify({ ...s, currency: "", as: "both", leastPer: "hour" }) !== JSON.stringify(EMPTY_SEARCH);

/** "React developer, MVP builds · from India · USD 40 an hour or more", for Settings. */
export function saySearch(s: WorkSearch): string {
  const looks = [...rolesOf(s), ...projectsOf(s).map((id) => presetById(id)?.label ?? id)];
  const { countries } = myCountries(s.places);
  return [
    looks.length > 4 ? `${looks.slice(0, 4).join(", ")} and ${looks.length - 4} more` : looks.join(", "),
    countries.length ? `from ${countries.length > 3 ? `${countries.length} countries` : countries.map(countryName).join(", ")}` : "",
    s.least && s.currency ? `${s.currency} ${s.least.toLocaleString("en")} ${/^h/.test(s.leastPer) ? "an" : "a"} ${s.leastPer} or more` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The presets offered in a workspace of this kind. */
export const presetGroups = (mode: WorkspaceMode): { title: string; presets: { id: string; label: string }[] }[] => [
  ...(mode === "contractor" ? [] : [{ title: "Projects", presets: PROJECT_PRESETS.map(({ id, label }) => ({ id, label })) }]),
  { title: "Software and AI roles", presets: ROLE_PRESETS.map(({ id, label }) => ({ id, label })) },
  { title: "Other work", presets: OTHER_ROLE_PRESETS.map(({ id, label }) => ({ id, label })) },
];

/** The titles it looks for: the presets' and your own, each once. */
export function rolesOf(s: Pick<WorkSearch, "presets" | "titles">): string[] {
  const from = s.presets.filter((id) => !PROJECT_PRESETS.some((p) => p.id === id)).flatMap((id) => presetById(id)?.titles ?? []);
  return [...new Set([...s.titles, ...from])];
}
export const projectsOf = (s: Pick<WorkSearch, "presets">): string[] => s.presets.filter((id) => PROJECT_PRESETS.some((p) => p.id === id));

/** You, as the matching sees you: codes instead of words. */
export interface Me {
  roles: string[];
  projects: string[];
  exclude: string[];
  /** where you work from; empty when nobody knows */
  from: Country[];
  /** it isn't said here: it's the country of this person's Regular Jobs (lib/freelance/store.ts) */
  fromJobs?: boolean;
  allowed: Country[];
  remoteOnly: boolean;
  offset: number | null;
  apart: number | null;
  as: ApplyAs;
  least: { amount: number; per: Per } | null;
  leastProject: number | null;
  currency: string;
  hours: number | null;
  shortest: number | null;
  longest: number | null;
  years: number | null;
  skills: string[];
  services: string[];
  /** past projects of the profile, in its own words, to see which ones used the same skills */
  past: string[];
  /** the workspace's other preferences, and what it's for */
  prefs: OpportunityPrefs;
  mode: WorkspaceMode;
  /** what this workspace's own results showed (lib/relevance/learning.ts) */
  learned?: Learned | null;
}

export function meFrom(s: WorkSearch, p: BusinessProfile, at = new Date(), prefs: OpportunityPrefs = NO_PREFS, mode: WorkspaceMode = "combined"): Me {
  return {
    roles: rolesOf(s),
    projects: projectsOf(s),
    exclude: s.exclude,
    from: myCountries(s.places).countries,
    allowed: myCountries(s.allowed).countries,
    remoteOnly: s.remoteOnly,
    offset: s.zone ? offsetOf(s.zone, at) : null,
    apart: s.apart,
    as: s.as,
    least: s.least ? { amount: s.least, per: s.leastPer } : null,
    leastProject: s.leastProject,
    currency: s.currency || p.currency,
    hours: s.hours,
    shortest: s.shortest,
    longest: s.longest,
    years: s.years,
    skills: p.skills,
    services: p.services,
    past: [...p.portfolio, ...p.caseStudies].map((x) => `${x.title}. ${x.summary}`),
    prefs,
    mode,
  };
}

// ---------------------------------------------------------------- the form

/** The form, checked. Fields it doesn't have keep what was there. */
export function searchFromForm(form: FormData, was: WorkSearch): { search: WorkSearch; notes: string[] } | { error: string } {
  const has = (k: string) => form.has(k);
  const nums: Record<string, number | null> = {};
  for (const [k, max, what] of [
    ["least", 10_000_000, "The least you'd take"],
    ["leastProject", 100_000_000, "The smallest project"],
    ["hours", 80, "Hours a week"],
    ["shortest", 60, "The shortest contract"],
    ["longest", 60, "The longest contract"],
    ["years", 60, "Years of experience"],
    ["apart", 12, "Hours apart"],
  ] as const) {
    if (!has(k)) continue;
    const n = number(form.get(k), max);
    if (n === undefined) return { error: `${what} is a number${max < 100 ? ` up to ${max}` : ""}. Leave it empty for no limit.` };
    nums[k] = n;
  }
  const get = (k: keyof WorkSearch) => (k in nums ? nums[k] : (was[k] as number | null));
  const shortest = get("shortest");
  const longest = get("longest");
  if (shortest !== null && longest !== null && shortest > longest) return { error: "The shortest contract is longer than the longest." };
  const currency = has("currency") ? line(form.get("currency"), 20).toUpperCase() : was.currency;
  if (currency && !/^[A-Z]{3}$/.test(currency)) return { error: "Currency is a three-letter code, like USD, EUR or INR." };
  const zone = has("zone") ? line(form.get("zone"), 60) : was.zone;
  if (zone && offsetOf(zone) === null) return { error: "Pick a time zone from the list, like Asia/Kolkata." };
  const as = String(form.get("as") ?? was.as) as ApplyAs;
  const per = String(form.get("leastPer") ?? was.leastPer) as WorkSearch["leastPer"];
  const search: WorkSearch = {
    presets: has("presetsShown") ? tidyPresets(form.getAll("preset")) : was.presets,
    titles: has("titles") ? lines(form.get("titles"), 20, 70) : was.titles,
    exclude: has("exclude") ? lines(form.get("exclude"), 40) : was.exclude,
    places: has("places") ? lines(form.get("places"), 20) : was.places,
    allowed: has("allowed") ? lines(form.get("allowed"), 20) : was.allowed,
    remoteOnly: has("presetsShown") ? form.get("remoteOnly") === "on" : was.remoteOnly,
    zone,
    apart: get("apart"),
    as: ["individual", "company", "both"].includes(as) ? as : "both",
    least: get("least"),
    leastPer: PAY_PER.includes(per) ? per : "hour",
    leastProject: get("leastProject"),
    currency,
    hours: get("hours"),
    shortest,
    longest,
    years: get("years"),
  };
  const unknown = [...myCountries(search.places).unknown, ...myCountries(search.allowed).unknown];
  const notes = unknown.length ? [`ColdDoor doesn't know ${unknown.map((u) => `"${u}"`).join(", ")} as a country or region, so ${unknown.length === 1 ? "it isn't" : "they aren't"} compared.`] : [];
  return { search, notes };
}
