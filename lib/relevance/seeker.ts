import { mostYears } from "./years";
import type { Me } from "../freelance/search";
import { hourly } from "../freelance/facts";
import { countryName, myCountries, offsetOf, placesIn, type Country } from "../places";
import { includes, knownSkill, skillCalled } from "../skills";
import type { JobWishes, Preferences, Profile } from "../types";
import { wishesOf, wishRoles, type JobMode, type JobType } from "../wishes";
import type { WorkspaceMode } from "../workspace-types";
import { aimOf, type Aim } from "./aim";
import type { Industry } from "./industries";
import type { Where } from "./open";
import type { Hq, OpportunityPrefs } from "./prefs";
import type { Learned } from "./learning";
import { levelIn, LEVELS, type Level } from "./read";
import { weightsOf, type Weights } from "./weights";

/**
 * Who is looking, as listings are compared with them: their profession, where they are, what they
 * know and what they leave out. Put together from what they said in Opportunity preferences and,
 * where they said nothing, from their own profile. What nobody said stays unknown: no country and no
 * skill is assumed for anyone. Only the profession has a default: software work (aim.ts).
 */
export interface Seeker {
  mode: WorkspaceMode | null;
  aim: Aim;
  where: Where;
  /** their skills by their one name, with what those include (Next.js: React too) */
  skills: Set<string>;
  /** skills the list doesn't know: looked for in the listing's own words */
  own: string[];
  required: string[];
  preferred: string[];
  /** in the title, the employer's name or a tag */
  leaveOut: string[];
  /** anywhere in the listing */
  leaveWords: string[];
  leaveIndustries: Industry[];
  industries: Industry[];
  minYears: number | null;
  maxYears: number | null;
  /** a listing that requires more years than this isn't for them (lib/relevance/years.ts) */
  cap: number;
  /** nothing is written unasked about a listing far above those years or levels */
  strictYears: boolean;
  levels: Level[];
  /** the highest level that isn't a stretch, by the years they look for or the titles they named */
  top: number;
  countries: Country[];
  hq: Hq;
  /** permanent jobs only: kinds of employment and ways of working they want (none: any) */
  kinds: Set<JobType>;
  modes: Set<JobMode>;
  /** they have a Contractor workspace, so contract work belongs there */
  contractsApart: boolean;
  apart: number | null;
  least: number | null;
  unsure: boolean;
  weights: Weights;
  pay: { hour: number; said: string; currency: string } | null;
  /** what their own results showed, when they let it count and there are enough of them */
  learned: Learned | null;
}

/** What older versions filled in for everybody (lib/profile.ts); left as it was, it says nothing about a person. */
export const OLD_DEFAULTS = {
  roles: ["full stack", "full-stack", "fullstack", "frontend", "front-end", "front end", "backend", "back-end", "software engineer", "product engineer", "founding engineer", "ai engineer", "web developer", "developer"],
  skills: ["typescript", "javascript", "react", "next.js", "nextjs", "node", "postgres", "supabase", "python", "llm", "ai", "claude", "openai", "stripe", "payments", "e-commerce", "ecommerce", "graphql", "tailwind", "docker"],
  locations: ["remote", "worldwide", "anywhere", "global", "india", "bengaluru", "bangalore", "apac", "asia"],
  avoid: ["security clearance", "clearance required", "us citizen", "u.s. citizen", "citizenship required", "ts/sci", "green card"],
};
const NO_LIMIT = 40; // lib/profile.ts, NO_YEARS_LIMIT
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x.toLowerCase() === b[i]);
/** Their own words, or none when they're only what was filled in. */
export const ownWords = (words: string[] | undefined, usual: string[]): string[] => (!words || same(words, usual) ? [] : words);

const LEVEL_IDS = Object.keys(LEVELS) as Level[];
export const levelRank = (l: Level): number => LEVEL_IDS.indexOf(l);
/** Two years don't make a senior, ten may lead; a level they name themselves ("Engineering manager") is theirs. */
function topLevel(maxYears: number | null, titles: string[], levels: Level[]): number {
  const byYears = maxYears === null ? 3 : maxYears >= 15 ? 5 : maxYears >= 10 ? 4 : maxYears >= 6 ? 3 : 2;
  return Math.max(byYears, ...titles.map((t) => levelRank(levelIn(t) ?? "intern")), ...levels.map(levelRank));
}

/** The hours from UTC of a country that keeps one time. */
export function offsetIn(country: Country | undefined, at = new Date()): number | null {
  if (!country) return null;
  try {
    const l = new Intl.Locale(`und-${country}`) as Intl.Locale & { getTimeZones?: () => string[]; timeZones?: string[] };
    const all = new Set((l.getTimeZones?.() ?? l.timeZones ?? []).map((z) => offsetOf(z, at)));
    return all.size === 1 ? [...all][0] : null;
  } catch {
    return null;
  }
}

function skillsOf(mine: string[]): { skills: Set<string>; own: string[] } {
  const named = [...new Set(mine.map((s) => skillCalled(s)).filter((s): s is string => Boolean(s)))];
  const known = named.filter(knownSkill);
  return { skills: new Set(known.flatMap((s) => [s, ...includes(s)])), own: named.filter((s) => !knownSkill(s)).slice(0, 40) };
}
const called = (xs: string[]) => [...new Set(xs.map((s) => skillCalled(s) ?? s))];

export interface RegularFrom {
  profile: Pick<Profile, "headline" | "location" | "analysis" | "preferences">;
  prefs: OpportunityPrefs;
  /** they also have a workspace for contract work */
  contractsApart?: boolean;
  learned?: Learned | null;
  at?: Date;
}

/** Where somebody looking for a permanent job is, and may work. */
export function whereOf(profile: Pick<Profile, "location" | "preferences">, prefs: OpportunityPrefs, at = new Date()): Where {
  const p = profile.preferences;
  const wishes = wishesOf(p.wishes);
  const said = myCountries(prefs.home ? [prefs.home] : []).countries;
  const allowed = myCountries(wishes.places).countries;
  const byProfile = placesIn(profile.location ?? "").countries;
  const chose = myCountries(ownWords(p.locations, OLD_DEFAULTS.locations)).countries;
  const home =
    said.length ? said
    : byProfile.length === 1 ? byProfile
    : allowed.length ? allowed.slice(0, 1)
    : chose.length && chose.length <= 6 ? chose.slice(0, 1)
    // an account from before anybody was asked: the country every one was matched by until then
    : p.locations?.length && same(p.locations, OLD_DEFAULTS.locations) ? ["IN"]
    : [];
  // a place in the profile that isn't among the countries they gave: those are where they may work, this is where they live
  return {
    home,
    allowed: allowed.length ? allowed : chose.length <= 6 ? chose : [],
    relocate: prefs.relocate || (p.relocate_ok ? "sponsored" : "no"),
    offset: prefs.zone ? offsetOf(prefs.zone, at) : offsetIn(home[0], at),
  };
}

export function regularSeeker({ profile, prefs, contractsApart = false, learned = null, at = new Date() }: RegularFrom): Seeker {
  const p: Preferences = profile.preferences;
  const wishes: JobWishes = wishesOf(p.wishes);
  const titles = [...new Set([...wishRoles(wishes), ...(wishRoles(wishes).length ? [] : ownWords(p.roles, OLD_DEFAULTS.roles))])];
  const mine = [...ownWords(p.skills, OLD_DEFAULTS.skills), ...(profile.analysis?.skills ?? [])];
  const aim = aimOf({ mode: prefs.mode, field: prefs.field, also: prefs.also, titles, related: prefs.related, held: [profile.headline.split(/\s[|·•–—-]\s|\bat\b|@/)[0], ...(profile.analysis?.target_roles ?? [])].filter(Boolean), skills: mine });
  const known = profile.analysis?.years_experience ?? null;
  // what they said, else a little over what their résumé shows, else no limit
  const maxYears = prefs.maxYears ?? (p.max_years_required < NO_LIMIT ? p.max_years_required : known !== null ? Math.ceil(known) + 2 : null);
  const hour = hourly(wishes.least, wishes.leastPer);
  return {
    mode: null,
    aim,
    where: whereOf(profile, prefs, at),
    ...skillsOf(mine.length ? mine : aim.from === "usual" ? [] : (p.skills ?? [])),
    required: called(prefs.required),
    preferred: called(prefs.preferred),
    leaveOut: wishes.exclude,
    leaveWords: [...new Set([...prefs.leaveWords, ...ownWords(p.avoid, OLD_DEFAULTS.avoid)])],
    leaveIndustries: prefs.leaveIndustries,
    industries: prefs.industries,
    minYears: prefs.minYears,
    maxYears,
    cap: prefs.maxYears ?? (p.max_years_required < NO_LIMIT ? p.max_years_required : mostYears(known)),
    strictYears: maxYears !== null,
    levels: prefs.levels,
    top: maxYears === null && !prefs.levels.length ? 5 : topLevel(maxYears, titles, prefs.levels),
    countries: myCountries(prefs.countries).countries,
    hq: prefs.hq,
    kinds: new Set(wishes.types),
    modes: new Set(wishes.modes),
    contractsApart,
    apart: prefs.apart,
    least: prefs.least,
    unsure: prefs.unsure,
    weights: weightsOf(null, prefs.weights),
    pay: hour && wishes.currency ? { hour, said: `${wishes.currency} ${wishes.least!.toLocaleString("en")} a ${wishes.leastPer}`, currency: wishes.currency } : null,
    learned: prefs.learn ? learned : null,
  };
}

/** The same for a workspace of client work: from what it looks for and its own profile. */
export function workSeeker(me: Me, at = new Date()): Seeker {
  const { prefs } = me;
  const maxYears = prefs.maxYears ?? me.years;
  return {
    mode: me.mode,
    aim: aimOf({ mode: prefs.mode, field: prefs.field, also: prefs.also, titles: me.roles, related: prefs.related, projects: me.projects, held: me.services, skills: me.skills }),
    where: { home: me.from, allowed: me.allowed, relocate: prefs.relocate || "no", offset: me.offset ?? offsetIn(me.from.length === 1 ? me.from[0] : undefined, at) },
    ...skillsOf([...me.skills, ...me.services]),
    required: called(prefs.required),
    preferred: called(prefs.preferred),
    leaveOut: me.exclude,
    leaveWords: prefs.leaveWords,
    leaveIndustries: prefs.leaveIndustries,
    industries: prefs.industries,
    minYears: prefs.minYears,
    maxYears,
    cap: prefs.maxYears ?? mostYears(me.years),
    // more years than you have make a contract a stretch, not one to stay away from, unless you set the limit
    strictYears: prefs.maxYears !== null || prefs.levels.length > 0,
    levels: prefs.levels,
    top: maxYears === null && !prefs.levels.length ? 5 : topLevel(maxYears, me.roles, prefs.levels),
    countries: myCountries(prefs.countries).countries,
    hq: prefs.hq,
    kinds: new Set(),
    modes: new Set(me.remoteOnly ? (["remote"] as const) : []),
    contractsApart: false,
    apart: me.apart,
    least: prefs.least,
    unsure: prefs.unsure,
    weights: weightsOf(me.mode, prefs.weights),
    pay: null,
    learned: prefs.learn ? (me.learned ?? null) : null,
  };
}

/** "India", "India or Germany", for a sentence. */
export const saysWhere = (w: Where): string => [...new Set([...w.home, ...w.allowed])].slice(0, 3).map(countryName).join(", ");
