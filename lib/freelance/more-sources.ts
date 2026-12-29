/**
 * Four more free job feeds for contractor and freelance workspaces, read only as each one's own
 * API documentation and terms allow (checked 22 Dec 2026): AI Trainer, OpenTrain, RemoteJobs.org and
 * 4 Day Week. Each has a pure parser (parseX: one API answer in, listings out) and a reader (fromX:
 * its requests one after another, four at most, no keys, no cookies). Only contract, freelance,
 * part-time and temporary work is kept. What comes back is a third party's text: it's kept as plain
 * text, shown as text, and never followed as an instruction. (Arbeitnow and Get on Board were
 * looked at too and aren't read: lib/freelance/sources.ts says why.)
 */

import { asking, searchWords } from "../relevance/asking";
import { budget, get, httpUrl, iso, pauseFor, plainText, words, type Budget, type Found } from "./fetch";

// ---------------------------------------------------------------- shared

type Kind = "Contract" | "Freelance" | "Part-time" | "Temporary";

const KINDS: Record<string, Kind> = {
  CONTRACT: "Contract",
  CONTRACTOR: "Contract",
  FREELANCE: "Freelance",
  FREELANCER: "Freelance",
  PART_TIME: "Part-time",
  PARTTIME: "Part-time",
  TEMPORARY: "Temporary",
  TEMP: "Temporary",
};

/** A source's own label ("CONTRACTOR", "part_time", "Part-time", "Contract"…) as one of the four kinds kept, else null. */
const kindOf = (label: unknown): Kind | null => KINDS[String(label ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_")] ?? null;

/** The kinds found, once each, in the source's order: "Contract, Part-time". */
const kindsText = (kinds: (Kind | null | undefined)[]): string => [...new Set(kinds.filter((k): k is Kind => !!k))].join(", ");

/** The objects in an array (anything else in it is ignored). */
const items = <T extends object>(v: unknown): T[] => (Array.isArray(v) ? v.filter((x): x is T => !!x && typeof x === "object" && !Array.isArray(x)) : []);
const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const idOf = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "");
/** The names in [{ name }, …] (4 Day Week's skills, Get on Board's expanded tags). */
const names = (v: unknown): unknown[] => items<{ name?: unknown }>(v).map((x) => x.name);

/** Filler that says nothing about the skills a job needs. */
const FILLER = /^(remote( job)?|fully remote|home ?office|anywhere|worldwide|general|generalist|others?|other experts|experts?|ai training|n\/?a|none|misc(ellaneous)?)$/i;

/** Up to 12 skill or category words for the fit score, once each, without filler or site names. */
function tagWords(...lists: unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of lists.flat()) {
    if (typeof x !== "string" && typeof x !== "number") continue;
    const s = plainText(String(x), 200).replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
    if (!s || s.length > 60 || FILLER.test(s) || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
  }
  return words(out);
}

const REMOTE_PLACE = /^(remote( job| only)?|fully remote|100% remote|anywhere|worldwide|work from home|home ?office|remote möglich)$/i;

/**
 * "Remote · India", "Hybrid · Berlin", "Remote · 52 countries": how the work is done, then where (three
 * places at most), with the whole list beside it when it's longer: who may apply is read from that.
 */
function where(how: string, places: unknown[], many = "countries"): Pick<Found, "location" | "places"> {
  let mode = how;
  const ps: string[] = [];
  const keys = new Set<string>();
  for (const p of places) {
    let s = typeof p === "string" ? plainText(p, 120) : "";
    if (!s) continue;
    if (REMOTE_PLACE.test(s)) {
      mode ||= "Remote";
      continue;
    }
    // "US Remote", "Remote - Europe", "USA (Remote)": the place, with Remote said once
    const bare = s
      .replace(/\(\s*remote\s*\)|\bremote\b/gi, " ")
      .replace(/^[\s,;:|/()–—-]+|[\s,;:|/()–—-]+$/g, "")
      .replace(/\s{2,}/g, " ");
    if (bare !== s) {
      mode ||= "Remote";
      if (!bare) continue;
      s = bare;
    }
    const key = s.toLowerCase().replace(/^the\s+/, "");
    if (keys.has(key)) continue;
    keys.add(key);
    ps.push(s);
  }
  return { location: [mode, ps.length > 3 ? `${ps.length} ${many}` : ps.join(", ")].filter(Boolean).join(" · "), ...(ps.length > 3 ? { places: ps.slice(0, 250) } : {}) };
}

let regionNames: Intl.DisplayNames | null = null;
/** "IN" → "India" (two-letter codes; anything else as given). */
function countryName(code: unknown): string {
  const c = typeof code === "string" ? code.trim() : "";
  if (!/^[a-z]{2}$/i.test(c)) return c;
  try {
    regionNames ??= new Intl.DisplayNames(["en"], { type: "region" });
    return regionNames.of(c.toUpperCase()) ?? c;
  } catch {
    return c;
  }
}

/** How the work is done, as the sources say it. */
const ARRANGEMENT: Record<string, string> = {
  remote: "Remote",
  fully_remote: "Remote",
  remote_local: "Remote",
  temporarily_remote: "Remote",
  hybrid: "Hybrid",
  onsite: "On-site",
  on_site: "On-site",
  no_remote: "On-site",
};

/** Markdown (4 Day Week's descriptions) to plain text: links keep their words; headings, bold, quotes and rules lose their marks. */
function markdownText(md: unknown, max?: number): string {
  return plainText(
    String(md ?? "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]*)\]\([^)\s]*(?:\s+"[^"]*")?\)/g, "$1")
      .replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, "")
      .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, "")
      .replace(/^([ \t]*)[*+][ \t]+/gm, "$1- ")
      .replace(/^[ \t]*>[ \t]?/gm, "")
      .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
      .replace(/`+/g, "")
      .replace(/\\([\\`*_{}[\]()#+\-.!>|])/g, "$1"),
    max,
  );
}

/** A rate per task (or per label) keeps its unit, so "USD 5" isn't read as a whole project's pay. */
const perTask = (b: Budget | null): Budget | null => (b ? { ...b, period: "task" } : null);

/**
 * For sources that ask for closed jobs to be taken down (OpenTrain) or that list only live ones (AI
 * Trainer): a listing is kept a little past the read that saw it, and each read that sees it again
 * keeps it longer (the store refreshes the date), so one that stops being listed goes by itself.
 * An earlier deadline the source gives wins.
 */
function keptUntil(now: number, hours: number, deadline: string | null): string {
  const until = now + hours * 3_600_000;
  const d = Date.parse(deadline ?? "");
  return new Date(Number.isFinite(d) && d < until ? d : until).toISOString();
}

/** Each listing once (one read can see a listing on two of its requests): the first answer wins. */
function once(found: Found[]): Found[] {
  const byId = new Map<string, Found>();
  for (const f of found) if (!byId.has(f.externalId)) byId.set(f.externalId, f);
  return [...byId.values()];
}

// ---------------------------------------------------------------- AI Trainer (aitrainer.work)
//
// Open AI-training gigs (RLHF, annotation, expert review) gathered from 20+ platforms, licensed
// CC BY 4.0: every listing links to its `url` (the job's page on aitrainer.work). `apply_url` isn't
// used: it carries their referral code. The platforms are checked daily; the docs ask for reads
// once or twice a day, requests a few seconds apart. Without `compact=1` each job has its
// description (about 3,000 characters; ~940 KB for 200 jobs), kept here to 1,500 characters.

interface AiTrainerJob {
  id?: string;
  url?: string;
  title?: string;
  company?: string | null;
  platform?: string | null;
  description?: string | null;
  employment_type?: string | null;
  pay_text?: string | null;
  pay_min?: number | null;
  pay_max?: number | null;
  /** null means USD (their OpenAPI) */
  pay_currency?: string | null;
  /** per_hour, per_task, per_project… */
  pay_rate_unit?: string | null;
  /** "estimate": the platform gave no rate and the figure is aitrainer.work's own */
  pay_source?: string | null;
  domain?: string | null;
  domains?: string[] | null;
  required_skills?: string[] | null;
  search_tags?: string[] | null;
  languages?: string[] | null;
  /** countries or regions that can apply ("Remote" among them when it's open to all) */
  geographic_restrictions?: string[] | null;
  eligible_countries?: string[] | null;
  location?: string | null;
  first_seen?: string | null;
  application_deadline?: string | null;
}

const AITRAINER_TEXT = 1500;

export function parseAiTrainer(body: unknown, now = Date.now()): Found[] {
  return items<AiTrainerJob>(record(body).jobs).flatMap((j) => {
    const url = httpUrl(j.url);
    const externalId = idOf(j.id);
    if (!url || !j.title || !externalId) return [];
    const label = String(j.employment_type ?? "").trim();
    if (/full[\s_-]?time|permanent/i.test(label)) return []; // full-time roles belong to Regular Jobs
    const unit = String(j.pay_rate_unit ?? "");
    // pay as the listing states it: none when it states none, never their estimate
    const pay = j.pay_text && j.pay_source !== "estimate" ? budget(j.pay_min, j.pay_max, j.pay_currency || "USD", unit) : null;
    return [
      {
        source: "aitrainer",
        externalId,
        url,
        applyUrl: null, // their apply_url carries a referral code; the listing page has the way to apply
        title: plainText(j.title, 200),
        client: plainText(j.company || j.platform || "", 120),
        text: plainText(j.description ?? "", AITRAINER_TEXT),
        postedAt: iso(j.first_seen),
        // read twice a day: a gig that stops being listed goes within three days
        expiresAt: keptUntil(now, 72, iso(j.application_deadline)),
        employment: kindOf(label) ?? "Freelance", // every listing there is gig work (no label today)
        tags: tagWords(j.required_skills, j.domain, j.domains, j.search_tags, j.languages),
        ...where("", [...strings(j.geographic_restrictions), ...strings(j.eligible_countries), j.location]),
        budget: /task|label|item/i.test(unit) ? perTask(pay) : pay,
      },
    ];
  });
}

export async function fromAiTrainer(): Promise<Found[]> {
  return once(parseAiTrainer(await get("https://aitrainer.work/api/jobs.json?limit=200&offset=0&seen_within_days=2", "json")));
}

// ---------------------------------------------------------------- OpenTrain (opentrain.ai)
//
// Paid AI-training and data work through its public jobs API (no key; 600 requests a minute per
// IP). `order=newest` has to be sent: without it the list comes oldest first. 25 jobs a page, four
// pages a read (the newest 100). Its whole-catalogue file (app/feeds/jobs.json) is ~10 MB and slow,
// so it isn't used. It asks for "via OpenTrain" beside each job, its apply link kept, closed jobs
// removed. `validThrough` is set 30 days ahead of each answer, so it rarely says much.

interface OpenTrainPay {
  /** PAY_PER_HOUR, FIXED_PRICE or PAY_PER_LABEL */
  paymentType?: string | null;
  currency?: string | null;
  /** the rate the post shows (the top of the range when there is one) */
  hourlyRate?: number | null;
  hourlyMin?: number | null;
  hourlyMax?: number | null;
  /** "up to $X per hour" */
  hourlyIsUpTo?: boolean | null;
  /** the range doesn't match the post; the post shows hourlyRate */
  hourlyDisagreesWithDescription?: boolean | null;
  fixedPrice?: number | null;
  /** per label, which its posts call "per task" */
  perLabelRate?: number | null;
  /** a salaried role: its hourly figures are worked out from this */
  yearlySalary?: { min?: number | null; max?: number | null } | null;
  undisclosed?: boolean | null;
}

interface OpenTrainJob {
  id?: string;
  title?: string;
  companyName?: string | null;
  descriptionText?: string | null;
  descriptionHtml?: string | null;
  summary?: string | null;
  /** OPEN or ONGOING while it takes applicants */
  status?: string | null;
  datePosted?: string | null;
  validThrough?: string | null;
  /** schema.org: CONTRACTOR, PART_TIME, FULL_TIME, TEMPORARY… */
  employmentTypes?: string[] | null;
  /** two-letter codes; none means no country restriction */
  countries?: string[] | null;
  category?: string | null;
  domains?: string[] | null;
  skills?: string[] | null;
  pay?: OpenTrainPay | null;
  url?: string;
  applyUrl?: string | null;
}

const OPEN_STATUS = new Set(["", "OPEN", "ONGOING"]);

/** The pay as the post states it. */
function openTrainPay(p: OpenTrainPay | null | undefined): Budget | null {
  if (!p || typeof p !== "object" || p.undisclosed) return null;
  const cur = p.currency || "USD";
  if (p.yearlySalary && typeof p.yearlySalary === "object") return budget(p.yearlySalary.min, p.yearlySalary.max, cur, "year");
  switch (String(p.paymentType ?? "").toUpperCase()) {
    case "PAY_PER_HOUR":
      if (p.hourlyIsUpTo) return budget(null, p.hourlyMax ?? p.hourlyRate, cur, "hour");
      if (p.hourlyDisagreesWithDescription) return budget(p.hourlyRate, p.hourlyRate, cur, "hour");
      return budget(p.hourlyMin ?? p.hourlyRate, p.hourlyMax ?? p.hourlyRate, cur, "hour");
    case "FIXED_PRICE":
      return budget(p.fixedPrice, p.fixedPrice, cur, "project");
    case "PAY_PER_LABEL":
      return perTask(budget(p.perLabelRate, p.perLabelRate, cur, null));
    default:
      return null;
  }
}

export function parseOpenTrain(body: unknown, now = Date.now()): Found[] {
  return items<OpenTrainJob>(record(body).jobs).flatMap((j) => {
    const url = httpUrl(j.url);
    const externalId = idOf(j.id);
    if (!url || !j.title || !externalId) return [];
    if (!OPEN_STATUS.has(String(j.status ?? "").trim().toUpperCase())) return []; // open jobs only
    const until = Date.parse(String(j.validThrough ?? ""));
    if (Number.isFinite(until) && until < now) return [];
    const employment = kindsText(strings(j.employmentTypes).map(kindOf));
    if (!employment) return []; // full-time roles and internships belong to Regular Jobs
    return [
      {
        source: "opentrain",
        externalId,
        url,
        applyUrl: httpUrl(j.applyUrl), // OpenTrain asks that its apply link is kept
        title: plainText(j.title, 200),
        client: plainText(j.companyName ?? "", 120),
        text: plainText(j.descriptionText || j.descriptionHtml || j.summary || ""),
        postedAt: iso(j.datePosted),
        // read hourly: a job OpenTrain closes (or stops listing) goes within about a day, as it asks
        expiresAt: keptUntil(now, 26, iso(j.validThrough)),
        employment,
        tags: tagWords(j.skills, j.domains, j.category),
        ...where("Remote", strings(j.countries).map(countryName)), // all its work is remote
        budget: openTrainPay(j.pay),
      },
    ];
  });
}

export async function fromOpenTrain(): Promise<Found[]> {
  const out: Found[] = [];
  let cursor = "";
  for (let page = 0; page < 4; page++) {
    const q = new URLSearchParams({ limit: "25", order: "newest" });
    if (cursor) q.set("cursor", cursor);
    const body = await get(`https://www.opentrain.ai/app/api/public/v1/jobs?${q}`, "json");
    out.push(...parseOpenTrain(body));
    cursor = idOf(record(body).nextCursor); // null on the last page
    if (!/^[\w.~-]{1,100}$/.test(cursor)) break;
  }
  return once(out);
}

// ---------------------------------------------------------------- RemoteJobs.org
//
// Its free API (no key; 200 requests an hour per IP, shared with its v2), newest first, one
// employment type a request: a comma list answers 400, and `type=freelance` returns the same list
// as `contract`. Jobs reach the API at least 72 hours after they go live. Its display terms: a
// visible link back ("Powered by RemoteJobs.org", linking to https://remotejobs.org) and each job's
// application link intact (today both `url` and `apply_url` are its own job page).

interface RemoteJobsJob {
  id?: string;
  title?: string;
  url?: string;
  apply_url?: string | null;
  company?: { name?: string | null } | null;
  category?: { name?: string | null } | null;
  location?: string | null;
  location_normalization?: { work_arrangement?: string | null } | null;
  search_facts?: { required_skills?: string[] | null; preferred_skills?: string[] | null; mentioned_skills?: string[] | null } | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  salary_period?: string | null;
  /** its display label: Contract, Part-time, Temporary, Full-time… */
  type?: string | null;
  /** schema.org: CONTRACTOR, PART_TIME, TEMPORARY, FULL_TIME… (what the type filter matches) */
  employment_types?: string[] | null;
  description?: string | null;
  posted_at?: string | null;
}

export function parseRemoteJobs(body: unknown): Found[] {
  return items<RemoteJobsJob>(record(body).data).flatMap((j) => {
    const url = httpUrl(j.url);
    const externalId = idOf(j.id);
    if (!url || !j.title || !externalId) return [];
    const types = strings(j.employment_types);
    const employment = kindsText(types.length ? types.map(kindOf) : [kindOf(j.type)]);
    if (!employment) return [];
    const facts = record(j.search_facts);
    const loc = plainText(j.location ?? "", 4000);
    const parts = loc.split(/\s*,\s*/).filter(Boolean);
    return [
      {
        source: "remotejobs",
        externalId,
        url,
        applyUrl: httpUrl(j.apply_url), // kept as given (its terms)
        title: plainText(j.title, 200),
        client: plainText(record(j.company).name ? String(record(j.company).name) : "", 120),
        text: plainText(j.description ?? ""),
        postedAt: iso(j.posted_at),
        expiresAt: null,
        employment,
        tags: tagWords(facts.required_skills, facts.preferred_skills, facts.mentioned_skills, record(j.category).name),
        ...where(ARRANGEMENT[String(record(j.location_normalization).work_arrangement ?? "")] ?? "", parts.length > 3 ? parts : [loc]),
        budget: budget(j.salary_min, j.salary_max, j.salary_currency, j.salary_period),
      },
    ];
  });
}

/** Of each search, at most: 14 requests a read or so, where 200 an hour are allowed. */
const REMOTEJOBS_PAGES = 3;

export async function fromRemoteJobs(): Promise<Found[]> {
  const a = asking();
  // by the titles people look for, not the newest of everything: that was 124 of 150 in other professions on 29 Dec 2026
  const terms = [...new Set([...(a.fields.includes("software") ? ["developer", "software engineer"] : []), ...searchWords(4)])];
  const asks = [...terms.map((q) => ({ type: "contract", q })), ...(a.unsaid || !terms.length ? [{ type: "contract", q: "" }] : []), { type: "temporary", q: terms[0] ?? "" }];
  const oldest = Date.now() - 30 * 86_400_000;
  const out: Found[] = [];
  for (const { type, q } of asks) {
    for (let offset = 0; offset < REMOTEJOBS_PAGES * 50; offset += 50) {
      if (out.length) await pauseFor(400);
      const data = await get(`https://remotejobs.org/api/v1/jobs?${new URLSearchParams({ type, ...(q && { q }), sort: "recent", limit: "50", offset: String(offset) })}`, "json");
      const found = parseRemoteJobs(data);
      out.push(...found);
      const last = Date.parse(found.at(-1)?.postedAt ?? "");
      if (!found.length || record(record(data).pagination).has_more !== true || last < oldest) break;
    }
  }
  return once(out);
}

// ---------------------------------------------------------------- 4 Day Week (4dayweek.io)
//
// Its free v2 API (no key; 60 requests a minute per IP), newest first, 100 a page; `posted_after`
// is in days. It has no contract filter, so only `contract_type` contract or freelance, or a
// part-time schedule, is kept. Salaries come in cents. New listings can take up to 48 hours to
// appear and jobs refresh a few times a day ("a few polls per hour is plenty"). It asks for a link
// back to https://4dayweek.io; every listing links to its job page there.

interface FourDayWeekPlace {
  city?: string | null;
  country?: string | null;
  is_primary?: boolean | null;
}

interface FourDayWeekJob {
  id?: string;
  title?: string;
  url?: string;
  description?: string | null;
  company?: { name?: string | null } | null;
  /** permanent, contract, freelance… */
  contract_type?: string | null;
  /** 4_day_week, 9_day_fortnight, part_time… */
  schedule_type?: string | string[] | null;
  work_arrangement?: string | null;
  locations?: FourDayWeekPlace[] | null;
  /** in cents */
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  salary_period?: string | null;
  skills?: { name?: string }[] | null;
  stack?: { name?: string }[] | null;
  tools?: { name?: string }[] | null;
  role?: string | null;
  category?: string | null;
  posted_at?: string | null;
  expires_at?: string | null;
}

const FOURDAYWEEK = "https://4dayweek.io/api/v2/jobs";
const FOURDAYWEEK_PAGE = 100;
const cents = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n / 100 : null;
};

export function parseFourDayWeek(body: unknown): Found[] {
  return items<FourDayWeekJob>(record(body).data).flatMap((j) => {
    const url = httpUrl(j.url);
    const externalId = idOf(j.id);
    if (!url || !j.title || !externalId) return [];
    const contract = String(j.contract_type ?? "").trim().toLowerCase();
    const partTime = (Array.isArray(j.schedule_type) ? j.schedule_type : [j.schedule_type]).some((s) => /^part[_ -]?time$/i.test(String(s ?? "")));
    const employment = kindsText([contract === "contract" || contract === "freelance" ? kindOf(contract) : null, partTime ? "Part-time" : null]);
    if (!employment) return [];
    // the primary place first; one place as "City, Country", several by city (or country)
    const places = [...items<FourDayWeekPlace>(j.locations)].sort((a, b) => Number(!!b.is_primary) - Number(!!a.is_primary));
    const shown = places.length === 1 || places.length > 3 ? places.map((p) => [p.city, p.country].filter(Boolean).join(", ")) : places.map((p) => p.city || p.country);
    return [
      {
        source: "fourdayweek",
        externalId,
        url,
        applyUrl: null, // the job page on 4dayweek.io has the way to apply
        title: plainText(j.title, 200),
        client: plainText(record(j.company).name ? String(record(j.company).name) : "", 120),
        text: markdownText(j.description),
        postedAt: iso(j.posted_at),
        expiresAt: iso(j.expires_at),
        employment,
        tags: tagWords(names(j.stack), names(j.tools), names(j.skills), j.role, j.category),
        ...where(ARRANGEMENT[String(j.work_arrangement ?? "").toLowerCase()] ?? "", shown, places.some((p) => p.city) ? "locations" : "countries"),
        budget: budget(cents(j.salary_min), cents(j.salary_max), j.salary_currency, j.salary_period),
      },
    ];
  });
}

export async function fromFourDayWeek(): Promise<Found[]> {
  const out: Found[] = [];
  for (let page = 1; page <= 3; page++) {
    const body = await get(`${FOURDAYWEEK}?limit=${FOURDAYWEEK_PAGE}&page=${page}&sort=date&posted_after=3`, "json");
    out.push(...parseFourDayWeek(body));
    const r = record(body);
    if (items(r.data).length < FOURDAYWEEK_PAGE || r.has_more === false) break; // a short page is the last
  }
  out.push(...parseFourDayWeek(await get(`${FOURDAYWEEK}?limit=${FOURDAYWEEK_PAGE}&page=1&sort=date&posted_after=3&schedule=part_time`, "json")));
  return once(out);
}
