import crypto from "node:crypto";
import { z } from "zod";
import { countryCode, countryName, placesIn, type Country } from "../places";
import { JOB_TYPES, type JobType } from "../wishes";
import { AREAS, FIELDS, isField, speaksOf, type Area, type Field } from "./fields";
import type { OpenTo, Tag } from "./open";
import type { Reading } from "./read";
import { refuses } from "./refusal";

/**
 * What the AI made of a listing the rules couldn't place, and only what holds up: every point it makes
 * has to come with the listing's own words, those words have to be in the listing, and they have to be
 * about that point. Whatever doesn't pass is dropped, so an answer can never add a policy, a country or
 * a pay nobody wrote. What passes is read like any other fact of the listing; whether it's for somebody
 * is still decided by the rules (lib/relevance/judge.ts).
 */

const FIELD_IDS = Object.keys(FIELDS) as [Field, ...Field[]];
const AREA_IDS = Object.keys(AREAS) as [Area, ...Area[]];
const quote = z.string().describe("the listing's exact words that show it, copied letter by letter, at most 200 characters; empty when it doesn't say");

export const ListingSchema = z.object({
  field: z.enum([...FIELD_IDS, "unknown"]).describe("the profession whose work this is, by what the person will do, not by the employer's business"),
  areas: z.array(z.enum(AREA_IDS)).describe("only for software: which corners of it, at most 2"),
  category: z.string().describe("the job in 2 to 5 words"),
  does: z.array(z.string()).describe("up to 4 duties, in the listing's exact words"),
  work_quote: quote,
  employment: z.enum(["full_time", "part_time", "contract", "internship", "unknown"]),
  employment_quote: quote,
  skills: z.array(z.string()).describe("skills it asks for by name, at most 12"),
  years: z.number().nullable().describe("the least years of experience it asks for; null when it doesn't say"),
  open_to: z.enum(["anywhere", "some_places", "unknown"]).describe("where the person may be: anywhere in the world, only some places, or it doesn't say. Remote alone is unknown"),
  places: z.array(z.string()).describe("the countries or regions it names for that"),
  open_quote: quote,
  permit: z.enum(["asked", "not_asked"]).describe("asked: it wants a right to work, a citizenship or a clearance somewhere"),
  permit_quote: quote,
  abroad: z.enum(["employees", "contractors", "agencies", "employer_of_record", "unknown"]).describe("how it says it takes on people in other countries"),
  abroad_quote: quote,
  agencies: z.enum(["welcome", "not_welcome", "unknown"]),
  relevance: z.number().describe("0 to 100: how close the work is to what the person looks for"),
  eligible: z.enum(["yes", "no", "unknown"]).describe("whether the person may take it, by the listing's own words"),
  confidence: z.number().describe("0 to 1: how sure you are of the profession and of who may apply"),
  reasons: z.array(z.string()).describe("up to 3 short reasons"),
});
export type ListingAnswer = z.infer<typeof ListingSchema>;

/** Bump when what's asked, or what's accepted, changes: listings are then asked about again. */
export const AI_READING = 1;
export interface AiReading {
  v: number;
  /** the listing it was read from */
  of: string;
  model: string;
  at: string;
  sure: number;
  field?: Field;
  areas?: Area[];
  work?: string;
  kinds?: JobType[];
  anywhere?: true;
  only?: Country[];
  open?: string;
  permit?: string;
  permitIn?: Country[];
  abroad?: { tag: Tag; said: string };
}

export interface Unclear {
  title: string;
  text: string;
  location: string;
}
export const printOf = (p: Unclear): string => crypto.createHash("sha1").update(JSON.stringify([AI_READING, p.title, p.location, p.text])).digest("hex").slice(0, 20);

const flat = (s: string): string => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[\s\u00a0]+/g, " ").trim();
const LEAST = 0.7;
/** "Our clients are worldwide" says nothing about where the person may be. */
const ABOUT_OTHERS = /\b(?:customers?|clients?|users?|offices?|partners?|travel\w*|market\w*|brands?|audiences?|sell\w*|ship\w*|serv(?:e|es|ing))\b/i;
const FREE_WORDS = /\b(?:anywhere|any ?where|wherever|any (?:country|location|time ?zone|place)|every country|all (?:countries|over the world)|world-?wide|global(?:ly)?|around the (?:world|globe)|no matter where|regardless of (?:location|where)|international (?:applicants?|candidates?))\b/i;
const PERMIT_WORDS = /\b(?:authori[sz]\w*|right to work|eligib\w*|citizen\w*|permit\w*|visas?|sponsor\w*|clearance|resident\w*|residency|green card)\b/i;
const KIND_WORDS: Record<JobType, RegExp> = { full_time: /full[- ]?time|permanent|employee/i, part_time: /part[- ]?time|hours (?:a|per) week/i, contract: /contract|freelanc|b2b|fixed[- ]term|temporary|project/i, internship: /intern|trainee|apprentic/i };
const ABROAD: Record<string, [Tag, RegExp]> = {
  employees: ["employee", /\b(?:employ\w*|hir\w+|team|people)\b[^.]*\b(?:countries|abroad|overseas|international\w*|global\w*|world-?wide)\b|\b(?:countries|abroad|overseas|international\w*|global\w*|world-?wide)\b[^.]*\b(?:employ\w*|hir\w+|team)\b/i],
  contractors: ["contractor", /\b(?:contractors?|freelancers?|b2b)\b/i],
  agencies: ["agency", /\b(?:agenc(?:y|ies)|studios?|teams?|partners?|outsourc\w*)\b/i],
  employer_of_record: ["eor", /\bemployer[- ]of[- ]record\b|\bEOR\b/i],
};

/** What of the AI's answer holds up against the listing itself. */
export function holdsUp(a: ListingAnswer, p: Unclear, model: string, at = new Date()): AiReading {
  const listing = flat(`${p.title}\n${p.location}\n${p.text}`);
  const inIt = (q: string): string | null => {
    const s = flat(q).replace(/^["']+|["'.]+$/g, "");
    return s.length >= 6 && s.length <= 300 && listing.includes(s) ? q.replace(/\s+/g, " ").trim().slice(0, 200) : null;
  };
  const out: AiReading = { v: AI_READING, of: printOf(p), model, at: at.toISOString(), sure: Math.max(0, Math.min(1, a.confidence)) };
  if (out.sure < LEAST) return out; // it isn't sure itself: nothing of it counts

  // words that are there, and that speak of that profession's work: "we're growing fast" shows nothing
  const { field } = a;
  if (isField(field)) {
    const work = [a.work_quote, ...a.does].map(inIt).find((q) => q !== null && speaksOf(q, field));
    if (work) (out.field = field), (out.areas = field === "software" ? a.areas.slice(0, 2) : []), (out.work = work);
  }
  const kind = inIt(a.employment_quote);
  if (a.employment !== "unknown" && Object.hasOwn(JOB_TYPES, a.employment) && kind && KIND_WORDS[a.employment].test(kind)) out.kinds = [a.employment];

  const open = inIt(a.open_quote);
  // about the person and not the customers, and a yes: "we can't hire in India" names a place too
  const theirs = open && !ABOUT_OTHERS.test(open) && !refuses(open);
  if (theirs && a.open_to === "anywhere" && FREE_WORDS.test(open)) (out.anywhere = true), (out.open = open);
  else if (theirs && a.open_to === "some_places") {
    // the places have to be in the quoted words, by the names the rules know or the ones the AI read there
    const named = [...new Set([...placesIn(open).countries, ...a.places.filter((n) => n.length > 2 && flat(open).includes(flat(n))).map((n) => countryCode(n)).filter((c): c is Country => c !== null)])];
    if (named.length && named.length <= 60) (out.only = named), (out.open = open);
  }
  const permit = inIt(a.permit_quote);
  if (a.permit === "asked" && permit && PERMIT_WORDS.test(permit)) {
    const where = placesIn(permit).countries;
    if (where.length) (out.permit = permit), (out.permitIn = where);
  }
  const said = inIt(a.abroad_quote);
  const how = ABROAD[a.abroad];
  if (said && how && how[1].test(said)) out.abroad = { tag: how[0], said };
  return out;
}

/** Did it find anything the rules can go by? */
export const saysMore = (x: AiReading): boolean => Boolean(x.field || x.anywhere || x.only || x.permit || x.kinds || x.abroad);

/** The listing's reading with what the AI found where the rules found nothing. What the rules read themselves always stands. */
export function withAi(r: Reading, x: AiReading | null | undefined): Reading {
  if (!x || x.v !== AI_READING || !saysMore(x)) return r;
  let { work, open, kinds } = r;
  if (x.field && work.sure < 0.75) work = { ...work, field: x.field, areas: x.areas ?? [], roles: [{ field: x.field, areas: x.areas ?? [] }], sure: 0.8, said: x.work ?? "", by: "ai", training: x.field === "ai_training", thin: false };
  const silent = !open.anywhere && !open.only.length && !(open.permit && open.permitIn.length);
  if (silent && (x.anywhere || x.only)) {
    const tags = open.tags.filter((t) => t !== "unknown");
    const tag: Tag = x.anywhere ? "worldwide" : open.mode === "remote" ? "countries" : "restricted";
    open = { ...open, anywhere: Boolean(x.anywhere), only: x.only ?? [], onlySaid: x.only ? x.only.slice(0, 6).map(countryName).join(", ") : "", tags: [...tags, tag], said: { ...open.said, [tag]: x.open } } as OpenTo;
  }
  if (!open.permit && x.permit && x.permitIn) open = { ...open, permit: x.permit, permitIn: x.permitIn, tags: [...open.tags.filter((t) => t !== "unknown"), "permit"], said: { ...open.said, permit: x.permit } };
  if (x.abroad && !open.tags.includes(x.abroad.tag)) open = { ...open, tags: [...open.tags, x.abroad.tag], said: { ...open.said, [x.abroad.tag]: x.abroad.said } };
  if (!kinds.length && x.kinds) kinds = x.kinds;
  return { ...r, work, open, kinds };
}

/** What was kept, for this very listing; null when it has changed since, or nothing was asked. */
export function aiReadingOf(json: string | null | undefined, p?: Unclear): AiReading | null {
  if (!json) return null;
  try {
    const x = JSON.parse(json) as AiReading;
    return x && x.v === AI_READING && typeof x.of === "string" && (!p || x.of === printOf(p)) ? x : null;
  } catch {
    return null;
  }
}

/** For a page: the points the AI added, each with the listing's words. */
export function sayAi(x: AiReading | null): { label: string; said: string }[] {
  if (!x) return [];
  return [
    x.field && x.work ? { label: FIELDS[x.field], said: x.work } : null,
    x.anywhere && x.open ? { label: "Open to anywhere", said: x.open } : x.only && x.open ? { label: `Open to ${x.only.slice(0, 4).map(countryName).join(", ")}`, said: x.open } : null,
    x.permit ? { label: "Right to work needed", said: x.permit } : null,
    x.abroad ? { label: "Takes on people abroad", said: x.abroad.said } : null,
  ].filter((s): s is { label: string; said: string } => s !== null);
}
