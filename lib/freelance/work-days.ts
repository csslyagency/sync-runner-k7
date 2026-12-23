import { freelanceDb } from "./schema";

/** What happened each day (UTC) by itself: counts only, for the Automation page and the totals. */

export const DAY_COUNTS = ["runs", "fits", "drafted", "held", "planned", "sent", "trial", "failed", "unsure"] as const;
export type DayCount = (typeof DAY_COUNTS)[number];
export type WorkDay = { day: string } & Record<DayCount, number>;

export const today = (at = Date.now()): string => new Date(at).toISOString().slice(0, 10);

export function noteWorkDay(add: Partial<Record<DayCount, number>>, at = Date.now()): void {
  const some = DAY_COUNTS.filter((k) => add[k]);
  if (!some.length) return;
  freelanceDb()
    .prepare(`INSERT INTO work_days (day, ${some.join(", ")}) VALUES (?, ${some.map(() => "?").join(", ")}) ON CONFLICT (day) DO UPDATE SET ${some.map((k) => `${k} = work_days.${k} + excluded.${k}`).join(", ")}`)
    .run(today(at), ...some.map((k) => add[k]!));
}

/** The last days that had anything, newest first. */
export function workDays(limit = 14): WorkDay[] {
  return freelanceDb().prepare(`SELECT day, ${DAY_COUNTS.join(", ")} FROM work_days ORDER BY day DESC LIMIT ?`).all(limit) as WorkDay[];
}
