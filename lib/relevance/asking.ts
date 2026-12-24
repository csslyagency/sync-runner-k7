import { AsyncLocalStorage } from "node:async_hooks";
import { countryName, type Country } from "../places";
import { onceEach, projectWords } from "../roles";
import type { Aim } from "./aim";
import { NEAR, workOf, type Field, type Work } from "./fields";
import { openFor, openOf, type OpenTo, type Where } from "./open";
import { levelRank, type Seeker } from "./seeker";
import { levelIn } from "./read";

/**
 * What the job sources are asked for: the professions, titles and countries of everybody ColdDoor looks
 * for, put together. Each source is read once for all of them, so it's asked for exactly that (its own
 * filters, where its documentation has any), and what comes back that's nobody's kind of work, or open
 * to nobody here, isn't kept. Which of it is for whom is decided per person afterwards
 * (lib/relevance/judge.ts). Only job titles and countries ever reach a source: nothing about a person,
 * and none of it is logged.
 */
export interface Asking {
  /** every profession somebody looks for; empty: nobody has said, so nothing is left out for it */
  fields: Field[];
  /** job titles to search with, everybody's first before anybody's second */
  roles: string[];
  /** where people live or may work */
  homes: Country[];
  /** somebody would move when a company helps with the visa */
  moves: boolean;
  /** somebody wants AI-training work */
  training: boolean;
  /** somebody also looks at the fields next to theirs */
  near: boolean;
  /** the highest level anybody goes for (lib/relevance/seeker.ts) */
  top: number;
}

/** What a field is searched by when nobody named a title of it. */
const FIELD_ROLES: Partial<Record<Field, string[]>> = {
  software: ["software engineer", "full stack developer", "frontend developer", "backend developer", "ai engineer", "react developer", "node.js developer", "python developer"],
  data: ["data analyst", "data scientist"], it: ["it support", "network engineer"], design: ["product designer", "graphic designer"], product: ["product manager", "project manager"], writing: ["content writer", "copywriter"],
  languages: ["translator", "interpreter"], ai_training: ["ai trainer", "data annotator"], teaching: ["teacher", "online tutor"], marketing: ["marketing manager", "seo specialist"], sales: ["sales representative", "account executive"],
  support: ["customer support", "customer success"], admin: ["virtual assistant", "office manager"], finance: ["accountant", "financial analyst"], legal: ["lawyer", "paralegal"], people: ["recruiter", "hr manager"], health: ["nurse", "therapist"],
  science: ["research scientist"], engineering: ["mechanical engineer", "electrical engineer"], media: ["video editor", "animator"], operations: ["operations manager"], care: ["social worker"], trades: ["technician"],
};

/** A job title and nothing else: no address, link or number that could be somebody's. */
const plainRole = (r: string): string => (/@|:\/\/|\d{5}/.test(r) ? "" : r.replace(/[^\p{L}\p{N}+#./ -]/gu, " ").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 40));

const titlesOf = (a: Aim): string[] => {
  const own = [...a.titles, ...a.projects.map(projectWords)];
  return own.length ? own : a.fields.flatMap((f) => FIELD_ROLES[f] ?? []);
};

export function askOf(people: Seeker[]): Asking {
  const said = people.filter((p) => p.aim.from !== "none");
  const fields = [...new Set(said.flatMap((p) => p.aim.fields))];
  const each = said.map((p) => titlesOf(p.aim));
  const roles: string[] = [];
  for (let i = 0; i < Math.max(0, ...each.map((x) => x.length)); i++) for (const x of each) if (x[i]) roles.push(plainRole(x[i]));
  // few titles named: the usual ones of the same field too, so a search isn't narrower than what's kept
  for (const f of fields) if (roles.length < 6) roles.push(...(FIELD_ROLES[f] ?? []));
  return {
    fields,
    roles: onceEach(roles.filter((r) => r.length > 1)),
    homes: [...new Set(people.flatMap((p) => [...p.where.home, ...p.where.allowed]))],
    moves: people.some((p) => p.where.relocate !== "no"),
    training: people.some((p) => p.aim.training),
    near: people.some((p) => p.aim.mode === "broad"),
    top: Math.max(3, ...people.map((p) => p.top)),
  };
}

/** Nobody has said anything: software roles, as ColdDoor always looked for, open to anybody. */
export const USUAL: Asking = { fields: ["software"], roles: FIELD_ROLES.software!, homes: [], moves: true, training: false, near: false, top: 3 };

const now = new AsyncLocalStorage<Asking>();
/** What's being looked for in the reads going on right now. */
export const asking = (): Asking => now.getStore() ?? USUAL;
/** Reads the sources for these people: everything `fn` collects is kept by what they look for. */
export const collectingFor = <T>(a: Asking, fn: () => T): T => now.run(a.fields.length ? a : { ...a, fields: USUAL.fields, roles: USUAL.roles }, fn);

const OLD_ROLE = /\b(engineer|developer|programmer|swe|sde|full[\s-]?stack|front[\s-]?end|back[\s-]?end|web dev)/i;

/** Is this work somebody's? When it isn't clear, yes: it's looked at person by person. */
export function wantsWork(w: Work, a: Asking = asking()): boolean {
  if (!a.fields.length || w.sure < 0.75) return true;
  const mine = new Set<Field>(a.near ? [...a.fields, ...a.fields.flatMap((f) => NEAR[f])] : a.fields);
  return w.roles.some((r) => mine.has(r.field) || (r.field === "ai_training" && (a.training || (mine.has("software") && r.areas.length > 0))));
}

const titles = new Map<string, boolean>();
/** The same, from a title alone: what thousands of listings are sorted by before anything else of them is read. */
export function wantsTitle(title: string, a: Asking = asking()): boolean {
  const key = `${a.fields.join()}|${a.near}|${a.training}|${a.top}|${title}`;
  let yes = titles.get(key);
  if (yes === undefined) {
    const w = workOf({ title });
    const level = levelIn(title);
    // managers and principals only when somebody goes that far
    const high = level !== null && levelRank(level) > a.top + 1;
    yes = !high && (w.sure > 0 ? wantsWork({ ...w, sure: Math.max(w.sure, 0.75) }, a) : a.fields.includes("software") && OLD_ROLE.test(title));
    if (titles.size > 50_000) titles.clear();
    titles.set(key, yes);
  }
  return yes;
}

/** "Remote (worldwide)", "Remote (India)", "Remote": how a job's place is shown, by what the listing says; null when it isn't remote. */
export function remoteLabel(o: OpenTo): string | null {
  if (o.mode !== "remote") return null;
  if (o.anywhere) return "Remote (worldwide)";
  if (!o.only.length) return "Remote";
  const said = o.onlySaid && o.onlySaid.length <= 28 ? o.onlySaid : o.only.length <= 2 ? o.only.map(countryName).join(", ") : `${o.only.length} countries`;
  return `Remote (${said})`;
}

/** Is this open to somebody here, or does it leave it open? With how its place is shown. */
export function wantsPlace(p: { title?: string; text?: string; location: string; remoteFlag?: boolean | null; places?: string[] }, a: Asking = asking()): { keep: boolean; remote: string | null } {
  const o = openOf({ title: p.title ?? "", text: p.text ?? "", location: p.location, remote: p.remoteFlag ? "Remote" : null, places: p.places });
  const everybody: Where = { home: a.homes, allowed: a.homes, relocate: a.moves ? "sponsored" : "no", offset: null };
  return { keep: !a.homes.length || openFor(o, everybody).can !== "no", remote: remoteLabel(o) };
}

/** A source's own words for a place ("Anywhere", "USA Only"): nobody here could take it? */
export const openToSomebody = (place: string, a: Asking = asking()): boolean => wantsPlace({ location: `Remote, ${place}`, remoteFlag: true }, a).keep;

// ---------------------------------------------------------------- each source's own names for things

/** Jobicy's categories (its API's own list, get=industries, 24 Dec 2026). */
export const JOBICY_FIELDS: Record<Field, string[]> = {
  software: ["engineering", "qa-testing", "admin", "cybersecurity", "data-science"], data: ["data-science"], it: ["admin", "technical-support", "cybersecurity"], design: ["design-multimedia", "web-app-design"], product: ["management", "project-management"],
  writing: ["copywriting"], languages: ["copywriting"], ai_training: ["data-science"], teaching: ["education"], marketing: ["marketing", "seo"], sales: ["seller", "business", "marketing"], support: ["supporting", "technical-support"], admin: ["admin-support"],
  finance: ["accounting-finance"], legal: ["legal"], people: ["hr"], health: ["healthcare"], science: ["data-science", "healthcare"], engineering: ["engineering"], media: ["design-multimedia"], operations: ["management", "business"], care: ["healthcare", "education"], trades: ["management"],
};
/** We Work Remotely's category feeds. */
export const WWR_FEEDS: Partial<Record<Field, string[]>> = {
  software: ["remote-full-stack-programming-jobs", "remote-front-end-programming-jobs", "remote-back-end-programming-jobs"], it: ["remote-devops-sysadmin-jobs"], data: ["remote-back-end-programming-jobs"], design: ["remote-design-jobs"], product: ["remote-product-jobs"],
  support: ["remote-customer-support-jobs"], sales: ["remote-sales-and-marketing-jobs"], marketing: ["remote-sales-and-marketing-jobs"], finance: ["remote-management-and-finance-jobs"], operations: ["remote-management-and-finance-jobs"],
};
const OTHER_FEED = "all-other-remote-jobs";
export const feedsFor = (a: Asking): string[] => [...new Set(a.fields.flatMap((f) => WWR_FEEDS[f] ?? [OTHER_FEED]))];
export const industriesFor = (a: Asking): string[] => [...new Set(a.fields.flatMap((f) => JOBICY_FIELDS[f]))];

/** Jobicy's places (get=locations): a country's own, and the regions it's in. */
const JOBICY_PLACE: Record<Country, string> = {
  AR: "argentina", AU: "australia", AT: "austria", BE: "belgium", BR: "brazil", BG: "bulgaria", CA: "canada", CN: "china", CR: "costa-rica", HR: "croatia", CY: "cyprus", CZ: "czechia", DK: "denmark", EE: "estonia", FI: "finland", FR: "france", DE: "germany", GR: "greece", HK: "hong-kong", HU: "hungary", IE: "ireland",
  IL: "israel", IT: "italy", JP: "japan", LV: "latvia", LT: "lithuania", MY: "malaysia", MX: "mexico", NL: "netherlands", NZ: "new-zealand", NO: "norway", PH: "philippines", PL: "poland", PT: "portugal", RO: "romania", RS: "serbia", SG: "singapore", SK: "slovakia", SI: "slovenia", KR: "south-korea", ES: "spain", SE: "sweden",
  CH: "switzerland", TH: "thailand", TR: "turkiye", AE: "united-arab-emirates", GB: "uk", UA: "ukraine", US: "usa", VN: "vietnam",
};
const REGIONS: [string, string][] = [["apac", "APAC"], ["emea", "EMEA"], ["latam", "Latin America"], ["europe", "Europe"]];
/** The places to ask Jobicy for; null when nobody has said where they are (then all of them). */
export function jobicyPlaces(a: Asking, inRegion: (region: string, c: Country) => boolean): string[] | null {
  if (!a.homes.length) return null;
  return ["anywhere", ...REGIONS.filter(([, name]) => a.homes.some((c) => inRegion(name, c))).map(([slug]) => slug), ...a.homes.map((c) => JOBICY_PLACE[c]).filter(Boolean)];
}
