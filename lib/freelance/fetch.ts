/**
 * Readers for the freelance sources that allow it (lib/freelance/sources.ts): one request each per
 * pass, at most as often as each source asks. What comes back is a third party's text: it's kept
 * as plain text, shown as text, and never followed as an instruction.
 */

import { readBody, UA } from "../http";
import { asking, feedsFor, industriesFor, jobicyPlaces, searchHomes, searchWords } from "../relevance/asking";

export interface Budget {
  min: number | null;
  max: number | null;
  currency: string | null;
  /** hour, day, week, month, year or project, as the post says */
  period: string | null;
}

export interface Found {
  source: string;
  /** the source's own id for it */
  externalId: string;
  /** the listing on the source's own site (every listing links back there) */
  url: string;
  /** where to apply, when the source gives a separate link */
  applyUrl: string | null;
  title: string;
  client: string;
  /** plain text, shortened */
  text: string;
  postedAt: string | null;
  expiresAt: string | null;
  /** the kind of work as the source labels it (Contractor, Contract, Part Time…) */
  employment: string;
  tags: string[];
  location: string;
  /** every country or region the source lists it as open to, when it lists them apart ("Remote · 52 countries" names none) */
  places?: string[];
  /** only when the post gives one; never estimated */
  budget: Budget | null;
}

const TEXT_MAX = 4000;
const MOST = 40_000_000; // bytes of one answer

/** Tests point every source at a local stand-in: https://host/path → $BASE/host/path. */
export function address(url: string): string {
  const base = process.env.COLDDOOR_FREELANCE_TEST_BASE?.trim();
  if (!base) return url;
  const u = new URL(url);
  return `${base}/${u.host}${u.pathname}${u.search}`;
}

/** What went wrong with a source, as a short code that's safe for the public run log. */
export type SourceCode = `http_${number}` | "rate_limited" | "timeout" | "network" | "format" | "not_ready" | "other";

export class SourceError extends Error {
  constructor(
    message: string,
    readonly code: SourceCode,
    /** how long the source asks to be left alone (its Retry-After) */
    readonly retryAfterMs: number | null = null,
  ) {
    super(message);
  }
}

export function sourceCode(err: unknown): SourceCode {
  if (err instanceof SourceError) return err.code;
  if (err instanceof SyntaxError) return "format";
  const text = err instanceof Error ? `${err.name} ${err.message} ${(err.cause as Error | undefined)?.message ?? ""}` : "";
  if (/TimeoutError|timed? ?out/i.test(text)) return "timeout";
  if (/fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|socket|network/i.test(text)) return "network";
  return "other";
}

/** Retry-After in seconds or as a date; between a minute and a day. */
export function retryAfter(value: string | null, at = Date.now()): number | null {
  if (!value?.trim()) return null;
  const ms = /^\d+$/.test(value.trim()) ? Number(value) * 1000 : Date.parse(value) - at;
  return Number.isFinite(ms) ? Math.min(86_400_000, Math.max(60_000, ms)) : null;
}

/** `body`: posted as JSON. A long thread takes its time: `timeoutMs`. */
export async function get(url: string, kind: "json" | "text", { body, timeoutMs = 25_000 }: { body?: object; timeoutMs?: number } = {}): Promise<unknown> {
  const host = new URL(url).host; // all an error ever names: some addresses hold a key
  const r = await fetch(address(url), {
    headers: { "User-Agent": UA, Accept: kind === "json" ? "application/json" : "application/rss+xml, text/xml", ...(body && { "content-type": "application/json" }) },
    ...(body && { method: "POST", body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (r.status === 429) throw new SourceError(`${host} asks to be read less often`, "rate_limited", retryAfter(r.headers.get("retry-after")));
  if (!r.ok) throw new SourceError(`${host} answered ${r.status}`, `http_${r.status}`, r.status === 503 ? retryAfter(r.headers.get("retry-after")) : null);
  const { text, whole } = await readBody(r, MOST);
  if (!whole) throw new SourceError(`${host} sent more than ColdDoor reads`, "format");
  return kind === "json" ? JSON.parse(text) : text;
}

/** Between two requests to the same site (none when tests stand in for it). */
export const pauseFor = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, process.env.COLDDOOR_FREELANCE_TEST_BASE ? 0 : ms));

/** Jobicy asks automated readers to keep off the start of the hour: waits until its first minute is over. */
export async function offTheHour(at = new Date()): Promise<void> {
  const s = at.getUTCMinutes() * 60 + at.getUTCSeconds();
  const left = s < 75 ? 75 - s : s > 3585 ? 3675 - s : 0;
  if (left && !process.env.COLDDOOR_FREELANCE_TEST_BASE) await new Promise((r) => setTimeout(r, left * 1000));
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", "#x27": "'", "#x2F": "/", "#47": "/" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (ENTITIES[e] !== undefined) return ENTITIES[e];
    if (/^#x/i.test(e)) return String.fromCodePoint(parseInt(e.slice(2), 16) || 32);
    if (/^#\d/.test(e)) return String.fromCodePoint(Number(e.slice(1)) || 32);
    return m;
  });
}

/** HTML to plain text: tags dropped (breaks kept as line ends), entities decoded, spaces tidied. */
export function plainText(html: string, max = TEXT_MAX): string {
  const text = decodeEntities(
    String(html ?? "")
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<(br|\/p|\/li|\/div|\/h\d)\s*\/?>/gi, "\n")
      .replace(/<p[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export const iso = (v: unknown): string | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : /^\d+$/.test(String(v)) ? Number(v) : NaN;
  const t = Number.isFinite(n) ? (n < 1e12 ? n * 1000 : n) : Date.parse(String(v));
  return Number.isFinite(t) && t > 0 ? new Date(t).toISOString() : null;
};
const money = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
export const budget = (min: unknown, max: unknown, currency: unknown, period: unknown): Budget | null => {
  const lo = money(min);
  const hi = money(max);
  if (lo === null && hi === null) return null;
  const p = String(period ?? "").toLowerCase();
  const per = /hour/.test(p) ? "hour" : /day/.test(p) ? "day" : /week/.test(p) ? "week" : /month/.test(p) ? "month" : /year|annual/.test(p) ? "year" : /project|fixed/.test(p) ? "project" : null;
  return { min: lo, max: hi, currency: currency ? String(currency).toUpperCase().slice(0, 3) : null, period: per };
};
export const words = (xs: unknown): string[] =>
  (Array.isArray(xs) ? xs : [])
    .map((x) => String(x ?? "").replace(/-/g, " ").trim())
    .filter(Boolean)
    .slice(0, 12);
export const httpUrl = (v: unknown): string | null => {
  try {
    const u = new URL(String(v ?? ""));
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
};

// ---------------------------------------------------------------- Himalayas

interface HimalayasJob {
  title?: string;
  excerpt?: string;
  description?: string;
  companyName?: string;
  employmentType?: string;
  categories?: string[];
  guid?: string;
  applicationLink?: string;
  minSalary?: number | null;
  maxSalary?: number | null;
  currency?: string;
  salaryPeriod?: string;
  locationRestrictions?: string[];
  pubDate?: number;
  expiryDate?: number;
}

/** The most requests a read makes of Himalayas for client work: under a minute, one a second (it allows 60 a minute). */
const HIMALAYAS_ASKS = 48;
/** What it answers a request with, and how far back is worth reading: a workspace keeps 30 days. */
const HIMALAYAS_PAGE = 20;
const HIMALAYAS_DAYS = 30;

/**
 * Contract work, newest first and page by page: for each title people look for, what's open worldwide and
 * what's open to their own countries. First the first page of every search, then the next ones of those that
 * have more: until 29 Dec 2026 only first pages were read, 20 of the 150 to 180 there were for a word. Part-time
 * employment isn't client work, so it isn't asked for (its documentation: one country a request, `ai_training=hide`
 * leaves out paid work on training data). Until 24 Dec 2026 it was asked once for the newest twenty of
 * every profession, and nearly all of those were somebody else's work. That is still asked first, before
 * the titles, while it isn't known what somebody looks for (their database never answered yet).
 */
export async function fromHimalayas(): Promise<Found[]> {
  const a = asking();
  const out = new Map<string, Found>();
  const scopes: Record<string, string>[] = [{ worldwide: "true" }, ...searchHomes(2).map((country) => ({ country }))];
  const everything = a.unsaid ? (a.unplaced ? [{ worldwide: "true" }, {}] : scopes) : [];
  // the two widest words first: most developers' contracts have one of them in their title
  const broad = a.fields.includes("software") ? ["developer", "engineer"] : [];
  const terms = [...new Set([...broad, ...searchWords(8)])];
  const asks: { ask: Record<string, string>; page: number }[] = [...everything, ...terms.flatMap((q) => scopes.map((scope) => ({ q, ...scope })))].map((ask) => ({ ask: { ...ask, employment_type: "Contractor" }, page: 1 }));
  // "freelance" is a word of the post there, not a kind of employment
  if (broad.length) for (const scope of scopes) asks.push({ ask: { q: "freelance developer", ...scope }, page: 1 });
  const oldest = Date.now() / 1000 - HIMALAYAS_DAYS * 86_400;
  for (let n = 0; n < Math.min(asks.length, HIMALAYAS_ASKS); n++) {
    if (n) await pauseFor(1050);
    const { ask, page } = asks[n];
    const params = new URLSearchParams({ ...ask, sort: "recent", page: String(page), ...(a.training ? {} : { ai_training: "hide" }) });
    let data: { jobs?: HimalayasJob[]; totalCount?: number };
    try {
      data = (await get(`https://himalayas.app/jobs/api/search?${params}`, "json")) as typeof data;
    } catch (err) {
      if (!out.size) throw err;
      break; // what came before it counts; the next read goes on
    }
    const got = data.jobs ?? [];
    if (got.length && page * HIMALAYAS_PAGE < (data.totalCount ?? 0) && (got.at(-1)?.pubDate ?? 0) > oldest) asks.push({ ask, page: page + 1 });
    for (const j of got) {
      const url = httpUrl(j.guid);
      if (!url || !j.title || out.has(url)) continue;
      const places = (j.locationRestrictions ?? []).filter((x) => typeof x === "string" && x.trim());
      out.set(url, {
        source: "himalayas",
        externalId: url,
        url,
        applyUrl: httpUrl(j.applicationLink),
        title: plainText(j.title, 200),
        client: plainText(j.companyName ?? "", 120),
        text: plainText(`${j.excerpt ?? ""}\n\n${j.description ?? ""}`),
        postedAt: iso(j.pubDate),
        expiresAt: iso(j.expiryDate),
        employment: j.employmentType ?? ask.employment_type ?? "",
        tags: words(j.categories),
        location: places.length > 3 ? `Remote · ${places.length} countries` : places.join(", ") || "Anywhere",
        ...(places.length > 3 ? { places } : {}),
        budget: budget(j.minSalary, j.maxSalary, j.currency, j.salaryPeriod),
      });
    }
  }
  return [...out.values()];
}

// ---------------------------------------------------------------- Jobicy

export interface JobicyJob {
  id?: number | string;
  url?: string;
  jobTitle?: string;
  companyName?: string;
  jobIndustry?: string[];
  jobType?: string[];
  jobGeo?: string;
  jobLevel?: string;
  jobExcerpt?: string;
  jobDescription?: string;
  pubDate?: string;
  expiryDate?: string;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryPeriod?: string;
}

/** One request to Jobicy's API: the newest hundred of this kind, in the categories and places of the people ColdDoor looks for. */
export async function jobicyList(type: "contract" | "full-time" | "part-time"): Promise<JobicyJob[]> {
  const a = asking();
  const places = jobicyPlaces(a);
  const params = new URLSearchParams({ count: "100", type, ...(a.fields.length ? { industry: industriesFor(a).join(",") } : {}), ...(places ? { geo: places.join(",") } : {}) });
  return ((await get(`https://jobicy.com/api/jobs?${params}`, "json")) as { jobs?: JobicyJob[] }).jobs ?? [];
}

export async function fromJobicy(): Promise<Found[]> {
  await offTheHour();
  return (await jobicyList("contract")).flatMap((j) => {
    const url = httpUrl(j.url);
    if (!url || !j.jobTitle || j.id === undefined) return [];
    return [
      {
        source: "jobicy",
        externalId: String(j.id),
        url,
        applyUrl: null, // Jobicy asks that Apply goes to its job page
        title: plainText(j.jobTitle, 200),
        client: plainText(j.companyName ?? "", 120),
        text: plainText(`${j.jobExcerpt ?? ""}\n\n${j.jobDescription ?? ""}`),
        postedAt: iso(j.pubDate),
        expiresAt: iso(j.expiryDate),
        employment: (j.jobType ?? []).join(", "),
        tags: words(j.jobIndustry),
        location: j.jobGeo ?? "",
        budget: budget(j.salaryMin, j.salaryMax, j.salaryCurrency, j.salaryPeriod),
      },
    ];
  });
}

// ---------------------------------------------------------------- Remote OK

interface RemoteOkJob {
  id?: string | number;
  url?: string;
  position?: string;
  company?: string;
  description?: string;
  date?: string;
  tags?: string[];
  location?: string;
  salary_min?: number;
  salary_max?: number;
  legal?: string;
}

export async function fromRemoteOk(): Promise<Found[]> {
  const data = (await get("https://remoteok.com/api", "json")) as RemoteOkJob[];
  return (Array.isArray(data) ? data : []).flatMap((j) => {
    if (j.legal !== undefined) return []; // the first entry is Remote OK's terms
    const url = httpUrl(j.url);
    if (!url || !j.position || j.id === undefined) return [];
    const tags = words(j.tags);
    const kind = tags.find((t) => /^(contract|contractor|freelance|part time|consulting)$/i.test(t)) ?? "";
    return [
      {
        source: "remoteok",
        externalId: String(j.id),
        url,
        applyUrl: null, // Remote OK asks for a link back to its own page
        title: plainText(j.position, 200),
        client: plainText(j.company ?? "", 120),
        text: plainText(j.description ?? ""),
        postedAt: iso(j.date),
        expiresAt: null,
        employment: kind,
        tags,
        location: j.location ?? "",
        budget: budget(j.salary_min, j.salary_max, "USD", "year"),
      },
    ];
  });
}

// ---------------------------------------------------------------- We Work Remotely (RSS)

const tag = (item: string, name: string) => {
  const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(item);
  return m ? decodeEntities(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).trim() : "";
};

/** Its feeds of the categories people here look for; the one of everything only while somebody hasn't said. */
export async function fromWeWorkRemotely(): Promise<Found[]> {
  const a = asking();
  const feeds = [...(a.unsaid || !a.fields.length ? ["remote-jobs"] : []), ...feedsFor(a).map((f) => `categories/${f}`)];
  const out = new Map<string, Found>();
  for (const [n, feed] of feeds.entries()) {
    if (n) await pauseFor(500);
    for (const f of parseWeWorkRemotely(String(await get(`https://weworkremotely.com/${feed}.rss`, "text")))) if (!out.has(f.externalId)) out.set(f.externalId, f);
  }
  return [...out.values()];
}
export function parseWeWorkRemotely(xml: string): Found[] {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, item]) => {
    const url = httpUrl(tag(item, "link") || tag(item, "guid"));
    const full = tag(item, "title");
    if (!url || !full) return [];
    const cut = full.indexOf(": ");
    return [
      {
        source: "weworkremotely",
        externalId: url,
        url,
        applyUrl: null, // links go back to We Work Remotely
        title: plainText(cut > 0 ? full.slice(cut + 2) : full, 200),
        client: plainText(cut > 0 ? full.slice(0, cut) : "", 120),
        text: plainText(tag(item, "description")),
        postedAt: iso(tag(item, "pubDate")),
        expiresAt: iso(tag(item, "expires_at")),
        employment: tag(item, "type"),
        tags: tag(item, "skills")
          .split(/,\s*|\s+and\s+/)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 12),
        location: tag(item, "region"),
        budget: null,
      },
    ];
  });
}

// ---------------------------------------------------------------- WordPress Jobs and the Python Job Board (RSS)

/** What kind of work a post names in its own words, when its feed has no field for it. */
const saysKind = (s: string): string => (/\bfreelanc\w*|\bproject[- ]based\b|\bone[- ]off\b/i.test(s) ? "Freelance" : /\bcontract(?:or)?\b|\bpaid project\b/i.test(s) ? "Contract" : /\bpart[- ]time\b/i.test(s) ? "Part-time" : /\bfull[- ]time\b|\bpermanent\b/i.test(s) ? "Full-time" : "");

/** jobs.wordpress.net: site owners who need something built or fixed. Its public feed, the newest ten; robots.txt allows it. */
export const fromWordPressJobs = async (): Promise<Found[]> => parsePlainRss(String(await get("https://jobs.wordpress.net/feed/", "text")), "wordpress");
/** python.org/jobs: the Python community's own board. Its public feed, the newest twenty, without dates; robots.txt allows it. */
export const fromPythonJobs = async (): Promise<Found[]> => parsePlainRss(String(await get("https://www.python.org/jobs/feed/rss/", "text")), "pythonorg");

export function parsePlainRss(xml: string, source: "wordpress" | "pythonorg"): Found[] {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, item]) => {
    const url = httpUrl(tag(item, "link") || tag(item, "guid"));
    const full = plainText(tag(item, "title"), 200);
    if (!url || !full) return [];
    const text = plainText(tag(item, "content:encoded") || tag(item, "description"));
    // "Backend Engineer, Data Pipelines, Adanos Software GmbH": the last part is who posts it
    const cut = source === "pythonorg" ? full.lastIndexOf(", ") : -1;
    const place = source === "pythonorg" ? (text.split("\n")[0] ?? "").slice(0, 90) : (/\bLocation:\s*([^\n|]{2,80})/i.exec(text)?.[1] ?? "").trim();
    return [{ source, externalId: url, url, applyUrl: null, title: cut > 0 ? full.slice(0, cut) : full, client: cut > 0 ? full.slice(cut + 2) : "", text, postedAt: iso(tag(item, "pubDate")), expiresAt: null, employment: saysKind(`${full}\n${text.slice(0, 1500)}`), tags: [], location: place, budget: null }];
  });
}

// ---------------------------------------------------------------- Hacker News

interface HnHit {
  objectID: string;
  title: string;
  created_at_i: number;
  num_comments?: number;
}
interface HnItem {
  id: number;
  text?: string | null;
  created_at_i?: number;
  author?: string;
  children?: HnItem[];
}

const ALGOLIA = "https://hn.algolia.com/api/v1";

async function newestThread(query: string, title: RegExp, extra = ""): Promise<HnHit | null> {
  const data = (await get(`${ALGOLIA}/search_by_date?tags=story${extra}&query=${encodeURIComponent(query)}&hitsPerPage=10`, "json")) as { hits?: HnHit[] };
  const hits = (data.hits ?? []).filter((h) => title.test(h.title ?? ""));
  if (!hits.length) return null;
  // the newest month; two threads for one month: the busier one
  const month = (h: HnHit) => /\(([^)]+)\)/.exec(h.title)?.[1] ?? "";
  hits.sort((a, b) => b.created_at_i - a.created_at_i);
  const same = hits.filter((h) => month(h) === month(hits[0]));
  return same.sort((a, b) => (b.num_comments ?? 0) - (a.num_comments ?? 0))[0];
}

/** The posts in a monthly thread that ask for contract, freelance, part-time or consulting work. */
function hnPosts(thread: HnItem, keep: (first: string) => string | null): Found[] {
  return (thread.children ?? []).flatMap((c) => {
    if (!c.text || !c.id) return [];
    const text = plainText(c.text);
    const first = text.split("\n")[0].trim();
    const employment = keep(first);
    if (employment === null) return [];
    const parts = first.split("|").map((s) => s.trim()).filter(Boolean);
    const url = `https://news.ycombinator.com/item?id=${c.id}`;
    return [
      {
        source: "hn",
        externalId: String(c.id),
        url,
        applyUrl: null, // the post says how
        title: (parts.length > 1 ? parts.slice(0, 3).join(" · ") : first).slice(0, 200),
        client: parts.length > 1 ? parts[0].slice(0, 120) : "",
        text,
        postedAt: c.created_at_i ? new Date(c.created_at_i * 1000).toISOString() : null,
        expiresAt: null,
        employment,
        tags: [],
        location: parts.find((p) => /\b(remote|onsite|on-site|hybrid)\b/i.test(p))?.slice(0, 120) ?? "",
        budget: null,
      },
    ];
  });
}

export async function fromHackerNews(): Promise<Found[]> {
  const out: Found[] = [];
  const hiring = await newestThread("hiring", /^Ask HN: Who is hiring\? \(/, ",author_whoishiring");
  if (hiring) {
    const thread = (await get(`${ALGOLIA}/items/${hiring.objectID}`, "json")) as HnItem;
    const kind = /\b(contract(or)?|freelance|part[- ]time|consult(ing|ant)?|fractional)\b/i;
    out.push(...hnPosts(thread, (first) => kind.exec(first)?.[0] ?? null));
  }
  const free = await newestThread('"Freelancer? Seeking freelancer?"', /^Ask HN: Freelancer\? Seeking freelancer\?/);
  if (free) {
    const thread = (await get(`${ALGOLIA}/items/${free.objectID}`, "json")) as HnItem;
    // only people looking for a freelancer; "SEEKING WORK" posts are freelancers advertising
    out.push(...hnPosts(thread, (first) => (/^\s*SEEKING FREELANCER\b/i.test(first) ? "Freelance" : null)));
  }
  return out;
}

// ---------------------------------------------------------------- company job boards (ColdDoor's own catalogue)

/**
 * Contract, freelance and part-time roles on the ~56,000 company job boards ColdDoor already reads
 * for Regular Jobs (Greenhouse, Lever, Ashby, Workable…): read from the scheduled run's local copy
 * of the job catalogue, so it costs no database reads. A role counts when its board labels it
 * ("Employment type: Contract"), its title says so, or its words name no other kind of employment
 * (lib/relevance/read.ts, `kinds`); everything else on a board is full-time.
 */
const BOARD_DAYS = 30;
/** Other places Regular Jobs reads that client work doesn't: the few contracts among them come from the same copy. */
const ALSO_FROM = ["workingnomads", "workablejobs", "arbeitnow"];
// (turbopackIgnore: without it the build ships the whole project inside every page's function)
const catalogueCopy = () => process.env.FOUNDERLINE_CATALOG_WORK?.trim() || `${/*turbopackIgnore: true*/ process.cwd()}/data/catalog-work.db`;
export async function fromCompanyBoards(): Promise<Found[]> {
  const file = catalogueCopy();
  const fs = await import("node:fs");
  if (!fs.existsSync(/*turbopackIgnore: true*/ file)) throw new SourceError("the job catalogue's copy isn't here this run (the refresh skipped)", "not_ready");
  const { openDatabase } = await import("../db");
  const { ATS_SOURCE_LIST } = await import("../sources");
  const conn = openDatabase(file, { readonly: true });
  try {
    const since = new Date(Date.now() - BOARD_DAYS * 86_400_000).toISOString();
    const from = [...ATS_SOURCE_LIST, ...ALSO_FROM];
    const sources = from.map(() => "?").join(",");
    const rows = conn
      .prepare(
        `SELECT j.source, j.source_id, j.title, j.location, j.remote, j.url, j.apply_url, substr(COALESCE(j.text, ''), 1, 4000) AS text, j.posted_at, j.created_at, c.name AS company, j.reading->'$.kinds' AS kinds
         FROM jobs j JOIN companies c ON c.id = j.company_id
         WHERE j.closed_at IS NULL AND j.source IN (${sources}) AND COALESCE(j.posted_at, j.created_at) > ?
           AND (lower(j.title) GLOB '*contract*' OR lower(j.title) GLOB '*freelanc*' OR lower(j.title) GLOB '*part-time*' OR lower(j.title) GLOB '*part time*'
                OR lower(j.title) GLOB '*fractional*' OR lower(j.title) GLOB '*temporary*' OR j.reading->'$.kinds' = '["contract"]'
                OR (j.text GLOB 'Employment type: *' AND j.text NOT GLOB 'Employment type: Full*' AND j.text NOT GLOB 'Employment type: Intern*'))
         ORDER BY COALESCE(j.posted_at, j.created_at) DESC LIMIT 3000`,
      )
      .all(...from, since) as {
      source: string;
      source_id: string;
      title: string | null;
      location: string | null;
      remote: string | null;
      url: string | null;
      apply_url: string | null;
      text: string;
      posted_at: string | null;
      created_at: string;
      company: string;
      kinds: string | null;
    }[];
    return rows.flatMap((r) => {
      const url = httpUrl(r.url) ?? httpUrl(r.apply_url);
      if (!url || !r.title) return [];
      const label = /^Employment type: ([^\n]+)/.exec(r.text)?.[1]?.trim() ?? (r.kinds === '["contract"]' ? "Contract" : "");
      return [
        {
          source: "boards",
          externalId: `${r.source}:${r.source_id}`,
          url,
          applyUrl: httpUrl(r.apply_url),
          title: plainText(r.title, 200),
          client: plainText(r.company ?? "", 120),
          text: plainText(r.text.replace(/^Employment type: [^\n]+\n*/, "")),
          postedAt: r.posted_at, // never when ColdDoor found it: a board without dates stays "time unknown"
          expiresAt: null,
          employment: label,
          tags: [],
          location: [r.remote, r.location].filter(Boolean).join(" · "),
          budget: null,
        },
      ];
    });
  } finally {
    conn.close();
  }
}

/** Board roles taken down in the last month, by the same ids: the catalogue notes when a role leaves its board. */
export async function closedOnCompanyBoards(): Promise<string[]> {
  const { openDatabase } = await import("../db");
  const { ATS_SOURCE_LIST } = await import("../sources");
  const conn = openDatabase(catalogueCopy(), { readonly: true });
  try {
    const rows = conn
      .prepare(`SELECT source || ':' || source_id AS id FROM jobs WHERE closed_at > ? AND source IN (${[...ATS_SOURCE_LIST, ...ALSO_FROM].map(() => "?").join(",")})`)
      .all(new Date(Date.now() - 32 * 86_400_000).toISOString(), ...ATS_SOURCE_LIST, ...ALSO_FROM) as { id: string }[];
    return rows.map((r) => r.id);
  } finally {
    conn.close();
  }
}

// more-sources.ts imports this file, so its readers are loaded when they're called (no import cycle)
const more = () => import("./more-sources");

export const READERS: Record<string, () => Promise<Found[]>> = {
  boards: fromCompanyBoards,
  aitrainer: async () => (await more()).fromAiTrainer(),
  opentrain: async () => (await more()).fromOpenTrain(),
  remotejobs: async () => (await more()).fromRemoteJobs(),
  fourdayweek: async () => (await more()).fromFourDayWeek(),
  himalayas: fromHimalayas,
  jobicy: fromJobicy,
  remoteok: fromRemoteOk,
  weworkremotely: fromWeWorkRemotely,
  hn: fromHackerNews,
  wordpress: fromWordPressJobs,
  pythonorg: fromPythonJobs,
};
