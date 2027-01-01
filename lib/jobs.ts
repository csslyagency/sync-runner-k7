import crypto from "node:crypto";
import { bandsSql, type YearBand } from "./relevance/years";
import { askedYearsSql, comparedNow, maxJobAgeDays, outSql, recentJobSql, wantedSql } from "./freshness";
import { isReason } from "./relevance/judge";
import { unpackReading } from "./relevance/read";
import { sortedFrom, type Sorted } from "./relevance/sorted";
import { MODE, officeElsewhere, officeIn, remoteFor, VISA_HELP } from "./relevance/sql";
import { db, now, parseJson } from "./db";
import { COMPARED_AT } from "./score";
import { deleteSetting, putSetting, setting } from "./settings";
import { ATS_SOURCE_LIST, BOARD_SOURCES } from "./sources";
import type { JobRow } from "./types";
import { tenantBag } from "./tenant";

/**
 * The Jobs page: every open role (not just companies with a founder email), best match
 * first, with your marks (saved, applied, hidden). Filters run inside the database and
 * each page reads only the 30 rows it shows.
 */

export type JobTab = "all" | "saved" | "applied";
export type JobMark = "saved" | "applied" | "interview" | "offer" | "rejected" | "hidden";

export interface JobFilters {
  tab: JobTab;
  q: string;
  where: string; // "", home (in your country), remote (open to it), abroad (at an office elsewhere), or an Indian city: bengaluru, hyderabad…
  /** your countries, as codes, for those (none: India, as links from before said) */
  home?: string[];
  mode: string; // "", remote, hybrid, onsite
  exp: number | null; // max years asked
  years?: YearBand[]; // any of these bands of years asked for (lib/relevance/years.ts)
  days: number | null; // posted within (fractions of a day work: 1/24 is the last hour)
  added: number | "latest" | null; // added to ColdDoor within, in days; "latest" = the newest refresh's batch
  min: number; // minimum match
  source: string; // "", hn, yc, boards, careers, <provider>
  only?: "" | "wanted" | "fit" | "check" | "visa" | "pay" | "out"; // the roles you look for; passed every check; to check first; visa help offered; names its pay; the ones that aren't for you
  why?: string; // with "check" or "out": only those for this reason (lib/relevance/judge.ts, REASONS)
  sort: "match" | "new" | "added";
  page: number;
}

export interface JobListRow {
  id: number;
  title: string | null;
  location: string | null;
  remote: string | null;
  visa: string | null;
  salary: string | null;
  experience: string | null;
  url: string | null;
  apply_url: string | null;
  posted_at: string | null;
  created_at: string;
  rule_score: number | null;
  rule_reasons: string | null;
  source: string;
  company_id: number;
  company: string;
  one_liner: string | null;
  batch: string | null;
  website: string | null;
  mark: JobMark | null;
  has_contact: number;
  /** is it for them, why not or what to check, and what the fit is made of (lib/relevance) */
  verdict: JobRow["verdict"];
  verdict_why: string | null;
  verdict_code: string | null;
  fit_parts: string | null;
  reading: string | null;
  ai_reading?: string | null;
  company_country: string | null;
  company_place: string | null;
  company_key: string;
}

const CITY: Record<string, string> = {
  bengaluru: "(lower(j.location) LIKE '%bengaluru%' OR lower(j.location) LIKE '%bangalore%')",
  hyderabad: "lower(j.location) LIKE '%hyderabad%'",
  pune: "lower(j.location) LIKE '%pune%'",
  mumbai: "(lower(j.location) LIKE '%mumbai%' OR lower(j.location) LIKE '%navi mumbai%')",
  delhi: "(lower(j.location) LIKE '%delhi%' OR lower(j.location) LIKE '%gurgaon%' OR lower(j.location) LIKE '%gurugram%' OR lower(j.location) LIKE '%noida%')",
  chennai: "lower(j.location) LIKE '%chennai%'",
};
const quoted = (xs: string[]) => xs.map((x) => `'${x.replace(/'/g, "''")}'`).join(",");

/**
 * The same role found on two sources, or in several places, shows once: the copy that's most for you
 * ("Engineer" in Pune, not the newer one in Texas), then the freshest, one that says when it was posted
 * before one that doesn't; and none once you've applied to either copy (so nobody applies twice).
 */
const RANK = (t: string) => `CASE ${t}.verdict WHEN 'fit' THEN 2 WHEN 'review' THEN 1 ELSE 0 END`;
const notARepeat = () => `NOT EXISTS (SELECT 1 FROM jobs j2 LEFT JOIN job_marks m2 ON m2.job_id = j2.id
  WHERE j2.company_id = j.company_id AND j2.id <> j.id AND lower(trim(COALESCE(j2.title, ''))) = lower(trim(COALESCE(j.title, ''))) AND COALESCE(j.title, '') <> ''
    AND (m2.status IN ('applied','interview','offer','rejected')
         OR (j2.closed_at IS NULL AND ${recentJobSql("j2")}
             AND (${RANK("j2")}, j2.posted_at IS NOT NULL, COALESCE(j2.posted_at, j2.created_at), j2.id) > (${RANK("j")}, j.posted_at IS NOT NULL, COALESCE(j.posted_at, j.created_at), j.id))))`;

function where(f: JobFilters): { sql: string; args: (string | number)[] } {
  const parts = ["j.closed_at IS NULL", "c.status != 'skipped'"];
  const args: (string | number)[] = [];
  if (f.tab === "saved") parts.push("m.status = 'saved'");
  else if (f.tab === "applied") parts.push("m.status IN ('applied','interview','offer','rejected')");
  else {
    parts.push("(m.status IS NULL OR m.status NOT IN ('hidden','applied','interview','offer','rejected'))");
    parts.push(notARepeat()); // one copy of each role; older ones are hidden too (spans, below), saved and applied stay in their tabs
    parts.push(f.only === "out" ? outSql("j") : wantedSql("j"));
  }
  if (f.only === "wanted") parts.push("(j.rule_reasons LIKE '%+ What you look for%' OR j.rule_reasons LIKE '%+ Close to what you look for%')");
  else if (f.only === "fit") parts.push("j.verdict = 'fit'");
  else if (f.only === "check") parts.push("j.verdict = 'review'");
  else if (f.only === "visa") parts.push(VISA_HELP);
  else if (f.only === "pay") parts.push("COALESCE(j.salary, '') <> ''");
  if (f.why && isReason(f.why) && (f.only === "out" || f.only === "check")) {
    parts.push("j.verdict_code = ?");
    args.push(f.why);
  }
  const q = f.q.trim().toLowerCase().replace(/[%_]/g, "");
  if (q) {
    parts.push("(lower(COALESCE(j.title,'')) LIKE ? OR lower(c.name) LIKE ? OR lower(COALESCE(c.one_liner,'')) LIKE ?)");
    args.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  const home = f.where === "india" ? ["IN"] : (f.home ?? []);
  if (f.where === "remote") parts.push(remoteFor(home));
  else if (f.where === "home" || f.where === "india") parts.push(officeIn(home));
  else if (f.where === "abroad") parts.push(officeElsewhere(home));
  else if (CITY[f.where]) parts.push(CITY[f.where]);
  // the same words the card shows (workMode below): one that doesn't say counts as on-site
  if (f.mode === "remote" || f.mode === "hybrid") parts.push(`${MODE} = '${f.mode}'`);
  else if (f.mode === "onsite") parts.push(`${MODE} IN ('onsite', '')`);
  const asked = askedYearsSql("j");
  if (f.exp !== null) {
    parts.push(`(${asked.years} IS NULL OR ${asked.years} <= ?)`);
    args.push(f.exp);
  }
  if (f.years?.length) parts.push(bandsSql(f.years, asked.years, asked.to));
  if (f.days && f.tab !== "all") {
    parts.push("julianday(j.posted_at) > julianday('now', ?)");
    args.push(`-${Math.round(f.days * 24 * 60)} minutes`);
  }
  if (f.added === "latest") {
    // refreshes run a few times a day and add jobs in batches: the newest batch is everything added
    // within 3 hours before the most recent addition
    parts.push("julianday(j.created_at) >= (SELECT julianday(MAX(created_at)) FROM jobs) - 0.125");
  } else if (f.added) {
    parts.push("julianday(j.created_at) > julianday('now', ?)");
    args.push(`-${Math.round(f.added * 24 * 60)} minutes`);
  }
  if (f.min > 0) {
    parts.push("COALESCE(j.rule_score, 0) >= ?");
    args.push(f.min);
  }
  if (f.source === "boards") parts.push(`j.source IN (${quoted(BOARD_SOURCES)})`);
  else if (f.source === "careers") parts.push(`j.source IN (${quoted(ATS_SOURCE_LIST)})`);
  else if (f.source) {
    parts.push("j.source = ?");
    args.push(f.source);
  }
  return { sql: parts.join(" AND "), args };
}

export const JOBS_PAGE = 30;

// Counting goes through every matching job, and Turso's plan counts each one looked at. So totals are kept for some minutes,
// in the database, where every server finds them (each used to count again for itself); until the jobs are compared again
// (after you save your preferences, say), an update brings new ones, or you mark one.
const COUNTS_KEY = "list_counts";
const COUNT_TTL_MS = 30 * 60_000;
interface Counts {
  /** which comparing they belong to */
  of: string;
  n: Record<string, [at: number, value: unknown]>;
}
type GlobalWithCounts = { __flCounts?: Counts };
function counts(): Counts {
  const kept = tenantBag<GlobalWithCounts>();
  const of = setting(COMPARED_AT) ?? "";
  const stored = parseJson<Counts | null>(setting(COUNTS_KEY), null);
  // what this server counted a moment ago may not be in the settings it read before that; anything older is as the database has it
  const mine = kept.__flCounts?.of === of ? Object.fromEntries(Object.entries(kept.__flCounts.n).filter(([, [at]]) => Date.now() - at < 5_000)) : {};
  return (kept.__flCounts = { of, n: { ...(stored?.of === of && stored.n && typeof stored.n === "object" ? stored.n : {}), ...mine } });
}
const keyOf = (what: string): string => crypto.createHash("sha1").update(what).digest("base64url").slice(0, 14);
function kept<T>(what: string, compute: () => T, ttl = COUNT_TTL_MS): T {
  const key = keyOf(what);
  const c = counts();
  const hit = c.n[key];
  if (hit && Date.now() - hit[0] < ttl) return hit[1] as T;
  const value = compute();
  const fresh = Object.entries(c.n).filter(([, [at]]) => Date.now() - at < 30 * 60_000).slice(-40); // each search of your own has one: only the latest
  c.n = { ...Object.fromEntries(fresh), [key]: [Date.now(), value] };
  putSetting(COUNTS_KEY, JSON.stringify(c));
  return value;
}
export function clearJobCounts() {
  delete tenantBag<GlobalWithCounts>().__flCounts;
  if (setting(COUNTS_KEY)) deleteSetting(COUNTS_KEY);
}

/**
 * The open jobs by the day they were posted, as idx_jobs_newest has them: the ones that say it, then the ones that don't
 * (they count as posted when they were found, and come last). With your age limit (Settings), or the days you picked.
 */
function spans(f: Pick<JobFilters, "days">, at = Date.now()): { sql: string; args: string[] }[] {
  const age = maxJobAgeDays();
  const from = (days: number) => new Date(at - days * 86_400_000).toISOString();
  const days = Math.min(age || Infinity, f.days || Infinity);
  const dated = Number.isFinite(days) ? { sql: "j.posted_at > ?", args: [from(days)] } : { sql: "j.posted_at > ''", args: [] };
  // a role that doesn't say isn't "posted in the last hour" because it was found then
  if (f.days) return [dated];
  return [dated, age ? { sql: "j.posted_at IS NULL AND j.created_at > ?", args: [from(age)] } : { sql: "j.posted_at IS NULL", args: [] }];
}
type Asked = { sql: string; args: (string | number)[] };
const FROM = "jobs j INDEXED BY idx_jobs_newest JOIN companies c ON c.id = j.company_id LEFT JOIN job_marks m ON m.job_id = j.id";
/** How many of each span there are. */
const sizes = (w: Asked, f: Pick<JobFilters, "days">): number[] =>
  spans(f).map((s, i) =>
    kept(`list:${i}:${maxJobAgeDays()}:${f.days ?? ""}:${w.sql}:${JSON.stringify(w.args)}`, () => (db().prepare(`SELECT COUNT(*) AS n FROM ${FROM} WHERE ${s.sql} AND ${w.sql}`).get(...s.args, ...w.args) as { n: number }).n),
  );

/** What each order goes by. Newest: by when it was posted, whichever source it's from; the better match when two were posted together. */
const ORDER: Record<JobFilters["sort"], string> = {
  new: "posted DESC, score DESC, came DESC, id DESC", // the ones that don't say come after these (spans)
  added: "came DESC, score DESC, id DESC",
  match: "j.rule_score DESC, COALESCE(posted, came) DESC, id DESC",
};
const KEYS = "j.id AS id, j.posted_at AS posted, j.created_at AS came, COALESCE(j.rule_score, 0) AS score";

/** The jobs of one page, in order. */
function pageOf(f: JobFilters, w: Asked, of: number[]): number[] {
  const conn = db();
  const skip = (Math.max(1, f.page) - 1) * JOBS_PAGE;
  const ids = (sql: string, args: unknown[]) => (conn.prepare(sql).all(...args) as { id: number }[]).map((r) => r.id);
  if (f.tab !== "all") {
    // your own marks are few: from them to their jobs
    return ids(`SELECT ${KEYS} FROM job_marks m CROSS JOIN jobs j ON j.id = m.job_id JOIN companies c ON c.id = j.company_id WHERE ${w.sql} ORDER BY ${f.sort === "new" ? "posted IS NULL, " : ""}${ORDER[f.sort]} LIMIT ? OFFSET ?`, [...w.args, JOBS_PAGE, skip]);
  }
  const parts = spans(f);
  if (f.sort !== "new") {
    // these two are kept in an order of their own as well: a page is found from the top down, again after a few dozen or hundred
    const by = FROM.replace("idx_jobs_newest", f.sort === "match" ? "idx_jobs_open_score" : "idx_jobs_created");
    return ids(`SELECT ${KEYS} FROM ${by} WHERE (${parts.map((s) => `(${s.sql})`).join(" OR ")}) AND ${w.sql} ORDER BY ${ORDER[f.sort]} LIMIT ? OFFSET ?`, [...parts.flatMap((s) => s.args), ...w.args, JOBS_PAGE, skip]);
  }
  // newest first is the order they're kept in: a page is found after a few dozen jobs, however many there are
  const page: number[] = [];
  let past = skip;
  for (const [i, s] of parts.entries()) {
    const need = JOBS_PAGE - page.length;
    if (!need) break;
    if (past > 0 && past >= of[i]) {
      past -= of[i];
      continue;
    }
    page.push(...ids(`SELECT ${KEYS} FROM ${FROM} WHERE ${s.sql} AND ${w.sql} ORDER BY ${ORDER.new} LIMIT ? OFFSET ?`, [...s.args, ...w.args, need, past]));
    past = 0;
  }
  return page;
}

export function listJobs(f: JobFilters): { rows: JobListRow[]; total: number } {
  const w = where(f);
  const conn = db();
  const of = f.tab === "all" ? sizes(w, f) : [(conn.prepare(`SELECT COUNT(*) AS n FROM job_marks m CROSS JOIN jobs j ON j.id = m.job_id JOIN companies c ON c.id = j.company_id WHERE ${w.sql}`).get(...w.args) as { n: number }).n];
  const page = pageOf(f, w, of);
  // the 30 roles first, then what's shown about them (not every matching role's details)
  const rows = page.length
    ? (conn
        .prepare(
          `SELECT j.id, j.title, j.location, j.remote, j.visa, j.salary, j.experience, j.url, j.apply_url, j.posted_at, j.created_at,
              j.rule_score, j.rule_reasons, j.source, j.verdict, j.verdict_why, j.verdict_code, j.fit_parts, j.reading, j.ai_reading, c.country AS company_country, c.location AS company_place, c.id AS company_id, c."key" AS company_key, c.name AS company, c.one_liner, c.batch, c.website, m.status AS mark,
              EXISTS (SELECT 1 FROM people pp WHERE pp.company_id = c.id AND pp.email IS NOT NULL) AS has_contact
       FROM json_each(?) AS p CROSS JOIN jobs j ON j.id = p.value JOIN companies c ON c.id = j.company_id LEFT JOIN job_marks m ON m.job_id = j.id
       ORDER BY p.key`,
        )
        .all(JSON.stringify(page)) as JobListRow[])
    : [];
  return { rows, total: of.reduce((a, n) => a + n, 0) };
}

/** How every open job came out (lib/relevance/judge.ts): counted from the index alone, and kept like the other totals. */
export function sortedJobs(): Sorted {
  const now = comparedNow();
  const rows = kept("sorted", () => db().prepare("SELECT verdict, verdict_code AS code, COUNT(*) AS n FROM jobs WHERE closed_at IS NULL GROUP BY 1, 2").all() as { verdict: string | null; code: string | null; n: number }[]);
  return sortedFrom(now ? rows : rows.map((r) => ({ ...r, verdict: null })));
}

/** How many current roles aren't for you by your preferences. */
export const leftOutCount = (): number =>
  spans({ days: null }).reduce(
    (n, s, i) =>
      n + kept(`out:${i}:${maxJobAgeDays()}:${outSql("j")}`, () => (db().prepare(`SELECT COUNT(*) AS n FROM jobs j INDEXED BY idx_jobs_newest JOIN companies c ON c.id = j.company_id WHERE j.closed_at IS NULL AND c.status != 'skipped' AND ${s.sql} AND ${outSql("j")}`).get(...s.args) as { n: number }).n),
    0,
  );

/** Roles for you that the list leaves out for their age alone (Settings → Latest jobs first): each once, and none whose newer copy is on the list. */
export const olderCount = (): number => {
  if (!maxJobAgeDays()) return 0;
  const same = "lower(trim(COALESCE(j.title, '')))";
  return kept(`older:${maxJobAgeDays()}`, () =>
    (
      db()
        .prepare(
          `SELECT COUNT(DISTINCT j.company_id || '|' || ${same}) AS n FROM jobs j JOIN companies c ON c.id = j.company_id LEFT JOIN job_marks m ON m.job_id = j.id
           WHERE j.closed_at IS NULL AND c.status != 'skipped' AND m.status IS NULL AND NOT (${recentJobSql("j")}) AND ${wantedSql("j")}
             AND NOT EXISTS (SELECT 1 FROM jobs j2 LEFT JOIN job_marks m2 ON m2.job_id = j2.id WHERE j2.company_id = j.company_id AND lower(trim(COALESCE(j2.title, ''))) = ${same}
                             AND (m2.status IS NOT NULL OR (j2.closed_at IS NULL AND ${recentJobSql("j2")} AND ${wantedSql("j2")})))`,
        )
        .get() as { n: number }
    ).n,
  );
};

/** The list as it opens: no search, no filter. */
const UNFILTERED: JobFilters = { tab: "all", q: "", where: "", mode: "", exp: null, days: null, added: null, min: 0, source: "", sort: "new", page: 1 };

export function jobTabCounts(): Record<JobTab, number> {
  const conn = db();
  // the same question as the unfiltered list's own total: asked once for both
  const all = sizes(where(UNFILTERED), UNFILTERED).reduce((a, n) => a + n, 0);
  const r = conn
    .prepare(
      `SELECT (SELECT COUNT(*) FROM job_marks WHERE status = 'saved') AS saved_n,
              (SELECT COUNT(*) FROM job_marks WHERE status IN ('applied','interview','offer','rejected')) AS applied_n`,
    )
    .get() as { saved_n: number; applied_n: number };
  return { all, saved: r.saved_n, applied: r.applied_n };
}

export interface JobDetail extends JobRow {
  company: string;
  one_liner: string | null;
  website: string | null;
  batch: string | null;
  company_location: string | null;
  company_country: string | null;
  company_key: string;
  mark: JobMark | null;
  note: string | null;
  applied_at: string | null;
}

export function jobDetail(id: number): JobDetail | null {
  return (
    (db()
      .prepare(
        `SELECT j.*, c.name AS company, c.one_liner, c.website, c.batch, c.location AS company_location, c.country AS company_country, c."key" AS company_key,
                m.status AS mark, m.note, m.applied_at
         FROM jobs j JOIN companies c ON c.id = j.company_id LEFT JOIN job_marks m ON m.job_id = j.id WHERE j.id = ?`,
      )
      .get(id) as JobDetail | undefined) ?? null
  );
}

export function otherRoles(companyId: number, exceptId: number): Pick<JobRow, "id" | "title" | "location" | "remote">[] {
  return db()
    .prepare(`SELECT id, title, location, remote FROM jobs WHERE company_id = ? AND id != ? AND closed_at IS NULL AND ${wantedSql("jobs")} ORDER BY rule_score DESC LIMIT 8`)
    .all(companyId, exceptId) as Pick<JobRow, "id" | "title" | "location" | "remote">[];
}

export function setJobMark(jobId: number, status: JobMark | null, note?: string) {
  clearJobCounts();
  if (!status) {
    db().prepare("DELETE FROM job_marks WHERE job_id = ?").run(jobId);
    return;
  }
  db()
    .prepare(
      `INSERT INTO job_marks (job_id, status, note, applied_at, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(job_id) DO UPDATE SET status = excluded.status, note = COALESCE(excluded.note, job_marks.note),
         applied_at = COALESCE(job_marks.applied_at, excluded.applied_at), updated_at = excluded.updated_at`,
    )
    .run(jobId, status, note ?? null, status === "applied" ? now() : null, now());
}

// ---------------------------------------------------------------- reasons → chips

export function whyAndSkills(reasons: string | null): { why: string[]; watch: string[]; skills: string[] } {
  const list = parseJson<string[]>(reasons, []);
  const skills = (list.find((r) => r.startsWith("+ Stack overlap:"))?.replace("+ Stack overlap:", "") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    why: list.filter((r) => r.startsWith("+") && !r.startsWith("+ Stack overlap")).map((r) => r.slice(2)),
    watch: list.filter((r) => r.startsWith("−")).map((r) => r.slice(2)),
    skills,
  };
}

export function workMode(j: Pick<JobRow, "remote" | "location" | "title"> & { reading?: string | null }): "Remote" | "Hybrid" | "On-site" {
  // what the listing says, where it was read (lib/relevance/read.ts)
  const said = unpackReading(j.reading)?.open.mode;
  if (said) return { remote: "Remote", hybrid: "Hybrid", onsite: "On-site" }[said] as "Remote" | "Hybrid" | "On-site";
  if (j.remote) return "Remote";
  if (/hybrid/i.test(`${j.location ?? ""} ${j.title ?? ""}`)) return "Hybrid";
  return "On-site";
}

// ---------------------------------------------------------------- Gemini write-ups, cached per job

export interface CachedAi {
  content: string;
  model: string | null;
  created_at: string;
  /** what your profile said when it was written (lib/skill-facts.ts profileVersion); null from before that was noted */
  version: string | null;
}

export function cachedAi(jobId: number, kind: string): CachedAi | null {
  return (db().prepare("SELECT content, model, created_at, version FROM job_ai WHERE job_id = ? AND kind = ?").get(jobId, kind) as CachedAi | undefined) ?? null;
}

export function saveAi(jobId: number, kind: string, content: string, model: string | null, version: string | null = null) {
  db()
    .prepare(
      `INSERT INTO job_ai (job_id, kind, content, model, created_at, version) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(job_id, kind) DO UPDATE SET content = excluded.content, model = excluded.model, created_at = excluded.created_at, version = excluded.version`,
    )
    .run(jobId, kind, content, model, now(), version);
}

// ---------------------------------------------------------------- answers for application forms

export interface ApplyAnswers {
  phone: string;
  notice_period: string;
  current_ctc: string;
  expected_ctc: string;
  earliest_start: string;
  relocate: string;
  work_authorization: string;
  years_experience: string;
  why_looking: string;
}

export const ANSWER_LABELS: Record<keyof ApplyAnswers, string> = {
  phone: "Phone",
  notice_period: "Notice period",
  current_ctc: "Current CTC",
  expected_ctc: "Expected CTC",
  earliest_start: "Earliest start date",
  relocate: "Open to relocating?",
  work_authorization: "Work authorisation / visa",
  years_experience: "Years of experience",
  why_looking: "Why you're looking (one or two lines)",
};

export function getAnswers(): ApplyAnswers {
  const blank = Object.fromEntries(Object.keys(ANSWER_LABELS).map((k) => [k, ""])) as unknown as ApplyAnswers;
  return { ...blank, ...parseJson<Partial<ApplyAnswers>>(setting("apply_answers"), {}) };
}

export function saveAnswers(a: ApplyAnswers) {
  putSetting("apply_answers", JSON.stringify(a));
}

// ---------------------------------------------------------------- where the open roles come from (kept 30 min)

export const sourceBreakdown = (): { source: string; n: number }[] =>
  kept(`sources:${wantedSql("jobs")}`, () => db().prepare(`SELECT source, COUNT(*) AS n FROM jobs WHERE closed_at IS NULL AND ${wantedSql("jobs")} GROUP BY source ORDER BY n DESC`).all() as { source: string; n: number }[], 30 * 60_000);
