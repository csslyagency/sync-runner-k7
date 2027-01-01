import { applyKit, aiReady, EXTENSION_WAIT_MS, type ApplyKit, type FormQuestion } from "./ai";
import { cleanEvidence, lastAttempt, openPresses, settleAttempt, startAttempt, type Attempt, type AttemptEvidence, type OpenPress } from "./apply-attempts";
import { db, now } from "./db";
import { getFile } from "./files";
import { pickFor, tailoredFor } from "./tailored";
import { askedYearsCols, mayAct, whyOut, yearsStop } from "./freshness";
import { readsAsReceived } from "../extension/received.js";
import { answerForm, forJob, writerName, writing, type FormAnswers } from "./form-answers";
import { boardsIn } from "./ingest/ats";
import { cachedAi, getAnswers, jobDetail, saveAi, setJobMark, type JobMark } from "./jobs";
import { getProfile } from "./profile";
import { resumeVersions, versionForRole, VERSION_LABELS, VERSIONS } from "./resume-versions";
import { getSettings, setting } from "./settings";
import { endsOf, type End } from "./experience";
import { getPersonal } from "./personal";
import { loadResume } from "./resume";
import { experienceInAll, isCurrent, profileVersion } from "./skill-facts";
import { currentTenant } from "./tenant";
import { Told } from "./told";
import type { JobRow } from "./types";

/**
 * What the browser extension ("Apply helper") gets for a page in Regular Jobs: the values to fill, the
 * job it's about, the résumé that fits it, its letter and the answers. It also keeps the record of
 * what was submitted. Who may ask, and for which workspace, is decided in lib/extension-keys.ts; the
 * same for a client-work workspace is in lib/freelance/extension.ts.
 *
 * Submit is pressed by you, or for your list when you switched that on. Each press is written down
 * first, so a job is never sent twice, and counts as an application only once the site says so in
 * its own words or you say it arrived (lib/apply-attempts.ts).
 */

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
  /** the same in whole months, for forms that ask years and months apart; "" when it isn't an exact time */
  experience_total: string;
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
  /** what you typed about yourself on your Profile (lib/personal.ts): never given to an AI */
  date_of_birth?: string;
  gender?: string;
  address?: string;
  state?: string;
  postal_code?: string;
  permanent_address?: string;
  /** your schools and jobs as your résumé data has them, latest first, for forms with a block for each */
  education?: Schooling[];
  work?: Job[];
}

export interface Schooling {
  school: string;
  degree: string;
  major: string;
  from: End | null;
  to: End | null;
}
export interface Job {
  company: string;
  title: string;
  from: End | null;
  to: End | null;
  current: boolean;
  text: string;
}

/** "B.Tech in Computer Science" → the degree and what it was in. One that doesn't say stays whole. */
export function splitDegree(text: string): { degree: string; major: string } {
  const t = text.replace(/\s+/g, " ").trim();
  const m = /^(.{2,60}?)\s*(?:\bin\b|,|\s[-–—|]\s|:)\s*([^,|;]{3,80})/i.exec(t) ?? /^([^(]{2,60}?)\s*\(([^)]{3,80})\)/.exec(t);
  return m && !/\d/.test(m[2]) ? { degree: m[1].trim(), major: m[2].trim() } : { degree: t, major: "" };
}

/** Your schools and jobs, from your résumé kept as data. What was only read out of a PDF's text isn't sure enough to go in by itself. */
export function history(): { education: Schooling[]; work: Job[] } {
  const r = loadResume();
  const day = (e: End | null) => (e ? e.year * 12 + (e.month ?? 6) : 0);
  const education = (r?.education ?? []).map((e) => ({ school: e.school.trim(), ...splitDegree(e.degree), ...endsOf(e.dates) })).map(({ current: _c, ...e }) => e);
  const work = (r?.experience ?? []).map((e) => ({ company: e.org.trim(), title: e.title.trim(), ...endsOf(e.dates), text: e.bullets.join("\n").slice(0, 1500) }));
  return {
    education: education.filter((e) => e.school).sort((a, b) => day(b.to ?? b.from) - day(a.to ?? a.from)).slice(0, 5),
    work: work.filter((w) => w.company || w.title).sort((a, b) => Number(b.current) - Number(a.current) || day(b.to ?? b.from) - day(a.to ?? a.from)).slice(0, 8),
  };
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
    ...experienceInAll(),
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
    ...getPersonal(),
    ...history(),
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

export interface JobHit {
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

const ATS_HOSTS = /(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|recruitee\.com|keka\.com|zohorecruit\.|personio\.|smartrecruiters\.com|breezy\.hr|teamtailor\.com|bamboohr\.com|rippling\.com|gem\.com|jobvite\.com|pinpointhq\.com|comeet\.com|join\.com|careers-page\.com|applytojob\.com|myworkdayjobs\.com|workday\.com|myworkdaysite\.com|oraclecloud\.com|eightfold\.ai|darwinbox\.(?:com|in)|avature\.net|phenompeople\.com|talentbrew\.com|radancy\.(?:com|net)|successfactors\.(?:com|eu)|taleo\.net|dayforcehcm\.com)$/i;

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
  // the one made for this very role: the same file its email would carry
  const own = j ? tailoredFor("job", j.id) : null;
  const made = own ? getFile(own.ref) : null;
  if (own && made) return { bytes: made.bytes, filename, label: own.label };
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

/** The job's apply kit (cover letter, why this company, one-line pitch): written before with today's profile, or now (Gemini, or Claude when Gemini can't). */
export async function kitForJob(jobId: number, fresh = false): Promise<ApplyKit & { by?: string | null }> {
  const version = profileVersion();
  const cached = fresh ? null : cachedAi(jobId, "kit");
  if (cached && isCurrent(cached, version)) return { ...(JSON.parse(cached.content) as ApplyKit), by: writerName(cached.model) };
  if (!aiReady()) throw new Told("Connect Gemini (or Claude) in ColdDoor → Settings first.");
  const j = jobDetail(jobId);
  if (!j) throw new Told("Job not found");
  return writing(`kit:${jobId}`, async () => {
    const { kit, model } = await applyKit(getProfile(), getSettings(), j, EXTENSION_WAIT_MS);
    saveAi(jobId, "kit", JSON.stringify(kit), model, version);
    return { ...kit, by: writerName(model) };
  });
}

/** The kit if it's there and still true: one written before you changed your profile is written again when a form needs it. */
export function cachedKit(jobId: number, version = profileVersion()): ApplyKit | null {
  const k = cachedAi(jobId, "kit");
  return k && isCurrent(k, version) ? (JSON.parse(k.content) as ApplyKit) : null;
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
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
    const step = o.step === null ? null : n(o.step);
    out.push({ id, label, help, type, options: options?.length ? options : undefined, max, required: o.required === true, ...(type === "number" && { min: n(o.min), most: n(o.most), step: step === undefined ? 1 : step === null || step > 0 ? step : 1 }) });
    if (out.length >= 60) break;
  }
  return out;
}

/** Answers for a form's own questions in Regular Jobs (lib/form-answers.ts). */
export const answersFor = (jobId: number | null, questions: FormQuestion[], fresh = false): Promise<FormAnswers> => answerForm(forJob(jobId), questions, { fresh });

// ---------------------------------------------------------------- applications that were submitted

export interface Claim {
  auto: boolean;
  answers: Attempt["answers"];
  by: string | null;
  host?: string | null;
  resume?: string | null;
  /** you were told an earlier press was never confirmed, and want to press again */
  again?: boolean;
}

export interface Claimed {
  ok: boolean;
  /** the attempt to settle afterwards */
  attempt?: number;
  why?: string;
  /** unconfirmed: pressed before, and nobody knows whether it arrived */
  code?: "off" | "applied" | "twin" | "unconfirmed" | "not-here" | "not-for-you";
}

const day = (at: string) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const UNSURE = (at: string) => `Submit was pressed for this job on ${day(at)}, and nothing says whether it arrived. Look for a confirmation email first.`;

/** Marks this job as being sent, unless somebody (another browser, a run before) already did. (Written as versions before the attempts table read it.) */
export function takeClaim(jobId: number, auto = false): boolean {
  const was = JSON.stringify({ state: "pressed", at: now(), auto, answers: [], by: null, proof: null });
  return db().prepare("INSERT INTO job_ai (job_id, kind, content, model, created_at) VALUES (?, 'sent', ?, NULL, ?) ON CONFLICT(job_id, kind) DO NOTHING").run(jobId, was, now()).changes > 0;
}
export const dropClaim = (jobId: number): void => void db().prepare("DELETE FROM job_ai WHERE job_id = ? AND kind = 'sent'").run(jobId);

/**
 * Asked before Submit is pressed. Written down first, so a job is never sent twice: not after a
 * crash halfway, not from a second browser. Sending by itself needs your switch on, and stops when
 * Submit was pressed for this job before or you already applied. Your own click may go again, but
 * after an earlier press nobody confirmed, only once you've been told.
 */
export function claimApplication(jobId: number, c: Claim): Claimed {
  const last = lastAttempt(jobId);
  const open = last && (last.state === "unknown" || last.state === "pressed") ? last : null;
  if (c.auto) {
    if (!getSettings().auto_submit) return { ok: false, code: "off", why: "Submitting by itself is switched off in ColdDoor." };
    const mark = extJob(jobId)?.mark;
    if (mark && mark !== "saved") return { ok: false, code: "applied", why: "You already applied to this one." };
    if (last?.state === "confirmed") return { ok: false, code: "applied", why: "This one was already submitted." };
    // checked here, whatever list or tab it came from: only a role that's for you goes out unread
    const fit = db().prepare(`SELECT verdict, verdict_why, ${askedYearsCols("jobs")} FROM jobs WHERE id = ?`).get(jobId) as (Pick<JobRow, "verdict" | "verdict_why"> & { asks_years: number | null; asks_to: number | null }) | undefined;
    if (!fit || !mayAct({ ...fit, mark })) return { ok: false, code: "not-for-you", why: fit?.verdict === "out" ? `This role isn't for you by your preferences${whyOut(fit) ? `: ${whyOut(fit)}` : ""}. Nothing was sent.` : `Check this one yourself before it goes: ${fit && whyOut(fit) ? whyOut(fit) : "it hasn't been compared with your preferences yet"}.` };
    const years = yearsStop({ ...fit, mark });
    if (years) return { ok: false, code: "not-for-you", why: `Check this one yourself before it goes: ${years}. Nothing was sent.` };
    const file = pickFor("job", jobId);
    if (file.use === "wait") return { ok: false, code: "not-for-you", why: `Not submitted by itself: ${file.why}.` };
    if (file.use === "tailored" && !c.resume) return { ok: false, code: "not-for-you", why: "Its tailored resume wasn't attached to the form. Check this one yourself. Nothing was sent." };
    // the same role listed twice (two sources): sending one of them is enough
    const twin = db()
      .prepare(
        `SELECT 1 FROM jobs a JOIN jobs b ON b.company_id = a.company_id AND b.id != a.id AND lower(trim(COALESCE(b.title, ''))) = lower(trim(COALESCE(a.title, '')))
         LEFT JOIN job_marks m ON m.job_id = b.id LEFT JOIN job_ai s ON s.job_id = b.id AND s.kind = 'sent'
         WHERE a.id = ? AND (m.status IN ('applied','interview','offer','rejected') OR s.job_id IS NOT NULL) LIMIT 1`,
      )
      .get(jobId);
    if (twin) return { ok: false, code: "twin", why: "You already applied to this role through another listing." };
    if (open) return { ok: false, code: "unconfirmed", why: UNSURE(open.started_at) };
    if (!takeClaim(jobId, true)) return { ok: false, code: "unconfirmed", why: "Submit was already pressed once for this job. Check your email for a confirmation before you send it again." };
  } else {
    if (open && !c.again) return { ok: false, code: "unconfirmed", why: `${UNSURE(open.started_at)} If it didn't arrive, say so in ColdDoor (Jobs → that job), and Submit works again.` };
    takeClaim(jobId);
  }
  return { ok: true, attempt: startAttempt(jobId, { auto: c.auto, by: c.by, host: c.host ?? null, resume: c.resume ?? null, answers: c.answers }) };
}

export interface Outcome {
  result: "submitted" | "not-sent" | "unknown";
  proof: string | null;
  evidence?: unknown;
  attempt?: number | null;
}

/** What "submitted" from the browser is worth: confirmed when the site's words say it was received, else not known. */
export function weighed(o: Outcome): { state: "confirmed" | "failed" | "unknown"; proof: string | null; evidence: AttemptEvidence | null } {
  const proof = (o.proof ?? "").replace(/\s+/g, " ").trim().slice(0, 300) || null;
  const evidence = cleanEvidence(o.evidence);
  if (o.result === "not-sent") return { state: "failed", proof: null, evidence };
  if (o.result === "submitted" && readsAsReceived(proof)) return { state: "confirmed", proof, evidence };
  return { state: "unknown", proof: null, evidence: { ...evidence, signs: [...(evidence?.signs ?? []), ...(proof ? [`The page said “${proof.slice(0, 120)}”`] : [])] } };
}

/** After Submit: confirmed by the site (the job is marked applied), nothing sent (it can be pressed again), or not known (kept until you've looked). */
export function settleApplication(jobId: number, o: Outcome): "confirmed" | "failed" | "unknown" {
  const w = weighed(o);
  const last = lastAttempt(jobId);
  const id = o.attempt ?? (last && last.state !== "failed" ? last.id : null) ?? startAttempt(jobId, { auto: false, by: null, host: null, resume: null, answers: [] });
  // a confirmed one stays confirmed, whatever a late report says
  if (!settleAttempt(id, w.state, { by: w.state === "unknown" ? null : "site", proof: w.proof, evidence: w.evidence })) return "confirmed";
  if (w.state === "failed") dropClaim(jobId);
  if (w.state === "confirmed") {
    markApplied(jobId, true);
    db().prepare("UPDATE job_ai SET content = json_set(content, '$.state', 'submitted', '$.proof', ?) WHERE job_id = ? AND kind = 'sent' AND json_valid(content)").run(w.proof ?? "", jobId);
  }
  return w.state;
}

/** You looked, and say whether it arrived. */
export function settleByHand(jobId: number, arrived: boolean): void {
  const last = lastAttempt(jobId);
  if (last && last.state !== "confirmed") settleAttempt(last.id, arrived ? "confirmed" : "failed", { by: "you" });
  if (arrived) markApplied(jobId, true);
  else dropClaim(jobId);
}

/** Jobs where Submit was pressed and nobody knows whether it arrived. */
export const openJobPresses = (): OpenPress[] =>
  openPresses((ids) => db().prepare(`SELECT j.id, COALESCE(j.title, 'Role') AS title, c.name AS company, COALESCE(j.apply_url, j.url) AS url FROM jobs j JOIN companies c ON c.id = j.company_id WHERE j.id IN (${ids.map(() => "?").join(",")})`).all(...ids) as { id: number; title: string; company: string; url: string | null }[]);

// ---------------------------------------------------------------- what you already did at this company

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
