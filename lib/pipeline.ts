import { parseJson } from "./db";
import { putSetting, setting } from "./settings";

/**
 * Latest jobs first (17 Dec 2026). Every source's roles meet in one order: by how long ago the
 * role was actually posted, never by which source was read first or when ColdDoor found it.
 *
 * Freshness bands (hours since posting, configurable): critical ≤1, high ≤6, normal ≤24, low ≤48,
 * optional ≤72, then whole days. A role without a posting time is "unknown" and comes last: a
 * role ColdDoor only just found may have been posted months ago. Within a band, the better match
 * goes first, so a strong match never loses to a weak one posted a minute later, and an old strong
 * match never outranks a newer eligible one.
 *
 * The same order is used when new emails are written (lib/drafts.ts) and when approved ones get
 * their send times (lib/mailer.ts).
 */

export interface PipelinePrefs {
  /** band edges in hours since posting: critical, high, normal, low, optional */
  tiers: [number, number, number, number, number];
  /** skip roles posted longer ago than this; 0 = the standard rule (3 weeks for Hacker News, YC
   *  and aggregators, 45 days for a company's own careers board) */
  maxAgeHours: number;
  /** before anything is planned: the address must be well-formed, its domain must take email, and
   *  it mustn't be a throwaway inbox */
  verifyEmails: boolean;
  /** automatic mode approves an address only at or above this confidence (0–100) */
  minConfidence: number;
  /** how the Jobs page opens: the newest posted first, or the best match */
  listBy: "new" | "match";
}

export const DEFAULT_PIPELINE: PipelinePrefs = { tiers: [1, 6, 24, 48, 72], maxAgeHours: 0, verifyEmails: true, minConfidence: 80, listBy: "new" };

export const TIER_NAMES = ["Critical", "High", "Normal", "Low", "Optional"] as const;

export function pipelinePrefs(): PipelinePrefs {
  const p = { ...DEFAULT_PIPELINE, ...parseJson<Partial<PipelinePrefs>>(setting("pipeline"), {}) };
  const t = Array.isArray(p.tiers) && p.tiers.length === 5 && p.tiers.every((n) => Number.isFinite(n) && n > 0) ? p.tiers : DEFAULT_PIPELINE.tiers;
  return { ...p, tiers: [...t].sort((a, b) => a - b) as PipelinePrefs["tiers"] };
}

export function savePipelinePrefs(p: PipelinePrefs): void {
  putSetting("pipeline", JSON.stringify(p));
}

/** Hours since the role was posted; null when the source doesn't say (never the time ColdDoor found it). */
export function postedHoursAgo(posted_at: string | null | undefined, at = Date.now()): number | null {
  const t = Date.parse(posted_at ?? "");
  return Number.isFinite(t) ? Math.max(0, (at - t) / 3_600_000) : null;
}

/** Smaller is sooner: bands 0–4, then 5 + whole days past the last band, unknown last. */
export const UNKNOWN_RANK = 100_000;

export function priorityRank(posted_at: string | null | undefined, p: PipelinePrefs = pipelinePrefs(), at = Date.now()): number {
  const h = postedHoursAgo(posted_at, at);
  if (h === null) return UNKNOWN_RANK;
  const i = p.tiers.findIndex((edge) => h <= edge);
  return i >= 0 ? i : 5 + Math.floor((h - p.tiers[4]) / 24);
}

export function priorityLabel(rank: number, p: PipelinePrefs = pipelinePrefs()): string {
  if (rank === UNKNOWN_RANK) return "Unknown posting time";
  if (rank < 5) return `${TIER_NAMES[rank]} (posted within ${p.tiers[rank]} h)`;
  const days = Math.floor(p.tiers[4] / 24) + (rank - 5);
  return `Older (posted ${days}–${days + 1} days ago)`;
}

/** The same rank in SQL, for a jobs table under the given alias. */
export function priorityRankSql(alias = "j", p: PipelinePrefs = pipelinePrefs()): string {
  const h = `((julianday('now') - julianday(${alias}.posted_at)) * 24)`;
  const [a, b, c, d, e] = p.tiers;
  return `(CASE WHEN julianday(${alias}.posted_at) IS NULL THEN ${UNKNOWN_RANK}
    WHEN ${h} <= ${a} THEN 0 WHEN ${h} <= ${b} THEN 1 WHEN ${h} <= ${c} THEN 2 WHEN ${h} <= ${d} THEN 3 WHEN ${h} <= ${e} THEN 4
    ELSE 5 + CAST((${h} - ${e}) / 24 AS INTEGER) END)`;
}
