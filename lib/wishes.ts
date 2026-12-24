import { hourly, payIn } from "./freelance/facts";
import { line, lines, number } from "./form-text";
import { countryName, myCountries, openTo, placesIn, type Country } from "./places";
import { leftOut, OTHER_ROLE_PRESETS, presetById, PROJECT_PRESETS, ROLE_PRESETS, roleFor, tidyPresets, type RoleHit } from "./roles";
import type { JobRow, JobWishes, Profile } from "./types";

/**
 * What you look for in a permanent job (Regular Jobs → Profile): roles, countries, how you'd work,
 * the least you'd take, words to leave out. Everything is optional. With nothing set, matching is
 * what it always was (lib/score.ts); what's set raises or lowers a role's score and says so. Only a
 * word you leave out rules a role out, and only from what's written: "it doesn't say" costs nothing.
 */

export const JOB_TYPES = { full_time: "Full-time", part_time: "Part-time", contract: "Contract or fixed-term", internship: "Internship" } as const;
export const JOB_MODES = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site" } as const;
export type JobType = keyof typeof JOB_TYPES;
export type JobMode = keyof typeof JOB_MODES;

export const NO_WISHES: JobWishes = { presets: [], titles: [], exclude: [], types: [], modes: [], places: [], least: null, leastPer: "year", currency: "" };
export const wishesOf = (w: Partial<JobWishes> | undefined): JobWishes => ({ ...NO_WISHES, ...w });

/** The titles you look for: your own first, then the presets'. */
export const wishRoles = (w: Pick<JobWishes, "titles" | "presets">): string[] => [...new Set([...w.titles, ...w.presets.flatMap((id) => presetById(id)?.titles ?? [])])];

export const WISH_PRESETS: { title: string; presets: { id: string; label: string }[] }[] = [
  { title: "Software and AI roles", presets: ROLE_PRESETS.map(({ id, label }) => ({ id, label })) },
  { title: "Other work", presets: OTHER_ROLE_PRESETS.map(({ id, label }) => ({ id, label })) },
];

/** The same, ready to compare thousands of roles with; null when nothing is set. */
export interface Wished {
  roles: string[];
  exclude: string[];
  types: Set<string>;
  modes: Set<string>;
  mine: Country[];
  least: { hour: number; said: string; currency: string } | null;
}
export function wished(raw: Partial<JobWishes> | undefined): Wished | null {
  const w = wishesOf(raw);
  const hour = hourly(w.least, w.leastPer);
  const out: Wished = {
    roles: wishRoles(w),
    exclude: w.exclude,
    types: new Set(w.types),
    modes: new Set(w.modes),
    mine: myCountries(w.places).countries,
    least: hour && w.currency ? { hour, said: `${w.currency} ${w.least!.toLocaleString("en")} a ${w.leastPer}`, currency: w.currency } : null,
  };
  return out.roles.length || out.exclude.length || out.types.size || out.modes.size || out.mine.length || out.least ? out : null;
}

export const wishedRole = (job: Pick<JobRow, "title" | "text">, w: Wished): RoleHit | null => (w.roles.length ? roleFor(job.title ?? "", job.text ?? "", w.roles, []) : null);

/** The kinds of employment a post offers, from its title and first lines ("Full-time or contract" is both). Empty: it doesn't say. */
export function typesSaid(title: string, text: string): Set<JobType> {
  const out = new Set<JobType>();
  const look = (t: string) => {
    if (/\bfull[- ]?time\b|\bpermanent (?:role|position|job|employee|contract)\b|\bFTE\b|\b(?:hire|employ|as|both|and|or) (?:\w+ ){0,2}?employees\b|\bemployees (?:through|via) (?:an? )?(?:EOR|employer)/i.test(t)) out.add("full_time");
    if (/\bpart[- ]?time\b/i.test(t)) out.add("part_time");
    if (/\bcontract(?:or|ors)?\b(?! (?:law|negotiat|manage|review))|\bfixed[- ]term\b|\bfreelanc\w+|\btemporary\b|\bb2b contract\b|\bcontract[- ]to[- ]hire\b/i.test(t)) out.add("contract");
    if (/\bintern(?:ship|s)?\b|\bworking student\b|\bwerkstudent\w*/i.test(t)) out.add("internship");
  };
  look(title);
  if (!out.size) look(text.slice(0, 260)); // the first line of a Hacker News post says it
  if (!out.size) {
    const said = /\b(?:employment|job|contract|position) type\s*[:\-–]?\s*([^\n.;]{3,40})|\bthis is an? ([^.\n]{0,30}(?:full[- ]?time|part[- ]?time|contract|internship|temporary)[^.\n]{0,20}(?:role|position|job|opportunity))/i.exec(text.slice(0, 6000));
    if (said) look(said[1] ?? said[2]);
  }
  return out;
}

/** Remote, hybrid or on-site, as the listing has it; null when it says nothing about where. */
export function modeSaid(job: Pick<JobRow, "remote" | "location" | "title">): JobMode | null {
  const all = `${job.remote ?? ""} ${job.location ?? ""} ${job.title ?? ""}`;
  if (/\bhybrid\b/i.test(all)) return "hybrid";
  if (job.remote || /\bremote\b/i.test(all)) return "remote";
  return job.location ? "onsite" : null;
}

/** Points and reasons for how, how much and under what terms (the role itself and the place are in scoreJob). */
export function wishPoints(job: Pick<JobRow, "remote" | "location" | "title" | "text" | "salary">, w: Wished): { points: number; reasons: string[] } {
  let points = 0;
  const reasons: string[] = [];
  if (w.types.size) {
    const said = [...typesSaid(job.title ?? "", job.text ?? "")];
    if (said.length && !said.some((t) => w.types.has(t))) (points -= 25), reasons.push(`− ${JOB_TYPES[said[0]]}, which you don't look for`);
    else if (said.some((t) => t !== "full_time" && w.types.has(t))) (points += 5), reasons.push(`+ ${JOB_TYPES[said.find((t) => w.types.has(t))!]}`);
  }
  if (w.modes.size) {
    const mode = modeSaid(job);
    if (mode && !w.modes.has(mode)) (points -= 20), reasons.push(`− ${JOB_MODES[mode]}, which you don't look for`);
  }
  if (w.least && job.salary) {
    const pay = payIn(`Salary: ${job.salary}`, dollarOf(job.location));
    const top = pay ? hourly(pay.max ?? pay.min, pay.per) : null;
    if (top !== null && pay!.currency === w.least.currency) {
      if (top < w.least.hour * 0.995) (points -= 20), reasons.push(`− Pays less than ${w.least.said}`);
      else (points += 5), reasons.push(`+ Pays ${w.least.said} or more`);
    }
  }
  return { points, reasons };
}
/** Whose dollar "$" is, from where the job is. */
const DOLLARS: Record<Country, string> = { CA: "CAD", AU: "AUD", NZ: "NZD", SG: "SGD", HK: "HKD" };
const dollarOf = (location: string | null): string => {
  const { countries } = placesIn(location ?? "");
  return countries.length === 1 ? (DOLLARS[countries[0]] ?? "USD") : "USD";
};

/** Where the job is against where you can take one: open to you, not, or it doesn't say. */
export function placeFit(job: Pick<JobRow, "remote" | "location">, mine: Country[]): { open: "yes" | "no" | "unsaid"; anywhere: boolean; remote: boolean } {
  const inRemote = placesIn(job.remote ?? "");
  const inPlace = placesIn(job.location ?? "");
  if (!job.remote) return { open: openTo(mine, inPlace), anywhere: false, remote: false };
  // "Remote (US)": the limit is written with it; else the place beside it says where people may be
  const said = inRemote.anywhere || inRemote.countries.length ? inRemote : inPlace;
  return { open: openTo(mine, said), anywhere: said.anywhere, remote: true };
}

export const isLeftOut = (job: Pick<JobRow, "title">, company: string | undefined, w: Wished): string | null => leftOut([job.title ?? "", company ?? ""], w.exclude);

// ---------------------------------------------------------------- the form

const pick = <T extends string>(from: Record<T, string>, xs: FormDataEntryValue[]): T[] => (Object.keys(from) as T[]).filter((k) => xs.includes(k));

export function wishesFromForm(form: FormData): { wishes: JobWishes; notes: string[] } | { error: string } {
  const least = number(form.get("least"), 1_000_000_000);
  if (least === undefined) return { error: "The least you'd take is a number. Leave it empty for no limit." };
  const currency = line(form.get("currency"), 20).toUpperCase();
  if ((least || currency) && !/^[A-Z]{3}$/.test(currency)) return { error: "Currency is a three-letter code, like USD, EUR or INR." };
  const wishes: JobWishes = {
    presets: tidyPresets(form.getAll("preset")).filter((id) => !PROJECT_PRESETS.some((p) => p.id === id)),
    titles: lines(form.get("titles"), 20, 70),
    exclude: lines(form.get("exclude"), 40),
    types: pick(JOB_TYPES, form.getAll("type")),
    modes: pick(JOB_MODES, form.getAll("mode")),
    places: lines(form.get("places"), 20),
    least,
    leastPer: form.get("leastPer") === "month" ? "month" : "year",
    currency,
  };
  const { unknown } = myCountries(wishes.places);
  return { wishes, notes: unknown.length ? [`ColdDoor doesn't know ${unknown.map((u) => `"${u}"`).join(", ")} as a country or region, so ${unknown.length === 1 ? "it isn't" : "they aren't"} compared.`] : [] };
}

/** What the form starts with before anything is saved: what the profile already says. Nothing of it counts until it's saved. */
export function firstWishes(p: Pick<Profile, "location" | "preferences">, defaults: Pick<Profile["preferences"], "roles" | "locations">): JobWishes {
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  const { countries } = same(p.preferences.locations, defaults.locations) ? placesIn(p.location) : myCountries(p.preferences.locations);
  return {
    ...NO_WISHES,
    titles: same(p.preferences.roles, defaults.roles) ? [] : p.preferences.roles.slice(0, 20),
    places: countries.length <= 6 ? countries.map(countryName) : [],
  };
}

/** "React developer, AI engineer · Remote · India · USD 60,000 a year or more", for the top of the Jobs page. */
export function sayWishes(raw: Partial<JobWishes> | undefined): string {
  const w = wishesOf(raw);
  const roles = wishRoles(w);
  const mine = myCountries(w.places).countries;
  return [
    roles.length > 4 ? `${roles.slice(0, 4).join(", ")} and ${roles.length - 4} more` : roles.join(", "),
    w.modes.map((m) => JOB_MODES[m as JobMode]).join(" or "),
    w.types.map((t) => JOB_TYPES[t as JobType]).join(" or "),
    mine.length > 4 ? `${mine.length} countries` : mine.map(countryName).join(", "),
    w.least && w.currency ? `${w.currency} ${w.least.toLocaleString("en")} a ${w.leastPer} or more` : "",
    w.exclude.length ? `without ${w.exclude.slice(0, 3).map((x) => `“${x}”`).join(", ")}${w.exclude.length > 3 ? " and more" : ""}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
