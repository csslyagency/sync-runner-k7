import type { Country } from "../places";
import type { Field } from "../relevance/fields";
import type { Industry } from "../relevance/industries";
import { around } from "../relevance/open";
import type { Reading } from "../relevance/read";

/**
 * What a company's own listings say about hiring people in other countries. Only that: nothing is
 * looked up, asked of an AI or concluded from silence, and every point keeps the words it was read
 * from, the listing they stand in and the day that listing was last seen. A company's habits are
 * something to know; who may take one job is decided by that job's own words (lib/relevance/judge.ts).
 */
export const SIGNALS = {
  worldwide: { label: "Hires worldwide", says: "has remote roles open to people anywhere" },
  remotefirst: { label: "Remote-first", says: "calls itself remote-first or fully remote" },
  distributed: { label: "Team in many countries", says: "has people working in many countries" },
  contractor: { label: "Contractors abroad", says: "works with contractors in other countries" },
  freelancer: { label: "Freelancers anywhere", says: "takes freelancers from anywhere" },
  agency: { label: "Agencies and outside teams", says: "works with agencies or outside teams" },
  eor: { label: "Employer of Record", says: "employs people abroad through an Employer of Record" },
  visa: { label: "Visa help", says: "offers help with a visa" },
  moving: { label: "Help with moving", says: "offers help with moving" },
  novisa: { label: "No visa help", says: "doesn't help with a visa" },
} as const;
export type Signal = keyof typeof SIGNALS;
export const SIGNAL_IDS = Object.keys(SIGNALS) as Signal[];
export const isSignal = (x: unknown): x is Signal => typeof x === "string" && Object.hasOwn(SIGNALS, x);

/** The words, the listing they're in, the day it was last seen, and how many listings say so. */
export interface Evidence {
  q: string;
  t: string;
  u: string;
  /** a day: 2026-12-24 */
  on: string;
  n: number;
}
export interface CompanyFacts {
  says: Partial<Record<Signal, Evidence>>;
  /** places its remote roles take people from by name, each with a listing that says so */
  remoteIn: { c: Country[]; e: Evidence }[];
  /** countries its office roles are in, the most first */
  offices: { c: Country; e: Evidence }[];
  /** those of its offices with technical roles */
  engineering: Country[];
  /** open right now */
  open: number;
  remote: number;
  newest: string | null;
  fields: Partial<Record<Field, number>>;
  industries: Industry[];
}
export const NO_FACTS: CompanyFacts = { says: {}, remoteIn: [], offices: [], engineering: [], open: 0, remote: 0, newest: null, fields: {}, industries: [] };

/** One of its listings, as it was read (lib/relevance/read.ts). */
export interface CompanyListing {
  title: string;
  url: string;
  /** the day it was last seen on its source */
  on: string;
  open: boolean;
  postedAt: string | null;
  reading: Reading;
  /** its words, when they may say how the company works ("remote-first") */
  text?: string | null;
}

const REMOTE_FIRST = /\b(?:(?:we(?:'|’)?re|we are|is|as) (?:a |an )?)?(?:remote[- ]first|remote[- ]native|all[- ]remote|(?:fully|100%|completely) (?:remote|distributed) (?:company|team|organi[sz]ation|startup|business)|distributed[- ]first)\b/i;
/** For the query that picks which texts to look at at all. */
export const REMOTE_FIRST_LIKE = ["%remote-first%", "%remote first%", "%remote-native%", "%all-remote%", "%all remote%", "%fully remote %", "%100% remote %", "%completely remote %", "%fully distributed%", "%distributed-first%"];
const NOT_IT = /\b(?:not|no longer|isn(?:'|’)t|aren(?:'|’)t|never)\b[^.;\n]{0,25}$/i;
const TECHNICAL = new Set<Field>(["software", "data", "it"]);

const clip = (s: string, n = 150): string => s.replace(/\s+/g, " ").trim().slice(0, n);

/** Everything a company's listings say, the latest listing first for each point. */
export function factsOf(listings: CompanyListing[]): CompanyFacts {
  // the address becomes a link on a page: only a web address is one
  const list = listings.map((l) => (/^https?:\/\//i.test(l.url) ? l : { ...l, url: "" })).sort((a, b) => Number(b.open) - Number(a.open) || b.on.localeCompare(a.on) || (b.postedAt ?? "").localeCompare(a.postedAt ?? ""));
  const says: CompanyFacts["says"] = {};
  const say = (k: Signal, l: CompanyListing, quote: string) => {
    const q = clip(quote);
    if (!q || !l.url) return;
    if (says[k]) says[k].n++;
    else says[k] = { q, t: clip(l.title, 120), u: l.url, on: l.on, n: 1 };
  };
  const remoteIn = new Map<string, { c: Country[]; e: Evidence }>();
  const offices = new Map<Country, Evidence>();
  const engineering = new Set<Country>();
  const fields: CompanyFacts["fields"] = {};
  const industries = new Map<Industry, number>();
  let open = 0;
  let remote = 0;
  let newest: string | null = null;
  for (const l of list) {
    const { open: o, work, industries: ind } = l.reading;
    if (l.open) {
      open++;
      if (o.mode === "remote") remote++;
      if (work.sure >= 0.5) fields[work.field] = (fields[work.field] ?? 0) + 1;
      if (l.postedAt && l.postedAt > (newest ?? "")) newest = l.postedAt;
    }
    for (const i of ind) industries.set(i, (industries.get(i) ?? 0) + 1);
    if (o.anywhere && !o.citizens && !o.permitIn.length) say("worldwide", l, o.said.worldwide ?? "");
    if (o.said.employee) say("distributed", l, o.said.employee);
    if (o.said.contractor) say("contractor", l, o.said.contractor);
    if (o.said.freelancer) say("freelancer", l, o.said.freelancer);
    if (o.said.agency) say("agency", l, o.said.agency);
    if (o.said.eor) say("eor", l, o.said.eor);
    if (o.visa === "yes") say("visa", l, o.said.visa ?? "");
    if (o.visa === "no") say("novisa", l, o.said.novisa ?? "");
    if (o.moving && o.said.relocation) say("moving", l, o.said.relocation);
    const m = l.text ? REMOTE_FIRST.exec(l.text) : null;
    if (m && !NOT_IT.test(l.text!.slice(Math.max(0, m.index - 40), m.index))) say("remotefirst", l, around(l.text!, m.index, m[0].length));
    if (o.anywhere || !o.only.length || !l.url) continue;
    const quote = clip(o.said.residents ?? o.said.countries ?? o.said.restricted ?? o.onlySaid);
    const e: Evidence = { q: quote, t: clip(l.title, 120), u: l.url, on: l.on, n: 1 };
    if (o.mode === "remote") {
      const c = [...o.only].sort();
      const had = remoteIn.get(c.join());
      if (had) had.e.n++;
      else if (remoteIn.size < 8) remoteIn.set(c.join(), { c: c.slice(0, 80), e });
    } else if (o.only.length <= 6)
      for (const c of o.only) {
        const had = offices.get(c);
        if (had) had.n++;
        else offices.set(c, { ...e });
        if (TECHNICAL.has(work.field) && work.sure >= 0.5) engineering.add(c);
      }
  }
  // both said by different listings: help is offered for some roles, which is what matters
  if (says.visa) delete says.novisa;
  return {
    says,
    remoteIn: [...remoteIn.values()],
    offices: [...offices].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0])).slice(0, 25).map(([c, e]) => ({ c, e })),
    engineering: [...engineering].sort(),
    open,
    remote,
    newest,
    fields,
    industries: [...industries].filter(([, n]) => n >= Math.max(1, list.length / 4)).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([i]) => i),
  };
}

/** The countries people can work for it from, by its remote roles; "*" for anywhere. */
export function takesFrom(f: CompanyFacts): string[] {
  return [...(f.says.worldwide ? ["*"] : []), ...new Set([...f.remoteIn.flatMap((r) => r.c), ...f.offices.map((o) => o.c)])];
}

/** Is there anything about hiring abroad to keep? A company that only ever hires in one country has none. */
export function worthKeeping(f: CompanyFacts, hq: Country | null): boolean {
  if (SIGNAL_IDS.some((k) => k !== "novisa" && f.says[k])) return true;
  const places = new Set(takesFrom(f));
  return places.size > 1 || [...places].some((c) => hq !== null && c !== hq);
}

const EVIDENCE_OF = (f: CompanyFacts): Evidence[] => [...Object.values(f.says), ...f.remoteIn.map((r) => r.e), ...f.offices.map((o) => o.e)];
/** The last day anything of this was seen. */
export const lastSeen = (f: CompanyFacts): string => EVIDENCE_OF(f).reduce((d, e) => (e.on > d ? e.on : d), "");

/** The same facts when a day is all that moved: nothing to write again. */
export const withoutDays = (f: CompanyFacts): unknown => JSON.parse(JSON.stringify(f, (k, v) => (k === "on" || k === "n" || k === "newest" ? undefined : v)));

/**
 * What a feed's newest listings say, with what earlier ones said: a feed only ever shows its latest,
 * so a point stays until nothing has said it since `cutoff` (a day).
 */
export function carriedOver(was: CompanyFacts, is: CompanyFacts, cutoff: string): CompanyFacts {
  const later = (a: Evidence | undefined, b: Evidence | undefined): Evidence | undefined => {
    const [x, y] = [a, b].map((e) => (e && e.on >= cutoff ? e : undefined));
    return x && y ? { ...(y.on >= x.on ? y : x), n: Math.max(x.n, y.n) } : (x ?? y);
  };
  const says: CompanyFacts["says"] = {};
  for (const k of SIGNAL_IDS) {
    const e = later(was.says[k], is.says[k]);
    if (e) says[k] = e;
  }
  const places = new Map<string, { c: Country[]; e: Evidence }>();
  for (const r of [...is.remoteIn, ...was.remoteIn]) {
    const e = later(places.get(r.c.join())?.e, r.e);
    if (e) places.set(r.c.join(), { c: r.c, e });
  }
  const offices = new Map<Country, Evidence>();
  for (const o of [...is.offices, ...was.offices]) {
    const e = later(offices.get(o.c), o.e);
    if (e) offices.set(o.c, e);
  }
  return { ...is, says, remoteIn: [...places.values()].slice(0, 10), offices: [...offices].map(([c, e]) => ({ c, e })), engineering: [...new Set([...is.engineering, ...was.engineering])].filter((c) => offices.has(c)).sort(), industries: is.industries.length ? is.industries : was.industries };
}

/** Its catalogue listings and its contract work, as one. */
export function together(a: CompanyFacts, b: CompanyFacts): CompanyFacts {
  const says = { ...b.says, ...a.says };
  for (const k of SIGNAL_IDS) if (a.says[k] && b.says[k]) says[k] = { ...(a.says[k].on >= b.says[k].on ? a.says[k] : b.says[k]), n: a.says[k].n + b.says[k].n };
  const seen = new Set(a.remoteIn.map((r) => r.c.join()));
  return { ...a, says, remoteIn: [...a.remoteIn, ...b.remoteIn.filter((r) => !seen.has(r.c.join()))].slice(0, 10), offices: a.offices.length ? a.offices : b.offices, engineering: [...new Set([...a.engineering, ...b.engineering])], industries: a.industries.length ? a.industries : b.industries };
}

// ---------------------------------------------------------------- what changed

export interface Change {
  /** a signal that's new ("+eor") or that no listing has said for a while ("-eor"), or a country ("+in:PL") */
  what: string;
  q: string;
  u: string;
}
/** Things worth telling somebody who watches the company: each new thing it says, and each it stopped saying. */
export function changesBetween(was: CompanyFacts, is: CompanyFacts): Change[] {
  const out: Change[] = [];
  for (const k of SIGNAL_IDS) {
    const now = is.says[k];
    if (now && !was.says[k]) out.push({ what: `+${k}`, q: now.q, u: now.u });
    else if (!now && was.says[k] && k !== "novisa") out.push({ what: `-${k}`, q: was.says[k].q, u: was.says[k].u });
  }
  const before = new Set(takesFrom(was));
  if (before.has("*")) return out; // anywhere already meant every country
  for (const r of is.remoteIn) {
    const fresh = r.c.filter((c) => !before.has(c));
    if (fresh.length) out.push({ what: `+in:${fresh.slice(0, 40).join()}`, q: r.e.q, u: r.e.u });
  }
  return out;
}
