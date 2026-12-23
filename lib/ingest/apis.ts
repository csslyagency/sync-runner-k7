import { postedByThen } from "../bands";
import { get } from "../freelance/fetch";
import { getJson } from "../http";
import { getProfile } from "../profile";
import type { RunLogger } from "../runner";
import { getSecret } from "../secrets";
import { decodeEntities, stripTags, truncate } from "../text";
import { now } from "../db";
import { INDIA, NOT_ROLE, ROLE } from "./ats";
import { closeGone, keepRole, lookAt, pause, type Look, type SourceOutcome } from "./found";
import type { Preferences } from "../types";
import { wishesOf, wishRoles } from "../wishes";
import { BOARDS, BOARD_IDS, type BoardId } from "./names";

/**
 * Free job-search APIs that cover India, each with the user's own free key (Settings → More job
 * sources), read every few hours to stay inside a free key's allowance. Results keep the API's own
 * link (their terms ask for that) and are closed when they stop appearing.
 * - Adzuna: GET /v1/api/jobs/in/search/{page}, app_id + app_key
 * - Jooble: POST /api/{key}
 */

const QUERIES_BASE = ["full stack developer", "react developer", "node.js developer", "next.js developer", "frontend developer", "backend developer", "software engineer", "ai engineer"];

/** The job titles someone is after: what they say they look for, else their profile's role words. */
export function searchTitles(p: Partial<Preferences>): string[] {
  const named = p.wishes ? wishRoles(wishesOf(p.wishes)) : [];
  return (named.length ? named : Array.isArray(p.roles) ? p.roles : []).filter((r): r is string => typeof r === "string");
}

/** What to search for: the usual developer roles, and the ones people are after (a job title, nothing about them). */
export function apiQueries(roles: string[] = searchTitles(getProfile().preferences)): string[] {
  const more = roles.filter((r) => !/@|:\/\/|\d{5}/.test(r)).map((r) => r.replace(/[^\p{L}\p{N}+#./ -]/gu, " ").replace(/\s+/g, " ").trim().toLowerCase()).filter((r) => r.length > 1 && r.length < 40);
  const asked = more.map((r) => (/\b(?:developer|engineer|programmer|architect|lead|sde|swe)\b/.test(r) ? r : `${r} developer`));
  return [...new Set([...QUERIES_BASE, ...asked])].slice(0, 12);
}

const keep = (title: string) => ROLE.test(title) && !NOT_ROLE.test(title);
const remoteOf = (text: string) => (/\bremote\b|work from home|\bwfh\b/i.test(text) ? (INDIA.test(text) ? "Remote (India/APAC)" : "Remote") : null);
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

async function adzuna(look: Look, words: string[]): Promise<void> {
  const id = getSecret("adzuna_app_id")!;
  const key = getSecret("adzuna_app_key")!;
  let calls = 0;
  let more = words;
  let reached = 0; // how far back every search got
  // everyone's first page before anyone's second
  for (let page = 1; page <= 2 && more.length; page++) {
    const full: string[] = [];
    for (const what of more) {
      if (calls++ >= ADZUNA_CALLS) break;
      const url = `https://api.adzuna.com/v1/api/jobs/in/search/${page}?app_id=${encodeURIComponent(id)}&app_key=${encodeURIComponent(key)}&results_per_page=50&what=${encodeURIComponent(what)}&max_days_old=${look.maxAgeDays}&sort_by=date&content-type=application/json`;
      const list = ((await get(url, "json")) as { results?: AdzunaJob[] }).results ?? [];
      await pause(2500);
      for (const j of list) {
        const title = decodeEntities(j.title ?? "").replace(/<\/?strong>/g, "");
        const company = decodeEntities(j.company?.display_name ?? "").trim();
        if (!title || !keep(title) || !company) continue;
        const text = stripTags(decodeEntities(j.description ?? ""));
        look.add({
          source: "adzuna",
          sourceId: String(j.id),
          company,
          title,
          url: j.redirect_url,
          postedAt: isoOf(j.created),
          remote: remoteOf(`${title} ${text}`),
          location: truncate(j.location?.display_name ?? "India", 160),
          salary: j.salary_min && j.salary_max && String(j.salary_is_predicted) !== "1" ? `₹${Math.round(j.salary_min / 100000)}–${Math.round(j.salary_max / 100000)} LPA` : null,
          text,
          website: null,
        });
      }
      if (list.length < 50) continue; // that was all of it
      full.push(what);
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
  for (const keywords of words) {
    const data = (await get(`https://jooble.org/api/${encodeURIComponent(key)}`, "json", { body: { keywords, location: "India", page: "1" } })) as { jobs?: JoobleJob[] };
    await pause(500);
    for (const j of data.jobs ?? []) {
      const title = stripTags(decodeEntities(j.title ?? "")).trim();
      const company = stripTags(decodeEntities(j.company ?? "")).trim();
      if (!title || !keep(title) || !company) continue;
      const text = stripTags(decodeEntities(j.snippet ?? ""));
      look.add({
        source: "jooble",
        sourceId: String(j.id),
        company,
        title,
        url: j.link,
        postedAt: postedByThen(j.updated), // Jooble only says when it last changed
        remote: remoteOf(`${title} ${j.location} ${text}`),
        location: truncate(j.location || "India", 160),
        salary: j.salary ? truncate(j.salary, 60) : null,
        text,
        website: null,
      });
    }
  }
}

/** Reads the job APIs that are due and have a key. `read`: how many answered; 0 of 0 when no key is set. */
export async function collectApis(
  log: RunLogger,
  { maxAgeDays = 14, only = BOARD_IDS, roles, onRead }: { maxAgeDays?: number; only?: BoardId[]; roles?: string[]; onRead?: (r: SourceOutcome) => void } = {},
): Promise<{ jobs: number; read: number; keys: number }> {
  const started = now();
  const readers: Partial<Record<BoardId, (look: Look, words: string[]) => Promise<void>>> = {
    ...(getSecret("adzuna_app_id") && getSecret("adzuna_app_key") && { adzuna }),
    ...(getSecret("jooble_api_key") && { jooble }),
  };
  const ids = only.filter((id) => readers[id]);
  if (!ids.length) return { jobs: 0, read: 0, keys: 0 };
  const words = apiQueries(roles);
  const seen = await Promise.all(ids.map((id) => lookAt(id, { maxAgeDays, since: null }, (look) => readers[id]!(look, words))));
  for (const s of seen) {
    for (const c of s.found) keepRole(c, 3000);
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
