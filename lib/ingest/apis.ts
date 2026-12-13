import { getJson } from "../http";
import { getProfile } from "../profile";
import type { RunLogger } from "../runner";
import { getSecret } from "../secrets";
import { decodeEntities, stripTags, truncate } from "../text";
import { INDIA, NOT_ROLE, ROLE } from "./ats";
import { classifyVisa, experienceAsk } from "./hn";
import { closeUnseen, upsertCompany, upsertJob } from "./store";

/**
 * Free job-search APIs that cover India and allow apps to show their results, each with
 * the user's own free key (Settings → More job sources). Results keep the API's own link
 * (their terms ask for that) and are closed when they stop appearing.
 * - Adzuna: GET /v1/api/jobs/in/search/{page}, app_id + app_key
 * - Jooble: POST /api/{key}
 */

const QUERIES_BASE = ["full stack developer", "react developer", "node.js developer", "next.js developer", "frontend developer", "backend developer", "software engineer", "ai engineer"];

function queries(): string[] {
  const roles = getProfile().preferences.roles.map((r) => r.trim().toLowerCase()).filter((r) => r.length > 3 && r.length < 40);
  return [...new Set([...QUERIES_BASE, ...roles.slice(0, 4).map((r) => (/developer|engineer/.test(r) ? r : `${r} developer`))])].slice(0, 10);
}

const keep = (title: string) => ROLE.test(title) && !NOT_ROLE.test(title);
const remoteOf = (text: string) => (/\bremote\b|work from home|\bwfh\b/i.test(text) ? (INDIA.test(text) ? "Remote (India/APAC)" : "Remote") : null);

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

export async function collectAdzuna(log: RunLogger, { maxAgeDays = 7 } = {}): Promise<{ jobs: number; calls: number }> {
  const id = getSecret("adzuna_app_id");
  const key = getSecret("adzuna_app_key");
  if (!id || !key) return { jobs: 0, calls: 0 };
  const started = new Date().toISOString();
  let jobs = 0;
  let calls = 0;
  for (const what of queries()) {
    for (let page = 1; page <= 2; page++) {
      const url = `https://api.adzuna.com/v1/api/jobs/in/search/${page}?app_id=${encodeURIComponent(id)}&app_key=${encodeURIComponent(key)}&results_per_page=50&what=${encodeURIComponent(what)}&max_days_old=${maxAgeDays}&sort_by=date&content-type=application/json`;
      calls++;
      const data = await getJson<{ results?: AdzunaJob[] }>(url).catch(() => null);
      const list = data?.results ?? [];
      for (const j of list) {
        const title = decodeEntities(j.title ?? "").replace(/<\/?strong>/g, "");
        if (!title || !keep(title)) continue;
        const text = stripTags(decodeEntities(j.description ?? ""));
        const company = decodeEntities(j.company?.display_name ?? "").trim();
        if (!company) continue;
        const companyId = upsertCompany({ name: truncate(company, 80) });
        const salary =
          j.salary_min && j.salary_max && String(j.salary_is_predicted) !== "1"
            ? `₹${Math.round(j.salary_min / 100000)}–${Math.round(j.salary_max / 100000)} LPA`
            : null;
        upsertJob({
          source: "adzuna",
          source_id: String(j.id),
          company_id: companyId,
          title: truncate(title, 200),
          location: truncate(j.location?.display_name ?? "India", 160),
          remote: remoteOf(`${title} ${text}`),
          visa: classifyVisa("", text),
          salary,
          experience: experienceAsk(text),
          url: j.redirect_url,
          apply_url: j.redirect_url,
          text: truncate(text, 3000),
          posted_at: j.created ? new Date(j.created).toISOString() : null,
          contact_emails: [],
          poster: null,
          board: "adzuna",
        });
        jobs++;
      }
      if (list.length < 50) break;
    }
  }
  closeUnseen({ source: "adzuna" }, started);
  log(`Adzuna: ${jobs} relevant roles from ${calls} searches`);
  return { jobs, calls };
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

export async function collectJooble(log: RunLogger): Promise<{ jobs: number; calls: number }> {
  const key = getSecret("jooble_api_key");
  if (!key) return { jobs: 0, calls: 0 };
  const started = new Date().toISOString();
  let jobs = 0;
  let calls = 0;
  for (const keywords of queries()) {
    calls++;
    let data: { jobs?: JoobleJob[] } | null = null;
    try {
      const res = await fetch(`https://jooble.org/api/${encodeURIComponent(key)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ keywords, location: "India", page: "1" }),
        signal: AbortSignal.timeout(30_000),
      });
      data = res.ok ? ((await res.json()) as { jobs?: JoobleJob[] }) : null;
    } catch {
      data = null;
    }
    for (const j of data?.jobs ?? []) {
      const title = stripTags(decodeEntities(j.title ?? "")).trim();
      if (!title || !keep(title)) continue;
      const company = stripTags(decodeEntities(j.company ?? "")).trim();
      if (!company) continue;
      const text = stripTags(decodeEntities(j.snippet ?? ""));
      const companyId = upsertCompany({ name: truncate(company, 80) });
      upsertJob({
        source: "jooble",
        source_id: String(j.id),
        company_id: companyId,
        title: truncate(title, 200),
        location: truncate(j.location || "India", 160),
        remote: remoteOf(`${title} ${j.location} ${text}`),
        visa: classifyVisa("", text),
        salary: j.salary ? truncate(j.salary, 60) : null,
        experience: experienceAsk(text),
        url: j.link,
        apply_url: j.link,
        text: truncate(text, 2000),
        posted_at: j.updated ? new Date(j.updated).toISOString() : null,
        contact_emails: [],
        poster: null,
        board: "jooble",
      });
      jobs++;
    }
  }
  closeUnseen({ source: "jooble" }, started);
  log(`Jooble: ${jobs} relevant roles from ${calls} searches`);
  return { jobs, calls };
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
