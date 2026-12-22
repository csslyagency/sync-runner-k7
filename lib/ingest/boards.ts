import { sourceCode } from "../freelance/fetch";
import { getJson, getText } from "../http";
import { sleep, type RunLogger } from "../runner";
import { decodeEntities, domainOf, extractEmails, isCompanyHost, isPersonalDomain, stripTags, truncate } from "../text";
import type { JobSource } from "../types";
import { classifyVisa, experienceAsk } from "./hn";
import { db, now } from "../db";
import { closeUnseen, upsertCompany, upsertJob } from "./store";

/**
 * Remote job boards that publish a feed for this kind of use. Every job links back
 * to the board's own page, as their API terms ask.
 *   Himalayas  himalayas.app/jobs/api/search   (worldwide or India-open remote jobs)
 *   RemoteOK   remoteok.com/api                (latest ~100 jobs)
 *   Remotive   remotive.com/api/remote-jobs    (a small public sample; their API asks for few calls a day)
 *   WWR        weworkremotely.com/categories/<category>.rss
 *   Workable   jobs.workable.com/api/v1/jobs   (public job search, India + remote; robots allows /api)
 *   Arbeitnow  arbeitnow.com/api/job-board-api (EU-leaning; remote roles only)
 *   4 Day Week 4dayweek.io/api/v2/jobs
 * These name the company, rarely the founder. When we learn the company's website
 * (WWR prints it), the email search runs on that site like any other startup.
 */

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

interface Candidate {
  source: JobSource;
  sourceId: string;
  company: string;
  title: string;
  url: string;
  applyUrl?: string | null; // some boards require their own application link on Apply buttons
  postedAt: string;
  remote: string;
  location: string;
  salary: string | null;
  text: string;
  website: string | null;
}

function keep(c: Candidate, maxAgeDays: number): boolean {
  if (!c.company || !c.title) return false;
  if (!ROLE.test(c.title) || NOT_ROLE.test(c.title)) return false;
  const age = (Date.now() - Date.parse(c.postedAt)) / 86_400_000;
  return Number.isFinite(age) && age <= maxAgeDays;
}

function store(c: Candidate): void {
  let domain = domainOf(c.website);
  if (domain && (!isCompanyHost(domain) || isPersonalDomain(domain))) domain = null;
  const companyId = upsertCompany({
    name: truncate(c.company.trim(), 80),
    website: domain ? `https://${domain}` : null,
    domain,
  });
  // the same role found through another source already: keep one
  const twin = db()
    .prepare("SELECT 1 AS ok FROM jobs WHERE company_id = ? AND lower(trim(title)) = lower(trim(?)) AND closed_at IS NULL AND source != ? LIMIT 1")
    .get(companyId, truncate(c.title, 200), c.source);
  if (twin) return;
  upsertJob({
    source: c.source,
    source_id: c.sourceId,
    company_id: companyId,
    title: truncate(c.title, 200),
    location: c.location || null,
    remote: c.remote,
    visa: classifyVisa("", c.text),
    salary: c.salary,
    experience: experienceAsk(c.text),
    url: c.url,
    apply_url: c.applyUrl || c.url,
    text: truncate(c.text, 6000),
    posted_at: c.postedAt,
    contact_emails: extractEmails(c.text).filter((e) => domain && e.endsWith(`@${domain}`)),
    poster: null,
    board: c.source,
  });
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

async function himalayas(maxAgeDays: number, log: RunLogger): Promise<Candidate[]> {
  const out: Candidate[] = [];
  const seen = new Set<string>();
  for (const mode of ["worldwide", "india"] as const) {
    for (const q of HIMALAYAS_QUERIES) {
      // India has far more matches than the worldwide feed (1,300+ software roles), so read deeper there.
      for (let page = 1; page <= (mode === "india" ? 25 : 8); page++) {
        const params = new URLSearchParams({ q, sort: "recent", page: String(page), ...(mode === "india" ? { country: "IN" } : { worldwide: "true" }) });
        const d = await getJson<{ jobs?: HimalayasJob[] }>(`https://himalayas.app/jobs/api/search?${params}`);
        const jobs = d?.jobs ?? [];
        await sleep(700);
        if (!jobs.length) break;
        let old = false;
        for (const j of jobs) {
          const postedAt = new Date(j.pubDate * 1000).toISOString();
          if ((Date.now() - j.pubDate * 1000) / 86_400_000 > maxAgeDays) {
            old = true;
            continue;
          }
          if (seen.has(j.guid)) continue;
          seen.add(j.guid);
          const restr = j.locationRestrictions ?? [];
          if (restr.length && !restr.some((r) => /india/i.test(r))) continue;
          out.push({
            source: "himalayas",
            sourceId: j.guid,
            company: j.companyName,
            title: j.title,
            url: j.guid,
            applyUrl: j.applicationLink ?? null, // Himalayas' terms: Apply buttons use applicationLink
            postedAt,
            remote: restr.length ? (restr.length === 1 ? "Remote (India/APAC)" : `Remote (${restr.length} countries incl. India)`) : "Remote (worldwide)",
            location: restr.length ? truncate(restr.join(", "), 120) : "Anywhere",
            salary: j.minSalary || j.maxSalary ? `${j.currency ?? ""} ${j.minSalary ?? ""}–${j.maxSalary ?? ""}`.trim() : null,
            text: `${(j.seniority ?? []).length ? `Seniority: ${(j.seniority ?? []).join(", ")}\n\n` : ""}${stripTags(j.description ?? "")}`,
            website: null,
          });
        }
        if (old) break;
      }
    }
    log(`  Himalayas (${mode}): ${out.length} jobs so far`);
  }
  return out;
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

async function remoteok(): Promise<Candidate[]> {
  const d = await getJson<RemoteOkJob[]>("https://remoteok.com/api");
  return (d ?? [])
    .slice(1) // first element is the API's legal notice
    .filter((j) => {
      const loc = (j.location ?? "").trim();
      return !loc || /worldwide|anywhere|global|^remote$|india|asia|apac/i.test(loc);
    })
    .map((j) => {
      const loc = (j.location ?? "").trim();
      return {
        source: "remoteok" as const,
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
      };
    });
}

// ---------------------------------------------------------------- Remotive

interface RemotiveJob {
  id: number;
  url: string;
  title: string;
  company_name: string;
  publication_date: string;
  candidate_required_location?: string;
  salary?: string;
  description?: string;
}

async function remotive(): Promise<Candidate[]> {
  const d = await getJson<{ jobs?: RemotiveJob[] }>("https://remotive.com/api/remote-jobs?category=software-dev");
  return (d?.jobs ?? [])
    .filter((j) => /worldwide|anywhere|india|apac|asia/i.test(j.candidate_required_location ?? "worldwide"))
    .map((j) => ({
      source: "remotive" as const,
      sourceId: String(j.id),
      company: j.company_name,
      title: j.title,
      url: j.url,
      postedAt: safeIso(j.publication_date),
      remote: /india|apac|asia/i.test(j.candidate_required_location ?? "") ? "Remote (India/APAC)" : "Remote (worldwide)",
      location: j.candidate_required_location || "Worldwide",
      salary: j.salary || null,
      text: stripTags(j.description ?? ""),
      website: null,
    }));
}

// ---------------------------------------------------------------- We Work Remotely

const WWR_CATEGORIES = ["remote-full-stack-programming-jobs", "remote-front-end-programming-jobs", "remote-back-end-programming-jobs"];

function rssTag(item: string, name: string): string {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(item);
  return m ? decodeEntities(m[1].replace(/<!\[CDATA\[|\]\]>/g, "")).trim() : "";
}

async function wwr(log: RunLogger): Promise<Candidate[]> {
  const out: Candidate[] = [];
  for (const cat of WWR_CATEGORIES) {
    const r = await getText(`https://weworkremotely.com/categories/${cat}.rss`, { accept: "application/rss+xml" });
    await sleep(500);
    if (!r.ok) continue;
    for (const item of r.text.match(/<item>[\s\S]*?<\/item>/g) ?? []) {
      const region = rssTag(item, "region");
      if (region && !/anywhere|asia|india|apac/i.test(region)) continue; // "USA Only", "Europe Only" …
      const title = rssTag(item, "title");
      const [company, ...rest] = title.split(": ");
      const descHtml = rssTag(item, "description");
      const website = /<strong>URL:<\/strong>\s*<a href="([^"]+)"/.exec(descHtml)?.[1] ?? null;
      const link = rssTag(item, "link") || rssTag(item, "guid");
      out.push({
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
  log(`  We Work Remotely: ${out.length} worldwide / Asia jobs in the three programming categories`);
  return out;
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

async function jobicy(): Promise<Candidate[]> {
  const d = await getJson<{ jobs?: JobicyJob[] }>("https://jobicy.com/api/v2/remote-jobs?count=50&industry=dev");
  return (d?.jobs ?? [])
    .filter((j) => /anywhere|worldwide|apac|asia|india/i.test(j.jobGeo ?? "anywhere"))
    .map((j) => ({
      source: "jobicy" as const,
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
    }));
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

async function workingNomads(): Promise<Candidate[]> {
  const d = await getJson<WorkingNomadsJob[]>("https://www.workingnomads.com/api/exposed_jobs/");
  return (d ?? [])
    .filter((j) => /development|engineering|software/i.test(j.category_name ?? "") && (!j.location || /anywhere|worldwide|global|asia|apac|india/i.test(j.location)))
    .map((j) => ({
      source: "workingnomads" as const,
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
    }));
}

// ---------------------------------------------------------------- all boards

/** Workable's public job search: software roles in India and remote, newest first, two pages a query. */
async function workableJobs(log: RunLogger): Promise<Candidate[]> {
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
  const out = new Map<string, Candidate>();
  for (const query of ["software engineer", "full stack developer", "frontend developer", "backend developer", "react developer", "node.js developer"]) {
    for (const location of ["India", "Remote"]) {
      let token: string | undefined;
      for (let page = 0; page < 2; page++) {
        const url = `https://jobs.workable.com/api/v1/jobs?query=${encodeURIComponent(query)}&location=${encodeURIComponent(location)}${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`;
        const d = await getJson<W>(url).catch(() => null);
        for (const j of d?.jobs ?? []) {
          const where = [j.location?.city, j.location?.countryName].filter(Boolean).join(", ");
          out.set(j.id, {
            source: "workablejobs",
            sourceId: j.id,
            company: j.company?.title ?? "",
            title: j.title,
            url: j.url,
            postedAt: safeIso(j.created ?? j.updated),
            remote: j.workplace === "remote" ? `Remote${j.location?.countryName ? ` (${j.location.countryName})` : ""}` : "",
            location: where,
            salary: null,
            text: stripTags(decodeEntities(`${j.description ?? ""}\n${j.requirementsSection ?? ""}`)),
            website: j.company?.website ?? null,
          });
        }
        token = d?.nextPageToken;
        if (!token) break;
        await sleep(400);
      }
    }
  }
  log(`  Workable: ${out.size} roles from 24 searches`);
  return [...out.values()];
}

/** Arbeitnow: mostly European roles in German; only the remote ones are useful here. */
async function arbeitnow(): Promise<Candidate[]> {
  type A = { data?: { slug: string; company_name: string; title: string; description?: string; remote?: boolean; url: string; location?: string; created_at?: number }[] };
  const out: Candidate[] = [];
  for (let page = 1; page <= 3; page++) {
    const d = await getJson<A>(`https://www.arbeitnow.com/api/job-board-api?page=${page}`).catch(() => null);
    for (const j of d?.data ?? []) {
      if (!j.remote) continue;
      out.push({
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
    await sleep(500);
  }
  return out;
}

/** 4 Day Week: companies with shorter weeks; salary and work arrangement are given. */
async function fourDayWeek(): Promise<Candidate[]> {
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
  const out: Candidate[] = [];
  for (let page = 1; page <= 4; page++) {
    const d = await getJson<F>(`https://4dayweek.io/api/v2/jobs?page=${page}`).catch(() => null);
    for (const j of d?.data ?? []) {
      const company = typeof j.company === "string" ? j.company : (j.company?.name ?? "");
      const site = typeof j.company === "object" ? (j.company?.website ?? null) : null;
      const where = Array.isArray(j.locations) ? j.locations.map((l) => (typeof l === "string" ? l : ((l as { name?: string })?.name ?? ""))).filter(Boolean).join(", ") : "";
      out.push({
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
    if (!d?.has_more) break;
    await sleep(500);
  }
  return out;
}

export async function collectBoards(log: RunLogger, { maxAgeDays = 30 } = {}): Promise<{ jobs: number; companies: number; withSite: number }> {
  const started = now();
  const results: Candidate[] = [];
  const succeeded = new Set<JobSource>();
  const run = async (name: string, source: JobSource, fn: () => Promise<Candidate[]>) => {
    try {
      const got = await fn();
      results.push(...got);
      if (got.length) succeeded.add(source); // an empty answer is more likely an outage than zero jobs
      log(`${name}: ${got.length} remote engineering jobs fetched`);
    } catch (err) {
      log(`${name} failed (${sourceCode(err)})`);
    }
  };
  await run("Himalayas", "himalayas", () => himalayas(maxAgeDays, log));
  await run("RemoteOK", "remoteok", remoteok);
  await run("Remotive", "remotive", remotive);
  await run("We Work Remotely", "wwr", () => wwr(log));
  await run("Jobicy", "jobicy", jobicy);
  await run("Working Nomads", "workingnomads", workingNomads);
  await run("Workable job search", "workablejobs", () => workableJobs(log));
  await run("Arbeitnow", "arbeitnow", arbeitnow);
  await run("4 Day Week", "fourdayweek", fourDayWeek);
  const kept = results.filter((c) => keep(c, maxAgeDays));
  const companies = new Set<string>();
  let withSite = 0;
  for (const c of kept) {
    store(c);
    companies.add(c.company.toLowerCase());
    if (c.website) withSite++;
  }
  for (const source of succeeded) closeUnseen({ source }, started);
  return { jobs: kept.length, companies: companies.size, withSite };
}
