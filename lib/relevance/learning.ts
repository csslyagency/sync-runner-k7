import { countryName, type Country } from "../places";
import { JOB_TYPES } from "../wishes";
import { AREAS, FIELDS } from "./fields";
import { INDUSTRIES } from "./industries";
import type { Reading } from "./read";

/**
 * What your own results show. Every application, email and proposal that went out is sorted by what is
 * known of the listing, and kinds of listings that brought clearly more good answers than the rest are
 * found. Clearly means: at least MIN finished tries on both sides, a few good answers altogether, and a
 * difference that chance alone would hardly make, also counting how many kinds were looked at (one in
 * twenty for all of them together). Even
 * then it moves a fit by a few points at most, never decides who a listing is for, and says that the
 * two went together, not that one caused the other. Only from this account's or workspace's own records.
 */

export const TRAITS = {
  source: "Where it was found",
  hq: "Where the company is from",
  kind: "Kind of employment",
  role: "The work",
  open: "Who may apply",
  via: "How you applied",
  age: "How new it was",
  years: "Years it asks for",
  industry: "Industry",
  skill: "Skills it names",
  fit: "Its fit at the time",
} as const;
export type Trait = keyof typeof TRAITS;
export const TRAIT_IDS = Object.keys(TRAITS) as Trait[];
export type Traits = Partial<Record<Trait, string[]>>;

/** good: an interview, an offer, or somebody interested. answered: a no, or an answer nobody sorted. none: nothing came back in the time it usually takes. waiting: too early to say. */
export type Result = "good" | "answered" | "none" | "waiting";
export interface Attempt {
  at: string;
  result: Result;
  traits: Traits;
  /** how far it got beyond a good answer: a conversation, or an offer or a yes */
  got?: "talk" | "won";
  /** the one country it belongs to (lib/relevance/open.ts, homeOf); "" when not known */
  from?: string;
}

export const MIN = 20;
const MIN_GOOD = 5;
/** How sure one comparison has to be when `many` are made at once, so that all of them together go wrong once in twenty (Bonferroni). */
const SURE: [many: number, z: number][] = [[1, 1.96], [2, 2.241], [5, 2.576], [10, 2.807], [20, 3.023], [50, 3.291], [100, 3.481], [200, 3.662], [Infinity, 3.891]];
export const sureness = (many: number): number => SURE.find(([m]) => many <= m)![1];
export const MOST_POINTS = 5;

export interface Kind {
  trait: Trait;
  value: string;
  /** finished tries, the good ones and all that were answered by a person */
  n: number;
  good: number;
  answered: number;
  /** the same for everything else */
  rest: { n: number; good: number };
  /** more, fewer: a clear difference; "": none that's clear; few: not enough tries to say */
  than: "more" | "fewer" | "" | "few";
  /** how much of a difference is sure, in shares (0.08: at least 8 in 100) */
  sureBy: number;
}

/** Where the true share lies, by Wilson's interval: honest for small numbers and for 0 of n. */
export function wilson(good: number, n: number, z = 1.96): [low: number, high: number] {
  if (!n) return [0, 1];
  const p = good / n;
  const d = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}
/** The interval of the difference between two shares (Newcombe's, from Wilson's two). */
export function difference(a: { good: number; n: number }, b: { good: number; n: number }, z = 1.96): [low: number, high: number] {
  const [pa, pb] = [a.good / a.n, b.good / b.n];
  const [la, ua] = wilson(a.good, a.n, z);
  const [lb, ub] = wilson(b.good, b.n, z);
  return [pa - pb - Math.hypot(pa - la, ub - pb), pa - pb + Math.hypot(ua - pa, pb - lb)];
}

/** Every kind of listing you tried, with how it went against everything else; the most tried first. */
export function compareKinds(attempts: Attempt[]): Kind[] {
  const done = attempts.filter((a) => a.result !== "waiting");
  const allGood = done.filter((a) => a.result === "good").length;
  const out: Kind[] = [];
  for (const trait of TRAIT_IDS) {
    // what isn't known of a listing is neither this kind nor the rest
    const known = done.filter((a) => a.traits[trait]?.length);
    const goodOfKnown = known.filter((a) => a.result === "good").length;
    const by = new Map<string, { n: number; good: number; answered: number }>();
    for (const a of known)
      for (const v of new Set(a.traits[trait])) {
        const k = by.get(v) ?? { n: 0, good: 0, answered: 0 };
        k.n++;
        if (a.result === "good") k.good++;
        if (a.result !== "none") k.answered++;
        by.set(v, k);
      }
    for (const [value, k] of by) {
      out.push({ trait, value, ...k, rest: { n: known.length - k.n, good: goodOfKnown - k.good }, than: "few", sureBy: 0 });
    }
  }
  const enough = allGood >= MIN_GOOD ? out.filter((k) => k.n >= MIN && k.rest.n >= MIN) : [];
  const z = sureness(enough.length);
  for (const k of enough) {
    const [low, high] = difference(k, k.rest, z);
    k.than = low > 0 ? "more" : high < 0 ? "fewer" : "";
    k.sureBy = low > 0 ? low : high < 0 ? -high : 0;
  }
  return out.sort((a, b) => TRAIT_IDS.indexOf(a.trait) - TRAIT_IDS.indexOf(b.trait) || b.n - a.n || a.value.localeCompare(b.value));
}

// ---------------------------------------------------------------- what's made of it

export interface Lesson {
  trait: Trait;
  value: string;
  points: number;
  say: string;
}
export interface Learned {
  at: string;
  /** finished tries and good answers it was made from */
  n: number;
  good: number;
  lessons: Lesson[];
}
/** Known only after the fact, or the fit itself: shown, never learned from. */
const NOT_LEARNED = new Set<Trait>(["fit"]);

export function learnFrom(attempts: Attempt[], at = new Date(), sourceName?: (id: string) => string): Learned {
  const done = attempts.filter((a) => a.result !== "waiting");
  const lessons = compareKinds(attempts)
    .filter((k) => (k.than === "more" || k.than === "fewer") && !NOT_LEARNED.has(k.trait))
    .map((k) => ({ trait: k.trait, value: k.value, points: (k.than === "more" ? 1 : -1) * Math.min(3, 1 + Math.floor(k.sureBy * 20)), say: `${sayTrait(k.trait, k.value, sourceName)}: ${k.good} of ${k.n} brought you a good answer, against ${k.rest.good} of ${k.rest.n} others` }))
    .sort((a, b) => Math.abs(b.points) - Math.abs(a.points))
    .slice(0, 12);
  return { at: at.toISOString(), n: done.length, good: done.filter((a) => a.result === "good").length, lessons };
}

/** What your results add to or take from one listing's fit: a few points, with the reason. */
export function lessonFor(t: Traits, learned: Learned | null | undefined): { points: number; say: string } | null {
  const mine = (learned?.lessons ?? []).filter((l) => t[l.trait]?.includes(l.value));
  if (!mine.length) return null;
  const points = Math.max(-MOST_POINTS, Math.min(MOST_POINTS, mine.reduce((n, l) => n + l.points, 0)));
  return points ? { points, say: mine.filter((l) => Math.sign(l.points) === Math.sign(points)).slice(0, 2).map((l) => l.say).join("; ") } : null;
}

// ---------------------------------------------------------------- what's known of a listing

const DAY = 86_400_000;
export interface Known {
  source: string;
  reading: Reading;
  hq: Country[];
  postedAt: string | null;
  /** direct: somebody to write to; form: one ColdDoor fills; link: everything else */
  channel: "direct" | "form" | "link" | "none";
  /** the most years they go for */
  maxYears?: number | null;
  /** where they are */
  home?: Country[];
  score?: number | null;
}
/** Sorts one listing, for a try that's over (`at`: when it went out) and for one that's new alike. */
export function traitsOf(k: Known, at = Date.now()): Traits {
  const { open: o, work, years, kinds, industries, skills } = k.reading;
  const posted = Date.parse(k.postedAt ?? "");
  const days = (at - posted) / DAY;
  const t: Traits = { source: [k.source], role: work.sure >= 0.5 ? (work.areas.length ? work.areas.slice(0, 2).map((a) => `area:${a}`) : [`field:${work.field}`]) : [], via: k.channel === "none" ? [] : [k.channel] };
  if (k.hq.length === 1) t.hq = [k.hq[0]];
  if (kinds.length) t.kind = [...kinds];
  t.open = [o.anywhere ? "anywhere" : o.only.length ? (k.home?.some((c) => o.only.includes(c)) ? "mine" : "others") : "unsaid"];
  if (Number.isFinite(days)) t.age = [days < 1 ? "1" : days < 3 ? "3" : days < 7 ? "7" : "older"];
  t.years = [years === null ? "unsaid" : k.maxYears === null || k.maxYears === undefined || years <= k.maxYears ? "within" : "over"];
  if (industries.length) t.industry = industries.slice(0, 2);
  if (skills.length) t.skill = skills.slice(0, 8);
  if (typeof k.score === "number") t.fit = [k.score >= 80 ? "80" : k.score >= 72 ? "72" : k.score >= 60 ? "60" : "0"];
  return t;
}

const SAY: Partial<Record<Trait, Record<string, string>>> = {
  open: { anywhere: "Open to anywhere", mine: "Open to your country by name", others: "Open to other countries by name", unsaid: "Doesn't say who may apply" },
  via: { direct: "By email", form: "By a form ColdDoor fills", link: "On their site or a link" },
  age: { "1": "Less than a day old", "3": "1 to 3 days old", "7": "3 to 7 days old", older: "Over a week old" },
  years: { unsaid: "Names no years", within: "Within your years", over: "More years than you look for" },
  fit: { "80": "80 or more", "72": "72 to 79", "60": "60 to 71", "0": "Under 60" },
};
/** The names of sources come from the page: "hn" is Hacker News in both searches, but not every source is in both. */
export function sayTrait(trait: Trait, value: string, sourceName: (id: string) => string = (x) => x): string {
  if (trait === "source") return sourceName(value);
  if (trait === "hq") return countryName(value);
  if (trait === "kind") return (JOB_TYPES as Record<string, string>)[value] ?? value;
  if (trait === "industry") return (INDUSTRIES as Record<string, string>)[value] ?? value;
  if (trait === "role") return (value.startsWith("area:") ? (AREAS as unknown as Record<string, string>)[value.slice(5)] : (FIELDS as Record<string, string>)[value.slice(6)]) ?? value.slice(value.indexOf(":") + 1);
  return SAY[trait]?.[value] ?? value;
}

/** Where an account or a workspace keeps what it learned, among its own settings. */
export const LEARNED_KEY = "learned";
/** Worked out again this often: results come in slowly. */
export const LEARN_EVERY = 12 * 3_600_000;
/** What was saved, whatever an older version left in it. */
export function learnedFrom(json: string | null | undefined): Learned | null {
  try {
    const x = JSON.parse(json || "null") as Learned | null;
    if (!x || typeof x.at !== "string" || !Array.isArray(x.lessons)) return null;
    return { at: x.at, n: Number(x.n) || 0, good: Number(x.good) || 0, lessons: x.lessons.filter((l) => l && Object.hasOwn(TRAITS, l.trait) && typeof l.value === "string" && Number.isFinite(l.points)).map((l) => ({ ...l, points: Math.max(-3, Math.min(3, Math.round(l.points))), say: String(l.say ?? "") })) };
  } catch {
    return null;
  }
}
