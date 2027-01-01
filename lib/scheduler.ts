import crypto from "node:crypto";
import { jsonRows } from "./batch";
import { homeDb } from "./accounts";
import { connectionLost } from "./db";

/**
 * What the scheduled work needs to run every 20 minutes without treading on itself, in the accounts
 * database (one place every run and the website can see):
 *
 * - a lease, so one worker at a time does a job. It's renewed while the work goes on and runs out by
 *   itself a few minutes after a worker dies, so a killed run never blocks the next one for hours;
 * - when each source was read, how it went and when it's due again (sooner tries after a failure,
 *   further apart while it keeps failing, never sooner than the source asks);
 * - a short history of runs, for the Health page.
 *
 * Times are UTC. Everything stored here is a count, a time or a short code.
 */

const iso = (t: number) => new Date(t).toISOString();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs work that's safe to run twice, again (three times at most) when the connection to a database was lost. */
export async function steady<T>(work: () => T | Promise<T>, onLost: () => void = () => {}, tries = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await work();
    } catch (err) {
      if (i >= tries || !connectionLost(err)) throw err;
      onLost();
      await wait(300 * 2 ** i + Math.random() * 300);
    }
  }
}

/** A fault in one word, for the public run log. What it really said is kept in the accounts database. */
export const faultCode = (err: unknown): string => (/BLOCKED|quota|limit (was )?(reached|exceeded)/i.test(String(err)) ? "limit" : connectionLost(err) ? "connection" : "error");

// ---------------------------------------------------------------- leases

export class LeaseLost extends Error {
  constructor(name: string) {
    super(`Another run took over "${name}"; this one stops here.`);
  }
}

export interface Lease {
  /** call between steps: renews when it's time to, and throws LeaseLost if someone else has it now */
  check(): void;
  release(): void;
}

/** One worker at a time per name: null when another one holds it. */
export function takeLease(name: string, ttlMs = 5 * 60_000): Lease | null {
  const holder = crypto.randomUUID();
  const t = Date.now();
  const got = homeDb()
    .prepare(
      `INSERT INTO leases (name, holder, acquired_at, expires_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (name) DO UPDATE SET holder = excluded.holder, acquired_at = excluded.acquired_at, expires_at = excluded.expires_at
       WHERE leases.expires_at < ? RETURNING holder`,
    )
    .get(name, holder, iso(t), iso(t + ttlMs), iso(t)) as { holder: string } | undefined;
  if (got?.holder !== holder) return null;
  let renewed = t;
  let lost = false;
  const renew = () => {
    const at = Date.now();
    const r = homeDb().prepare("UPDATE leases SET expires_at = ? WHERE name = ? AND holder = ?").run(iso(at + ttlMs), name, holder);
    if (!r.changes) lost = true;
    else renewed = at;
  };
  const timer = setInterval(() => {
    try {
      renew();
    } catch {
      // the database didn't answer: the next check() tries again
    }
  }, ttlMs / 3);
  timer.unref();
  return {
    check() {
      if (!lost && Date.now() - renewed > ttlMs / 3) renew();
      if (lost) throw new LeaseLost(name);
    },
    release() {
      clearInterval(timer);
      if (!lost) homeDb().prepare("DELETE FROM leases WHERE name = ? AND holder = ?").run(name, holder);
    },
  };
}

/** Who holds a lease now, if anyone (for the Health page). */
export function leaseHeld(name: string, at = Date.now()): { since: string; until: string } | null {
  const r = homeDb().prepare("SELECT acquired_at, expires_at FROM leases WHERE name = ?").get(name) as { acquired_at: string; expires_at: string } | undefined;
  return r && Date.parse(r.expires_at) > at ? { since: r.acquired_at, until: r.expires_at } : null;
}

// ---------------------------------------------------------------- sources: due, read, resting

export interface SourceHealth {
  source: string;
  every_minutes: number;
  last_started_at: string | null;
  last_success_at: string | null;
  last_ms: number | null;
  last_count: number | null;
  last_added: number | null;
  last_changed: number | null;
  last_error: string | null;
  failures: number;
  next_due_at: string | null;
}

export function sourceHealth(prefix: string): Map<string, SourceHealth> {
  const rows = homeDb().prepare("SELECT * FROM source_health WHERE source >= ? AND source < ?").all(`${prefix}:`, `${prefix};`) as SourceHealth[];
  return new Map(rows.map((r) => [r.source.slice(prefix.length + 1), r]));
}

/** A run a few minutes early still counts as due. */
export const SLACK_MS = 3 * 60_000;
const FIRST_RETRY_MS = 15 * 60_000;
const LONGEST_REST_MS = 6 * 3_600_000;

export function isDue(h: Pick<SourceHealth, "next_due_at"> | undefined, at = Date.now()): boolean {
  const due = Date.parse(h?.next_due_at ?? "");
  return !Number.isFinite(due) || due - SLACK_MS <= at;
}

/** Which of these are due now; with `failing`, also the ones resting after a failed read. */
export function dueNow<T extends string>(ids: T[], known: Map<string, SourceHealth>, { failing = false, at = Date.now() } = {}): T[] {
  return ids.filter((id) => isDue(known.get(id), at) || (failing && (known.get(id)?.failures ?? 0) > 0));
}

/**
 * When to read it again. After a good read: when it asks. After failures: 15 minutes, then twice as
 * long each time up to 6 hours (one careful try each time, so a source that's down is hardly
 * bothered and one that's back is noticed), spread a little so sources don't all return at once. A
 * Retry-After longer than that is respected.
 */
export function nextDue(everyMinutes: number, failures: number, retryAfterMs: number | null, at = Date.now(), random = Math.random()): number {
  if (failures <= 0) return at + everyMinutes * 60_000;
  const rest = Math.min(LONGEST_REST_MS, FIRST_RETRY_MS * 2 ** (failures - 1)) * (0.9 + random * 0.2);
  return at + Math.max(rest, retryAfterMs ?? 0);
}

export interface ReadResult {
  source: string;
  everyMinutes: number;
  startedAt: number;
  ms: number;
  /** listings read, or null when it failed */
  count: number | null;
  added?: number;
  changed?: number;
  error?: string;
  retryAfterMs?: number | null;
}

/** Notes how every read of this run went (one request). Returns when each is due again. */
export function recordReads(prefix: string, results: ReadResult[], had: Map<string, SourceHealth>, at = Date.now()): Map<string, number> {
  const due = new Map<string, number>();
  if (!results.length) return due;
  const rows = results.map((r) => {
    const ok = r.count !== null;
    const failures = ok ? 0 : (had.get(r.source)?.failures ?? 0) + 1;
    // one that says "too many requests" isn't asked sooner than when it answers
    const pause = r.retryAfterMs ?? (r.error === "rate_limited" ? r.everyMinutes * 60_000 : null);
    const next = nextDue(r.everyMinutes, failures, pause, ok ? r.startedAt : at);
    due.set(r.source, next);
    return {
      source: `${prefix}:${r.source}`,
      every: r.everyMinutes,
      started: iso(r.startedAt),
      success: ok ? iso(at) : null,
      ms: Math.round(r.ms),
      count: r.count,
      added: r.added ?? null,
      changed: r.changed ?? null,
      error: ok ? null : (r.error ?? "other"),
      failures,
      due: iso(next),
    };
  });
  homeDb()
    .prepare(
      `INSERT INTO source_health (source, every_minutes, last_started_at, last_success_at, last_ms, last_count, last_added, last_changed, last_error, failures, next_due_at)
       SELECT v->>'source', v->>'every', v->>'started', v->>'success', v->>'ms', v->>'count', v->>'added', v->>'changed', v->>'error', v->>'failures', v->>'due' FROM (SELECT value AS v FROM json_each(?)) WHERE true
       ON CONFLICT (source) DO UPDATE SET every_minutes = excluded.every_minutes, last_started_at = excluded.last_started_at, last_ms = excluded.last_ms,
         last_success_at = COALESCE(excluded.last_success_at, source_health.last_success_at), last_count = COALESCE(excluded.last_count, source_health.last_count),
         last_added = COALESCE(excluded.last_added, source_health.last_added), last_changed = COALESCE(excluded.last_changed, source_health.last_changed),
         last_error = excluded.last_error, failures = excluded.failures, next_due_at = excluded.next_due_at`,
    )
    .run(jsonRows(rows));
  return due;
}

// ---------------------------------------------------------------- a short history of runs

export type RunStatus = "running" | "done" | "partial" | "failed" | "skipped";
export interface PipelineRun {
  id: number;
  stage: string;
  trigger: string;
  status: RunStatus;
  started_at: string;
  beat_at: string;
  finished_at: string | null;
  counts: string;
  error: string | null;
}

/** What started this run, as a word ("schedule", "workflow_dispatch", "manual"). */
export const triggeredBy = (): string => (process.env.GITHUB_EVENT_NAME || (process.env.VERCEL ? "website" : "manual")).replace(/[^a-z_]/gi, "").slice(0, 30);

const KEEP_RUNS = 400;

export function beginRun(stage: string, at = Date.now(), trigger = triggeredBy()): number {
  const t = iso(at);
  return Number((homeDb().prepare(`INSERT INTO pipeline_runs (stage, "trigger", status, started_at, beat_at) VALUES (?, ?, 'running', ?, ?) RETURNING id`).get(stage, trigger, t, t) as { id: number }).id);
}

export function endRun(id: number, status: Exclude<RunStatus, "running">, counts: Record<string, number>, error: string | null = null): void {
  const t = iso(Date.now());
  homeDb().prepare("UPDATE pipeline_runs SET status = ?, counts = ?, error = ?, beat_at = ?, finished_at = ? WHERE id = ?").run(status, JSON.stringify(counts), error?.slice(0, 80) ?? null, t, t, id);
  if (id % 50 === 0) homeDb().prepare("DELETE FROM pipeline_runs WHERE id <= ?").run(id - KEEP_RUNS);
}

/** When the newest run of this stage began, or null when there's none on record. */
export function lastBegan(stage: string): number | null {
  const at = (homeDb().prepare("SELECT MAX(started_at) AS at FROM pipeline_runs WHERE stage = ?").get(stage) as { at: string | null }).at;
  return at ? Date.parse(at) : null;
}

export function recentRuns(stage: string, limit = 30): PipelineRun[] {
  return homeDb().prepare("SELECT * FROM pipeline_runs WHERE stage = ? ORDER BY started_at DESC LIMIT ?").all(stage, limit) as PipelineRun[];
}

// ---------------------------------------------------------------- is anything being found?

/** Two hours without a good look at the sources (and ten minutes, as an hourly run never starts on the second): said on every page, and to the owner on Telegram. */
export const STALE_AFTER_MS = 2 * 3_600_000 + 10 * 60_000;

type GlobalWithStale = typeof globalThis & { __flStale?: Map<string, { at: number; since: string | null }> };

/**
 * Since when nothing new was looked for, if that's too long ago; null when all is well, or when
 * there's no record yet. Asked on every page, so each server keeps the answer for a minute.
 */
export function discoveryStale(stage: "jobs" | "freelance", at = Date.now()): string | null {
  const cache = ((globalThis as GlobalWithStale).__flStale ??= new Map());
  const hit = cache.get(stage);
  if (hit && at - hit.at < 60_000) return hit.since;
  let since: string | null = null;
  try {
    const good = (homeDb().prepare("SELECT MAX(started_at) AS at FROM pipeline_runs WHERE stage = ? AND status IN ('done', 'partial')").get(stage) as { at: string | null }).at;
    if (good && at - Date.parse(good) > STALE_AFTER_MS) since = good;
  } catch {
    // a notice is never worth a broken page
  }
  cache.set(stage, { at, since });
  return since;
}
