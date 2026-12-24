import { countryName, inRegion, type Country } from "../places";
import { onceEach } from "../roles";
import type { WorkspaceMode } from "../workspace-types";

/**
 * Whole searches as a person would type them: a title, the kind of work, where from, and who hires.
 * They go to the sites ColdDoor may not read (as links you open yourself) and to Google for Jobs
 * (lib/freelance/jsearch.ts, with your own key). Every part is yours to change in Opportunity
 * preferences, and nothing about you is ever in one: titles, countries and these words only.
 */
export type SearchKind = "jobs" | WorkspaceMode;

/** What a title is searched together with while you've named no words of your own: what people write when they have such work. */
export const PHRASES: Record<SearchKind, string[]> = {
  jobs: ["hiring", "join our team", "looking for", "immediate requirement", "send CV"],
  contractor: ["contract", "contractor", "fixed term", "B2B", "consulting", "part-time", "immediate requirement", "send CV"],
  freelance: ["freelancer", "freelance", "paid project", "looking for", "development partner", "agency", "outsourcing", "open to proposals", "consulting"],
  combined: ["freelancer", "freelance", "paid project", "looking for", "development partner", "agency", "consulting", "contract", "contractor", "part-time", "outsourcing", "open to proposals"],
};
export const phrasesOf = (kind: SearchKind, own: string[] = []): string[] => (own.length ? own : PHRASES[kind]);

/** As it's said beside a noun: "a US company", "a German-based team" is more than a search needs. */
const SHORT: Record<Country, string> = { US: "US", GB: "UK", AE: "UAE" };
const short = (c: Country): string => SHORT[c] ?? countryName(c);
const REGION_NAMES = ["Europe", "APAC", "Latin America", "Africa", "Middle East", "North America"];
const regionOf = (c: Country | undefined): string => (c && REGION_NAMES.find((r) => inRegion(r.toLowerCase(), c))) || "";

export interface SearchFor {
  kind: SearchKind;
  roles: string[];
  /** project presets (lib/roles.ts), for client work */
  projects?: string[];
  /** where you are */
  home: Country[];
  /** countries whose companies you'd like to work for */
  hq: Country[];
  /** searches you wrote yourself: they come first, as they are */
  own: string[];
}

/** What each kind of project is called when somebody looks for people to do it. */
const PROJECT: Record<string, string> = { mvp: "MVP development", "website-saas": "website development", chatbot: "AI chatbot development", "ai-automation": "AI automation", dashboard: "dashboard development", "app-development": "app development", subcontracting: "software development" };

const tidy = (s: string): string => s.replace(/\s+/g, " ").trim();

/** The searches for work with companies and clients anywhere, each title's first before any title's second. */
export function worldSearches(o: SearchFor, most = 12): string[] {
  const here = o.home[0] ? countryName(o.home[0]) : "";
  const region = regionOf(o.home[0]);
  const from = o.hq.length ? short(o.hq[0]) : "";
  const job = (r: string) => [`worldwide remote ${r}`, here && `${r} remote ${here}`, here && `${from || "international"} company hiring ${r} in ${here}`, region && `${r} remote ${region}`, `${r} employer of record`];
  const contract = (r: string) => [`worldwide remote ${r} contractor`, here ? `${from || "international"} company hiring ${here}-based contractors ${r}` : `${from || "international"} company hiring remote contractors ${r}`, `remote B2B ${r}`, `${r} contract remote international`];
  const freelance = (r: string) => [`looking for ${r} freelance worldwide`, `${from || "international"} client looking for freelance ${r}`, `${r} part-time remote international`];
  const project = (p: string) => [`looking for ${p} partner worldwide`, `${from || "international"} startup looking for ${p} agency`, `outsourcing ${p}`];
  const forms: ((r: string) => (string | false)[])[] = o.kind === "jobs" ? [job] : o.kind === "contractor" ? [contract] : o.kind === "freelance" ? [freelance] : [contract, freelance];
  const each = [...(o.kind === "jobs" ? [] : (o.projects ?? []).filter((id) => PROJECT[id]).map((id) => project(PROJECT[id]))), ...onceEach(o.roles).map((r) => forms.flatMap((f) => f(r)))].map((x) => x.filter((s): s is string => Boolean(s)));
  const out = [...o.own];
  for (let i = 0; i < Math.max(0, ...each.map((x) => x.length)); i++) for (const x of each) if (x[i]) out.push(tidy(x[i]));
  return [...new Set(out)].slice(0, most);
}

/** For Google for Jobs, where every search is one request of a small plan: your own, each title, then titles with where and how, by turns. */
export function searchTurns(o: SearchFor & { phrases: string[] }, most: number): string[] {
  const roles = onceEach(o.roles).slice(0, most);
  const first = o.phrases[0] ?? "";
  const out = [...o.own, ...roles, ...roles.map((r) => tidy(`worldwide remote ${r} ${first}`)), ...o.phrases.flatMap((w) => roles.map((r) => `${r} ${w}`))];
  return [...new Set(out)].slice(0, most);
}

/** Your own searches from the form. One with an address, a link or a long number in it isn't kept: that could be about you. */
export function ownSearches(typed: string[]): { searches: string[]; left: string[] } {
  const left = typed.filter((s) => /@|:\/\/|www\.|\d{5}/i.test(s));
  return { searches: [...new Set(typed.filter((s) => !left.includes(s)).map((s) => tidy(s.replace(/[^\p{L}\p{N} .,+#/&'()"-]/gu, " ")).slice(0, 80)).filter((s) => s.length > 1))], left };
}
