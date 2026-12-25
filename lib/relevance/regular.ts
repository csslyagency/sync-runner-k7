import { homeDb } from "../accounts";
import { jsonChunks } from "../batch";
import { db, parseJson } from "../db";
import { COMPANY_BOARDS, LEFT_OUT } from "../freshness";
import { hourly, payIn } from "../freelance/facts";
import { countryCode, placesIn, type Country } from "../places";
import { DEFAULT_PREFERENCES, getProfile } from "../profile";
import { putSetting, setting } from "../settings";
import { currentTenant, multiUser } from "../tenant";
import type { JobRow, Preferences } from "../types";
import { judge, type Judged, type Said } from "./judge";
import { LEARNED_KEY, learnedFrom } from "./learning";
import { PREFS_KEY, prefsOf, type OpportunityPrefs } from "./prefs";
import { packReading, READING, readPost, unpackReading, type Reading } from "./read";
import { regularSeeker, type Seeker } from "./seeker";

/** Permanent jobs against the person whose account it is: lib/relevance's rules with this database's rows. */

export { PREFS_KEY };
export const getPrefs = (): OpportunityPrefs => prefsOf(parseJson<unknown>(setting(PREFS_KEY), {}));
export const savePrefs = (p: OpportunityPrefs): void => putSetting(PREFS_KEY, JSON.stringify(p));

/** Has this person a workspace of their own for contract work? Then a contract isn't a job for this one. */
function contractsApart(): boolean {
  const t = currentTenant();
  if (!multiUser() || !t || t.userId <= 0) return false;
  return Boolean(homeDb().prepare("SELECT 1 FROM workspaces WHERE owner_user_id = ? AND archived_at IS NULL AND COALESCE(mode, 'combined') IN ('contractor', 'combined') LIMIT 1").get(t.userId));
}

/** Who is looking, from their preferences and profile. */
export const whoLooks = (at = new Date()): Seeker => regularSeeker({ profile: getProfile(), prefs: getPrefs(), contractsApart: contractsApart(), learned: learnedFrom(setting(LEARNED_KEY)), at });

/** What comparing goes by that's the person's own, as one text: has it changed since it was last looked at? */
export const ASKED = `SELECT json_array((SELECT json_array(headline, location, analysis_json, preferences_json) FROM profile WHERE id = 1), (SELECT value FROM settings WHERE "key" = '${PREFS_KEY}')) AS asked`;

/** The same from another account's own rows, for the refresh that looks for everybody at once. */
export function seekerFrom(p: { headline: unknown; location: unknown; analysis_json: unknown; preferences_json: unknown }, prefs: unknown): Seeker {
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  return regularSeeker({
    profile: { headline: text(p.headline), location: text(p.location), analysis: parseJson(text(p.analysis_json) || null, null), preferences: { ...DEFAULT_PREFERENCES, ...parseJson<Partial<Preferences>>(text(p.preferences_json) || null, {}) } },
    prefs: prefsOf(parseJson<unknown>(text(prefs) || null, {})),
  });
}

type Post = Pick<JobRow, "title" | "location" | "remote" | "text" | "experience"> & { company_name?: string | null; source?: string; visa?: string | null };
/** Y Combinator says it in a field of its own; every other source only in the listing's words. */
const YC_VISA: Record<string, string> = { "will sponsor": "We will sponsor your visa.", "us citizen/visa only": "Must be authorized to work in the United States." };
const ycVisa = (j: Post): string => (j.source === "yc" && YC_VISA[(j.visa ?? "").trim().toLowerCase()]) || "";
export const readJob = (j: Post): Reading => readPost({ title: j.title ?? "", text: [ycVisa(j), j.text].filter(Boolean).join("\n\n"), location: j.location ?? "", remote: j.remote, client: j.company_name ?? "", experience: j.experience });

/**
 * How long the words are that a reading is made from. It's kept with the reading, so one never outlives its
 * words: a version of ColdDoor from before readings changes a listing without knowing of them.
 */
export const wordsIn = (t: string): string => ["title", "location", "remote", "experience", "text"].map((c) => `length(COALESCE(${t}.${c}, ''))`).join(" + ");

/**
 * Reads every open listing that hasn't been, or that changed since (each once: in the shared catalogue for
 * everybody, or here for the few that didn't come from it). A thousand at a time, so their texts never
 * fill the memory together. `max`: the website leaves a long queue to the next refresh. `closed`: closed
 * ones too, in the catalogue, where the company directory goes by them for two months more.
 *
 * Many go back in one statement, with no transaction around them: Turso gives one five seconds, and
 * reading a thousand takes longer (25 Dec 2026). Each is kept with how long its words were when they
 * were read, so if they change meanwhile it's read again.
 */
export function readJobs(max = Infinity, { closed = false }: { closed?: boolean } = {}): number {
  const conn = db();
  const next = conn.prepare(
    `SELECT j.id, j.source, j.title, j.location, j.remote, j.visa, j.text, j.experience, ${wordsIn("j")} AS words, c.name AS company_name FROM jobs j JOIN companies c ON c.id = j.company_id
     WHERE j.id > ? ${closed ? "" : "AND j.closed_at IS NULL"} AND (j.reading_v IS NOT ? OR j.reading_of IS NOT ${wordsIn("j")}) ORDER BY j.id LIMIT ?`,
  );
  const put = conn.prepare("UPDATE jobs SET reading = x.v->>1, reading_v = ?, reading_of = x.v->>2 FROM (SELECT value AS v FROM json_each(?)) AS x WHERE jobs.id = x.v->>0");
  let done = 0;
  for (let after = 0; done < max; ) {
    const rows = next.all(after, READING, Math.min(1000, max - done)) as (Post & { id: number; words: number })[];
    if (!rows.length) break;
    for (const part of jsonChunks(rows.map((r) => [r.id, packReading(readJob(r)), r.words]))) put.run(READING, part);
    done += rows.length;
    after = rows[rows.length - 1].id;
  }
  return done;
}

// ---------------------------------------------------------------- one job

export interface JobContext {
  companyName?: string;
  /** the company's own country or town, as it's kept with it */
  companyCountry?: string | null;
  companyPlace?: string | null;
  /** how many roles this company has on the remote boards at once */
  boardRoles?: number;
  /** somebody there can be written to */
  reachable?: boolean;
  /** the listing's words, when the person has words of their own to look for in it */
  text?: string | null;
}

const BOARD = new Set(["himalayas", "remoteok", "remotive", "wwr"]);
export const STAFFING_NAME = /\b(careers|staffing|recruit(ing|ment|ers)?|talent|virtual|outsourc\w*|manpower|placements?|hr services|consultan(cy|ts?)|freelanc\w*|marketplace)\b/i;
/** Whose dollar "$" is, from where the job is. */
const DOLLARS: Record<Country, string> = { CA: "CAD", AU: "AUD", NZ: "NZD", SG: "SGD", HK: "HKD" };

const hqCache = new Map<string, Country[]>();
/** Where a company is from, by its own details. */
export function hqOf(country: string | null | undefined, place: string | null | undefined): Country[] {
  const key = `${country ?? ""}|${place ?? ""}`;
  let hq = hqCache.get(key);
  if (!hq) {
    const code = countryCode(country ?? "");
    hq = code ? [code] : placesIn(`${country ?? ""}, ${place ?? ""}`).countries.slice(0, 5);
    if (hqCache.size > 20_000) hqCache.clear();
    hqCache.set(key, hq);
  }
  return hq;
}

export type JobLike = Pick<JobRow, "title" | "location" | "source" | "salary" | "posted_at" | "contact_emails" | "apply_url" | "url">;

/** Is this job for this person, and how well does it suit them? */
export function judgeJob(job: JobLike, reading: Reading, me: Seeker, c: JobContext = {}, at = Date.now()): Judged {
  const no: Said[] = [];
  const check: Said[] = [];
  let pay: { part: number; say: string } = { part: 0.5, say: job.salary ? `pays ${job.salary}`.slice(0, 80) : "names no pay" };
  if (me.pay && job.salary) {
    const { countries } = placesIn(job.location ?? "");
    const p = payIn(`Salary: ${job.salary}`, countries.length === 1 ? (DOLLARS[countries[0]] ?? "USD") : "USD");
    const top = p ? hourly(p.max ?? p.min, p.per) : null;
    if (top !== null && p!.currency === me.pay.currency) {
      if (top < me.pay.hour * 0.995) (pay = { part: 0, say: `pays less than ${me.pay.said}` }), no.push({ code: "pay", text: `It pays less than ${me.pay.said}, the least you'd take.` });
      else pay = { part: 1, say: `pays ${me.pay.said} or more` };
    }
  }
  // staffing firms and talent marketplaces flood the remote boards with near-identical roles
  if (c.companyName && STAFFING_NAME.test(c.companyName)) check.push({ code: "middleman", text: "It looks like a staffing or recruiting firm." });
  else if (BOARD.has(job.source) && (c.boardRoles ?? 0) >= 8) check.push({ code: "middleman", text: `${c.boardRoles} of its roles are on job boards at once, as staffing firms do.` });
  const written = parseJson<string[]>(job.contact_emails, []).length > 0;
  const channel = written || c.reachable ? "direct" : (COMPANY_BOARDS as readonly string[]).includes(job.source) ? "form" : job.apply_url || job.url ? "link" : "none";
  const d = judge(
    { title: job.title ?? "", company: c.companyName ?? "", source: job.source, reading, postedAt: job.posted_at, hq: hqOf(c.companyCountry, c.companyPlace), channel, text: c.text ?? undefined },
    me,
    { no, check, parts: { pay } },
    at,
  );
  return me.pay && pay.part === 1 && !(me.weights.pay > 0) ? { ...d, more: [pay.say] } : d;
}

const first = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The same in the short lines lists show: "+" speaks for it, "−" against it, "~" is worth knowing. */
export function reasonLines(j: Judged): string[] {
  if (j.verdict === "out") return j.why.map((w) => `− ${w}`);
  const lines: string[] = [];
  if (j.suits.name) lines.push(j.suits.how === "same" ? `+ What you look for: ${j.suits.name}` : `+ Close to what you look for: ${j.suits.name}`);
  if (j.skills.length) lines.push(`+ Stack overlap: ${j.skills.slice(0, 6).join(", ")}`);
  for (const m of j.more ?? []) lines.push(`+ ${first(m)}`);
  for (const p of j.parts) if (p.id !== "work" && p.of > 0 && !(p.id === "place" && j.open.can !== "yes")) lines.push(`${p.part >= 0.7 ? "+" : p.part < 0.35 ? "−" : "~"} ${first(p.say)}`);
  return [...lines, ...j.why.map((w) => `~ Check first: ${w}`)];
}

/** A role that's out has the score every list leaves out (lib/freshness.ts). */
export const keptScore = (j: Judged): number => (j.verdict === "out" ? LEFT_OUT : j.score);

export { unpackReading };
