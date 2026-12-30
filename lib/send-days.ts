import { dayKey } from "./day";
import { db } from "./db";

/**
 * What each day's scheduled runs came up against (table sending_days, one row for each of your days, like the
 * daily counts). The emails themselves are in the drafts table; this keeps what leaves no trace
 * there: runs with nothing left to write, companies the AI refused, runs while paused. Together
 * they answer "why no more than this a day" (lib/capacity.ts).
 */
const ADDED = ["runs", "full_runs", "no_match", "ai_waiting", "ai_stopped", "held", "paused"] as const;
/** the latest count, or the day's highest: the same waiting email is met again by every run */
const HIGHEST = ["no_slot", "for_you"] as const;

type Added = (typeof ADDED)[number];
type Highest = (typeof HIGHEST)[number];

export type DayNotes = Record<Added | Highest, number>;

const EMPTY: DayNotes = { runs: 0, full_runs: 0, no_match: 0, ai_waiting: 0, ai_stopped: 0, held: 0, paused: 0, no_slot: 0, for_you: 0 };

export const today = (at = Date.now()): string => dayKey(at);

/** Adds to today's row. Never stops a run: it's a note about it. */
export function noteDay(n: Partial<DayNotes>): void {
  const names = [...ADDED, ...HIGHEST].filter((k) => Number(n[k]) > 0);
  if (!names.length) return;
  try {
    db()
      .prepare(
        `INSERT INTO sending_days (day, ${names.join(", ")}) VALUES (?${", ?".repeat(names.length)})
         ON CONFLICT (day) DO UPDATE SET ${names.map((k) => ((HIGHEST as readonly string[]).includes(k) ? `${k} = MAX(${k}, excluded.${k})` : `${k} = ${k} + excluded.${k}`)).join(", ")}`,
      )
      .run(today(), ...names.map((k) => Math.round(Number(n[k]))));
  } catch (err) {
    console.error(`[sending days] not noted: ${err instanceof Error ? err.message.slice(0, 160) : "unknown error"}`);
  }
}

/** The last days' notes, by day. */
export function dayNotes(days = 7): Map<string, DayNotes> {
  const rows = db()
    .prepare("SELECT * FROM sending_days WHERE day >= ?")
    .all(today(Date.now() - (days - 1) * 86_400_000)) as (Record<string, number> & { day: string })[];
  return new Map(rows.map((r) => [r.day, Object.fromEntries(Object.keys(EMPTY).map((k) => [k, Number(r[k] ?? 0)])) as DayNotes]));
}
