/** When something was posted, and how fresh that makes it. Never from when ColdDoor found it. */

const DAY = 86_400_000;

/** How fresh, from when it was posted. */
export type Freshness = "critical" | "very_high" | "high" | "normal" | "low" | "optional" | "old" | "unknown";
export const FRESHNESS_LABEL: Record<Freshness, string> = {
  critical: "In the last 20 minutes",
  very_high: "In the last hour",
  high: "1 to 6 hours ago",
  normal: "6 to 24 hours ago",
  low: "24 to 48 hours ago",
  optional: "2 to 3 days ago",
  old: "Older than 3 days",
  unknown: "Posting time unknown",
};
/** Only the day is known: "2026-12-22", or midnight exactly, which is how some sources write a day. */
export const dayOnly = (postedAt: string | null): boolean => Boolean(postedAt && (/^\d{4}-\d\d-\d\d$/.test(postedAt) || /T00:00:00(?:\.000)?(?:Z|\+00:00)$/.test(postedAt)));

export function freshness(postedAt: string | null, at = Date.now()): Freshness {
  const t = Date.parse(postedAt ?? "");
  if (!Number.isFinite(t)) return "unknown";
  const min = Math.max(0, (at - t) / 60_000);
  if (dayOnly(postedAt) && min <= 24 * 60) return "normal"; // "just posted" needs a time
  if (min <= 20) return "critical";
  if (min <= 60) return "very_high";
  if (min <= 6 * 60) return "high";
  if (min <= 24 * 60) return "normal";
  if (min <= 48 * 60) return "low";
  if (min <= 72 * 60) return "optional";
  return "old";
}

/** In the order they're shown: the newest first, "nobody says when" last. */
export const BANDS: Freshness[] = ["critical", "very_high", "high", "normal", "low", "optional", "old", "unknown"];

/** A list that's newest first, told in bands. */
export const inBands = <T>(rows: T[], postedAt: (r: T) => string | null, at = Date.now()): { title: string; rows: T[] }[] =>
  BANDS.map((band) => ({ title: FRESHNESS_LABEL[band], rows: rows.filter((r) => freshness(postedAt(r), at) === band) })).filter((g) => g.rows.length);

/**
 * When it was posted, in one form (UTC), so listings from every source sort together. A bare day
 * stays a day. A time still to come is a clock or a time zone off: it counts as now; days ahead, as
 * not known. Nothing gets a date from when ColdDoor found it.
 */
export function tidyPosted(v: string | null, at = Date.now()): string | null {
  const t = Date.parse(v ?? "");
  if (!v || !Number.isFinite(t)) return null;
  if (t > at + 60_000) return t - at <= 1.1 * DAY ? new Date(at).toISOString() : null;
  return /^\d{4}-\d\d-\d\d$/.test(v.trim()) ? v.trim() : new Date(t).toISOString();
}

/**
 * For a source that only says when a listing last changed: it was posted then, or before. A change
 * days ago puts it among the older ones, where it belongs. A change in the last 3 days says nothing
 * about when it was posted, so that's not known: a year-old role edited this morning isn't new.
 */
export function postedByThen(changed: string | null | undefined, at = Date.now()): string | null {
  const t = Date.parse(changed ?? "");
  return Number.isFinite(t) && at - t > 3 * DAY ? new Date(t).toISOString() : null;
}
