import { getProfile } from "./profile";
import { pickFor } from "./tailored";
import { yearsBar, yearsBarSql } from "./relevance/years";
import { yearsInAll } from "./skill-facts";
import { db, now, parseJson } from "./db";
import { pipelinePrefs } from "./pipeline";
import { PREFS_KEY, prefsOf } from "./relevance/prefs";
import { READING } from "./relevance/read";
import { getSettings, putSetting, setting } from "./settings";
import type { RunLogger } from "./runner";
import { tenantBag } from "./tenant";
import { wrongGreeting } from "./text";
import type { JobRow } from "./types";

/**
 * How recent a role must be for ColdDoor to write to a founder about it, checked when an email
 * is written and again just before it goes out (15 Dec 2026: founders kept answering "the
 * position is filled", because roles were picked by match score with no age limit).
 *
 * Hacker News "Who is hiring?" posts stay up for months, and YC pages and job aggregators keep
 * old listings, so a post there counts for 3 weeks. A company's own careers board drops a role
 * when it's filled (ColdDoor re-reads it and closes what's gone), so a role there counts for
 * 45 days. Without a posting date, the day ColdDoor first saw the role counts.
 */
export const FRESH_DAYS = 21;
export const BOARD_FRESH_DAYS = 45;
/** Follow-ups go a few days after the first email, so they get this much longer. */
const FOLLOWUP_GRACE_DAYS = 14;

/** Read straight from the company's own careers board. */
export const COMPANY_BOARDS = [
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
  "careers",
] as const;

type JobDates = Pick<JobRow, "source" | "posted_at" | "created_at" | "closed_at"> & Partial<Pick<JobRow, "rule_score" | "verdict" | "verdict_why">>;

/** The score of a role that isn't for you (lib/relevance/judge.ts): below every other, so lists can tell from the score alone. */
export const LEFT_OUT = -1;
export const isOut = (j: Partial<Pick<JobRow, "rule_score">>): boolean => (j.rule_score ?? 0) <= LEFT_OUT;

const READ_BY = "jobs_read_by";
/** Set while the jobs wait to be compared with what was just saved (lib/score.ts). */
export const COMPARE_DUE = "compare_due";
/** How long ago that was asked, in ms; null when nothing is due. */
export function compareDueFor(at = Date.now()): number | null {
  const due = Date.parse((setting(COMPARE_DUE) ?? "").split(" ")[0]);
  return Number.isFinite(due) ? at - due : null;
}

/**
 * Are the open jobs here sorted by the present rules? After a release that changes them the next refresh does it,
 * for all in one go. Until then what the older rules let through is shown nowhere, counted nowhere, and nothing is
 * done with it by itself; saved and applied jobs stay where they are.
 */
export function comparedNow(): boolean {
  if (setting(COMPARE_DUE)) return false; // what they look for was just changed, and the jobs are being compared with it
  const bag = tenantBag<{ __flReadBy?: number }>();
  if (bag.__flReadBy === READING) return true;
  if (setting(READ_BY) !== String(READING)) {
    if (db().prepare("SELECT 1 FROM jobs WHERE closed_at IS NULL AND reading_v < ? LIMIT 1").get(READING)) return false;
    putSetting(READ_BY, String(READING)); // looked at once: an open job's reading never gets older again
  }
  bag.__flReadBy = READING;
  return true;
}
/** SQL: compared with what you look for, and not left out. What nobody has sorted yet isn't shown as if it were yours. */
export const wantedSql = (alias = "j"): string => (comparedNow() ? `(${alias}.verdict IS NOT NULL AND COALESCE(${alias}.rule_score, 0) > ${LEFT_OUT})` : "0");
/**
 * For "has this company a job that…": its own jobs, by the index that starts with the company. Without the name the engine
 * Turso runs (SQLite 3.45) takes the index made for counting verdicts, which begins with "still open", and goes through
 * thousands of other companies' jobs for each company: 16 million rows for one look at the Dashboard (1 January 2027;
 * tests/plans.test.ts asks it about every such statement).
 */
export const ITS_JOBS = "jobs j INDEXED BY idx_jobs_company_open";

/** SQL: it isn't for you, and its reasons say why. */
export const outSql = (alias = "j"): string => (comparedNow() ? `${alias}.verdict = 'out'` : "0");
/** SQL: passed every check. */
export const fitSql = (alias = "j"): string => (comparedNow() ? `${alias}.verdict = 'fit'` : "0");
/** Why it isn't for you, in its first reason; "" when nothing says. */
export const whyOut = (j: Partial<Pick<JobRow, "verdict_why">>): string => (parseJson<string[]>(j.verdict_why ?? null, [])[0] ?? "").replace(/\.$/, "");

/**
 * What ColdDoor may act on by itself (write, approve, send, apply, alert): a role that passed every
 * check, or one it couldn't be sure of that you saved, so you looked. One that isn't for you, never,
 * whatever its score or its mark; one that wasn't compared yet waits until it is.
 */
export const mayAct = (j: Partial<Pick<JobRow, "verdict">> & { mark?: string | null }): boolean => (j.verdict === "fit" || (j.verdict === "review" && j.mark === "saved")) && comparedNow();
/** The same in SQL, for a jobs table under the given alias. */
export const mayActSql = (alias = "j"): string => !comparedNow() ? "0" : `(${alias}.verdict = 'fit' OR (${alias}.verdict = 'review' AND EXISTS (SELECT 1 FROM job_marks ok WHERE ok.job_id = ${alias}.id AND ok.status = 'saved')))`;

export const freshDays = (source: string | null | undefined): number =>
  (COMPANY_BOARDS as readonly string[]).includes(source ?? "") ? BOARD_FRESH_DAYS : FRESH_DAYS;

/**
 * Jobs posted longer ago than this are hidden from the lists, never put on the apply list and never
 * written about (Settings → Latest jobs first; 7 days unless you change it, 0: no limit). Saved and
 * applied jobs stay, follow-ups in a running thread still go, and nothing is deleted.
 */
export function maxJobAgeDays(): number {
  const n = Number(getSettings().job_max_age_days);
  return Number.isFinite(n) && n > 0 ? Math.min(365, Math.round(n)) : 0;
}

/** SQL: posted (or first seen) within your job age limit; true without one. */
export function recentJobSql(alias = "j"): string {
  const d = maxJobAgeDays();
  return d ? `julianday(COALESCE(${alias}.posted_at, ${alias}.created_at)) > julianday('now', '-${d} days')` : "1";
}

/** How old (in days) a role may be for an email about it: your hour limit or the standard rule, within your job age limit. */
function limitDays(source: string | null | undefined, kind: "first" | "followup" = "first"): number {
  const max = pipelinePrefs().maxAgeHours;
  const base = max > 0 ? max / 24 : freshDays(source);
  if (kind === "followup") return base + FOLLOWUP_GRACE_DAYS; // the thread is already running
  const cap = maxJobAgeDays();
  return cap ? Math.min(base, cap) : base;
}

/** Days since the role was posted (or first seen, without a posting date). */
export function jobAgeDays(j: Pick<JobRow, "posted_at" | "created_at">, at = Date.now()): number | null {
  const posted = Date.parse(j.posted_at ?? "");
  const base = Number.isFinite(posted) ? posted : Date.parse(j.created_at ?? "");
  return Number.isFinite(base) ? (at - base) / 86_400_000 : null;
}

/** Still listed, recent enough to write about (your hour limit, when you set one), and not one you leave out. */
export function isFreshJob(j: JobDates, at = Date.now()): boolean {
  if (j.closed_at || isOut(j)) return false;
  const age = jobAgeDays(j, at);
  return age === null || age <= limitDays(j.source);
}

/** The same test in SQL, for a jobs table under the given alias. */
export function freshJobSql(alias = "j"): string {
  const boards = COMPANY_BOARDS.map((s) => `'${s}'`).join(",");
  const age = `julianday('now') - COALESCE(julianday(${alias}.posted_at), julianday(${alias}.created_at))`;
  const max = pipelinePrefs().maxAgeHours;
  const cap = maxJobAgeDays();
  const days = (d: number) => Number(cap ? Math.min(d, cap) : d);
  if (max > 0) return `(${alias}.closed_at IS NULL AND ${wantedSql(alias)} AND COALESCE((${age}) <= ${days(max / 24)}, 1))`;
  return `(${alias}.closed_at IS NULL AND ${wantedSql(alias)} AND COALESCE(${age} <= CASE WHEN ${alias}.source IN (${boards}) THEN ${days(BOARD_FRESH_DAYS)} ELSE ${days(FRESH_DAYS)} END, 1))`;
}

/** Why an email about this role shouldn't go out now, or null if it's fine. */
export function staleReason(j: JobDates, kind: "first" | "followup" = "first"): string | null {
  if (j.closed_at) return "the role is no longer listed, so it's probably filled";
  if (isOut(j)) return `it isn't for you by your preferences${whyOut(j) ? ` (${whyOut(j)})` : ""}`;
  const age = jobAgeDays(j);
  const limit = limitDays(j.source, kind);
  if (age !== null && age > limit)
    return age < 2 ? `the role was posted ${Math.round(age * 24)} hours ago, past your limit` : `the role was posted ${Math.round(age)} days ago, so it may be filled`;
  return null;
}

/** SQL: does the company hire for your kind of work, by the roles it lists? "yes" when one is for you, however old; "no" when none is; "unsaid" when it lists none. */
export const hiresYouSql = (id: string): string =>
  `CASE WHEN NOT EXISTS (SELECT 1 FROM jobs o INDEXED BY idx_jobs_company_open WHERE o.company_id = ${id} AND o.closed_at IS NULL) THEN 'unsaid' WHEN EXISTS (SELECT 1 FROM jobs o INDEXED BY idx_jobs_company_open WHERE o.company_id = ${id} AND o.closed_at IS NULL AND ${mayActSql("o")}) THEN 'yes' ELSE 'no' END`;

/** A listing's own two numbers, for a jobs table under the given alias. */
export const askedYearsSql = (alias = "j") => ({ years: `(${alias}.reading->>'$.years')`, to: `(${alias}.reading->>'$.yearsTo')` });
/** The years you're known to have: your own word or your résumé's dates, else what was read from it. */
export const ownYears = (): number | null => yearsInAll() ?? getProfile().analysis?.years_experience ?? null;
const unsaidYears = (): boolean => prefsOf(parseJson<unknown>(setting(PREFS_KEY), {})).unsaidYears;
/** SQL: its years let it go out without you (lib/relevance/years.ts). */
export function yearsMaySql(alias = "j"): string {
  const { years, to } = askedYearsSql(alias);
  return `(${yearsBarSql(years, to, ownYears(), unsaidYears(), `EXISTS (SELECT 1 FROM job_marks y WHERE y.job_id = ${alias}.id AND y.status = 'saved')`)})`;
}
type YearsOf = { mark?: string | null; asks_years?: number | null; asks_to?: number | null };
/** Why its years keep it from going out without you, or null. One you saved, you looked at: that it doesn't say is known. */
export const yearsStop = (j: YearsOf, me = yearsMe()): string | null => yearsBar({ years: j.asks_years ?? null, yearsTo: j.asks_to ?? null }, me.own, j.mark === "saved" || me.unsaid);
/** What that's compared with: asked once for a whole list. */
export const yearsMe = (): { own: number | null; unsaid: boolean } => ({ own: ownYears(), unsaid: unsaidYears() });
/** The two columns that takes, for a query. */
export const askedYearsCols = (alias = "j"): string => `${askedYearsSql(alias).years} AS asks_years, ${askedYearsSql(alias).to} AS asks_to`;

type Unread = Pick<JobRow, "verdict" | "verdict_why"> & YearsOf & { job_id: number | null; hires_you: string; mark: string | null };
/**
 * Why a first email can't go out on ColdDoor's own yes, or null when it can: its role isn't for you, isn't sure to
 * be, or wasn't compared yet; or it names no role, and what the company lists doesn't show that it hires you
 * (`unsure`: you said you want those that don't say).
 */
export function whyNotUnread(r: Unread, unsure = prefsOf(parseJson<unknown>(setting(PREFS_KEY), {})).unsure, me?: ReturnType<typeof yearsMe>): string | null {
  if (!comparedNow()) return "the role hasn't been compared with your preferences yet";
  if (r.job_id === null) return r.hires_you === "yes" || (r.hires_you === "unsaid" && unsure) ? null : r.hires_you === "no" ? "none of the roles it lists is for you by your preferences" : "it lists no role, so nothing says whom it hires or from where";
  if (mayAct(r)) return yearsStop(r, me);
  return r.verdict === "out" ? `the role isn't for you by your preferences (${whyOut(r)})` : whyOut(r) ? `check first: ${whyOut(r)}` : "the role hasn't been compared with your preferences yet";
}

/** SQL, for a drafts table called d: its role is compared, or you approved it, or it has none. One that isn't compared yet waits its turn. */
export const comparedSql = (): string => `NOT (d.kind = 'first' AND COALESCE(d.approved_by, '') <> 'you'${comparedNow() ? " AND EXISTS (SELECT 1 FROM jobs v WHERE v.id = d.job_id AND v.verdict IS NULL AND v.closed_at IS NULL)" : ""})`;

export const HELD_PREFIX = "Held back before sending:";

interface Waiting extends JobDates, Unread {
  id: number;
  kind: "first" | "followup";
  status: string;
  provider: string | null;
  provider_ref: string | null;
  message_id: string | null;
  sent_at: string | null;
  approved_by: string | null;
  company: string;
  /** how it begins, for whom it greets */
  opens: string;
}
/**
 * The approved and planned emails that shouldn't go out as things stand, each with why. One you
 * approved goes unless its role is closed, old or not for you, and when you approve it again after it was
 * held back, it goes: you looked. One ColdDoor approved has to pass today what let it approve it then.
 * `later`: only its role isn't compared yet, so it waits and isn't given back.
 */
function notNow(): { r: Waiting; why: string; later: boolean; fix?: string }[] {
  const rows = db()
    .prepare(
      `SELECT d.id, d.kind, d.status, d.provider, d.provider_ref, d.message_id, d.sent_at, d.job_id, d.approved_by, j.source, j.posted_at, j.created_at, j.closed_at, j.rule_score, j.verdict, j.verdict_why, ${askedYearsCols()}, m.status AS mark,
              CASE WHEN d.job_id IS NULL AND d.kind = 'first' THEN ${hiresYouSql("d.company_id")} ELSE '' END AS hires_you, c.name AS company, substr(d.body, 1, 80) AS opens
       FROM drafts d JOIN companies c ON c.id = d.company_id LEFT JOIN jobs j ON j.id = d.job_id LEFT JOIN job_marks m ON m.job_id = d.job_id
       WHERE d.status IN ('approved', 'scheduled') AND COALESCE(d.error, '') NOT LIKE ? AND NOT (COALESCE(d.approved_by, '') = 'you' AND d.held_at IS NOT NULL)`,
    )
    .all(`${HELD_PREFIX}%`) as Waiting[];
  if (!rows.length) return [];
  const sorted = comparedNow();
  const me = yearsMe();
  return rows.flatMap((r) => {
    // sorted by older rules: what it was found to be says nothing; when it was posted, and that it's gone, still do
    if (!sorted) r.rule_score = r.verdict = r.verdict_why = null;
    const stale = r.job_id === null ? null : staleReason(r, r.kind);
    if (stale) return [{ r, why: stale, later: false }];
    const greets = r.kind === "first" ? wrongGreeting(r.opens) : null;
    if (greets) return [{ r, why: `it greets “${greets}”, which isn't anybody's name`, later: false, fix: "Put the right name there" }];
    if (r.kind !== "first" || r.approved_by === "you") return [];
    if (!sorted) return [{ r, why: "the role hasn't been compared with your preferences yet", later: true }];
    const file = r.job_id === null ? null : pickFor("job", r.job_id);
    const why = whyNotUnread(r, undefined, me) ?? (file?.use === "wait" ? file.why : null);
    return why ? [{ r, why, later: r.job_id !== null && !r.verdict }] : [];
  });
}

/** Planned emails waiting at Brevo that shouldn't go out: only Brevo can give them back (lib/mailer.ts asks). Not one whose minute has come: that one is going. */
export const staleAtBrevo = (): Pick<Waiting, "id" | "provider_ref" | "message_id" | "company">[] =>
  notNow().filter(({ r }) => r.status === "scheduled" && r.provider === "brevo" && Date.parse(r.sent_at ?? "") > Date.now() + 60_000).map(({ r }) => r);

/**
 * Just before sending: what shouldn't go out as things stand doesn't. A first email goes back to To review
 * with the reason; a follow-up is skipped; one whose role isn't compared yet waits as approved. Ones waiting
 * at Google are then cancelled there by the sync (lib/gas.ts), except any due within 15 minutes, which may
 * already be on their way. `back`: what Brevo has given back.
 */
export function holdStaleEmails(log: RunLogger = () => {}, back: ReadonlySet<number> = new Set()): number {
  const conn = db();
  const soon = new Date(Date.now() + 15 * 60_000).toISOString();
  let held = 0;
  const set = (id: number, to: string, error: string | null, at: string | null = null) =>
    conn
      .prepare(
        `UPDATE drafts SET status = ?, sent_at = NULL, provider_ref = NULL, message_id = NULL, error = COALESCE(?, error), held_at = COALESCE(?, held_at), updated_at = ? WHERE id = ? AND status IN ('approved','scheduled')`,
      )
      .run(to, error, at, now(), id).changes > 0;
  for (const { r, why, later, fix } of notNow()) {
    if (r.status === "scheduled" && r.provider === "brevo" && !back.has(r.id)) continue;
    if (r.status === "scheduled" && r.provider_ref === "gas" && (r.sent_at ?? "") <= soon) continue; // Google may be sending it now
    if (later) {
      if (r.status === "scheduled" && set(r.id, "approved", null)) log(`  ${r.company}: waits until its role is compared with your preferences`);
    } else if (r.kind === "followup" ? set(r.id, "skipped", `Not sent: ${why}.`) : set(r.id, "draft", `${HELD_PREFIX} ${why}. ${fix ?? (r.job_id === null ? "Look at the company" : "Check it's still open")}, then approve it again, or rewrite it.`, now())) {
      held++;
      log(`  ${r.company}: ${r.kind === "followup" ? "follow-up skipped" : "held back"} (${why})`);
    }
  }
  if (held) log(`${held} email${held === 1 ? "" : "s"} about roles that are old, closed or not sure to be yours held back`);
  return held;
}
