import { onceEach } from "../roles";
import { getSecret } from "../secrets";
import { setting } from "../settings";
import { currentTenant } from "../tenant";
import type { WorkspaceMode } from "../workspace-types";
import { address, budget, httpUrl, iso, plainText, type Found } from "./fetch";
import { getBusinessProfile } from "./profile";
import { putWorkSetting } from "./schema";
import { getWorkSearch, rolesOf } from "./search";
import { Told } from "../told";

/**
 * JSearch (OpenWeb Ninja, sold on RapidAPI): Google for Jobs results, which include listings
 * from LinkedIn, Naukri, Indeed and companies' own sites, through the vendor's own API and terms.
 * It's the only permitted route found to LinkedIn-sourced listings (research of 22 Dec 2026:
 * LinkedIn and Wellfound forbid scrapers). Request and response format checked on its RapidAPI
 * page, version v5, on 22 Dec 2026: GET /search, data.jobs[], one request per 10-result page.
 *
 * Each contractor or freelance workspace uses its own key, stored encrypted in its own database.
 * The free Basic plan allows 200 requests a month (hard-limited, no card). ColdDoor counts every
 * request and stays inside: two searches twice a day (about 124 a month), at most PER_DAY a day
 * and FREE_PER_MONTH a calendar month, and none once RapidAPI's own count says the plan is used up.
 */

export const JSEARCH_HOST = "jsearch.p.rapidapi.com";
export const FREE_PER_MONTH = 200;
/** two scheduled reads of two searches, and room for one "Search now" */
export const PER_DAY = 6;
export const EVERY_MS = 12 * 3_600_000;

export class JSearchError extends Told {
  constructor(
    message: string,
    readonly kind: "key" | "limit" | "other",
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------- counting requests

const monthOf = (t: number) => new Date(t).toISOString().slice(0, 7);
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
/** "2026-12|14": a count that starts again when the stamp changes */
function counted(key: string, stamp: string): number {
  const [s, n] = (setting(key) ?? "").split("|");
  return s === stamp ? Number(n) || 0 : 0;
}
const numberOrNull = (v: string | null): number | null => {
  if (v === null || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export interface JSearchUsage {
  /** requests ColdDoor made this calendar month and today (UTC) */
  month: number;
  today: number;
  limit: number;
  /** RapidAPI's own count for the plan's current cycle, from its last answer */
  remaining: number | null;
  resetAt: string | null;
  lastAt: string | null;
  error: string | null;
}

export function jsearchUsage(t = Date.now()): JSearchUsage {
  const resetAt = setting("jsearch_reset_at") || null;
  const current = Boolean(resetAt && Date.parse(resetAt) > t);
  return {
    month: counted("jsearch_month", monthOf(t)),
    today: counted("jsearch_day", dayOf(t)),
    limit: FREE_PER_MONTH,
    remaining: current ? numberOrNull(setting("jsearch_remaining")) : null,
    resetAt: current ? resetAt : null,
    lastAt: setting("jsearch_read_at") || null,
    error: setting("jsearch_error") || null,
  };
}

/** Room for one more request now, or why not. */
export function jsearchRoom(t = Date.now()): string | null {
  const u = jsearchUsage(t);
  if (u.remaining !== null && u.remaining <= 0) return `RapidAPI says the plan's requests are used up until ${u.resetAt!.slice(0, 10)}`;
  if (u.month >= u.limit) return `this month's ${u.limit} requests are used`;
  if (u.today >= PER_DAY) return `today's ${PER_DAY} requests are used`;
  return null;
}

function noteRequest(headers: Headers, t = Date.now()): void {
  putWorkSetting("jsearch_month", `${monthOf(t)}|${counted("jsearch_month", monthOf(t)) + 1}`);
  putWorkSetting("jsearch_day", `${dayOf(t)}|${counted("jsearch_day", dayOf(t)) + 1}`);
  noteProviderCount(headers, t);
}

/** RapidAPI's headers: requests left in the plan's cycle and seconds until it starts again. */
function noteProviderCount(headers: Headers, t = Date.now()): void {
  const remaining = numberOrNull(headers.get("x-ratelimit-requests-remaining"));
  const reset = numberOrNull(headers.get("x-ratelimit-requests-reset"));
  if (remaining === null || reset === null) return;
  putWorkSetting("jsearch_remaining", String(remaining));
  putWorkSetting("jsearch_reset_at", new Date(t + Math.max(0, reset) * 1000).toISOString());
}

/** Due for its twice-a-day read: a key, room left, and 12 hours since the last one. */
export function jsearchDue(t = Date.now()): boolean {
  if (!getSecret("jsearch_api_key")) return false;
  const last = Date.parse(setting("jsearch_read_at") ?? "");
  return (!Number.isFinite(last) || t - last >= EVERY_MS - 3 * 60_000) && !jsearchRoom(t);
}

// ---------------------------------------------------------------- what to search for

export const JSEARCH_COUNTRIES: [code: string, name: string][] = [
  ["in", "India"],
  ["us", "United States"],
  ["gb", "United Kingdom"],
  ["ae", "United Arab Emirates"],
  ["sa", "Saudi Arabia"],
  ["sg", "Singapore"],
  ["ca", "Canada"],
  ["au", "Australia"],
  ["nz", "New Zealand"],
  ["de", "Germany"],
  ["nl", "Netherlands"],
  ["ie", "Ireland"],
  ["fr", "France"],
  ["es", "Spain"],
  ["pl", "Poland"],
  ["ph", "Philippines"],
  ["za", "South Africa"],
];
const ALIASES: Record<string, string> = { usa: "us", "united states of america": "us", america: "us", uk: "gb", england: "gb", britain: "gb", "great britain": "gb", uae: "ae", dubai: "ae", "abu dhabi": "ae", ksa: "sa", bharat: "in" };

/** A country the profile names, as a JSearch code; India when it names none ColdDoor knows. */
export function countryCode(name: string): string | null {
  const v = name.trim().toLowerCase().replace(/\.$/, "");
  if (!v) return null;
  if (JSEARCH_COUNTRIES.some(([c]) => c === v)) return v;
  return ALIASES[v] ?? JSEARCH_COUNTRIES.find(([, n]) => n.toLowerCase() === v)?.[0] ?? null;
}

/** A skill or service as a job title Google for Jobs understands: "React" → "React developer". */
export function asRole(s: string): string {
  const v = s.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!v) return "";
  if (/\b(developers?|engineers?|designers?|writers?|consultants?|managers?|marketers?|analysts?|architects?|specialists?|editors?|copywriters?|administrators?|scientists?|testers?|experts?|freelancers?|programmers?)\b/i.test(v)) return v;
  if (/\b(development|builds?)$/i.test(v)) return v.replace(/(development|builds?)$/i, "developer");
  if (/\bdesign$/i.test(v)) return `${v}er`;
  if (/\bwriting$/i.test(v)) return v.replace(/writing$/i, "writer");
  if (/\bconsulting$/i.test(v)) return v.replace(/consulting$/i, "consultant");
  if (/\banalytics$/i.test(v)) return v.replace(/analytics$/i, "analyst");
  if (/\b(marketing|seo|sem|ppc)$/i.test(v)) return `${v} specialist`;
  if (/\b(testing|qa)$/i.test(v)) return `${v} engineer`;
  return `${v} developer`;
}

export interface JSearchSettings {
  /** one or two searches, one per line, as saved; empty means the default */
  words: string;
  defaultWords: string;
  /** the searches that take turns while the box is empty, from "What you look for" */
  turns: string[];
  country: string;
  defaultCountry: string;
}

/**
 * Each role you look for, then each with the words people use when they hire for this kind of
 * work. A search looks back three days and a day has room for four, so twelve can take turns and
 * nothing posted falls between two turns of the same one.
 */
export const TURNS = 12;
const HIRING_WORDS: Record<WorkspaceMode, string[]> = {
  contractor: ["contract", "consulting", "immediate requirement"],
  freelance: ["freelance", "paid project", "development partner"],
  combined: ["contract", "freelance", "consulting"],
};
function searchTurns(): string[] {
  const roles = onceEach(rolesOf(getWorkSearch())).slice(0, TURNS);
  const words = HIRING_WORDS[currentTenant()?.workspace?.mode ?? "combined"];
  return [...roles, ...words.flatMap((w) => roles.map((r) => `${r} ${w}`))].slice(0, TURNS);
}

export function jsearchSettings(): JSearchSettings {
  const p = getBusinessProfile();
  const defaultWords = asRole(p.skills[0] ?? p.services[0] ?? "") || "software developer";
  const defaultCountry = p.countries.map(countryCode).find(Boolean) ?? "in";
  const saved = setting("jsearch_country") ?? "";
  return {
    words: setting("jsearch_words") ?? "",
    defaultWords,
    turns: searchTurns(),
    country: JSEARCH_COUNTRIES.some(([c]) => c === saved) ? saved : defaultCountry,
    defaultCountry,
  };
}

/** Saves the search words (two lines at most) and the country; returns a problem, if any. */
export function saveJSearchSettings(rawWords: string, rawCountry: string): string | null {
  const lines = String(rawWords ?? "")
    .split(/\r?\n/)
    .map((l) => l.replace(/[^\p{L}\p{N} .,+#/&'()-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80))
    .filter(Boolean);
  if (lines.length > 2) return "Two searches at most (one per line): each search uses one of your requests.";
  const country = String(rawCountry ?? "").trim().toLowerCase();
  if (country && !JSEARCH_COUNTRIES.some(([c]) => c === country)) return "Choose a country from the list.";
  putWorkSetting("jsearch_words", lines.join("\n"));
  if (country) putWorkSetting("jsearch_country", country);
  return null;
}

/**
 * The two searches of each read: contract and part-time roles posted in the last three days.
 * One line of words: everything, then remote only. Two lines: one search for each. No words, but
 * roles you look for: the next two whose turn it is.
 */
export function jsearchQueries(turn = Number(setting("jsearch_turn")) || 0): Record<string, string>[] {
  const s = jsearchSettings();
  const n = s.words ? 0 : s.turns.length;
  const lines = (s.words || s.defaultWords).split("\n").filter(Boolean).slice(0, 2);
  const base = { country: s.country, date_posted: "3days", employment_types: "CONTRACTOR,PARTTIME", num_pages: "1" };
  if (n > 1) return [turn % n, (turn + 1) % n].map((i) => ({ query: s.turns[i], ...base, ...(getWorkSearch().remoteOnly && { work_from_home: "true" }) }));
  return lines.length > 1 ? lines.map((query) => ({ query, ...base })) : [{ query: lines[0], ...base }, { query: lines[0], ...base, work_from_home: "true" }];
}

// ---------------------------------------------------------------- reading

interface JJob {
  job_id?: string;
  job_title?: string | null;
  employer_name?: string | null;
  job_publisher?: string | null;
  job_employment_type?: string | null;
  job_employment_types?: string[] | null;
  job_apply_link?: string | null;
  apply_options?: { apply_link?: string; publisher?: string }[] | null;
  job_description?: string | null;
  job_is_remote?: boolean | null;
  job_posted_at_datetime_utc?: string | null;
  job_posted_at_timestamp?: number | null;
  job_location?: string | null;
  job_city?: string | null;
  job_state?: string | null;
  job_country?: string | null;
  job_google_link?: string | null;
  job_min_salary?: number | null;
  job_max_salary?: number | null;
  job_salary_period?: string | null;
}

const KINDS: Record<string, string> = { FULLTIME: "Full-time", CONTRACTOR: "Contract", PARTTIME: "Part-time", INTERN: "Internship", INTERNSHIP: "Internship", TEMPORARY: "Temporary" };
const kindOf = (v: unknown) => KINDS[String(v ?? "").toUpperCase().replace(/[^A-Z]/g, "")] ?? "";

/** One Google for Jobs result. The listing links to Google's page; "apply" goes where the job was posted. */
export function fromJSearchJob(j: JJob): Found | null {
  const apply = httpUrl(j.job_apply_link) ?? httpUrl(j.apply_options?.find((o) => httpUrl(o.apply_link))?.apply_link);
  const url = httpUrl(j.job_google_link) ?? apply;
  if (!j.job_id || !url || !j.job_title) return null;
  const kinds = [...new Set((j.job_employment_types?.length ? j.job_employment_types : [j.job_employment_type]).map(kindOf).filter(Boolean))];
  const place = j.job_location || [j.job_city, j.job_state, j.job_country].filter(Boolean).join(", ");
  return {
    source: "jsearch",
    externalId: String(j.job_id).slice(0, 120),
    url,
    applyUrl: apply,
    title: plainText(j.job_title, 200),
    client: plainText(j.employer_name ?? "", 120),
    text: plainText(j.job_description ?? ""),
    postedAt: iso(j.job_posted_at_datetime_utc) ?? iso(j.job_posted_at_timestamp),
    expiresAt: null,
    employment: kinds.join(", "),
    tags: [],
    location: [plainText(place, 120), j.job_is_remote ? "Remote" : ""].filter(Boolean).join(" · "),
    // JSearch gives no currency: the amounts are shown as given, never converted or guessed
    budget: budget(j.job_min_salary, j.job_max_salary, null, j.job_salary_period),
  };
}

/** One search (one request): counted when RapidAPI answers it. */
export async function jsearchSearch(key: string, params: Record<string, string>): Promise<Found[]> {
  const room = jsearchRoom();
  if (room) throw new JSearchError(`Not asked: ${room}.`, "limit");
  const r = await fetch(address(`https://${JSEARCH_HOST}/search?${new URLSearchParams(params)}`), {
    headers: { "X-RapidAPI-Key": key, "X-RapidAPI-Host": JSEARCH_HOST, Accept: "application/json" },
    signal: AbortSignal.timeout(45_000),
  });
  if (r.status === 401 || r.status === 403)
    throw new JSearchError("RapidAPI refused the key. Use the X-RapidAPI-Key of an app that's subscribed to JSearch (its free Basic plan is enough).", "key");
  if (r.status === 429) {
    noteProviderCount(r.headers);
    throw new JSearchError("RapidAPI says the plan's requests are used up for now.", "limit");
  }
  if (!r.ok) throw new JSearchError(`JSearch answered ${r.status}.`, "other");
  noteRequest(r.headers);
  const body = (await r.json().catch(() => null)) as { status?: string; error?: { message?: string }; data?: JJob[] | { jobs?: JJob[] } } | null;
  if (!body || body.status === "ERROR") throw new JSearchError(`JSearch couldn't search (${plainText(String(body?.error?.message ?? "no answer"), 100)}).`, "other");
  const jobs = Array.isArray(body.data) ? body.data : (body.data?.jobs ?? []);
  return jobs.flatMap((j) => {
    const f = fromJSearchJob(j);
    return f ? [f] : [];
  });
}

/**
 * A read: this workspace's searches, one after the other. Stops at a refused key or a used-up
 * plan; what was found before that is kept. Notes when it ran and what went wrong, for Settings.
 */
export async function readJSearch(key = getSecret("jsearch_api_key")): Promise<Found[]> {
  if (!key) throw new JSearchError("This workspace has no JSearch key.", "key");
  const out: Found[] = [];
  let problem: JSearchError | null = null;
  const turn = Number(setting("jsearch_turn")) || 0;
  let done = 0;
  for (const params of jsearchQueries(turn)) {
    try {
      out.push(...(await jsearchSearch(key, params)));
      done++;
    } catch (e) {
      problem = e instanceof JSearchError ? e : new JSearchError("JSearch couldn't be reached just now.", "other");
      if (problem.kind !== "other") break;
    }
  }
  if (done) putWorkSetting("jsearch_turn", String((turn + done) % 27_720)); // divides by every number of turns up to 12
  putWorkSetting("jsearch_read_at", new Date().toISOString());
  putWorkSetting("jsearch_error", problem?.message ?? "");
  if (problem && !out.length) throw problem;
  const seen = new Set<string>();
  return out.filter((f) => !seen.has(f.externalId) && Boolean(seen.add(f.externalId)));
}
