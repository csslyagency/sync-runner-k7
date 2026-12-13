import { db, now } from "../db";
import { getText } from "../http";
import { decodeEntities, stripTags } from "../text";

/**
 * More hiring systems, each read only through what its careers site shows any visitor
 * (checked 11 Dec 2026, robots.txt allows these paths):
 * - Keka Hire (Indian companies):  GET {tenant}.keka.com/careers/api/jobs/default/active
 * - Zoho Recruit:                  GET {tenant}.zohorecruit.in/jobs/Careers (jobs embedded in the page)
 * - Personio:                      GET {tenant}.jobs.personio.de/xml?language=en
 * - Workday:                       POST {tenant}.{wdN}.myworkdayjobs.com/wday/cxs/{tenant}/{site}/jobs
 *   Workday rate-limits hard, so every Workday request in a run shares one slow lane
 *   (about one a second), India is filtered with the site's own location facet, only
 *   new postings get a detail request, and a second "slow down" stops Workday for the day.
 * Darwinbox isn't here: its job data sits behind Cloudflare bot protection with a CAPTCHA.
 */

export interface MoreJob {
  id: string;
  title: string;
  url: string;
  location: string;
  remoteFlag: boolean | null;
  postedAt: string | null;
  text: string;
  experience?: string | null;
  touchOnly?: boolean; // already stored: only mark it as still open
}

export interface MoreResult {
  status: number;
  company: string | null;
  jobs: MoreJob[];
}

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const html = (s: string | null | undefined) => stripTags(decodeEntities(s ?? ""));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- Keka

export async function fetchKeka(slug: string): Promise<MoreResult> {
  type K = {
    id: number;
    title: string;
    description?: string;
    excerpt?: string;
    jobLocations?: { city?: string; state?: string; countryName?: string }[];
    experience?: string;
    publishedOn?: string;
  }[];
  const r = await getText(`https://${slug}.keka.com/careers/api/jobs/default/active`, { timeoutMs: 25_000, maxBytes: 8_000_000, accept: "application/json" });
  if (!r.ok) return { status: r.status, company: null, jobs: [] };
  let data: K = [];
  try {
    data = JSON.parse(r.text) as K;
  } catch {
    return { status: 0, company: null, jobs: [] };
  }
  return {
    status: 200,
    company: null,
    jobs: (Array.isArray(data) ? data : []).map((j) => ({
      id: String(j.id),
      title: j.title,
      url: `https://${slug}.keka.com/careers/jobdetails/${j.id}`,
      location: (j.jobLocations ?? []).map((l) => [l.city, l.state, l.countryName].filter(Boolean).join(", ")).join(" / "),
      remoteFlag: /\|\s*remote\s*\|/i.test(j.excerpt ?? "") ? true : null,
      postedAt: j.publishedOn ?? null,
      text: html(j.description),
      experience: j.experience && /\d/.test(j.experience) ? `${j.experience.replace(/\s*years?/i, "")} years` : null,
    })),
  };
}

// ---------------------------------------------------------------- Zoho Recruit

export async function fetchZohoRecruit(slug: string): Promise<MoreResult> {
  type Z = { id: string; Posting_Title?: string; Job_Opening_Name?: string; City?: string; State?: string; Country?: string; Remote_Job?: boolean; Job_Description?: string; Work_Experience?: string; Publish?: boolean }[];
  let r = await getText(`https://${slug}.zohorecruit.in/jobs/Careers`, { timeoutMs: 20_000, maxBytes: 6_000_000 });
  let host = `${slug}.zohorecruit.in`;
  if (!r.ok) {
    r = await getText(`https://${slug}.zohorecruit.com/jobs/Careers`, { timeoutMs: 20_000, maxBytes: 6_000_000 });
    host = `${slug}.zohorecruit.com`;
  }
  if (!r.ok) return { status: r.status, company: null, jobs: [] };
  const m = /<input[^>]*value="([^"]*)"[^>]*id="jobs"/.exec(r.text) ?? /<input[^>]*id="jobs"[^>]*value="([^"]*)"/.exec(r.text);
  if (!m) return { status: 200, company: null, jobs: [] };
  let data: Z = [];
  try {
    data = JSON.parse(decodeEntities(m[1])) as Z;
  } catch {
    return { status: 0, company: null, jobs: [] };
  }
  const company = /<title>\s*Jobs at ([^<]+?)\s*<\/title>/i.exec(r.text)?.[1] ?? null;
  return {
    status: 200,
    company: company ? decodeEntities(company).replace(/\s+(private|pvt\.?)\s+(limited|ltd\.?)$/i, "").trim() : null,
    jobs: (Array.isArray(data) ? data : [])
      .filter((j) => j.Publish !== false)
      .map((j) => ({
        id: String(j.id),
        title: j.Posting_Title || j.Job_Opening_Name || "",
        url: `https://${host}/jobs/Careers/${j.id}`,
        location: [j.City, j.State, j.Country].filter(Boolean).join(", "),
        remoteFlag: j.Remote_Job ?? null,
        postedAt: null, // Zoho's careers data has no date; first seen is used instead
        text: html(j.Job_Description),
        experience: j.Work_Experience ? j.Work_Experience.replace(/\byear\b/, "years") : null,
      })),
  };
}

// ---------------------------------------------------------------- Personio

export async function fetchPersonio(slug: string): Promise<MoreResult> {
  const r = await getText(`https://${slug}.jobs.personio.de/xml?language=en`, { timeoutMs: 25_000, maxBytes: 12_000_000, accept: "application/xml,text/xml" });
  if (!r.ok) return { status: r.status, company: null, jobs: [] };
  const tag = (block: string, name: string) => decodeEntities(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(block)?.[1] ?? "").trim();
  const positions = [...r.text.matchAll(/<position>([\s\S]*?)<\/position>/g)].map((m) => m[1]);
  let company: string | null = null;
  const jobs = positions.map((p) => {
    company ??= tag(p, "subcompany") || null;
    const descriptions = [...p.matchAll(/<jobDescription>[\s\S]*?<value>([\s\S]*?)<\/value>[\s\S]*?<\/jobDescription>/g)]
      .map((m) => html(m[1].replace(/<!\[CDATA\[|\]\]>/g, "")))
      .join("\n\n");
    const offices = [tag(p, "office"), ...[...p.matchAll(/<additionalOffices>([\s\S]*?)<\/additionalOffices>/g)].flatMap((m) => [...m[1].matchAll(/<office>([\s\S]*?)<\/office>/g)].map((o) => o[1].trim()))];
    const id = tag(p, "id");
    return {
      id,
      title: tag(p, "name"),
      url: `https://${slug}.jobs.personio.de/job/${id}`,
      location: offices.filter(Boolean).join(" / "),
      remoteFlag: /remote/i.test(`${offices.join(" ")} ${tag(p, "schedule")}`) ? true : null,
      postedAt: tag(p, "createdAt") || null,
      text: descriptions,
      experience: tag(p, "yearsOfExperience") || null,
    };
  });
  return { status: 200, company, jobs };
}

// ---------------------------------------------------------------- Workday

type GlobalWithWd = typeof globalThis & { __flWd?: { next: number; strikes: number; blockedUntil: number } };
const wd = () => ((globalThis as GlobalWithWd).__flWd ??= { next: 0, strikes: 0, blockedUntil: 0 });

/** One slow lane for every Workday request in this process; null when Workday asked us to stop. */
async function wdRequest(url: string, body?: unknown): Promise<{ status: number; data: unknown } | null> {
  const lane = wd();
  if (Date.now() < lane.blockedUntil) return null;
  const wait = lane.next - Date.now();
  lane.next = Math.max(Date.now(), lane.next) + 1100 + Math.floor(Math.random() * 400);
  if (wait > 0) await sleep(wait);
  let res: Response;
  try {
    res = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: { "User-Agent": UA, Accept: "application/json", "Accept-Language": "en-US", ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    return { status: 0, data: null };
  }
  if (res.status === 429) {
    lane.strikes++;
    if (lane.strikes >= 2) {
      lane.blockedUntil = Date.now() + 12 * 3_600_000; // asked twice: done with Workday for today
      return null;
    }
    lane.next = Date.now() + 90_000; // asked once: wait a minute and a half
    return wdRequest(url, body);
  }
  const text = await res.text();
  try {
    return { status: res.status, data: JSON.parse(text) };
  } catch {
    return { status: res.status === 200 ? 0 : res.status, data: null }; // an HTML "security check" page
  }
}

export function workdayStopped(): boolean {
  return Date.now() < wd().blockedUntil;
}

interface WdFacetValue {
  descriptor?: string;
  id?: string;
  count?: number;
  facetParameter?: string;
  values?: WdFacetValue[];
}

/** The site's own "India" location filter, wherever this tenant keeps it. */
export function indiaFacet(facets: WdFacetValue[] | undefined): Record<string, string[]> | null {
  const walk = (list: WdFacetValue[] | undefined, param: string | undefined): Record<string, string[]> | null => {
    for (const f of list ?? []) {
      const p = f.facetParameter ?? param;
      if (f.id && p && /^india$/i.test((f.descriptor ?? "").trim())) return { [p]: [f.id] };
      const inner = walk(f.values, f.facetParameter ?? p);
      if (inner) return inner;
    }
    return null;
  };
  return walk(facets, undefined);
}

/** "Posted Today" / "Posted 3 Days Ago" / "Posted 30+ Days Ago" → an approximate date. */
export function wdPosted(s: string | undefined): string | null {
  if (!s) return null;
  if (/today/i.test(s)) return new Date().toISOString();
  if (/yesterday/i.test(s)) return new Date(Date.now() - 86_400_000).toISOString();
  const n = /(\d+)\+?\s*days?/i.exec(s);
  return n ? new Date(Date.now() - (Number(n[1]) + (/\+/.test(s) ? 1 : 0)) * 86_400_000).toISOString() : null;
}

/** slug = "tenant|wdN|site", e.g. "nvidia|wd5|NVIDIAExternalCareerSite". */
export async function fetchWorkday(slug: string, keepTitle: (t: string) => boolean): Promise<MoreResult> {
  const [tenant, shard, site] = slug.split("|");
  if (!tenant || !shard || !site) return { status: 400, company: null, jobs: [] };
  const host = `https://${tenant}.${shard}.myworkdayjobs.com`;
  const api = `${host}/wday/cxs/${tenant}/${site}`;
  type List = { total?: number; jobPostings?: { title?: string; externalPath?: string; locationsText?: string; postedOn?: string; bulletFields?: string[] }[]; facets?: WdFacetValue[] };
  const first = await wdRequest(`${api}/jobs`, { appliedFacets: {}, limit: 20, offset: 0, searchText: "" });
  if (!first) return { status: 429, company: null, jobs: [] };
  if (first.status !== 200 || !first.data) return { status: first.status || 0, company: null, jobs: [] };
  const india = indiaFacet((first.data as List).facets);
  const postings: NonNullable<List["jobPostings"]> = [];
  // India only (the site's own facet when it has one), engineering titles first; at most 10 pages per search.
  for (const searchText of india ? ["engineer", "developer"] : ["India engineer", "India developer"]) {
    for (let offset = 0; offset < 200; offset += 20) {
      const page = await wdRequest(`${api}/jobs`, { appliedFacets: india ?? {}, limit: 20, offset, searchText });
      if (!page) return { status: 429, company: null, jobs: [] }; // stopped half-way: don't close anything
      if (page.status !== 200 || !page.data) break;
      const list = (page.data as List).jobPostings ?? [];
      postings.push(...list);
      if (list.length < 20) break;
    }
  }
  const seen = new Set<string>();
  const known = db().prepare("SELECT 1 FROM jobs WHERE source = 'workday' AND source_id = ?");
  const jobs: MoreJob[] = [];
  let details = 0;
  for (const p of postings) {
    if (!p.title || !p.externalPath || seen.has(p.externalPath)) continue;
    seen.add(p.externalPath);
    if (!keepTitle(p.title)) continue;
    const id = p.bulletFields?.[0] || p.externalPath;
    const url = `${host}/${site}${p.externalPath}`;
    if (known.get(`${tenant.toLowerCase()}:${id}`)) {
      jobs.push({ id, title: p.title, url, location: p.locationsText ?? "", remoteFlag: null, postedAt: wdPosted(p.postedOn), text: "", touchOnly: true });
      continue;
    }
    if (details >= 25) continue; // the rest are picked up on the next run
    details++;
    type Detail = { jobPostingInfo?: { title?: string; jobDescription?: string; location?: string; additionalLocations?: string[]; startDate?: string; remoteType?: string; externalUrl?: string; postedOn?: string }; hiringOrganization?: { name?: string } };
    const d = await wdRequest(`${api}${p.externalPath}`);
    const info = (d?.data as Detail | null)?.jobPostingInfo;
    jobs.push({
      id,
      title: info?.title ?? p.title,
      url: info?.externalUrl || url,
      location: [info?.location ?? p.locationsText, ...(info?.additionalLocations ?? [])].filter(Boolean).join(" / "),
      remoteFlag: info?.remoteType ? /remote/i.test(info.remoteType) : null,
      postedAt: info?.startDate ? new Date(info.startDate).toISOString() : wdPosted(info?.postedOn ?? p.postedOn),
      text: html(info?.jobDescription),
    });
    if (!d) break; // Workday asked us to stop
  }
  return { status: 200, company: null, jobs };
}

/** Marks an already-stored job as still open, without touching what we know about it. */
export function touchJob(source: string, sourceId: string): void {
  db().prepare("UPDATE jobs SET last_seen_at = ?, closed_at = NULL WHERE source = ? AND source_id = ?").run(now(), source, sourceId);
}
