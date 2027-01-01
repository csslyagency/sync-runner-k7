import { postedByThen } from "../bands";
import { db, now } from "../db";
import { getText } from "../http";
import { pool, type RunLogger } from "../runner";
import { decodeEntities, extractEmails, isGenericEmail, stripTags, truncate } from "../text";
import type { CompanyRow, JobSource } from "../types";
import { wantsPlace, wantsTitle } from "../relevance/asking";
import { titled } from "../relevance/must";
import { visaLabel } from "../relevance/open";
import { BOARD_HOURS, moodOf } from "./names";
import { experienceAsk } from "./hn";
import { fetchKeka, fetchWorkday, fetchZohoRecruit, touchJob } from "./ats-more";
import { mayRead, robotsAllows } from "../robots";
import { jobPostingsIn, type PostingLike } from "./jsonld";
import { checkedWithinDays, closeUnseen, lastChecked, markChecked, postedBefore, upsertCompany, upsertJob } from "./store";

/**
 * Company job boards: the hiring systems startups use for their own careers pages.
 * Each has a public JSON feed listing every live opening with its posting date,
 * so this is the most complete and current source for any company that uses one.
 *
 * Boards come from three places:
 *   1. links in the posts we already have (HN apply links, YC/remote-board text),
 *   2. every company website we know (careers and jobs pages, re-scanned weekly),
 *   3. a seed list of ~10,600 boards (lib/ingest/ats-seed.json: Common Crawl, open-jobs-data,
 *      and the LastRound AI ATS Company Directory, CC BY 4.0, see its "credits").
 * Boards that had no relevant roles last time are read every third day, the rest daily. A run reads for
 * BOARDS_FOR at most: the ones that had some first, then whichever wasn't read for longest; the rest is next time's.
 * LinkedIn, Wellfound, Naukri, Indeed and Glassdoor are not read: their terms forbid it.
 */

export type Provider =
  | "greenhouse"
  | "lever"
  | "ashby"
  | "workable"
  | "recruitee"
  | "smartrecruiters"
  | "breezy"
  | "keka"
  | "zohorecruit"
  | "personio"
  | "workday"
  | "teamtailor"
  | "bamboohr"
  | "rippling"
  | "gem"
  | "jobvite"
  | "pinpoint"
  | "comeet"
  | "join"
  | "manatal"
  | "jazzhr";

const PATTERNS: [Provider, RegExp][] = [
  ["greenhouse", /(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board\?for=)?([A-Za-z0-9_-]+)/gi],
  ["greenhouse", /greenhouse\.io\/embed\/job_board(?:\/js)?\?for=([A-Za-z0-9_-]+)/gi],
  ["lever", /jobs\.(?:eu\.)?lever\.co\/([A-Za-z0-9_.-]+)/gi],
  ["ashby", /jobs\.ashbyhq\.com\/([A-Za-z0-9_.%-]+)/gi],
  ["workable", /apply\.workable\.com\/([A-Za-z0-9_-]+)/gi],
  ["recruitee", /([a-z0-9-]+)\.recruitee\.com/gi],
  ["keka", /([a-z0-9-]+)\.keka\.com\/careers/gi],
  ["zohorecruit", /([a-z0-9-]+)\.zohorecruit\.(?:in|com)\/(?:jobs|careers)/gi],
  ["personio", /([a-z0-9-]+)\.jobs\.personio\.(?:de|com)/gi],
  ["smartrecruiters", /(?:jobs|careers)\.smartrecruiters\.com\/([A-Za-z0-9_-]+)/gi],
  ["breezy", /([a-z0-9-]+)\.breezy\.hr/gi],
  ["teamtailor", /([a-z0-9-]+)\.teamtailor\.com/gi],
  ["bamboohr", /([a-z0-9-]+)\.bamboohr\.com\/(?:careers|jobs)/gi],
  ["rippling", /ats\.rippling\.com\/([A-Za-z0-9_-]+)/gi],
  ["gem", /jobs\.gem\.com\/([A-Za-z0-9_-]+)/gi],
  ["jobvite", /jobs\.jobvite\.com\/([A-Za-z0-9_-]+)/gi],
  ["pinpoint", /([a-z0-9-]+)\.pinpointhq\.com/gi],
  // a Comeet careers page is the company's name and its uid: comeet.com/jobs/acme/1A.00B
  ["comeet", /comeet\.com\/jobs\/([A-Za-z0-9_-]+\/[0-9A-Fa-f]{2}\.[0-9A-Fa-f]{3})/gi],
  ["join", /join\.com\/companies\/([A-Za-z0-9_-]+)/gi],
  ["manatal", /careers-page\.com\/([A-Za-z0-9_-]+)/gi],
  ["jazzhr", /([a-z0-9-]+)\.applytojob\.com/gi],
];

const IGNORE_SLUGS = /^(embed|api|v0|v1|jobs|job|careers|apply|www|app|static|assets|js|css|search|login|signup|j|career|support|help|status|blog)$/i;

// Workday careers sites: tenant, data-centre shard and site name together identify the board.
const WORKDAY = /([\w-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([A-Za-z0-9_-]+)/g;

export function boardsIn(text: string): { provider: Provider; slug: string }[] {
  const out = new Map<string, { provider: Provider; slug: string }>();
  for (const m of text.matchAll(WORKDAY)) {
    if (/^(wday|job|jobs|login|en-US)$/i.test(m[3])) continue;
    const slug = `${m[1]}|${m[2]}|${m[3]}`;
    out.set(`workday:${slug.toLowerCase()}`, { provider: "workday", slug });
  }
  for (const [provider, re] of PATTERNS) {
    for (const m of text.matchAll(re)) {
      const slug = decodeURIComponent(m[1]).replace(/[.,)]+$/, "");
      if (!slug || IGNORE_SLUGS.test(slug) || slug.length > 60) continue;
      out.set(`${provider}:${slug.toLowerCase()}`, { provider, slug });
    }
  }
  return [...out.values()];
}

// ---------------------------------------------------------------- fetching one board

interface BoardJob {
  id: string;
  title: string;
  url: string;
  location: string;
  remoteFlag: boolean | null;
  postedAt: string | null;
  text: string;
  experience?: string | null;
  touchOnly?: boolean; // already stored: just mark it as still open
  /** where the posting day comes from, when not from the feed (firstPosted) */
  posted?: "page";
}

interface BoardResult {
  status: number;
  company: string | null;
  jobs: BoardJob[];
}

async function getJsonStatus<T>(url: string): Promise<{ status: number; data: T | null }> {
  const r = await getText(url, { timeoutMs: 25_000, maxBytes: 40_000_000, accept: "application/json" });
  if (!r.ok) return { status: r.status, data: null };
  try {
    return { status: r.status, data: JSON.parse(r.text) as T };
  } catch {
    return { status: r.status, data: null };
  }
}

const html = (s: string | null | undefined) => stripTags(decodeEntities(s ?? ""));

/** Lever's robots.txt asks for one request a second; Lever boards go through one paced lane. */
let leverChain: Promise<unknown> = Promise.resolve();
let leverLast = 0;
function leverPaced<T>(fn: () => Promise<T>): Promise<T> {
  const run = leverChain.then(async () => {
    const wait = leverLast + 1000 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    leverLast = Date.now();
    return fn();
  });
  leverChain = run.catch(() => undefined);
  return run;
}

/** Every Comeet careers page lives on www.comeet.com: one page at a time there, ~0.8 s apart. */
let comeetChain: Promise<unknown> = Promise.resolve();
let comeetLast = 0;
function comeetPaced<T>(fn: () => Promise<T>): Promise<T> {
  const run = comeetChain.then(async () => {
    const wait = comeetLast + 800 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    comeetLast = Date.now();
    return fn();
  });
  comeetChain = run.catch(() => undefined);
  return run;
}

/** A JSON value a page assigns to a script variable, e.g. `COMPANY_POSITIONS_DATA = [...];` */
function pageVar<T>(text: string, name: string): T | null {
  const m = new RegExp(`${name}\\s*=\\s*([\\[{][\\s\\S]*?[\\]}]);\\s*\\n`).exec(text);
  if (!m) return null;
  try {
    return JSON.parse(m[1]) as T;
  } catch {
    return null;
  }
}

/**
 * The kind of work as the board labels it (Lever's commitment, Ashby's employmentType, Recruitee's
 * employment type), kept as the first line of the role's text: "Employment type: Contract". The
 * workspace of client work finds contract, freelance and part-time roles by it.
 */
export function employmentLine(raw: string | null | undefined): string {
  const v = String(raw ?? "").trim();
  if (!v) return "";
  const known: Record<string, string> = {
    fulltime: "Full-time",
    "full-time": "Full-time",
    full_time: "Full-time",
    fulltime_permanent: "Full-time",
    parttime: "Part-time",
    "part-time": "Part-time",
    part_time: "Part-time",
    intern: "Internship",
    internship: "Internship",
    contract: "Contract",
    contractor: "Contract",
    freelance: "Freelance",
    temporary: "Temporary",
    temp: "Temporary",
  };
  const label = known[v.toLowerCase().replace(/\s+/g, "")] ?? v.slice(0, 40);
  return `Employment type: ${label}`;
}

export async function fetchBoard(provider: Provider, slug: string): Promise<BoardResult> {
  switch (provider) {
    case "keka":
      return fetchKeka(slug);
    case "zohorecruit":
      return fetchZohoRecruit(slug);
    case "personio":
      // company hosts (*.jobs.personio.de) disallow "/" in robots.txt (checked 13 Dec): not read
      return { status: 403, company: null, jobs: [] };
    case "workday":
      return fetchWorkday(slug, (t) => wantsTitle(t));
    case "greenhouse": {
      type G = { jobs?: { id: number; title: string; absolute_url: string; location?: { name?: string }; updated_at?: string; first_published?: string; content?: string }[] };
      const { status, data } = await getJsonStatus<G>(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`);
      return {
        status,
        company: null,
        jobs: (data?.jobs ?? []).map((j) => ({
          id: String(j.id),
          title: j.title,
          url: j.absolute_url,
          location: j.location?.name ?? "",
          remoteFlag: null,
          postedAt: j.first_published ?? postedByThen(j.updated_at),
          text: html(j.content),
        })),
      };
    }
    case "lever": {
      type L = { id: string; text: string; hostedUrl: string; createdAt?: number; workplaceType?: string; categories?: { location?: string; allLocations?: string[]; commitment?: string }; descriptionPlain?: string; additionalPlain?: string; lists?: { text: string; content: string }[] }[];
      const { status, data } = await leverPaced(() => getJsonStatus<L>(`https://api.lever.co/v0/postings/${slug}?mode=json`));
      return {
        status,
        company: null,
        jobs: (Array.isArray(data) ? data : []).map((j) => ({
          id: j.id,
          title: j.text,
          url: j.hostedUrl,
          location: [j.categories?.location, ...(j.categories?.allLocations ?? [])].filter(Boolean).join(" / "),
          remoteFlag: j.workplaceType ? j.workplaceType === "remote" : null,
          postedAt: j.createdAt ? new Date(j.createdAt).toISOString() : null,
          text: [employmentLine(j.categories?.commitment), j.descriptionPlain, ...(j.lists ?? []).map((l) => `${l.text}\n${html(l.content)}`), j.additionalPlain].filter(Boolean).join("\n\n"),
        })),
      };
    }
    case "ashby": {
      type A = { jobs?: { id: string; title: string; location?: string; secondaryLocations?: { location?: string }[]; isRemote?: boolean; workplaceType?: string; employmentType?: string; descriptionPlain?: string; publishedAt?: string; jobUrl: string; isListed?: boolean }[] };
      const { status, data } = await getJsonStatus<A>(`https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`);
      return {
        status,
        company: null,
        jobs: (data?.jobs ?? [])
          .filter((j) => j.isListed !== false)
          .map((j) => ({
            id: j.id,
            title: j.title,
            url: j.jobUrl,
            location: [j.location, ...(j.secondaryLocations ?? []).map((l) => l.location)].filter(Boolean).join(" / "),
            remoteFlag: j.isRemote ?? (j.workplaceType ? j.workplaceType.toLowerCase() === "remote" : null),
            postedAt: j.publishedAt ?? null,
            text: [employmentLine(j.employmentType), j.descriptionPlain ?? ""].filter(Boolean).join("\n\n"),
          })),
      };
    }
    case "workable": {
      type W = { name?: string; jobs?: { title: string; shortcode: string; url?: string; shortlink?: string; telecommuting?: boolean; published_on?: string; created_at?: string; city?: string; country?: string; experience?: string; employment_type?: string; locations?: { city?: string; country?: string }[] }[] };
      const { status, data } = await getJsonStatus<W>(`https://apply.workable.com/api/v1/widget/accounts/${slug}`);
      return {
        status,
        company: data?.name ?? null,
        jobs: (data?.jobs ?? []).map((j) => ({
          id: j.shortcode,
          title: j.title,
          url: j.url ?? j.shortlink ?? `https://apply.workable.com/${slug}/j/${j.shortcode}/`,
          location: [[j.city, j.country].filter(Boolean).join(", "), ...(j.locations ?? []).map((l) => [l.city, l.country].filter(Boolean).join(", "))].filter(Boolean).join(" / "),
          remoteFlag: j.telecommuting ?? null,
          postedAt: j.published_on ?? j.created_at ?? null,
          text: [j.employment_type, j.experience && `Experience: ${j.experience}`].filter(Boolean).join("\n"),
          experience: j.experience ?? null,
        })),
      };
    }
    case "recruitee": {
      type R = { offers?: { id: number; title: string; careers_url: string; published_at?: string; created_at?: string; location?: string; city?: string; country?: string; remote?: boolean; description?: string; requirements?: string; company_name?: string; employment_type_code?: string }[] };
      const { status, data } = await getJsonStatus<R>(`https://${slug}.recruitee.com/api/offers/`);
      const offers = data?.offers ?? [];
      return {
        status,
        company: offers[0]?.company_name ?? null,
        jobs: offers.map((j) => ({
          id: String(j.id),
          title: j.title,
          url: j.careers_url,
          location: j.location || [j.city, j.country].filter(Boolean).join(", "),
          remoteFlag: j.remote ?? null,
          postedAt: j.published_at ?? j.created_at ?? null,
          text: [employmentLine(j.employment_type_code), `${html(j.description)}\n\n${html(j.requirements)}`.trim()].filter(Boolean).join("\n\n"),
        })),
      };
    }
    case "smartrecruiters":
      // api.smartrecruiters.com's robots.txt disallows every agent but LinkedIn's (checked 13 Dec): not read
      return { status: 403, company: null, jobs: [] };
    case "breezy": {
      type B = { id: string; name: string; url: string; published_date?: string; location?: { name?: string; is_remote?: boolean }; type?: { name?: string } }[];
      const { status, data } = await getJsonStatus<B>(`https://${slug}.breezy.hr/json`);
      return {
        status,
        company: null,
        jobs: (Array.isArray(data) ? data : []).map((j) => ({
          id: j.id,
          title: j.name,
          url: j.url,
          location: j.location?.name ?? "",
          remoteFlag: j.location?.is_remote ?? null,
          postedAt: j.published_date ?? null,
          text: j.type?.name ?? "",
        })),
      };
    }
    case "teamtailor": {
      // the careers site's public JSON Feed (robots.txt allows it); each item carries its schema.org JobPosting
      type Addr = { addressLocality?: string; addressRegion?: string; addressCountry?: string | { name?: string } };
      type JP = { datePosted?: string; jobLocationType?: string; jobLocation?: { address?: Addr } | { address?: Addr }[]; hiringOrganization?: { name?: string } };
      type T = { items?: { id: string; url: string; title: string; content_html?: string; date_published?: string; _jobposting?: JP }[] };
      const { status, data } = await getJsonStatus<T>(`https://${slug}.teamtailor.com/jobs.json`);
      const items = data?.items ?? [];
      return {
        status,
        company: items[0]?._jobposting?.hiringOrganization?.name ?? null,
        jobs: items.map((j) => {
          const jp = j._jobposting ?? {};
          const places = Array.isArray(jp.jobLocation) ? jp.jobLocation : jp.jobLocation ? [jp.jobLocation] : [];
          const where = places
            .map((l) => {
              const a = l.address ?? {};
              const country = typeof a.addressCountry === "string" ? a.addressCountry : a.addressCountry?.name;
              return [a.addressLocality, country].filter(Boolean).join(", ");
            })
            .filter(Boolean);
          return {
            id: String(j.id),
            title: j.title,
            url: j.url,
            location: where.join("; "),
            remoteFlag: jp.jobLocationType === "TELECOMMUTE" ? true : null,
            postedAt: jp.datePosted ?? j.date_published ?? null,
            text: html(j.content_html),
          };
        }),
      };
    }
    case "bamboohr": {
      // the careers page's own list; the date and description come from one more request, made only for relevant roles
      type L = {
        result?: {
          id: string | number;
          jobOpeningName?: string;
          isRemote?: boolean | null;
          location?: { city?: string | null; state?: string | null } | null;
          atsLocation?: { city?: string | null; state?: string | null; country?: string | null } | null;
        }[];
      };
      type D = { result?: { jobOpening?: Det } & Det };
      type Det = { datePosted?: string; description?: string; location?: { addressCountry?: string | null } | null };
      const { status, data } = await getJsonStatus<L>(`https://${slug}.bamboohr.com/careers/list`);
      const jobs: BoardJob[] = [];
      for (const j of data?.result ?? []) {
        const title = (j.jobOpeningName ?? "").trim();
        const job: BoardJob = {
          id: String(j.id),
          title,
          url: `https://${slug}.bamboohr.com/careers/${j.id}`,
          location: [j.atsLocation?.city ?? j.location?.city, j.atsLocation?.state ?? j.location?.state, j.atsLocation?.country].filter(Boolean).join(", "),
          remoteFlag: j.isRemote === true ? true : null,
          postedAt: null,
          text: "",
        };
        if (title && wantsTitle(title)) {
          const d = await getJsonStatus<D>(`https://${slug}.bamboohr.com/careers/${j.id}/detail`);
          const det: Det | undefined = d.data?.result?.jobOpening ?? d.data?.result;
          if (det) {
            job.postedAt = det.datePosted ?? null;
            job.text = html(det.description);
            const country = det.location?.addressCountry;
            if (country && !job.location.includes(country)) job.location = [job.location, country].filter(Boolean).join(", ");
          }
        }
        jobs.push(job);
      }
      return { status, company: null, jobs };
    }
    case "jobvite": {
      // jobs.jobvite.com has no robots.txt rules (app.jobvite.com's /Jobs/ and /API/ are left alone):
      // the public list gives title, place and link; date and description come from the job's own
      // page (its schema.org JobPosting), fetched only for relevant roles
      const r = await getText(`https://jobs.jobvite.com/${encodeURIComponent(slug)}/jobs`, { timeoutMs: 25_000, maxBytes: 8_000_000 });
      if (!r.ok) return { status: r.status, company: null, jobs: [] };
      const jobs: BoardJob[] = [];
      const seen = new Set<string>();
      const rows = /<td class="jv-job-list-name">\s*<a href="\/[^/"]+\/job\/([A-Za-z0-9]+)"[^>]*>([\s\S]*?)<\/a>\s*<\/td>\s*<td class="jv-job-list-location">([\s\S]*?)<\/td>/g;
      for (const m of r.text.matchAll(rows)) {
        const id = m[1];
        if (seen.has(id)) continue;
        seen.add(id);
        const title = html(m[2]).trim();
        const job: BoardJob = {
          id,
          title,
          url: `https://jobs.jobvite.com/${slug}/job/${id}`,
          location: html(m[3]).replace(/\s*,\s*/g, ", ").replace(/\s+/g, " ").trim(),
          remoteFlag: /\bremote\b/i.test(m[3]) ? true : null,
          postedAt: null,
          text: "",
        };
        if (title && wantsTitle(title)) {
          const page = await getText(job.url, { timeoutMs: 20_000, maxBytes: 3_000_000 });
          const jp = page.ok ? jobPostingsIn(page.text, job.url)[0] : undefined;
          if (jp) {
            job.postedAt = jp.postedAt;
            job.text = jp.text;
            if (jp.location && !job.location) job.location = jp.location;
            if (jp.remoteFlag) job.remoteFlag = true;
          }
        }
        jobs.push(job);
      }
      const company = /<meta property="og:site_name" content="([^"]+)"/i.exec(r.text)?.[1] ?? null;
      return { status: r.status, company: company ? html(company) : null, jobs };
    }
    case "pinpoint": {
      // the career site's own public feed; robots.txt keeps /admin, /companies, /mydata and a few
      // named postings private, and those postings are skipped
      type P = {
        id: string | number;
        title?: string;
        url?: string;
        path?: string;
        description?: string | null;
        key_responsibilities?: string | null;
        skills_knowledge_expertise?: string | null;
        workplace_type?: string | null;
        location?: { city?: string | null; name?: string | null } | null;
      };
      const host = `${slug}.pinpointhq.com`;
      const { status, data } = await getJsonStatus<{ data?: P[] }>(`https://${host}/postings.json`);
      const jobs: BoardJob[] = [];
      for (const p of data?.data ?? []) {
        const uuid = /\/postings\/([0-9a-f-]{36})/i.exec(p.url ?? p.path ?? "")?.[1];
        if (uuid && !(await robotsAllows(host, `/postings/${uuid}`))) continue;
        const title = (p.title ?? "").trim();
        if (!title) continue;
        jobs.push({
          id: String(p.id),
          title,
          url: p.url || `https://${host}${p.path ?? ""}`,
          location: [p.location?.city, p.location?.name].filter(Boolean).join(", "),
          remoteFlag: p.workplace_type === "remote" ? true : null,
          postedAt: null, // the feed has no posting date: the first time it's seen counts
          text: html([p.description, p.key_responsibilities, p.skills_knowledge_expertise].filter(Boolean).join(" ")),
        });
      }
      return { status, company: null, jobs };
    }
    case "comeet": {
      // www.comeet.com/jobs/{company}/{uid}: the careers page itself carries every open position with
      // its description (COMPANY_POSITIONS_DATA), so one request per company
      const [company, uid] = slug.split("/");
      if (!company || !uid) return { status: 404, company: null, jobs: [] };
      const r = await comeetPaced(() =>
        getText(`https://www.comeet.com/jobs/${encodeURIComponent(company)}/${encodeURIComponent(uid)}`, { timeoutMs: 25_000, maxBytes: 20_000_000 }),
      );
      if (!r.ok) return { status: r.status, company: null, jobs: [] };
      type Loc = { name?: string | null; city?: string | null; country?: string | null; is_remote?: boolean | null };
      type Pos = {
        uid: string;
        name?: string;
        is_internal?: boolean;
        location?: Loc | null;
        workplace_type?: string | null;
        time_updated?: string | null;
        url_active_page?: string | null;
        url_comeet_hosted_page?: string | null;
        custom_fields?: { details?: { name?: string; value?: string | null }[] } | null;
      };
      const positions = pageVar<Pos[]>(r.text, "COMPANY_POSITIONS_DATA") ?? [];
      const co = pageVar<{ name?: string }>(r.text, "COMPANY_DATA");
      const jobs: BoardJob[] = positions
        .filter((p) => !p.is_internal && p.uid && p.name)
        .map((p) => ({
          id: p.uid,
          title: (p.name ?? "").trim(),
          url: p.url_active_page || p.url_comeet_hosted_page || `https://www.comeet.com/jobs/${company}/${uid}`,
          location: [p.location?.city || p.location?.name, p.location?.country].filter(Boolean).join(", "),
          remoteFlag: p.location?.is_remote || /remote/i.test(p.workplace_type ?? "") ? true : null,
          postedAt: postedByThen(p.time_updated), // the page only says when it last changed
          text: html((p.custom_fields?.details ?? []).map((d) => d.value ?? "").join(" ")),
        }));
      return { status: r.status, company: co?.name ?? null, jobs };
    }
    case "join": {
      // join.com/companies/{slug}: the page embeds its list of jobs (five a page, ?page=2…); robots.txt
      // only keeps /*/lp/ out. Date and description come from the job's own page (schema.org
      // JobPosting), fetched only for relevant roles.
      type Item = {
        id: number | string;
        idParam?: string;
        title?: string;
        createdAt?: string | null;
        workplaceType?: string | null;
        remoteType?: string | null;
        city?: { cityName?: string | null; countryName?: string | null } | null;
      };
      type Island = { pageData?: { company?: { name?: string } | null; jobs?: { items?: Item[]; pagination?: { pageCount?: number } } | null } };
      const base = `https://join.com/companies/${encodeURIComponent(slug)}`;
      const read = async (page: number) => {
        const r = await getText(page > 1 ? `${base}?page=${page}` : base, { timeoutMs: 25_000, maxBytes: 8_000_000 });
        const m = r.ok ? /<script type="application\/json" id="island-page-data">([\s\S]*?)<\/script>/.exec(r.text) : null;
        let data: Island | null = null;
        try {
          data = m ? (JSON.parse(m[1]) as Island) : null;
        } catch {
          data = null;
        }
        return { status: r.status, data };
      };
      const first = await read(1);
      const pages = Math.min(8, first.data?.pageData?.jobs?.pagination?.pageCount ?? 1);
      const items = [...(first.data?.pageData?.jobs?.items ?? [])];
      for (let page = 2; page <= pages; page++) items.push(...((await read(page)).data?.pageData?.jobs?.items ?? []));
      const jobs: BoardJob[] = [];
      const seen = new Set<string>();
      for (const it of items) {
        const id = String(it.id);
        const title = (it.title ?? "").trim();
        if (!title || !it.idParam || seen.has(id)) continue;
        seen.add(id);
        const job: BoardJob = {
          id,
          title,
          url: `${base}/${it.idParam}`,
          location: [it.city?.cityName, it.city?.countryName].filter(Boolean).join(", "),
          remoteFlag: it.workplaceType === "REMOTE" || /remote/i.test(it.remoteType ?? "") ? true : null,
          postedAt: it.createdAt ?? null,
          text: "",
        };
        if (wantsTitle(title)) {
          const page = await getText(job.url, { timeoutMs: 20_000, maxBytes: 4_000_000 });
          const jp = page.ok ? jobPostingsIn(page.text, job.url)[0] : undefined;
          if (jp) {
            job.text = jp.text;
            job.postedAt = jp.postedAt ?? job.postedAt;
          }
        }
        jobs.push(job);
      }
      return { status: first.status, company: first.data?.pageData?.company?.name ?? null, jobs };
    }
    case "manatal": {
      // Manatal's open careers-page API (api.manatal.com/open, no robots.txt rules): every listing with
      // its description; jobs link to the public page on careers-page.com
      type M = {
        id: number | string;
        hash?: string;
        position_name?: string;
        description?: string | null;
        location_display?: string | null;
        city?: string | null;
        country?: string | null;
        is_remote?: boolean | null;
      };
      type Page = { next?: string | null; results?: M[] };
      let url: string | null = `https://api.manatal.com/open/v3/career-page/${encodeURIComponent(slug)}/jobs/?page_size=100`;
      let status = 0;
      const all: M[] = [];
      for (let page = 0; url && page < 5; page++) {
        const res: { status: number; data: Page | null } = await getJsonStatus<Page>(url);
        if (page === 0) status = res.status;
        all.push(...(res.data?.results ?? []));
        // the next page's address is on Manatal's own API (core.api.manatal.com); anything else is ignored
        const next = res.data?.next ?? null;
        url = next && /^https:\/\/([a-z0-9-]+\.)*api\.manatal\.com\//.test(next) ? next : null;
      }
      return {
        status,
        company: null,
        jobs: all
          .filter((m) => m.position_name && m.hash)
          .map((m) => ({
            id: String(m.id),
            title: (m.position_name ?? "").trim(),
            url: `https://www.careers-page.com/${slug}/job/${m.hash}`,
            location: m.location_display || [m.city, m.country].filter(Boolean).join(", "),
            remoteFlag: m.is_remote === true ? true : null,
            postedAt: null, // no date in the feed: the first time it's seen counts
            text: html(m.description),
          })),
      };
    }
    case "jazzhr": {
      // {slug}.applytojob.com/apply lists every opening (robots.txt only keeps /cb out); date and
      // description come from the job's own page (schema.org JobPosting), only for relevant roles
      const host = `${slug}.applytojob.com`;
      const r = await getText(`https://${host}/apply`, { timeoutMs: 25_000, maxBytes: 8_000_000 });
      if (!r.ok) return { status: r.status, company: null, jobs: [] };
      const jobs: BoardJob[] = [];
      const seen = new Set<string>();
      const items = /<li class="list-group-item">\s*<h3[^>]*>\s*<a href="(https:\/\/[a-z0-9-]+\.applytojob\.com\/apply\/([A-Za-z0-9]+)\/[^"]*)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<\/h3>([\s\S]*?)<\/li>\s*(?=<li class="list-group-item">|<\/ul>)/g;
      for (const m of r.text.matchAll(items)) {
        const [, url, id, rawTitle, meta] = m;
        if (seen.has(id)) continue;
        seen.add(id);
        const title = html(rawTitle).trim();
        const where = /fa-map-marker[^>]*><\/i>\s*([^<]*)/.exec(meta)?.[1]?.trim() ?? "";
        const job: BoardJob = { id, title, url, location: where, remoteFlag: /\bremote\b/i.test(where) ? true : null, postedAt: null, text: "" };
        if (title && wantsTitle(title)) {
          const page = await getText(url, { timeoutMs: 20_000, maxBytes: 4_000_000 });
          const jp = page.ok ? jobPostingsIn(page.text, url)[0] : undefined;
          if (jp) {
            job.postedAt = jp.postedAt;
            job.text = jp.text;
            if (!job.location && jp.location) job.location = jp.location;
          }
        }
        jobs.push(job);
      }
      const company = /<title>\s*([^<|]+?)\s*(?:-|\||<)/i.exec(r.text)?.[1] ?? null;
      return { status: r.status, company: company && !/^(apply|jobs|careers)$/i.test(company) ? html(company) : null, jobs };
    }
    case "rippling": {
      // Rippling's public board API (no robots.txt on api.rippling.com); details only for relevant roles
      type L = { uuid: string; name: string; url: string; workLocation?: { label?: string } | null }[];
      type D = { createdOn?: string; description?: string | { company?: string; role?: string }; workLocations?: string[]; companyName?: string };
      const { status, data } = await getJsonStatus<L>(`https://api.rippling.com/platform/api/ats/v1/board/${slug}/jobs`);
      const jobs: BoardJob[] = [];
      let company: string | null = null;
      for (const j of Array.isArray(data) ? data : []) {
        const job: BoardJob = { id: j.uuid, title: j.name, url: j.url, location: j.workLocation?.label ?? "", remoteFlag: null, postedAt: null, text: "" };
        if (j.name && wantsTitle(j.name)) {
          const d = await getJsonStatus<D>(`https://api.rippling.com/platform/api/ats/v1/board/${slug}/jobs/${j.uuid}`);
          if (d.data) {
            job.postedAt = d.data.createdOn ?? null;
            const desc = d.data.description;
            job.text = html(typeof desc === "string" ? desc : `${desc?.role ?? ""}\n${desc?.company ?? ""}`);
            if (d.data.workLocations?.length) job.location = d.data.workLocations.join("; ");
            company = company ?? d.data.companyName ?? null;
          }
        }
        jobs.push(job);
      }
      return { status, company, jobs };
    }
    case "gem": {
      // Gem's public job board API (the one Gem documents for custom careers pages)
      type G = {
        id: string;
        title: string;
        absolute_url: string;
        location?: { name?: string } | null;
        location_type?: string;
        first_published_at?: string;
        created_at?: string;
        content_plain?: string;
        content?: string;
        offices?: { name?: string; location?: { name?: string } | null }[];
      }[];
      const { status, data } = await getJsonStatus<G>(`https://api.gem.com/job_board/v0/${slug}/job_posts/`);
      return {
        status,
        company: null,
        jobs: (Array.isArray(data) ? data : []).map((j) => ({
          id: String(j.id),
          title: j.title,
          url: j.absolute_url,
          location: j.location?.name || (j.offices ?? []).map((o) => o.location?.name || o.name || "").filter(Boolean).join("; "),
          remoteFlag: j.location_type === "remote" ? true : null,
          postedAt: j.first_published_at ?? j.created_at ?? null,
          text: j.content_plain ? truncate(j.content_plain, 20_000) : html(j.content),
        })),
      };
    }
  }
}

// ---------------------------------------------------------------- keeping the relevant ones

/** Hiring systems format dates differently ("2026-11-16 19:51:50 UTC", ISO, epoch ms). */
export function parseDate(s: string | null): number {
  if (!s) return NaN;
  for (const v of [s, s.replace(" UTC", "Z").replace(" ", "T"), `${s.replace(" ", "T")}Z`]) {
    const t = Date.parse(v);
    if (Number.isFinite(t)) return t;
  }
  return NaN;
}

function prettySlug(slug: string): string {
  return slug
    .split("|")[0]
    .replace(/[-_]+/g, " ")
    .replace(/\b(inc|llc|ltd|careers|jobs|hq)\b/gi, "")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

// ---------------------------------------------------------------- discovery

interface BoardRef {
  provider: Provider;
  slug: string;
  companyId: number | null;
  name: string | null;
}

/** Boards linked from posts and company websites we already know about. */
function boardsFromData(): BoardRef[] {
  const conn = db();
  const out = new Map<string, BoardRef>();
  const add = (provider: Provider, slug: string, companyId: number | null, name: string | null) => {
    const key = `${provider}:${slug.toLowerCase()}`;
    if (!out.has(key) || (companyId && !out.get(key)!.companyId)) out.set(key, { provider, slug, companyId, name });
  };
  const jobs = conn
    .prepare(
      `SELECT j.company_id, j.apply_url, j.url, j.text, c.name FROM jobs j JOIN companies c ON c.id = j.company_id WHERE j.closed_at IS NULL AND j.source NOT IN (${BOARD_SOURCES.map((s) => `'${s}'`).join(",")})`,
    )
    .all() as { company_id: number; apply_url: string | null; url: string | null; text: string | null; name: string }[];
  for (const j of jobs) for (const b of boardsIn(`${j.apply_url ?? ""} ${j.url ?? ""} ${j.text ?? ""}`)) add(b.provider, b.slug, j.company_id, j.name);
  const sites = conn.prepare("SELECT key, note FROM source_checks WHERE source = 'site' AND ok = 1 AND note IS NOT NULL").all() as { key: string; note: string }[];
  for (const s of sites) {
    let parsed: { boards?: { provider: Provider; slug: string }[] } = {};
    try {
      parsed = JSON.parse(s.note);
    } catch {
      continue;
    }
    const company = conn.prepare("SELECT id, name FROM companies WHERE domain = ?").get(s.key) as { id: number; name: string } | undefined;
    for (const b of parsed.boards ?? []) add(b.provider, b.slug, company?.id ?? null, company?.name ?? null);
  }
  return [...out.values()];
}

/**
 * Reads each company website (home, careers, jobs) once a week for job-board links and a hiring inbox:
 * companies with an open role, and the YC startups ColdDoor knows with or without one (their own
 * careers pages are how it follows them).
 */
export async function scanCompanySites(
  log: RunLogger,
  { maxSites = 1500, companyIds }: { maxSites?: number; companyIds?: number[] } = {},
): Promise<{ scanned: number; boards: number; inboxes: number }> {
  const conn = db();
  const companies = (
    companyIds?.length
      ? conn.prepare(`SELECT c.* FROM companies c WHERE c.domain IS NOT NULL AND c.id IN (${companyIds.map(() => "?").join(",")})`).all(...companyIds)
      : conn
          .prepare(
            `SELECT c.* FROM companies c WHERE c.domain IS NOT NULL
               AND (c.batch IS NOT NULL OR EXISTS (SELECT 1 FROM jobs j WHERE j.company_id = c.id AND j.closed_at IS NULL))
             ORDER BY COALESCE(c.ai_score, c.best_score, 0) DESC`,
          )
          .all()
  ) as CompanyRow[];
  const due = companies.filter((c) => !checkedWithinDays("site", c.domain!, 7)).slice(0, maxSites);
  log(`Scanning ${due.length} company websites for job boards and hiring inboxes (each re-checked weekly)…`);
  let boards = 0;
  let inboxes = 0;
  let done = 0;
  await pool(due, 8, async (c) => {
    const domain = c.domain!;
    const found = new Map<string, { provider: Provider; slug: string }>();
    const emails = new Set<string>();
    const postings = new Map<string, PostingLike>();
    let anyOk = false;
    const started = now();
    for (const path of ["", "/careers", "/jobs"]) {
      if (!(await robotsAllows(domain, path || "/"))) continue;
      const r = await getText(`https://${domain}${path}`, { timeoutMs: 8000, maxBytes: 800_000 });
      if (!r.ok) continue;
      anyOk = true;
      for (const b of boardsIn(`${r.finalUrl} ${r.text}`)) found.set(`${b.provider}:${b.slug.toLowerCase()}`, b);
      for (const e of extractEmails(r.text)) if (e.endsWith(`@${domain}`)) emails.add(e);
      for (const p of jobPostingsIn(r.text, r.finalUrl)) postings.set(p.id, p);
      if (found.size) break; // the careers page usually links the board
    }
    // Openings the careers page itself publishes as schema.org JobPosting (Google for Jobs markup).
    if (postings.size) {
      const board = `careers:${domain}`;
      for (const p of postings.values()) {
        if (!wantsTitle(p.title)) continue;
        const t = parseDate(p.postedAt);
        if (Number.isFinite(t) && (Date.now() - t) / 86_400_000 > 45) continue;
        const pl = wantsPlace(p);
        if (!pl.keep) continue;
        upsertJob({
          source: "careers",
          source_id: `${domain}:${p.id}`.slice(0, 300),
          company_id: c.id,
          title: truncate(p.title, 200),
          location: truncate(p.location, 160) || null,
          remote: pl.remote,
          visa: visaLabel(p.text),
          salary: p.salary,
          experience: experienceAsk(p.text),
          url: p.url,
          apply_url: p.url,
          text: truncate(p.text, 6000),
          posted_at: Number.isFinite(t) ? new Date(t).toISOString() : null,
          contact_emails: [],
          poster: null,
          board,
        });
      }
      closeUnseen({ board }, started);
    }
    markChecked("site", domain, anyOk, JSON.stringify({ boards: [...found.values()], emails: [...emails].slice(0, 10) }));
    boards += found.size;
    // A hiring inbox makes a company reachable when no founder email is known yet.
    const reachable = conn.prepare("SELECT 1 FROM people WHERE company_id = ? AND email_status IN ('public','site','verified')").get(c.id);
    const inbox = [...emails].find((e) => isGenericEmail(e) && /^(jobs|careers|hiring|founders|talent|recruiting|team|hello)@/.test(e));
    if (!reachable && inbox) {
      inboxes += conn
        .prepare("INSERT OR IGNORE INTO people (company_id, full_name, title, email, email_status, email_source, is_founder) VALUES (?, ?, 'Team inbox', ?, 'site', ?, 0)")
        .run(c.id, `${c.name} hiring inbox`, inbox, `Listed on ${domain}`).changes;
    }
    done++;
    if (done % 100 === 0) log(`  ${done}/${due.length} sites scanned, ${boards} job boards found`);
  });
  return { scanned: due.length, boards, inboxes };
}

// ---------------------------------------------------------------- collecting

const BOARD_SOURCES: JobSource[] = [
  "greenhouse",
  "lever",
  "ashby",
  "workable",
  "recruitee",
  "smartrecruiters",
  "breezy",
  "keka",
  "zohorecruit",
  "personio",
  "workday",
  "teamtailor",
  "bamboohr",
  "rippling",
  "gem",
  "jobvite",
  "pinpoint",
  "comeet",
  "join",
  "manatal",
  "jazzhr",
];

/** Stored job id for a board posting (Workday boards are keyed by tenant alone). */
const sourceIdFor = (provider: Provider, slug: string, id: string) => `${(provider === "workday" ? slug.split("|")[0] : slug).toLowerCase()}:${id}`;
export const ATS_SOURCES = BOARD_SOURCES;

/**
 * The whole search has 45 minutes on GitHub and is saved at its end, so one that's cut off keeps nothing: on
 * 25 Dec 2026 8,055 boards were due at once, many of them on systems that may only be asked slowly.
 */
const BOARDS_FOR = 18 * 60_000;
/** …and between two daily runs: those with roles are about 1,250, a third of them each hour. */
const BETWEEN_FOR = 5 * 60_000;

export interface BoardsRound {
  maxAgeDays?: number;
  /** no further board is begun after this long */
  forMs?: number;
  /** between two daily runs: only the boards with roles for somebody here, each when its turn comes (BOARD_HOURS) */
  between?: boolean;
  /** tests bring their own */
  read?: typeof readBoard;
}

export async function collectCompanyBoards(log: RunLogger, { maxAgeDays = 30, between = false, forMs = between ? BETWEEN_FOR : BOARDS_FOR, read = readBoard }: BoardsRound = {}): Promise<{ boards: number; withJobs: number; jobs: number }> {
  // The seed list is large (~400 KB), so it loads only when a refresh runs, not with every page.
  const seed = (await import("./ats-seed.json")).default as { known: Record<string, string[]>; probe: string[]; names: Record<string, string> };
  const names = seed.names;
  const refs = new Map<string, BoardRef>();
  const add = (r: BoardRef) => {
    const key = `${r.provider}:${r.slug.toLowerCase()}`;
    if (!refs.has(key) || (r.companyId && !refs.get(key)!.companyId)) refs.set(key, r);
  };
  for (const [provider, slugs] of Object.entries(seed.known) as [Provider, string[]][]) for (const slug of slugs) add({ provider, slug, companyId: null, name: names[slug.toLowerCase()] ?? null });
  for (const r of boardsFromData()) add(r);

  // Slugs whose provider we don't know yet: try Greenhouse, Lever and Ashby once, then remember (re-tried monthly).
  const toProbe: BoardRef[] = [];
  for (const slug of between ? [] : (seed.probe as string[])) {
    for (const provider of ["greenhouse", "lever", "ashby"] as Provider[]) {
      const key = `${provider}:${slug.toLowerCase()}`;
      if (refs.has(key)) continue;
      const c = lastChecked("atsprobe", key);
      if (c && Date.now() - Date.parse(c.checked_at) < 30 * 86_400_000) {
        if (c.ok) add({ provider, slug, companyId: null, name: names[slug.toLowerCase()] ?? null });
        continue;
      }
      toProbe.push({ provider, slug, companyId: null, name: names[slug.toLowerCase()] ?? null });
    }
  }
  if (toProbe.length) log(`Probing ${toProbe.length} board names once to learn which hiring system each company uses…`);

  // Boards that answered "not found" recently are skipped (re-checked weekly), and boards that
  // had no relevant roles last time are read every third day: most of the ~10,000 boards are
  // US companies with nothing in India, and this keeps the morning run short.
  let quietSkipped = 0;
  const last = new Map<BoardRef, string>(); // when it was read; "": never
  const had = new Set<BoardRef>();
  const all = [...refs.values()].filter((r) => {
    const key = `${r.provider}:${r.slug.toLowerCase()}`;
    const c = lastChecked("atsboard", key);
    if (c && !c.ok && Date.now() - Date.parse(c.checked_at) < 7 * 86_400_000) return false;
    const q = lastChecked("atsquiet", key);
    if (q && q.ok && Date.now() - Date.parse(q.checked_at) < 3 * 86_400_000) {
      quietSkipped++;
      return false;
    }
    if (q && !q.ok) had.add(r);
    // a few minutes early counts, as the runs don't start at the same minute every time
    if (between && !(q && !q.ok && Date.now() - Date.parse(c?.checked_at ?? "") > BOARD_HOURS[q.note === "hot" ? "hot" : "warm"] * 3_600_000 - 10 * 60_000)) return false;
    last.set(r, c?.checked_at ?? "");
    return true;
  });
  all.sort((a, b) => Number(had.has(b)) - Number(had.has(a)) || last.get(a)!.localeCompare(last.get(b)!));
  if (quietSkipped && !between) log(`Skipping ${quietSkipped} boards that had no relevant roles in the last 3 days (read again every third day)`);
  if (between && !all.length) return { boards: 0, withJobs: 0, jobs: 0 };
  log(`Reading ${all.length} company job boards${toProbe.length ? ` (+${toProbe.length} probes)` : ""}…`);

  let withJobs = 0;
  let jobsKept = 0;
  let done = 0;
  let begun = 0;
  const until = Date.now() + forMs;
  const companyCache = new Map<string, number>();
  const work = [...all.map((r) => ({ r, probe: false })), ...toProbe.map((r) => ({ r, probe: true }))];
  await pool(work, 8, async ({ r, probe }) => {
    if (Date.now() > until) return;
    begun++;
    const key = `${r.provider}:${r.slug.toLowerCase()}`;
    const res = await read(r, { maxAgeDays, companyCache, requireJobs: probe });
    if (res.status === 429) return; // the site asked us to slow down: try again next run, close nothing
    if (probe) {
      markChecked("atsprobe", key, res.status === 200 && res.total > 0);
      if (!(res.status === 200 && res.total > 0)) return;
    }
    markChecked("atsboard", key, res.status === 200, r.name);
    if (res.status !== 200) return;
    // remember quiet boards (no relevant roles) so they're read every third day instead of daily
    markChecked("atsquiet", key, res.kept === 0 && !res.touched, moodOf(res));
    if (res.kept) {
      withJobs++;
      jobsKept += res.kept;
    }
    done++;
    if (done % 100 === 0) log(`  ${done}/${work.length} boards read · ${withJobs} with relevant openings (${jobsKept} roles)`);
  });
  if (begun < work.length) log(`Time's up for boards: ${work.length - begun} wait for the next ${between ? "look" : "daily run"}, first in line after the ones with roles`);
  return { boards: Math.min(begun, all.length), withJobs, jobs: jobsKept };
}

export interface BoardRead {
  status: number;
  /** every opening the board lists */
  total: number;
  /** relevant ones stored: recent, the work somebody here looks for, and open to them (lib/relevance/asking.ts) */
  kept: number;
  /** …of those, posted in the last week */
  recent: number;
  /** openings already stored that were only marked as still open */
  touched: boolean;
  companyId: number | null;
}

/**
 * Systems whose own pages know the posting day better than their feed: Breezy's feed gives the day an opening was
 * last put up; Pinpoint's, JOIN's, JazzHR's and now and then Comeet's give none at all.
 */
const DATED_ON_PAGE = new Set<Provider>(["breezy", "pinpoint", "join", "jazzhr", "comeet"]);
const PAGES_A_READ = 15;
/**
 * The posting day from the opening's own page (schema.org's datePosted, what the employer tells search
 * engines), where the feed has none or may have a later one. Only an earlier day is taken, each page is opened
 * once in thirty days, and one that can't be read changes nothing: no day is ever made up.
 */
export async function firstPosted(provider: Provider, slug: string, jobs: BoardJob[]): Promise<void> {
  if (!DATED_ON_PAGE.has(provider)) return;
  const due = jobs.filter((j) => (provider === "breezy" ? Number.isFinite(parseDate(j.postedAt)) : !j.postedAt) && !checkedWithinDays("posted", sourceIdFor(provider, slug, j.id), 30)).slice(0, PAGES_A_READ);
  await pool(due, 2, async (j) => {
    if (!(await mayRead(j.url))) return;
    const page = await getText(j.url, { timeoutMs: 15_000, maxBytes: 3_000_000 });
    if (!page.ok) return;
    markChecked("posted", sourceIdFor(provider, slug, j.id), true);
    const said = parseDate(jobPostingsIn(page.text, j.url)[0]?.postedAt ?? null);
    if (Number.isFinite(said) && said <= Date.now() + 86_400_000 && (!j.postedAt || said < parseDate(j.postedAt) - 86_400_000)) (j.postedAt = new Date(said).toISOString()), (j.posted = "page");
  });
}

/**
 * Reads one board, stores its relevant openings and closes the ones it no longer lists.
 * A board that fails (or asks us to slow down) changes nothing. With requireJobs, an empty
 * board isn't stored either (a probe of a slug that may not exist there).
 */
export async function readBoard(
  r: { provider: Provider; slug: string; companyId: number | null; name: string | null; domain?: string | null },
  { maxAgeDays, companyCache, requireJobs = false }: { maxAgeDays: number; companyCache: Map<string, number>; requireJobs?: boolean },
): Promise<BoardRead> {
  const key = `${r.provider}:${r.slug.toLowerCase()}`;
  const started = now();
  let res: BoardResult;
  try {
    res = await fetchBoard(r.provider, r.slug);
  } catch {
    res = { status: 0, company: null, jobs: [] };
  }
  const out: BoardRead = { status: res.status, total: res.jobs.length, kept: 0, recent: 0, touched: false, companyId: r.companyId };
  if (res.status !== 200 || (requireJobs && res.jobs.length === 0)) return out;
  for (const j of res.jobs) if (j.touchOnly) touchJob(r.provider, sourceIdFor(r.provider, r.slug, j.id));
  out.touched = res.jobs.some((j) => j.touchOnly);
  const kept = res.jobs.filter((j) => {
    if (j.touchOnly || !j.title || !wantsTitle(j.title)) return false;
    const t = parseDate(j.postedAt);
    // a board only lists open roles, so an undated one (Zoho) counts from when we first saw it
    if (Number.isFinite(t) && (Date.now() - t) / 86_400_000 > maxAgeDays) return false;
    return wantsPlace(j).keep;
  });
  if (kept.length) {
    let companyId = r.companyId ?? companyCache.get(key) ?? null;
    if (!companyId) {
      let name = r.name ?? res.company;
      if (!name && r.provider === "greenhouse") {
        const info = await getJsonStatus<{ name?: string }>(`https://boards-api.greenhouse.io/v1/boards/${r.slug}`);
        name = info.data?.name ?? null;
      }
      companyId = upsertCompany({
        name: truncate(name || prettySlug(r.slug), 80),
        ...(r.domain ? { website: `https://${r.domain}`, domain: r.domain } : {}),
      });
      companyCache.set(key, companyId);
    }
    out.companyId = companyId;
    await firstPosted(r.provider, r.slug, kept);
    for (const j of kept) {
      const p = wantsPlace(j);
      upsertJob({
        source: r.provider,
        source_id: sourceIdFor(r.provider, r.slug, j.id),
        company_id: companyId,
        title: truncate(titled(j.title, j.text), 200),
        location: truncate(j.location || "", 160) || null,
        remote: p.remote,
        visa: visaLabel(j.text),
        salary: null,
        experience: j.experience ?? experienceAsk(j.text),
        url: j.url,
        apply_url: j.url,
        text: truncate(j.text, 6000),
        posted_at: Number.isFinite(parseDate(j.postedAt)) ? new Date(parseDate(j.postedAt)).toISOString() : null,
        contact_emails: [],
        poster: null,
        board: key,
      });
      if (j.posted === "page" && j.postedAt) postedBefore(r.provider, sourceIdFor(r.provider, r.slug, j.id), new Date(parseDate(j.postedAt)).toISOString());
    }
    out.kept = kept.length;
    out.recent = kept.filter((j) => Date.now() - parseDate(j.postedAt) < 7 * 86_400_000).length;
  }
  closeUnseen({ board: key }, started);
  return out;
}
