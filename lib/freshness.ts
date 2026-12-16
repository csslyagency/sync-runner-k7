import { db, now } from "./db";
import { pipelinePrefs } from "./pipeline";
import type { RunLogger } from "./runner";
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

type JobDates = Pick<JobRow, "source" | "posted_at" | "created_at" | "closed_at">;

export const freshDays = (source: string | null | undefined): number =>
  (COMPANY_BOARDS as readonly string[]).includes(source ?? "") ? BOARD_FRESH_DAYS : FRESH_DAYS;

/** Days since the role was posted (or first seen, without a posting date). */
export function jobAgeDays(j: Pick<JobRow, "posted_at" | "created_at">, at = Date.now()): number | null {
  const posted = Date.parse(j.posted_at ?? "");
  const base = Number.isFinite(posted) ? posted : Date.parse(j.created_at ?? "");
  return Number.isFinite(base) ? (at - base) / 86_400_000 : null;
}

/** Still listed and recent enough to write about (your hour limit, when you set one). */
export function isFreshJob(j: JobDates, at = Date.now()): boolean {
  if (j.closed_at) return false;
  const age = jobAgeDays(j, at);
  const max = pipelinePrefs().maxAgeHours;
  if (max > 0) return age === null || age * 24 <= max;
  return age === null || age <= freshDays(j.source);
}

/** The same test in SQL, for a jobs table under the given alias. */
export function freshJobSql(alias = "j"): string {
  const boards = COMPANY_BOARDS.map((s) => `'${s}'`).join(",");
  const age = `julianday('now') - COALESCE(julianday(${alias}.posted_at), julianday(${alias}.created_at))`;
  const max = pipelinePrefs().maxAgeHours;
  if (max > 0) return `(${alias}.closed_at IS NULL AND COALESCE((${age}) * 24 <= ${Number(max)}, 1))`;
  return `(${alias}.closed_at IS NULL AND COALESCE(${age} <= CASE WHEN ${alias}.source IN (${boards}) THEN ${BOARD_FRESH_DAYS} ELSE ${FRESH_DAYS} END, 1))`;
}

/** Why an email about this role shouldn't go out now, or null if it's fine. */
export function staleReason(j: JobDates, kind: "first" | "followup" = "first"): string | null {
  if (j.closed_at) return "the role is no longer listed, so it's probably filled";
  const age = jobAgeDays(j);
  const max = pipelinePrefs().maxAgeHours;
  const limit = (max > 0 ? max / 24 : freshDays(j.source)) + (kind === "followup" ? FOLLOWUP_GRACE_DAYS : 0);
  if (age !== null && age > limit)
    return age < 2 ? `the role was posted ${Math.round(age * 24)} hours ago, past your limit` : `the role was posted ${Math.round(age)} days ago, so it may be filled`;
  return null;
}

export const HELD_PREFIX = "Held back before sending:";

/**
 * Just before sending: approved and planned emails whose role has gone old or closed don't go
 * out. A first email goes back to To review with the reason; a follow-up is skipped. Ones waiting
 * at Google are then cancelled there by the sync (lib/gas.ts), except any due within 15 minutes,
 * which may already be on their way. A first email you approve again after it was held back is
 * left alone: you checked the role.
 */
export function holdStaleEmails(log: RunLogger = () => {}): number {
  const conn = db();
  const soon = new Date(Date.now() + 15 * 60_000).toISOString();
  const rows = conn
    .prepare(
      `SELECT d.id, d.kind, d.status, d.provider, d.provider_ref, d.sent_at, j.source, j.posted_at, j.created_at, j.closed_at, c.name AS company
       FROM drafts d JOIN jobs j ON j.id = d.job_id JOIN companies c ON c.id = d.company_id
       WHERE d.status IN ('approved', 'scheduled') AND COALESCE(d.error, '') NOT LIKE ?`,
    )
    .all(`${HELD_PREFIX}%`) as (JobDates & {
    id: number;
    kind: "first" | "followup";
    status: string;
    provider: string | null;
    provider_ref: string | null;
    sent_at: string | null;
    company: string;
  })[];
  let held = 0;
  for (const r of rows) {
    const why = staleReason(r, r.kind);
    if (!why) continue;
    if (r.status === "scheduled" && r.provider === "brevo") continue; // waiting at Brevo: only Brevo can take it back
    if (r.status === "scheduled" && r.provider_ref === "gas" && (r.sent_at ?? "") <= soon) continue; // Google may be sending it now
    const changed =
      r.kind === "followup"
        ? conn
            .prepare("UPDATE drafts SET status = 'skipped', sent_at = NULL, provider_ref = NULL, message_id = NULL, error = ?, updated_at = ? WHERE id = ? AND status IN ('approved','scheduled')")
            .run(`Not sent: ${why}.`, now(), r.id).changes
        : conn
            .prepare("UPDATE drafts SET status = 'draft', sent_at = NULL, provider_ref = NULL, message_id = NULL, error = ?, updated_at = ? WHERE id = ? AND status IN ('approved','scheduled')")
            .run(`${HELD_PREFIX} ${why}. Check it's still open, then approve it again, or rewrite it.`, now(), r.id).changes;
    if (changed) {
      held++;
      log(`  ${r.company}: ${r.kind === "followup" ? "follow-up skipped" : "held back"} (${why})`);
    }
  }
  if (held) log(`${held} email${held === 1 ? "" : "s"} about old or closed roles held back`);
  return held;
}
