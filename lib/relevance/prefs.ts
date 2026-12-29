import { line, lines, number } from "../form-text";
import { myCountries, offsetOf } from "../places";
import { isMatchMode, type MatchMode } from "./aim";
import { FIELDS, isField, type Field } from "./fields";
import { INDUSTRIES, isIndustry, type Industry } from "./industries";
import { isLevel, LEVELS, type Level } from "./read";
import { ownSearches } from "./searches";
import { PARTS, type Part, type Weights } from "./weights";

/**
 * Opportunity preferences: what decides which listings are for you, in any workspace, beyond the
 * roles, places and pay each kind of workspace already kept (lib/wishes.ts for permanent jobs,
 * lib/freelance/search.ts for client work). Every workspace has its own, in its own database. All of
 * it is optional, and nothing here is anyone's profession or country by default.
 */

/** Which companies you'd rather work for: from anywhere, abroad, or in the countries you name. */
export const HQ = { any: "Anywhere", abroad: "Abroad rather than in my own country", listed: "Mostly the countries I name" } as const;
export type Hq = keyof typeof HQ;
export const RELOCATE = { no: "No, I stay where I am", sponsored: "Yes, when they help with the visa", ask: "Yes, show me also when a post doesn't mention a visa" } as const;
export type Relocate = keyof typeof RELOCATE;

/** Where they are kept, among an account's settings. */
export const PREFS_KEY = "opportunity_prefs";

export interface OpportunityPrefs {
  /** how close a listing's work must be to yours */
  mode: MatchMode;
  /** your field, when you chose it yourself; "": from the titles you look for, else your profile */
  field: Field | "";
  /** other fields you want as well */
  also: Field[];
  /** titles that are fine too, though not what you're after first */
  related: string[];
  /** skills: a listing that names none of these is for you to check */
  required: string[];
  /** skills that raise a listing */
  preferred: string[];
  /** words that rule a listing out wherever they stand in it */
  leaveWords: string[];
  leaveIndustries: Industry[];
  industries: Industry[];
  /** a listing asking for fewer years than this is below you */
  minYears: number | null;
  /** …for more than this, a stretch (Regular Jobs has its own, in the profile) */
  maxYears: number | null;
  levels: Level[];
  /** a match under this fit is left out; null: none is */
  least: number | null;
  /** from this fit on, a listing is on the High-fit page */
  highFit: number;
  /** where you live, as typed; "": from your profile */
  home: string;
  /** countries whose companies you'd like to work for */
  countries: string[];
  hq: Hq;
  /** "": as your profile has it */
  relocate: Relocate | "";
  /** your time zone, and how many hours apart a working day may be (client work keeps its own) */
  zone: string;
  apart: number | null;
  /** what your titles are searched together with on the sites you open yourself and Google for Jobs; empty: the usual words */
  phrases: string[];
  /** whole searches of your own, asked before the others */
  searches: string[];
  /** write also about listings that don't say who may apply; off: they wait for you */
  unsure: boolean;
  /** …and about listings that don't say how many years of experience they need; off: they wait for you */
  unsaidYears: boolean;
  /** what each part of the fit weighs, where you changed it */
  weights: Partial<Weights>;
  /** let your own results move the fit by a few points, once there are enough */
  learn: boolean;
  /** ask your Gemini about listings the rules can't place */
  ai: boolean;
}

export const HIGH_FIT = 72;
export const NO_PREFS: OpportunityPrefs = {
  mode: "strict", field: "", also: [], related: [], required: [], preferred: [], leaveWords: [], leaveIndustries: [], industries: [],
  minYears: null, maxYears: null, levels: [], least: null, highFit: HIGH_FIT, home: "", countries: [], hq: "any", relocate: "", zone: "", apart: null,
  phrases: [], searches: [], unsure: false, unsaidYears: false, weights: {}, learn: true, ai: false,
};

const words = (x: unknown, max: number): string[] => (Array.isArray(x) ? [...new Set(x.filter((v): v is string => typeof v === "string" && v.trim() !== "").map((v) => v.trim().slice(0, 70)))].slice(0, max) : []);
const amount = (x: unknown, max: number): number | null => (typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= max ? x : null);

/** What was saved, whatever an older or newer version of ColdDoor left in it. */
export function prefsOf(raw: unknown): OpportunityPrefs {
  const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const weights: Partial<Weights> = {};
  for (const [k, v] of Object.entries((p.weights ?? {}) as Record<string, unknown>)) if (Object.hasOwn(PARTS, k) && amount(v, 100) !== null) weights[k as Part] = Math.round(v as number);
  return {
    mode: isMatchMode(p.mode) ? p.mode : NO_PREFS.mode,
    field: isField(p.field) ? p.field : "",
    also: words(p.also, 22).filter(isField),
    related: words(p.related, 20),
    required: words(p.required, 20),
    preferred: words(p.preferred, 30),
    leaveWords: words(p.leaveWords, 40),
    leaveIndustries: words(p.leaveIndustries, 40).filter(isIndustry),
    industries: words(p.industries, 40).filter(isIndustry),
    minYears: amount(p.minYears, 60),
    maxYears: amount(p.maxYears, 60),
    levels: words(p.levels, 6).filter(isLevel),
    least: amount(p.least, 100),
    highFit: amount(p.highFit, 100) ?? HIGH_FIT,
    home: typeof p.home === "string" ? p.home.slice(0, 60) : "",
    countries: words(p.countries, 20),
    hq: typeof p.hq === "string" && Object.hasOwn(HQ, p.hq) ? (p.hq as Hq) : "any",
    relocate: typeof p.relocate === "string" && Object.hasOwn(RELOCATE, p.relocate) ? (p.relocate as Relocate) : "",
    zone: typeof p.zone === "string" ? p.zone.slice(0, 60) : "",
    apart: amount(p.apart, 12),
    phrases: words(p.phrases, 20),
    searches: words(p.searches, 12),
    unsure: p.unsure === true,
    unsaidYears: p.unsaidYears === true,
    weights,
    learn: p.learn !== false,
    ai: p.ai === true,
  };
}

/** 0 to 100 as it's typed (0 is an answer here, not "no limit"); null: nothing typed, undefined: something else. */
function percent(v: FormDataEntryValue | null): number | null | undefined {
  const s = String(v ?? "").trim().replace(/%$/, "").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n) : undefined;
}

/** The preferences form, checked. A field it doesn't have keeps what was there. */
export function prefsFromForm(form: FormData, was: OpportunityPrefs): { prefs: OpportunityPrefs; notes: string[] } | { error: string } {
  const has = (k: string) => form.has(k);
  const all = (k: string) => form.getAll(k).map(String);
  const nums: Record<string, number | null> = {};
  for (const [k, max, what] of [
    ["minYears", 60, "The fewest years"],
    ["maxYears", 60, "The most years"],
    ["zoneApart", 12, "Hours apart"],
  ] as const) {
    if (!has(k)) continue;
    const n = number(form.get(k), max);
    if (n === undefined) return { error: `${what} is a number up to ${max}. Leave it empty for no limit.` };
    nums[k] = n;
  }
  const num = (k: string, old: number | null) => (k in nums ? nums[k] : old);
  const least = has("leastFit") ? percent(form.get("leastFit")) : was.least;
  const highFit = has("highFit") ? percent(form.get("highFit")) : was.highFit;
  if (least === undefined || highFit === undefined) return { error: "A fit is a number from 0 to 100. Leave it empty for the usual." };
  const minYears = num("minYears", was.minYears);
  const maxYears = num("maxYears", was.maxYears);
  if (minYears !== null && maxYears !== null && minYears > maxYears) return { error: "The fewest years you want asked for is more than the most." };
  const zone = has("homeZone") ? line(form.get("homeZone"), 60) : was.zone;
  if (zone && offsetOf(zone) === null) return { error: "Pick a time zone from the list, like Asia/Kolkata." };
  const home = has("home") ? line(form.get("home"), 60) : was.home;
  const weights: Partial<Weights> = has("weightsShown") ? {} : was.weights;
  if (has("weightsShown"))
    for (const k of Object.keys(PARTS) as Part[]) {
      const n = percent(form.get(`weight_${k}`));
      if (n === null) continue;
      if (n === undefined) return { error: `“${PARTS[k].label}” weighs a number from 0 to 100.` };
      if (n !== percent(form.get(`usual_${k}`))) weights[k] = n;
    }
  const shown = has("prefsShown"); // checkboxes that aren't ticked aren't sent
  const mode = String(form.get("mode_match") ?? was.mode);
  const field = String(form.get("field") ?? was.field);
  const hq = String(form.get("hq") ?? was.hq);
  const relocate = String(form.get("relocate") ?? was.relocate);
  const own = has("ownSearches") ? ownSearches(lines(form.get("ownSearches"), 12, 80)) : { searches: was.searches, left: [] };
  const prefs: OpportunityPrefs = {
    mode: isMatchMode(mode) ? mode : was.mode,
    field: isField(field) ? field : "",
    also: shown ? all("also").filter(isField).filter((f) => f !== field) : was.also,
    related: has("related") ? lines(form.get("related"), 20, 70) : was.related,
    required: has("required") ? lines(form.get("required"), 20) : was.required,
    preferred: has("preferred") ? lines(form.get("preferred"), 30) : was.preferred,
    leaveWords: has("leaveWords") ? lines(form.get("leaveWords"), 40) : was.leaveWords,
    leaveIndustries: shown ? all("leaveIndustry").filter(isIndustry) : was.leaveIndustries,
    industries: shown ? all("industry").filter(isIndustry).filter((x) => !all("leaveIndustry").includes(x)) : was.industries,
    minYears,
    maxYears,
    levels: shown ? all("level").filter(isLevel) : was.levels,
    least: least || null,
    highFit: highFit ?? HIGH_FIT,
    home,
    countries: has("countries") ? lines(form.get("countries"), 20) : was.countries,
    hq: Object.hasOwn(HQ, hq) ? (hq as Hq) : was.hq,
    relocate: Object.hasOwn(RELOCATE, relocate) ? (relocate as Relocate) : "",
    zone,
    apart: num("zoneApart", was.apart),
    phrases: has("searchWords") ? lines(form.get("searchWords"), 20, 40) : was.phrases,
    searches: own.searches,
    unsure: shown ? form.get("unsure") === "on" : was.unsure,
    unsaidYears: shown ? form.get("unsaidYears") === "on" : was.unsaidYears,
    weights,
    learn: shown ? form.get("learn") === "on" : was.learn,
    ai: shown ? form.get("askAi") === "on" : was.ai,
  };
  const unknown = [...(home ? myCountries([home]).unknown : []), ...myCountries(prefs.countries).unknown];
  const notes = unknown.length ? [`ColdDoor doesn't know ${unknown.map((u) => `“${u}”`).join(", ")} as a country or region, so ${unknown.length === 1 ? "it isn't" : "they aren't"} compared.`] : [];
  if (own.left.length) notes.push("A search with an address, a link or a long number in it wasn't kept: searches hold nothing about you.");
  return { prefs, notes };
}

export const FIELD_CHOICES = Object.entries(FIELDS).map(([id, label]) => ({ id: id as Field, label }));
export const INDUSTRY_CHOICES = Object.entries(INDUSTRIES).map(([id, label]) => ({ id: id as Industry, label }));
export const LEVEL_CHOICES = Object.entries(LEVELS).map(([id, label]) => ({ id: id as Level, label }));
