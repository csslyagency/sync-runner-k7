import { postedByThen } from "../bands";
import { get } from "../freelance/fetch";
import { getJson } from "../http";
import { countryName, type Country } from "../places";
import { asking, searchHomes, wantsPlace, wantsTitle, type Asking } from "../relevance/asking";
import type { RunLogger } from "../runner";
import { getSecret } from "../secrets";
import { decodeEntities, stripTags, truncate } from "../text";
import { now } from "../db";
import { closeGone, keepRole, lookAt, pause, type Look, type SourceOutcome } from "./found";
import { BOARDS, BOARD_IDS, type BoardId } from "./names";
import { lastChecked, markChecked } from "./store";

/**
 * Free job-search APIs, each with the user's own free key (Settings → More job sources), searched for
 * the titles people look for in their own countries, every few hours to stay inside a free key's allowance. Results keep the API's own
 * link (their terms ask for that) and are closed when they stop appearing.
 * - Adzuna: GET /v1/api/jobs/{country}/search/{page}, app_id + app_key
 * - Jooble: POST /api/{key}
 * - Google for Jobs (JSearch on RapidAPI, lib/freelance/jsearch.ts): two searches twice a day
 */

/** What to search for: the job titles people are after, a dozen at most (a title, nothing about them). */
export const apiQueries = (a: Asking = asking()): string[] => a.roles.slice(0, 12);

const remoteOf = (title: string, location: string, text: string) => (/\bremote\b|work from home|\bwfh\b/i.test(`${title} ${location} ${text}`) ? wantsPlace({ title, text, location, remoteFlag: true }).remote : null);

/** The countries Adzuna has a list for (its documentation, 24 Dec 2026). */
const ADZUNA_COUNTRIES = ["GB", "US", "AT", "AU", "BE", "BR", "CA", "CH", "DE", "ES", "FR", "IN", "IT", "MX", "NL", "NZ", "PL", "SG", "ZA"];
/** Where these two are searched: people's own countries, two at most; India when nobody has said, as before anybody was asked. */
const apiCountries = (able?: string[]): Country[] => {
  const homes = searchHomes(20).filter((c) => !able || able.includes(c)).slice(0, 2);
  return homes.length ? homes : asking().homes.length ? [] : ["IN"];
};
const isoOf = (v: string | undefined): string | null => {
  const t = Date.parse(v ?? "");
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

interface AdzunaJob {
  id: string;
  title: string;
  description: string;
  created: string;
  redirect_url: string;
  company?: { display_name?: string };
  location?: { display_name?: string };
  salary_min?: number;
  salary_max?: number;
  salary_is_predicted?: string | number;
}

const ADZUNA_CALLS = 20; // a read; four reads a day
const ADZUNA_MONEY: Record<string, string> = { GB: "GBP", US: "USD", AT: "EUR", AU: "AUD", BE: "EUR", BR: "BRL", CA: "CAD", CH: "CHF", DE: "EUR", ES: "EUR", FR: "EUR", IT: "EUR", MX: "MXN", NL: "EUR", NZ: "NZD", PL: "PLN", SG: "SGD", ZA: "ZAR" };

async function adzuna(look: Look, words: string[]): Promise<void> {
  const id = getSecret("adzuna_app_id")!;
  const key = getSecret("adzuna_app_key")!;
  let calls = 0;
  let more = words.flatMap((what) => apiCountries(ADZUNA_COUNTRIES).map((country) => ({ what, country })));
  if (!more.length) return; // it has no list for where people here are
  let reached = 0; // how far back every search got
  // everyone's first page before anyone's second
  for (let page = 1; page <= 2 && more.length; page++) {
    const full: typeof more = [];
    for (const ask of more) {
      if (calls++ >= ADZUNA_CALLS) break;
      const { what, country } = ask;
      const url = `https://api.adzuna.com/v1/api/jobs/${country.toLowerCase()}/search/${page}?app_id=${encodeURIComponent(id)}&app_key=${encodeURIComponent(key)}&results_per_page=50&what=${encodeURIComponent(what)}&max_days_old=${look.maxAgeDays}&sort_by=date&content-type=application/json`;
      const list = ((await get(url, "json")) as { results?: AdzunaJob[] }).results ?? [];
      await pause(2500);
      for (const j of list) {
        const title = decodeEntities(j.title ?? "").replace(/<\/?strong>/g, "");
        const company = decodeEntities(j.company?.display_name ?? "").trim();
        if (!title || !wantsTitle(title) || !company) continue;
        const text = stripTags(decodeEntities(j.description ?? ""));
        const location = truncate(j.location?.display_name || countryName(country), 160);
        look.add({
          source: "adzuna",
          sourceId: String(j.id),
          company,
          title,
          url: j.redirect_url,
          postedAt: isoOf(j.created),
          remote: remoteOf(title, location, text),
          location: /[a-z]/i.test(location) && !location.includes(countryName(country)) ? `${location}, ${countryName(country)}` : location,
          salary: j.salary_min && j.salary_max && String(j.salary_is_predicted) !== "1" ? (country === "IN" ? `₹${Math.round(j.salary_min / 100000)}–${Math.round(j.salary_max / 100000)} LPA` : `${ADZUNA_MONEY[country] ?? ""} ${Math.round(j.salary_min).toLocaleString("en")}–${Math.round(j.salary_max).toLocaleString("en")} a year`.trim()) : null,
          text,
          website: null,
        });
      }
      if (list.length < 50) continue; // that was all of it
      full.push(ask);
      if (page === 2 || calls >= ADZUNA_CALLS) reached = Math.max(reached, Date.parse(list.at(-1)!.created) || 0);
    }
    more = full;
  }
  look.covers(reached);
}

interface JoobleJob {
  id: string | number;
  title: string;
  location: string;
  snippet: string;
  salary: string;
  source: string;
  link: string;
  company: string;
  updated: string;
}

async function jooble(look: Look, words: string[]): Promise<void> {
  const key = getSecret("jooble_api_key")!;
  for (const { keywords, country } of words.flatMap((keywords) => apiCountries().map((country) => ({ keywords, country }))).slice(0, 12)) {
    const data = (await get(`https://jooble.org/api/${encodeURIComponent(key)}`, "json", { body: { keywords, location: countryName(country), page: "1" } })) as { jobs?: JoobleJob[] };
    await pause(500);
    for (const j of data.jobs ?? []) {
      const title = stripTags(decodeEntities(j.title ?? "")).trim();
      const company = stripTags(decodeEntities(j.company ?? "")).trim();
      if (!title || !wantsTitle(title) || !company) continue;
      const text = stripTags(decodeEntities(j.snippet ?? ""));
      const location = truncate(j.location || countryName(country), 160);
      look.add({
        source: "jooble",
        sourceId: String(j.id),
        company,
        title,
        url: j.link,
        postedAt: postedByThen(j.updated), // Jooble only says when it last changed
        remote: remoteOf(title, location, text),
        location,
        salary: j.salary ? truncate(j.salary, 60) : null,
        text,
        website: null,
      });
    }
  }
}

/** Two searches a read and no more: 124 a month of a free key's 200. What follows is asked for in later reads. */
const GOOGLE_SEARCHES = 2;
const GOOGLE_EVERY_MS = 11 * 3_600_000;

async function google(look: Look, words: string[]): Promise<void> {
  const { JSEARCH_COUNTRIES, jsearchAsk } = await import("../freelance/jsearch");
  const last = lastChecked("jsearch", "jobs");
  if (last && Date.now() - Date.parse(last.checked_at) < GOOGLE_EVERY_MS) return; // however often somebody presses "update"
  const countries = apiCountries(JSEARCH_COUNTRIES.map(([c]) => c.toUpperCase()));
  // a role near home, then the same one from anywhere
  const asks: Record<string, string>[] = words.flatMap((query) => countries.flatMap((c): Record<string, string>[] => [{ query, country: c.toLowerCase() }, { query, country: c.toLowerCase(), work_from_home: "true" }]));
  if (!asks.length) return;
  const turn = Number(last?.note) || 0;
  let done = 0;
  try {
    for (; done < Math.min(GOOGLE_SEARCHES, asks.length); done++) {
      for (const f of await jsearchAsk(getSecret("jsearch_api_key")!, { ...asks[(turn + done) % asks.length], date_posted: "3days", employment_types: "FULLTIME", num_pages: "1" })) {
        if (!f.client || !wantsTitle(f.title)) continue;
        look.add({
          source: "jsearch",
          sourceId: f.externalId,
          company: f.client,
          title: f.title,
          url: f.url,
          applyUrl: f.applyUrl,
          postedAt: f.postedAt,
          remote: remoteOf(f.title, f.location, f.text),
          location: f.location,
          salary: null, // it names no currency
          text: f.text,
          website: null,
        });
      }
    }
  } finally {
    markChecked("jsearch", "jobs", done > 0, String((turn + done) % 27_720));
  }
}

/** Reads the job APIs that are due and have a key. `read`: how many answered; 0 of 0 when no key is set. */
export async function collectApis(
  log: RunLogger,
  { maxAgeDays = 14, only = BOARD_IDS, onRead }: { maxAgeDays?: number; only?: BoardId[]; onRead?: (r: SourceOutcome) => void } = {},
): Promise<{ jobs: number; read: number; keys: number }> {
  const started = now();
  const readers: Partial<Record<BoardId, (look: Look, words: string[]) => Promise<void>>> = {
    ...(getSecret("adzuna_app_id") && getSecret("adzuna_app_key") && { adzuna }),
    ...(getSecret("jooble_api_key") && { jooble }),
    ...(getSecret("jsearch_api_key") && { jsearch: google }),
  };
  const ids = only.filter((id) => readers[id]);
  if (!ids.length) return { jobs: 0, read: 0, keys: 0 };
  const words = apiQueries();
  const seen = await Promise.all(ids.map((id) => lookAt(id, { maxAgeDays, since: null }, (look) => readers[id]!(look, words))));
  for (const s of seen) {
    for (const c of s.found) if (wantsPlace({ title: c.title, text: c.text, location: c.location, remoteFlag: Boolean(c.remote) }).keep) keepRole(c, 3000);
    const gone = closeGone(s, started);
    log(s.outcome.count === null ? `${BOARDS[s.id].name}: failed (${s.outcome.error})` : `${BOARDS[s.id].name}: ${s.found.length} relevant roles${gone ? `, ${gone} closed` : ""}`);
  }
  for (const s of seen) onRead?.(s.outcome);
  return { jobs: seen.reduce((n, s) => n + s.found.length, 0), read: seen.filter((s) => s.outcome.count !== null).length, keys: ids.length };
}

/** Checks keys when you save them in Settings (one small request each). */
export async function testAdzuna(id: string, key: string): Promise<boolean> {
  const r = await getJson<{ results?: unknown[] }>(
    `https://api.adzuna.com/v1/api/jobs/in/search/1?app_id=${encodeURIComponent(id)}&app_key=${encodeURIComponent(key)}&results_per_page=1&what=developer&content-type=application/json`,
  ).catch(() => null);
  return Array.isArray(r?.results);
}

export async function testJooble(key: string): Promise<boolean> {
  try {
    const res = await fetch(`https://jooble.org/api/${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ keywords: "developer", location: "India", page: "1" }),
      signal: AbortSignal.timeout(20_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** One search, which also counts as one of the month's. What's wrong with the key, or null. */
export async function testGoogle(key: string): Promise<string | null> {
  const { jsearchAsk, JSearchError } = await import("../freelance/jsearch");
  return jsearchAsk(key, { query: "developer", country: "in", num_pages: "1" }).then(
    () => null,
    (e: unknown) => (e instanceof JSearchError ? e.message : "RapidAPI couldn't be reached just now. Try again in a minute."),
  );
}
