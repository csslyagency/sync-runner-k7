import { postedByThen } from "../bands";
import { get, offTheHour } from "../freelance/fetch";
import type { RunLogger } from "../runner";
import { decodeEntities, stripTags, truncate } from "../text";
import { now } from "../db";
import { closeGone, json, keepRole, lookAt, nextPage, pause, type Candidate, type Look, type SourceOutcome } from "./found";
import { BOARDS, BOARD_IDS, type BoardId } from "./names";

/**
 * Remote job boards that publish a feed for this kind of use, each read no more often than it asks
 * (names.ts; what each allows, and where it says so: docs/sources.md). Every job links back to the
 * board's own page, as their terms ask.
 *   Himalayas       himalayas.app/jobs/api/search   (worldwide or India-open remote jobs)
 *   Remote OK       remoteok.com/api                (latest ~100 jobs)
 *   WWR             weworkremotely.com/categories/<category>.rss
 *   Jobicy          jobicy.com/api/v2/remote-jobs
 *   Working Nomads  workingnomads.com/api/exposed_jobs
 *   Workable        jobs.workable.com/api/v1/jobs   (public job search, India + remote; robots allows /api)
 *   Arbeitnow       arbeitnow.com/api/job-board-api (EU-leaning; remote roles only)
 *   4 Day Week      4dayweek.io/api/v2/jobs
 * These name the company, rarely the founder. When we learn the company's website
 * (WWR prints it), the email search runs on that site like any other startup.
 *
 * Remotive isn't read any more: its rules don't allow showing its jobs to people who have to sign in.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ROLE = /\b(engineer|developer|programmer|swe|sde|full[\s-]?stack|front[\s-]?end|back[\s-]?end|web dev)/i;
const NOT_ROLE = /\b(sales|account executive|recruiter|marketing|designer|support|customer success|writer|teacher|tutor|assistant|bookkeeper|accountant|virtual assistant)\b/i;

/** Board dates come in several formats; never let one bad date abort a run. */
function safeIso(s: string | null | undefined): string {
  if (!s) return new Date(0).toISOString();
  for (const v of [s, s.replace(" ", "T"), `${s.replace(" ", "T")}Z`]) {
    const t = Date.parse(v);
    if (Number.isFinite(t)) return new Date(t).toISOString();
  }
  return new Date(0).toISOString(); // unknown date: treated as old and filtered out
}

/** Developer roles that aren't too old: what this list is for. */
function wanted(c: Candidate, maxAgeDays: number): boolean {
  if (!c.company || !c.title) return false;
  if (!ROLE.test(c.title) || NOT_ROLE.test(c.title)) return false;
  const age = (Date.now() - Date.parse(c.postedAt ?? "")) / DAY;
  return Number.isFinite(age) && age <= maxAgeDays;
}

/** A list with the newest first was read down to this job: anything newer that isn't on it is gone. */
function coversDownTo(look: Look, last: string | number | null | undefined): void {
  const t = typeof last === "number" ? last : Date.parse(last ?? "");
  if (Number.isFinite(t) && t > 0) look.covers(t);
}

// ---------------------------------------------------------------- Himalayas

interface HimalayasJob {
  title: string;
  companyName: string;
  guid: string;
  applicationLink?: string;
  locationRestrictions?: string[];
  pubDate: number;
  description?: string;
  minSalary?: number | null;
  maxSalary?: number | null;
  currency?: string;
  seniority?: string[];
}

const HIMALAYAS_QUERIES = ["full stack", "frontend", "backend", "software engineer", "react", "node", "typescript", "ai engineer"];

async function himalayas(look: Look): Promise<void> {
  const seen = new Set<string>();
  const oldest = Date.now() - look.maxAgeDays * DAY;
  // a short look needs no page beyond the last one, and a little further. But all of a page it read is
  // kept: a role can turn up in their search hours after the date it carries
  const stop = look.since === null ? oldest : Math.max(oldest, look.since - 3 * HOUR);
  let reached = 0; // how far back every search got
  for (const mode of ["worldwide", "india"] as const) {
    for (const q of HIMALAYAS_QUERIES) {
      // India has far more matches than the worldwide feed (1,300+ software roles), so read deeper there.
      const pages = look.since !== null ? 3 : mode === "india" ? 25 : 8;
      let last = Infinity;
      let done = false;
      for (let page = 1; page <= pages && !done; page++) {
        const params = new URLSearchParams({ q, sort: "recent", page: String(page), ...(mode === "india" ? { country: "IN" } : { worldwide: "true" }) });
        const url = `https://himalayas.app/jobs/api/search?${params}`;
        const jobs = (await (page === 1 ? json<{ jobs?: HimalayasJob[] }>(url) : nextPage<{ jobs?: HimalayasJob[] }>(url)))?.jobs ?? [];
        await pause(1050); // 60 requests a minute at most
        if (!jobs.length) done = true;
        for (const j of jobs) {
          const posted = j.pubDate * 1000;
          last = Math.min(last, posted);
          if (posted < stop) done = true;
          if (posted < oldest || seen.has(j.guid)) continue;
          seen.add(j.guid);
          const restr = j.locationRestrictions ?? [];
          if (restr.length && !restr.some((r) => /india/i.test(r))) continue;
          look.add({
            source: "himalayas",
            sourceId: j.guid,
            company: j.companyName,
            title: j.title,
            url: j.guid,
            applyUrl: j.applicationLink ?? null, // Himalayas' terms: Apply buttons use applicationLink
            postedAt: new Date(posted).toISOString(),
            remote: restr.length ? (restr.length === 1 ? "Remote (India/APAC)" : `Remote (${restr.length} countries incl. India)`) : "Remote (worldwide)",
            location: restr.length ? truncate(restr.join(", "), 120) : "Anywhere",
            salary: j.minSalary || j.maxSalary ? `${j.currency ?? ""} ${j.minSalary ?? ""}–${j.maxSalary ?? ""}`.trim() : null,
            text: `${(j.seniority ?? []).length ? `Seniority: ${(j.seniority ?? []).join(", ")}\n\n` : ""}${stripTags(j.description ?? "")}`,
            website: null,
          });
        }
      }
      if (!done) reached = Math.max(reached, last);
    }
  }
  if (look.since === null) look.covers(reached);
}

// ---------------------------------------------------------------- RemoteOK

interface RemoteOkJob {
  id: string;
  date: string;
  company: string;
  position: string;
  tags?: string[];
  description?: string;
  location?: string;
  url: string;
  salary_min?: number;
  salary_max?: number;
}

async function remoteok(look: Look): Promise<void> {
  const jobs = (await json<RemoteOkJob[]>("https://remoteok.com/api")).slice(1); // first element is the API's legal notice
  coversDownTo(look, jobs.at(-1)?.date);
  jobs
    .filter((j) => {
      const loc = (j.location ?? "").trim();
      return !loc || /worldwide|anywhere|global|^remote$|india|asia|apac/i.test(loc);
    })
    .forEach((j) => {
      const loc = (j.location ?? "").trim();
      look.add({
        source: "remoteok",
        sourceId: String(j.id),
        company: j.company,
        title: j.position,
        url: j.url,
        postedAt: safeIso(j.date),
        remote: /india|asia|apac/i.test(loc) ? "Remote (India/APAC)" : !loc || /worldwide|anywhere|global/i.test(loc) ? "Remote (worldwide)" : `Remote (${truncate(loc, 40)})`,
        location: loc || "Anywhere",
        salary: j.salary_min || j.salary_max ? `USD ${j.salary_min || ""}–${j.salary_max || ""}` : null,
        text: `${stripTags(decodeEntities(j.description ?? ""))}${j.tags?.length ? `\n\nTags: ${j.tags.join(", ")}` : ""}`,
        website: null,
      });
    });
}

// ---------------------------------------------------------------- We Work Remotely

const WWR_CATEGORIES = ["remote-full-stack-programming-jobs", "remote-front-end-programming-jobs", "remote-back-end-programming-jobs"];

function rssTag(item: string, name: string): string {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(item);
  return m ? decodeEntities(m[1].replace(/<!\[CDATA\[|\]\]>/g, "")).trim() : "";
}

async function wwr(look: Look): Promise<void> {
  let reached = 0;
  for (const cat of WWR_CATEGORIES) {
    const rss = String(await get(`https://weworkremotely.com/categories/${cat}.rss`, "text"));
    await pause(500);
    const items = rss.match(/<item>[\s\S]*?<\/item>/g) ?? [];
    reached = Math.max(reached, Date.parse(rssTag(items.at(-1) ?? "", "pubDate")) || 0);
    for (const item of items) {
      const region = rssTag(item, "region");
      if (region && !/anywhere|asia|india|apac/i.test(region)) continue; // "USA Only", "Europe Only" …
      const title = rssTag(item, "title");
      const [company, ...rest] = title.split(": ");
      const descHtml = rssTag(item, "description");
      const website = /<strong>URL:<\/strong>\s*<a href="([^"]+)"/.exec(descHtml)?.[1] ?? null;
      const link = rssTag(item, "link") || rssTag(item, "guid");
      look.add({
        source: "wwr",
        sourceId: link,
        company: company.trim(),
        title: rest.join(": ").trim() || title,
        url: link,
        postedAt: safeIso(rssTag(item, "pubDate")),
        remote: /asia|india|apac/i.test(region) ? "Remote (India/APAC)" : "Remote (worldwide)",
        location: region || "Anywhere",
        salary: null,
        text: stripTags(descHtml),
        website,
      });
    }
  }
  coversDownTo(look, reached);
}

// ---------------------------------------------------------------- Jobicy

interface JobicyJob {
  id: number;
  url: string;
  jobTitle: string;
  companyName: string;
  jobGeo?: string;
  jobLevel?: string;
  jobDescription?: string;
  jobExcerpt?: string;
  pubDate: string;
  annualSalaryMin?: number;
  annualSalaryMax?: number;
  salaryCurrency?: string;
}

async function jobicy(look: Look): Promise<void> {
  await offTheHour();
  const jobs = (await json<{ jobs?: JobicyJob[] }>("https://jobicy.com/api/v2/remote-jobs?count=50&industry=dev")).jobs ?? [];
  coversDownTo(look, jobs.length ? safeIso(jobs.at(-1)!.pubDate) : null);
  for (const j of jobs.filter((x) => /anywhere|worldwide|apac|asia|india/i.test(x.jobGeo ?? "anywhere")))
    look.add({
      source: "jobicy",
      sourceId: String(j.id),
      company: decodeEntities(j.companyName ?? ""),
      title: decodeEntities(j.jobTitle ?? ""),
      url: j.url,
      postedAt: safeIso(j.pubDate),
      remote: /apac|asia|india/i.test(j.jobGeo ?? "") ? "Remote (India/APAC)" : "Remote (worldwide)",
      location: j.jobGeo || "Anywhere",
      salary: j.annualSalaryMin || j.annualSalaryMax ? `${j.salaryCurrency ?? "USD"} ${j.annualSalaryMin ?? ""}–${j.annualSalaryMax ?? ""}` : null,
      text: `${j.jobLevel ? `Level: ${j.jobLevel}\n\n` : ""}${stripTags(j.jobDescription ?? j.jobExcerpt ?? "")}`,
      website: null,
    });
}

// ---------------------------------------------------------------- Working Nomads

interface WorkingNomadsJob {
  url: string;
  title: string;
  description?: string;
  company_name: string;
  category_name?: string;
  tags?: string;
  location?: string;
  pub_date: string;
}

async function workingNomads(look: Look): Promise<void> {
  const jobs = await json<WorkingNomadsJob[]>("https://www.workingnomads.com/api/exposed_jobs/");
  coversDownTo(look, jobs.at(-1)?.pub_date);
  for (const j of jobs.filter((x) => /development|engineering|software/i.test(x.category_name ?? "") && (!x.location || /anywhere|worldwide|global|asia|apac|india/i.test(x.location))))
    look.add({
      source: "workingnomads",
      sourceId: j.url,
      company: j.company_name,
      title: j.title,
      url: j.url,
      postedAt: safeIso(j.pub_date),
      remote: /asia|apac|india/i.test(j.location ?? "") ? "Remote (India/APAC)" : "Remote (worldwide)",
      location: j.location || "Anywhere",
      salary: null,
      text: `${stripTags(j.description ?? "")}${j.tags ? `\n\nTags: ${j.tags}` : ""}`,
      website: null,
    });
}

// ---------------------------------------------------------------- all boards

/**
 * Half of Workable's searches, in turn. It answers GitHub's machines about ten times and refuses the
 * rest, however slowly they ask (four runs on 23 Dec 2026), so a look asks nine times at most.
 */
const WORKABLE = ["software engineer", "full stack developer", "frontend developer", "backend developer", "react developer", "node.js developer"];
export const workableTurn = (at = Date.now()): string[] => WORKABLE.filter((_, i) => i % 2 === Math.floor(at / (BOARDS.workablejobs.everyMinutes * 60_000)) % 2);

/** Workable's public job search: software roles in India (two pages a query, in no date order) and remote (a handful). */
async function workableJobs(look: Look): Promise<void> {
  type W = {
    nextPageToken?: string;
    jobs?: {
      id: string;
      title: string;
      url: string;
      created?: string;
      updated?: string;
      workplace?: string;
      location?: { city?: string; countryName?: string };
      company?: { title?: string; website?: string; url?: string };
      description?: string;
      requirementsSection?: string;
    }[];
  };
  const seen = new Set<string>();
  for (const query of workableTurn()) {
    for (const [location, pages] of [["India", 2], ["Remote", 1]] as const) {
      let token: string | undefined;
      for (let page = 0; page < pages; page++) {
        const url = `https://jobs.workable.com/api/v1/jobs?query=${encodeURIComponent(query)}&location=${encodeURIComponent(location)}${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`;
        const d = await json<W>(url);
        for (const j of d.jobs ?? []) {
          if (seen.has(j.id)) continue;
          seen.add(j.id);
          const where = [j.location?.city, j.location?.countryName].filter(Boolean).join(", ");
          look.add({
            source: "workablejobs",
            sourceId: j.id,
            company: j.company?.title ?? "",
            title: j.title,
            url: j.url,
            postedAt: j.created ? safeIso(j.created) : postedByThen(j.updated),
            remote: j.workplace === "remote" ? `Remote${j.location?.countryName ? ` (${j.location.countryName})` : ""}` : "",
            location: where,
            salary: null,
            text: stripTags(decodeEntities(`${j.description ?? ""}\n${j.requirementsSection ?? ""}`)),
            website: j.company?.website ?? null,
          });
        }
        await pause(1100);
        token = d.nextPageToken;
        if (!token) break;
      }
    }
  }
}

/** Arbeitnow: mostly European roles in German; only the remote ones are useful here. A page holds about a day. */
async function arbeitnow(look: Look): Promise<void> {
  type A = { data?: { slug: string; company_name: string; title: string; description?: string; remote?: boolean; url: string; location?: string; created_at?: number }[] };
  let last = 0;
  for (let page = 1; page <= 3; page++) {
    const url = `https://www.arbeitnow.com/api/job-board-api?page=${page}`;
    const jobs = (await (page === 1 ? json<A>(url) : nextPage<A>(url)))?.data ?? [];
    for (const j of jobs) {
      if (!j.remote) continue;
      look.add({
        source: "arbeitnow",
        sourceId: j.slug,
        company: j.company_name,
        title: j.title,
        url: j.url,
        postedAt: j.created_at ? new Date(j.created_at * 1000).toISOString() : safeIso(null),
        remote: "Remote",
        location: j.location ?? "",
        salary: null,
        text: stripTags(decodeEntities(j.description ?? "")),
        website: null,
      });
    }
    if (!jobs.length) break;
    last = (jobs.at(-1)!.created_at ?? 0) * 1000;
    if (look.since !== null && last && last < look.since - 3 * HOUR) break;
    await pause(500);
  }
  coversDownTo(look, last);
}

/** 4 Day Week: companies with shorter weeks; salary and work arrangement are given. */
async function fourDayWeek(look: Look): Promise<void> {
  type F = {
    data?: {
      id: number | string;
      title: string;
      url: string;
      posted_at?: string;
      work_arrangement?: string;
      locations?: unknown;
      company?: string | { name?: string; website?: string; url?: string };
      description?: string;
      salary_min?: number;
      salary_max?: number;
      salary_currency?: string;
      salary_period?: string;
    }[];
    has_more?: boolean;
  };
  for (let page = 1; page <= 4; page++) {
    const url = `https://4dayweek.io/api/v2/jobs?page=${page}`;
    const d = await (page === 1 ? json<F>(url) : nextPage<F>(url));
    for (const j of d?.data ?? []) {
      const company = typeof j.company === "string" ? j.company : (j.company?.name ?? "");
      const site = typeof j.company === "object" ? (j.company?.website ?? null) : null;
      const where = Array.isArray(j.locations) ? j.locations.map((l) => (typeof l === "string" ? l : ((l as { name?: string })?.name ?? ""))).filter(Boolean).join(", ") : "";
      look.add({
        source: "fourdayweek",
        sourceId: String(j.id),
        company,
        title: j.title,
        url: j.url,
        postedAt: safeIso(j.posted_at),
        remote: /remote/i.test(j.work_arrangement ?? "") ? "Remote" : "",
        location: where,
        salary: j.salary_min ? `${j.salary_currency ?? ""} ${j.salary_min}${j.salary_max ? `–${j.salary_max}` : ""}${j.salary_period ? ` per ${j.salary_period}` : ""}`.trim() : null,
        text: stripTags(decodeEntities(j.description ?? "")),
        website: site,
      });
    }
    if (!d?.has_more) return look.covers(0); // that was all of it
    await pause(500);
  }
}

const READERS: Partial<Record<BoardId, (look: Look) => Promise<void>>> = {
  himalayas,
  remoteok,
  wwr,
  jobicy,
  workingnomads: workingNomads,
  workablejobs: workableJobs,
  arbeitnow,
  fourdayweek: fourDayWeek,
};

export interface BoardRound {
  maxAgeDays?: number;
  /** the boards due now (all of them unless told) */
  only?: BoardId[];
  /** read each list all the way down (once a day), not just what's new since last time */
  deep?: boolean;
  lastRead?: (id: BoardId) => number | null;
  onRead?: (r: SourceOutcome) => void;
}

/** Reads these boards side by side (they're different sites) and keeps the developer roles. `read`: how many answered. */
export async function collectBoards(log: RunLogger, { maxAgeDays = 30, only = BOARD_IDS, deep = true, lastRead = () => null, onRead }: BoardRound = {}): Promise<{ jobs: number; companies: number; withSite: number; read: number }> {
  const started = now();
  const ids = only.filter((id) => READERS[id]);
  const seen = await Promise.all(ids.map((id) => lookAt(id, { maxAgeDays, since: deep ? null : (lastRead(id) ?? Date.now() - 7 * DAY) }, READERS[id]!)));
  const companies = new Set<string>();
  let jobs = 0;
  let withSite = 0;
  for (const s of seen) {
    const kept = s.found.filter((c) => wanted(c, maxAgeDays));
    for (const c of kept) {
      keepRole(c);
      companies.add(c.company.toLowerCase());
      if (c.website) withSite++;
    }
    jobs += kept.length;
    const gone = closeGone(s, started);
    log(s.outcome.count === null ? `${BOARDS[s.id].name}: failed (${s.outcome.error})${s.found.length ? ` after ${s.found.length} roles, ${kept.length} for developers` : ""}` : `${BOARDS[s.id].name}: ${s.found.length} remote roles read, ${kept.length} for developers${gone ? `, ${gone} closed` : ""}`);
  }
  for (const s of seen) onRead?.(s.outcome); // now that they're kept
  return { jobs, companies: companies.size, withSite, read: seen.filter((s) => s.outcome.count !== null).length };
}
