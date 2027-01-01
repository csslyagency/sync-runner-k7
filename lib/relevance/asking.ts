import { AsyncLocalStorage } from "node:async_hooks";
import { countryName, inRegion, type Country } from "../places";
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
  /** every profession somebody looks for */
  fields: Field[];
  /** nobody knows what somebody here looks for (their database never answered yet), so no listing can be called nobody's for its profession… */
  unsaid: boolean;
  /** somebody hasn't said where they are, so none can be called closed to everybody */
  unplaced: boolean;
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
  /** countries somebody would move to and wants to see offices in, also when a listing doesn't mention a visa */
  abroad: Country[];
  /** the most years of experience a listing may require before nobody here would take it; unset: nobody has said */
  cap?: number;
  /** every skill anybody here names; compared here only, never asked of a source. Unset: nobody names any */
  skills?: string[];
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
  const fields = [...new Set(people.flatMap((p) => p.aim.fields))];
  const each = people.map((p) => titlesOf(p.aim));
  const roles: string[] = [];
  for (let i = 0; i < Math.max(0, ...each.map((x) => x.length)); i++) for (const x of each) if (x[i]) roles.push(plainRole(x[i]));
  // few titles named: the usual ones of the same field too, so a search isn't narrower than what's kept
  for (const f of fields) if (roles.length < 6) roles.push(...(FIELD_ROLES[f] ?? []));
  return {
    fields,
    unsaid: !people.length,
    unplaced: !people.length || people.some((p) => !p.where.home.length && !p.where.allowed.length),
    roles: onceEach(roles.filter((r) => r.length > 1)),
    homes: [...new Set(people.flatMap((p) => [...p.where.home, ...p.where.allowed]))],
    moves: people.some((p) => p.where.relocate !== "no"),
    training: people.some((p) => p.aim.training),
    near: people.some((p) => p.aim.mode === "broad"),
    top: Math.max(0, ...people.map((p) => p.top)),
    abroad: [...new Set(people.flatMap((p) => (p.where.relocate === "ask" ? p.countries : [])))],
    ...(people.length && { cap: Math.max(...people.map((p) => p.cap)) }),
    ...(people.some((p) => p.skills.size || p.own.length) && { skills: [...new Set(people.flatMap((p) => [...p.skills, ...p.own]))].sort() }),
  };
}

const both = <T>(a: T[], b: T[]): T[] => [...new Set([...a, ...b])];
/** What either of two groups looks for. */
export const together = (a: Asking, b: Asking): Asking => ({
  fields: both(a.fields, b.fields), unsaid: a.unsaid || b.unsaid, unplaced: a.unplaced || b.unplaced, roles: onceEach([...a.roles, ...b.roles]), homes: both(a.homes, b.homes),
  moves: a.moves || b.moves, training: a.training || b.training, near: a.near || b.near, top: Math.max(a.top, b.top), abroad: both(a.abroad, b.abroad),
  ...(a.cap !== undefined && b.cap !== undefined && { cap: Math.max(a.cap, b.cap) }),
  ...((a.skills || b.skills) && { skills: both(a.skills ?? [], b.skills ?? []).sort() }),
});

/** What the job search goes by when nobody has said anything: software roles, as ColdDoor always looked for, wherever they're open to. */
export const USUAL: Asking = { fields: ["software"], unsaid: false, unplaced: false, roles: FIELD_ROLES.software!, homes: [], moves: true, training: false, near: false, top: 3, abroad: [] };

const now = new AsyncLocalStorage<Asking>();
/** What's being looked for in the reads going on right now. */
export const asking = (): Asking => now.getStore() ?? USUAL;
/** Reads the sources for these people: everything `fn` collects is kept by what they look for. */
export const collectingFor = <T>(a: Asking, fn: () => T): T => now.run(a, fn);
/** For the job search, which reads tens of thousands of companies' boards and can't keep every profession and place: somebody who hasn't said sees what the others look for, or software, and what's open to anybody. */
export const forJobSearch = (a: Asking): Asking => ({ ...a, unsaid: false, unplaced: false, ...(a.fields.length ? {} : { fields: USUAL.fields, roles: USUAL.roles, top: Math.max(a.top, USUAL.top) }) });

const OLD_ROLE = /\b(engineer|developer|programmer|swe|sde|full[\s-]?stack|front[\s-]?end|back[\s-]?end|web dev)/i;

/** Is this work somebody's? When it isn't clear, yes: it's looked at person by person. */
export function wantsWork(w: Work, a: Asking = asking()): boolean {
  if (a.unsaid || w.sure < 0.75) return true;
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
    // directors, principals and managers of engineers only when somebody goes that far
    const high = a.top < levelRank("lead") && (level === "head" || (level === "lead" && !/\b(?:lead|architect)\b/i.test(title)));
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

/** A listing of a shared feed, as a whole: might it be for somebody here? */
export const forSomebody = (f: { title: string; text: string; location: string; tags?: string[]; client?: string; places?: string[] }, a: Asking = asking()): boolean =>
  wantsWork(workOf({ title: f.title, text: f.text, tags: f.tags, client: f.client }), a) && wantsPlace(f, a).keep;

/** Is this open to somebody here, or does it leave it open? With how its place is shown. */
export function wantsPlace(p: { title?: string; text?: string; location: string; remoteFlag?: boolean | null; places?: string[] }, a: Asking = asking()): { keep: boolean; remote: string | null } {
  const o = openOf({ title: p.title ?? "", text: p.text ?? "", location: p.location, remote: p.remoteFlag ? "Remote" : null, places: p.places });
  const home = a.homes.length ? a.homes : ["ZZ"]; // nowhere: only what's open to anybody, or doesn't say, is open to them
  const everybody: Where = { home, allowed: [...home, ...a.abroad], relocate: a.moves ? "sponsored" : "no", offset: null };
  return { keep: a.unplaced || openFor(o, everybody).can !== "no", remote: remoteLabel(o) };
}

/** A source's own words for a place ("Anywhere", "USA Only"): nobody here could take it? */
export const openToSomebody = (place: string, a: Asking = asking()): boolean => wantsPlace({ location: `Remote, ${place}`, remoteFlag: true }, a).keep;

/** A title as a search box takes it best: "backend developer" finds less than "backend", and "software" alone too much. */
const shortWord = (role: string): string => /^(.{3,}?) (?:developer|engineer|programmer)s?$/.exec(role.replace(/^(?:software engineer|sde|swe)\b.*/, ""))?.[1]?.replace(/^(?:software|web|ai|ml|data|product|sales|support|app|mobile|cloud|platform|solutions?|rag|llm|genai|applied ai|generative ai|machine learning|mechanical|electrical|civil|design|full)$/, "") || role;
/** What to type into a source's search, the most wanted first. */
export const searchWords = (most: number, a: Asking = asking()): string[] => onceEach(a.roles.map(shortWord)).slice(0, most);

/** Where to search besides "worldwide": the countries most people here are in. */
export const searchHomes = (most: number, a: Asking = asking()): Country[] => a.homes.slice(0, most);

/** A list of countries longer than a card shows, on a line of its own, where the reader looks for it (lib/relevance/open.ts, OPEN_LINE). */
export const openLine = (places: string[]): string => (places.length > 3 ? `Open to people in: ${places.join(", ")}\n\n` : "");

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
export function jobicyPlaces(a: Asking): string[] | null {
  if (a.unplaced) return null;
  return ["anywhere", ...REGIONS.filter(([, name]) => a.homes.some((c) => inRegion(name, c))).map(([slug]) => slug), ...a.homes.map((c) => JOBICY_PLACE[c]).filter(Boolean)];
}
