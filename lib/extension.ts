import crypto from "node:crypto";
import { getUser, homeDb, tenantOf } from "./accounts";
import { aiReady, applyKit, EXTENSION_WAIT_MS, formAnswers, type AnswerBasis, type ApplyKit, type FormQuestion } from "./ai";
import { claudeConnected } from "./claude";
import { db, now, parseJson } from "./db";
import { getFile } from "./files";
import { boardsIn } from "./ingest/ats";
import { ANSWER_LABELS, cachedAi, getAnswers, jobDetail, saveAi, setJobMark, type JobMark } from "./jobs";
import { getProfile } from "./profile";
import { resumeVersions, versionForRole, VERSION_LABELS, VERSIONS } from "./resume-versions";
import { savedForAi } from "./saved-answers";
import { getSettings, putSetting, setting } from "./settings";
import { currentTenant, multiUser, NoTenantError, runAs, tenantBag } from "./tenant";

/**
 * The browser extension ("Apply helper"): it fills a careers-page form from your ColdDoor
 * profile, attaches the résumé that fits the role and, when you say you submitted, marks the
 * job applied. You check the form and press Submit yourself; nothing here submits anything.
 *
 * The extension signs in with a key you make in Settings (shown once). Only a SHA-256 hash of
 * the key is stored: in the accounts database next to your account (accounts mode), or in your
 * own settings (single-user mode). Making a new key replaces the old one; Turn off deletes it.
 */

export const KEY_PREFIX = "cdx_";
const hashKey = (key: string) => crypto.createHash("sha256").update(key).digest("hex");

interface SingleKey {
  hash: string;
  created_at: string;
  last_used_at: string | null;
}

export interface ExtensionKeyInfo {
  created_at: string;
  last_used_at: string | null;
}

/** Makes a new key for the signed-in person (the old one stops working) and returns it once. */
export function newExtensionKey(): string {
  const key = KEY_PREFIX + crypto.randomBytes(32).toString("base64url");
  const hash = hashKey(key);
  if (multiUser()) {
    const t = currentTenant();
    if (!t) throw new NoTenantError();
    const home = homeDb();
    home.prepare("DELETE FROM extension_keys WHERE user_id = ?").run(t.userId);
    home.prepare("INSERT INTO extension_keys (key_hash, user_id, created_at) VALUES (?, ?, ?)").run(hash, t.userId, now());
  } else {
    putSetting("extension_key", JSON.stringify({ hash, created_at: now(), last_used_at: null } satisfies SingleKey));
  }
  return key;
}

export function extensionKeyInfo(): ExtensionKeyInfo | null {
  if (multiUser()) {
    const t = currentTenant();
    if (!t) return null;
    return (homeDb().prepare("SELECT created_at, last_used_at FROM extension_keys WHERE user_id = ?").get(t.userId) as ExtensionKeyInfo | undefined) ?? null;
  }
  const k = parseJson<SingleKey | null>(setting("extension_key"), null);
  return k ? { created_at: k.created_at, last_used_at: k.last_used_at } : null;
}

export function removeExtensionKey(): void {
  if (multiUser()) {
    const t = currentTenant();
    if (!t) throw new NoTenantError();
    homeDb().prepare("DELETE FROM extension_keys WHERE user_id = ?").run(t.userId);
  } else putSetting("extension_key", "");
}

// ---------------------------------------------------------------- the API's door

const CORS = {
  // the key in the Authorization header is the only way in (no cookies), so any origin may ask
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "600",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS } });
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS });
}

export function withCors(res: Response): Response {
  for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v);
  return res;
}

const NOT_VALID = "This key doesn't work any more. Make a new one in ColdDoor → Settings → Browser extension.";
const TOUCH_EVERY_MS = 10 * 60_000; // note "last used" at most every 10 minutes (each note is a write)

/** Runs fn as the person whose extension key came with the request, or answers 401. */
export async function withExtensionKey(req: Request, fn: () => Promise<Response>): Promise<Response> {
  const m = /^Bearer\s+(cdx_[A-Za-z0-9_-]{20,100})\s*$/.exec(req.headers.get("authorization") ?? "");
  if (!m) return json({ error: "Connect the extension first: paste your key from ColdDoor → Settings → Browser extension." }, 401);
  const hash = hashKey(m[1]);
  const stale = (at: string | null) => !at || Date.now() - Date.parse(at) > TOUCH_EVERY_MS;
  if (multiUser()) {
    const home = homeDb();
    const row = home.prepare("SELECT user_id, last_used_at FROM extension_keys WHERE key_hash = ?").get(hash) as { user_id: number; last_used_at: string | null } | undefined;
    const user = row ? getUser(row.user_id) : undefined;
    if (!row || !user || user.status !== "active") return json({ error: NOT_VALID }, 401);
    if (stale(row.last_used_at)) home.prepare("UPDATE extension_keys SET last_used_at = ? WHERE key_hash = ?").run(now(), hash);
    return runAs(tenantOf(user), fn);
  }
  const k = parseJson<SingleKey | null>(setting("extension_key"), null);
  if (!k?.hash || k.hash.length !== hash.length || !crypto.timingSafeEqual(Buffer.from(k.hash), Buffer.from(hash))) return json({ error: NOT_VALID }, 401);
  if (stale(k.last_used_at)) putSetting("extension_key", JSON.stringify({ ...k, last_used_at: now() }));
  return fn();
}

// ---------------------------------------------------------------- what a form gets filled with

export interface FillValues {
  first_name: string;
  last_name: string;
  full_name: string;
  email: string;
  phone: string;
  location: string;
  city: string;
  country: string;
  linkedin: string;
  github: string;
  website: string;
  headline: string;
  years_experience: string;
  notice_period: string;
  current_ctc: string;
  expected_ctc: string;
  earliest_start: string;
  relocate: string;
  work_authorization: string;
  why_looking: string;
  /** for forms with a separate middle-name box: "Asha Rao Iyer" → middle "Rao", last "Iyer" */
  middle_name: string;
  last_only: string;
  /** for forms with a separate country-code list: "+91" and the number without it */
  dial_code: string;
  phone_national: string;
  /** the currency your CTC is in, for lists next to salary boxes */
  currency: string;
}

const DIAL: [RegExp, string][] = [
  [/india/i, "+91"],
  [/united arab|\buae\b|dubai/i, "+971"],
  [/united kingdom|\buk\b|england/i, "+44"],
  [/united states|\busa?\b|canada/i, "+1"],
  [/singapore/i, "+65"],
  [/australia/i, "+61"],
  [/germany/i, "+49"],
  [/netherlands/i, "+31"],
  [/ireland/i, "+353"],
  [/pakistan/i, "+92"],
  [/bangladesh/i, "+880"],
];

/** "+91 98765 43210" → its code and the rest; no "+": the code of your country (from your location). */
export function splitPhone(phone: string, country: string): { code: string; national: string } {
  const p = phone.trim();
  const m = /^\+\s*(\d{1,3}?)[\s-]*(\d[\d\s-]{6,})$/.exec(p) ?? null;
  const known = DIAL.find(([, code]) => p.replace(/\s/g, "").startsWith(code));
  if (known) return { code: known[1], national: p.replace(/\s/g, "").slice(known[1].length).replace(/\D/g, "") };
  if (m) return { code: `+${m[1]}`, national: m[2].replace(/\D/g, "") };
  return { code: DIAL.find(([re]) => re.test(country))?.[1] ?? "", national: p.replace(/[^\d]/g, "") };
}

export function fillValues(): FillValues {
  const p = getProfile();
  const a = getAnswers();
  const name = p.name.trim().replace(/\s+/g, " ");
  const parts = name.split(" ");
  const loc = p.location.split(",").map((x) => x.trim()).filter(Boolean);
  const years = a.years_experience || (p.analysis?.years_experience ? String(p.analysis.years_experience) : "");
  const country = loc.length > 1 ? loc[loc.length - 1] : "";
  const phone = splitPhone(a.phone, country || p.location);
  const ctc = `${a.expected_ctc} ${a.current_ctc}`;
  const currency = /₹|\binr\b|\blpa\b|\blakhs?\b|\brs\.?\b|crore/i.test(ctc)
    ? "INR"
    : (/\b(usd|eur|gbp|aed|sgd|aud|cad)\b/i.exec(ctc)?.[1]?.toUpperCase() ?? (/\$/.test(ctc) ? "USD" : /india/i.test(country) ? "INR" : ""));
  return {
    first_name: parts[0] ?? "",
    last_name: parts.length > 1 ? parts.slice(1).join(" ") : "",
    full_name: name,
    email: (p.email || getSettings().sender_email || currentTenant()?.email || "").trim(),
    phone: a.phone,
    location: p.location.trim(),
    city: loc[0] ?? "",
    country: loc.length > 1 ? loc[loc.length - 1] : "",
    linkedin: p.linkedin_url.trim(),
    github: p.github.trim(),
    website: p.website.trim(),
    headline: p.headline.trim(),
    years_experience: years,
    notice_period: a.notice_period,
    current_ctc: a.current_ctc,
    expected_ctc: a.expected_ctc,
    earliest_start: a.earliest_start,
    relocate: a.relocate,
    work_authorization: a.work_authorization,
    why_looking: a.why_looking,
    middle_name: parts.length > 2 ? parts.slice(1, -1).join(" ") : "",
    last_only: parts.length > 1 ? parts[parts.length - 1] : "",
    dial_code: phone.code,
    phone_national: phone.national,
    currency,
  };
}

// ---------------------------------------------------------------- which ColdDoor job a page is

export interface ExtJob {
  id: number;
  title: string;
  company: string;
  score: number | null;
  where: string | null;
  mark: JobMark | null;
  closed: boolean;
}

interface JobHit {
  id: number;
  title: string | null;
  company: string;
  rule_score: number | null;
  location: string | null;
  remote: string | null;
  mark: JobMark | null;
  closed_at: string | null;
}

const HIT_SQL = `SELECT j.id, j.title, c.name AS company, j.rule_score, j.location, j.remote, m.status AS mark, j.closed_at
  FROM jobs j JOIN companies c ON c.id = j.company_id LEFT JOIN job_marks m ON m.job_id = j.id`;

const toExt = (h: JobHit): ExtJob => ({
  id: h.id,
  title: h.title ?? "Role",
  company: h.company,
  score: h.rule_score === null ? null : Math.max(0, h.rule_score),
  where: h.remote ?? h.location,
  mark: h.mark,
  closed: Boolean(h.closed_at),
});

/** Pieces of a job address that name one job: UUIDs, long numbers, short codes (Workable, Comeet). */
export function jobTokens(raw: string): string[] {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return [];
  }
  const pieces = [...u.pathname.split("/"), ...u.searchParams.values()].map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });
  const out = new Set<string>();
  for (const p of pieces) {
    for (const m of p.matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi)) out.add(m[0].toLowerCase());
    for (const m of p.matchAll(/(?<![\w])\d{5,}(?![\w])/g)) out.add(m[0]);
    if (/^[A-Za-z0-9]{8,14}$/.test(p) && /\d/.test(p) && /[A-Za-z]/.test(p) && !/^[a-f0-9]{32,}$/i.test(p)) out.add(p.toLowerCase());
    for (const m of p.matchAll(/\b[0-9A-F]{2}\.[0-9A-F]{3,}\b/gi)) out.add(m[0].toLowerCase()); // Comeet position uid
  }
  return [...out].slice(0, 6);
}

/** "jobs.lever.co/acme/123/apply?x=1" → "jobs.lever.co/acme/123": host and path without the apply step. */
export function corePath(raw: string): string | null {
  try {
    const u = new URL(raw);
    const path = u.pathname.replace(/\/+$/, "").replace(/\/(apply|application|applications\/new|apply-now|form)$/i, "");
    if (path.split("/").filter(Boolean).length < 2) return null; // a bare site or one word: too vague
    return `${u.hostname.replace(/^www\./, "")}${path}`.toLowerCase();
  } catch {
    return null;
  }
}

const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9+#]+/g, " ")
      .split(" ")
      .filter((w) => w.length > 1 && !/^(the|and|for|with|at|in|of|to|job|jobs|careers|apply|application|role|position|opening|remote|hybrid)$/.test(w)),
  );

/** How alike a page's title is to a job title: the share of the job title's words found, and how many. */
export function titleLikeness(page: string, job: string): { like: number; hits: number } {
  const a = words(page);
  const b = words(job);
  if (!b.size) return { like: 0, hits: 0 };
  let hits = 0;
  for (const w of b) if (a.has(w)) hits++;
  return { like: hits / b.size, hits };
}
const better = (x: { like: number; hits: number }, y: { like: number; hits: number }) => y.like - x.like || y.hits - x.hits;

/** The registrable part of a host: careers.acme.co.in → acme.co.in, jobs.acme.com → acme.com. */
function siteOf(host: string): string {
  const h = host.toLowerCase().replace(/^www\./, "");
  const parts = h.split(".");
  const twoPart = /^(co|com|org|net|ac|gov|edu)\.[a-z]{2}$/.test(parts.slice(-2).join("."));
  return parts.slice(twoPart ? -3 : -2).join(".");
}

const ATS_HOSTS = /(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|recruitee\.com|keka\.com|zohorecruit\.|personio\.|smartrecruiters\.com|breezy\.hr|teamtailor\.com|bamboohr\.com|rippling\.com|gem\.com|jobvite\.com|pinpointhq\.com|comeet\.com|join\.com|careers-page\.com|applytojob\.com|myworkdayjobs\.com|workday\.com)$/i;

export interface PageMatch {
  job: ExtJob | null; // the one this page is (confident)
  candidates: ExtJob[]; // others it may be, best first
  how: "address" | "board" | "site" | "none";
}

/**
 * Finds the ColdDoor job behind a careers page. Tries, in order: a job id in the address (or in an
 * application form's frame), the address itself, then the company's job board or website with
 * the page title to pick the role.
 */
export function matchPage(urls: string[], title: string): PageMatch {
  const conn = db();
  const list = [...new Set(urls.filter((u) => /^https?:\/\//i.test(u)))].slice(0, 8);
  const seen = new Map<number, JobHit>();
  const byAddress: JobHit[] = [];

  for (const u of list) {
    for (const t of jobTokens(u)) {
      const hits = conn
        .prepare(`${HIT_SQL} WHERE instr(lower(COALESCE(j.url, '')), ?) > 0 OR instr(lower(COALESCE(j.apply_url, '')), ?) > 0 ORDER BY j.closed_at IS NOT NULL, j.id DESC LIMIT 5`)
        .all(t, t) as JobHit[];
      for (const h of hits) if (!seen.has(h.id)) (seen.set(h.id, h), byAddress.push(h));
    }
    const core = corePath(u);
    if (core && !byAddress.length) {
      const hits = conn
        .prepare(`${HIT_SQL} WHERE instr(lower(COALESCE(j.url, '')), ?) > 0 OR instr(lower(COALESCE(j.apply_url, '')), ?) > 0 ORDER BY j.closed_at IS NOT NULL, j.id DESC LIMIT 5`)
        .all(core, core) as JobHit[];
      for (const h of hits) if (!seen.has(h.id)) (seen.set(h.id, h), byAddress.push(h));
    }
  }
  if (byAddress.length) {
    const ranked = [...byAddress].sort((a, b) => better(titleLikeness(title, a.title ?? ""), titleLikeness(title, b.title ?? "")));
    return { job: toExt(ranked[0]), candidates: ranked.slice(1, 6).map(toExt), how: "address" };
  }

  // the company's board on a careers service, or its own website: pick the role by the page title
  const pool: JobHit[] = [];
  let how: PageMatch["how"] = "none";
  for (const u of list) {
    for (const b of boardsIn(u)) {
      const hits = conn
        .prepare(`${HIT_SQL} WHERE j.board = ? AND j.closed_at IS NULL ORDER BY COALESCE(j.rule_score, 0) DESC LIMIT 60`)
        .all(`${b.provider}:${b.slug.toLowerCase()}`) as JobHit[];
      if (hits.length) how = "board";
      for (const h of hits) if (!seen.has(h.id)) (seen.set(h.id, h), pool.push(h));
    }
  }
  if (!pool.length) {
    for (const u of list) {
      let host = "";
      try {
        host = new URL(u).hostname;
      } catch {
        continue;
      }
      if (ATS_HOSTS.test(host)) continue;
      const site = siteOf(host);
      const hits = conn
        .prepare(
          `${HIT_SQL} WHERE j.closed_at IS NULL AND j.company_id IN (SELECT id FROM companies WHERE lower(COALESCE(domain, '')) = ? LIMIT 3)
           ORDER BY COALESCE(j.rule_score, 0) DESC LIMIT 60`,
        )
        .all(site) as JobHit[];
      if (hits.length) how = "site";
      for (const h of hits) if (!seen.has(h.id)) (seen.set(h.id, h), pool.push(h));
    }
  }
  if (!pool.length) return { job: null, candidates: [], how: "none" };
  const ranked = pool
    .map((h) => ({ h, ...titleLikeness(title, h.title ?? "") }))
    .sort((a, b) => better(a, b) || (b.h.rule_score ?? 0) - (a.h.rule_score ?? 0));
  const best = ranked[0];
  const runnerUp = ranked[1];
  // sure only when the title fits well and clearly better than the next role (more of its words, or a fuller fit)
  const confident = best.like >= 0.75 && best.hits >= 2 && (!runnerUp || better(runnerUp, best) > 0);
  return {
    job: confident ? toExt(best.h) : null,
    candidates: ranked.slice(confident ? 1 : 0, confident ? 6 : 8).map((r) => toExt(r.h)),
    how,
  };
}

/** Open jobs whose company or title has the words typed. */
export function searchJobs(q: string): ExtJob[] {
  const t = q.trim().toLowerCase().replace(/[%_]/g, "").slice(0, 80);
  if (t.length < 2) return [];
  return (
    db()
      .prepare(
        `${HIT_SQL} WHERE j.closed_at IS NULL AND (lower(c.name) LIKE ? OR lower(COALESCE(j.title, '')) LIKE ?)
         ORDER BY lower(c.name) LIKE ? DESC, COALESCE(j.rule_score, 0) DESC LIMIT 8`,
      )
      .all(`%${t}%`, `%${t}%`, `${t}%`) as JobHit[]
  ).map(toExt);
}

export function extJob(id: number): ExtJob | null {
  const h = db().prepare(`${HIT_SQL} WHERE j.id = ?`).get(id) as JobHit | undefined;
  return h ? toExt(h) : null;
}

// ---------------------------------------------------------------- résumé and marks

export interface ResumePick {
  bytes: Buffer;
  filename: string;
  label: string;
}

/** The résumé for this role: your version for its type (Best fit page), else your main résumé. */
export function resumeFor(jobId: number | null): ResumePick | null {
  const filename = (setting("resume_filename") || "Resume.pdf").replace(/[^\w .()-]+/g, "_");
  const j = jobId ? jobDetail(jobId) : null;
  if (j) {
    const pick = versionForRole(j.title ?? "", j.text ?? "");
    const file = pick ? getFile(pick.version.ref) : null;
    if (pick && file) return { bytes: file.bytes, filename, label: `${VERSION_LABELS[pick.variant]} version` };
  } else {
    const all = resumeVersions();
    for (const v of ["fullstack", ...VERSIONS] as const) {
      const file = all[v] ? getFile(all[v]!.ref) : null;
      if (file) return { bytes: file.bytes, filename, label: `${VERSION_LABELS[v]} version` };
    }
  }
  const main = getFile(getSettings().resume_path || null);
  return main ? { bytes: main.bytes, filename, label: "Main résumé" } : null;
}

const AFTER_APPLYING: JobMark[] = ["applied", "interview", "offer", "rejected"];

/** Marks a job applied (keeps a later outcome), or takes a plain "applied" back. */
export function markApplied(jobId: number, applied: boolean): JobMark | null {
  const cur = (db().prepare("SELECT status FROM job_marks WHERE job_id = ?").get(jobId) as { status: JobMark } | undefined)?.status ?? null;
  if (applied) {
    if (cur && AFTER_APPLYING.includes(cur)) return cur;
    setJobMark(jobId, "applied");
    return "applied";
  }
  if (cur === "applied") setJobMark(jobId, null);
  return cur === "applied" ? null : cur;
}

/** Who wrote something, for the extension: "Gemini" or "Claude". */
export const writerName = (model: string | null | undefined) => (!model ? null : model.startsWith("claude") ? "Claude" : "Gemini");

/**
 * What the AI is writing for this person right now. A form filled again before it's done waits for
 * the same answer: it isn't written (or paid for) twice.
 */
function writing<T>(what: string, write: () => Promise<T>): Promise<T> {
  const now = (tenantBag<{ __flWriting?: Map<string, Promise<unknown>> }>().__flWriting ??= new Map());
  const same = now.get(what) as Promise<T> | undefined;
  if (same) return same;
  const work = write().finally(() => now.delete(what));
  now.set(what, work);
  return work;
}

/** The job's apply kit (cover letter, why this company, one-line pitch): cached, or written now (Gemini, or Claude when Gemini can't). */
export async function kitForJob(jobId: number, fresh = false): Promise<ApplyKit & { by?: string | null }> {
  const cached = fresh ? null : cachedAi(jobId, "kit");
  if (cached) return { ...(JSON.parse(cached.content) as ApplyKit), by: writerName(cached.model) };
  if (!aiReady()) throw new Error("Connect Gemini (or Claude) in ColdDoor → Settings first.");
  const j = jobDetail(jobId);
  if (!j) throw new Error("Job not found");
  return writing(`kit:${jobId}`, async () => {
    const { kit, model } = await applyKit(getProfile(), getSettings(), j, EXTENSION_WAIT_MS);
    saveAi(jobId, "kit", JSON.stringify(kit), model);
    return { ...kit, by: writerName(model) };
  });
}

export function cachedKit(jobId: number): ApplyKit | null {
  const k = cachedAi(jobId, "kit");
  return k ? (JSON.parse(k.content) as ApplyKit) : null;
}

// ---------------------------------------------------------------- the form's own questions

/**
 * Questions never sent to the AI, whatever the page says (the extension already leaves them, this
 * is the second lock): personal and protected details, ID numbers, consent and legal statements.
 */
const NEVER_ANSWER =
  /\b(gender|sex|race|racial|ethnic\w*|hispanic|latin[oax]|veteran|disabilit\w*|disabled|sexual orientation|lgbt\w*|transgender|pronouns?|date of birth|birth ?date|dob|how old|religio\w*|caste|marital|pregnan\w*|social security|ssn|aadhaa?r|pan (card|number)|passport (number|no)|national id|salary history|signature|initials|captcha|password|otp|consent|i agree|acknowledge|certify|declar\w*|attest\w*|background (check|verification))\b/i;

const QUESTION_TYPES: FormQuestion["type"][] = ["short", "long", "select", "radio", "combo", "multi", "tags", "tick", "number", "date"];
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** The questions the extension sent, checked: known shapes only, never a protected or legal question, 60 at most. */
export function cleanQuestions(raw: unknown): FormQuestion[] {
  if (!Array.isArray(raw)) return [];
  const out: FormQuestion[] = [];
  for (const r of raw.slice(0, 80)) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const id = typeof o.id === "string" && /^[\w-]{1,48}$/.test(o.id) ? o.id : null;
    const type = QUESTION_TYPES.find((t) => t === o.type) ?? null;
    const label = clean(o.label, 500);
    if (!id || !type || label.length < 3 || NEVER_ANSWER.test(label)) continue;
    const options = Array.isArray(o.options) ? [...new Set(o.options.map((x) => clean(x, 200)).filter(Boolean))].slice(0, 60) : undefined;
    if ((type === "select" || type === "radio" || type === "multi") && (!options || options.length < (type === "multi" ? 1 : 2))) continue;
    if (options?.some((x) => /^(i )?(agree|consent|acknowledge|certify|declare)/i.test(x))) continue; // a consent choice
    const max = typeof o.max === "number" && Number.isInteger(o.max) && o.max > 0 ? Math.min(20_000, o.max) : undefined;
    const help = clean(o.help, 500) || undefined;
    out.push({ id, label, help, type, options: options?.length ? options : undefined, max, required: o.required === true });
    if (out.length >= 60) break;
  }
  return out;
}

/** The cache key of a question for a job: the same wording and options get the same answer. */
function questionKey(q: FormQuestion): string {
  const text = `${q.type}|${q.label.toLowerCase()}|${(q.options ?? []).join("|").toLowerCase()}`;
  return `qa:${crypto.createHash("sha1").update(text).digest("hex").slice(0, 20)}`;
}

type Written = { answer: string | string[]; basis: AnswerBasis };

/**
 * Answers for a form's own questions: saved ones first (per job, so filling again costs nothing),
 * the rest written in one AI call. An empty answer means "the profile doesn't say: leave it for the
 * candidate"; basis "unsure" means it's a likely answer the candidate confirms once.
 */
export async function answersFor(
  jobId: number | null,
  questions: FormQuestion[],
  fresh = false,
): Promise<{ answers: Record<string, string | string[]>; basis: Record<string, AnswerBasis>; by: string | null; saved: number }> {
  const answers: Record<string, string | string[]> = {};
  const basis: Record<string, AnswerBasis> = {};
  const todo: FormQuestion[] = [];
  let saved = 0;
  for (const q of questions) {
    const hit = jobId && !fresh ? cachedAi(jobId, questionKey(q)) : null;
    if (hit) {
      const w = JSON.parse(hit.content) as Partial<Written>;
      answers[q.id] = w.answer ?? "";
      basis[q.id] = w.basis ?? "known";
      saved++;
    } else todo.push(q);
  }
  if (!todo.length) return { answers, basis, by: null, saved };
  if (!aiReady() && !(getSettings().forms_by_claude && claudeConnected())) throw new Error("Connect Gemini (or Claude) in ColdDoor → Settings to have these answered.");
  const a = getAnswers();
  // answers you typed on other forms count as facts too (personal ones never go to the AI)
  const standard = { ...Object.fromEntries((Object.keys(ANSWER_LABELS) as (keyof typeof ANSWER_LABELS)[]).map((k) => [ANSWER_LABELS[k], a[k]])), ...savedForAi() };
  const j = jobId ? jobDetail(jobId) : null;
  const v = fillValues();
  const facts = { name: v.full_name, email: v.email, phone: v.dial_code && !/^\+/.test(v.phone) ? `${v.dial_code} ${v.phone}` : v.phone, location: v.location, source: j?.source ?? null };
  // by question, not by the page's field ids: those can differ when the form is filled again
  const out = await writing(`answers:${jobId}:${todo.map(questionKey).sort().join()}`, async () => {
    const written = await formAnswers(getProfile(), standard, j, todo, facts);
    const byQuestion = new Map<string, Written>();
    for (const q of todo) {
      const w: Written = { answer: written.answers[q.id] ?? "", basis: written.basis[q.id] ?? "known" };
      byQuestion.set(questionKey(q), w);
      if (jobId) saveAi(jobId, questionKey(q), JSON.stringify({ ...w, question: q.label }), written.model);
    }
    return { byQuestion, model: written.model };
  });
  for (const q of todo) {
    const w = out.byQuestion.get(questionKey(q));
    answers[q.id] = w?.answer ?? "";
    basis[q.id] = w?.basis ?? "known";
  }
  return { answers, basis, by: writerName(out.model), saved };
}

// ---------------------------------------------------------------- what you already did at this company

// ---------------------------------------------------------------- applications the extension submits

/** What went out for a job: "pressed" (Submit was pressed, not confirmed yet) or "submitted" (the site confirmed it). */
export interface SentApplication {
  state: "pressed" | "submitted";
  at: string;
  auto: boolean; // sent by itself, not by your click
  answers: { label: string; answer: string }[];
  by: string | null;
  proof: string | null; // the site's own words ("Thank you for applying")
}

export function sentApplication(jobId: number): SentApplication | null {
  return parseJson<SentApplication | null>(cachedAi(jobId, "sent")?.content ?? null, null);
}

/**
 * Asked before Submit is pressed. Written down first, so a job is never sent twice: not after a
 * crash halfway, not from a second browser. Sending by itself needs your switch on, and stops when
 * Submit was pressed for this job before or you already applied; your own click may go again.
 */
export function claimApplication(jobId: number, auto: boolean, answers: SentApplication["answers"], by: string | null): { ok: boolean; why?: string } {
  if (auto) {
    if (!getSettings().auto_submit) return { ok: false, why: "Submitting by itself is switched off in ColdDoor." };
    const mark = extJob(jobId)?.mark;
    if (mark && mark !== "saved") return { ok: false, why: "You already applied to this one." };
    // the same role listed twice (two sources): sending one of them is enough
    const twin = db()
      .prepare(
        `SELECT 1 FROM jobs a JOIN jobs b ON b.company_id = a.company_id AND b.id != a.id AND lower(trim(COALESCE(b.title, ''))) = lower(trim(COALESCE(a.title, '')))
         LEFT JOIN job_marks m ON m.job_id = b.id LEFT JOIN job_ai s ON s.job_id = b.id AND s.kind = 'sent'
         WHERE a.id = ? AND (m.status IN ('applied','interview','offer','rejected') OR s.job_id IS NOT NULL) LIMIT 1`,
      )
      .get(jobId);
    if (twin) return { ok: false, why: "You already applied to this role through another listing." };
    const row = JSON.stringify({ state: "pressed", at: now(), auto, answers, by, proof: null } satisfies SentApplication);
    const took = db()
      .prepare("INSERT INTO job_ai (job_id, kind, content, model, created_at) VALUES (?, 'sent', ?, NULL, ?) ON CONFLICT(job_id, kind) DO NOTHING")
      .run(jobId, row, now()).changes;
    return took ? { ok: true } : { ok: false, why: "Submit was already pressed once for this job. Check your email for a confirmation before you send it again." };
  }
  saveAi(jobId, "sent", JSON.stringify({ state: "pressed", at: now(), auto, answers, by, proof: null } satisfies SentApplication), null);
  return { ok: true };
}

/** After Submit: the site confirmed it (kept as the record), or nothing was sent (the claim is given back). */
export function settleApplication(jobId: number, result: "submitted" | "not-sent", proof: string | null): void {
  if (result === "not-sent") {
    db().prepare("DELETE FROM job_ai WHERE job_id = ? AND kind = 'sent'").run(jobId);
    return;
  }
  const s = sentApplication(jobId);
  saveAi(jobId, "sent", JSON.stringify({ ...(s ?? { at: now(), auto: false, answers: [], by: null }), state: "submitted", proof } satisfies SentApplication), null);
}

export interface CompanyHistory {
  /** your first email to the company, if any: when it went (or is planned), and whether they replied */
  emailed: { at: string | null; status: string; replied: boolean } | null;
  /** other roles there you marked applied (or further) */
  applied: { title: string; at: string | null }[];
}

/** So the extension can say "you already emailed them" or "you applied to another role here" before you fill. */
export function companyHistory(jobId: number): CompanyHistory | null {
  const conn = db();
  const j = conn.prepare("SELECT company_id FROM jobs WHERE id = ?").get(jobId) as { company_id: number } | undefined;
  if (!j) return null;
  const e = conn
    .prepare(
      `SELECT sent_at AS at, status, reply_at IS NOT NULL AS replied FROM drafts
       WHERE company_id = ? AND kind = 'first' AND status IN ('approved','scheduled','sent','replied','interview','closed')
       ORDER BY COALESCE(sent_at, created_at) DESC LIMIT 1`,
    )
    .get(j.company_id) as { at: string | null; status: string; replied: number } | undefined;
  const applied = conn
    .prepare(
      `SELECT COALESCE(jb.title, 'a role') AS title, m.applied_at AS at FROM job_marks m JOIN jobs jb ON jb.id = m.job_id
       WHERE jb.company_id = ? AND jb.id != ? AND m.status IN ('applied','interview','offer','rejected')
       ORDER BY m.applied_at DESC LIMIT 3`,
    )
    .all(j.company_id, jobId) as { title: string; at: string | null }[];
  return { emailed: e ? { at: e.at, status: e.status, replied: Boolean(e.replied) } : null, applied };
}
