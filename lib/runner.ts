import { after } from "next/server";
import { db, now } from "./db";
import { currentTenant, runAs, tenantBag } from "./tenant";
import { Told } from "./told";

/**
 * Long jobs (pulling startups, scoring, drafting, sending) run inside the local
 * server process and write their progress to the `runs` table, so the UI can
 * show a live log and you can close the tab while they work.
 */

export interface RunRow {
  id: number;
  kind: string;
  status: "running" | "done" | "failed";
  message: string | null;
  log: string;
  started_at: string;
  finished_at: string | null;
}

export type RunLogger = (line: string) => void;

type GlobalWithRuns = { __founderlineActive?: Set<string> };
const active = () => (tenantBag<GlobalWithRuns>().__founderlineActive ??= new Set<string>());

export function isRunning(kind: string): boolean {
  return active().has(kind);
}

/**
 * Still at work: it stamped itself in the last five minutes. Rows without a stamp (made before
 * stamps, or by the Mac's old scripts) count as running for three hours, as they always did.
 */
export const STILL_RUNNING = "status = 'running' AND (julianday(beat_at) > julianday('now', '-5 minutes') OR (beat_at IS NULL AND julianday(started_at) > julianday('now', '-3 hours')))";

export function startRun(kind: string, task: (log: RunLogger) => Promise<string | void>): number {
  const conn = db();
  if (active().has(kind)) {
    const existing = conn
      .prepare("SELECT id FROM runs WHERE kind = ? AND status = 'running' ORDER BY id DESC LIMIT 1")
      .get(kind) as { id: number } | undefined;
    if (existing) return existing.id;
  }
  // Another process (the daily schedule, or the app) may be doing the same job right now.
  const elsewhere = conn
    .prepare(`SELECT id, started_at FROM runs WHERE kind = ? AND ${STILL_RUNNING} ORDER BY id DESC LIMIT 1`)
    .get(kind) as { id: number; started_at: string } | undefined;
  const label: Record<string, string> = { ingest: "refresh", send: "send", draft: "drafting run", score: "scoring run", enrich: "email search", analyze: "profile read-out", tailor: "resume tailoring", autopilot: "morning autopilot", rewrite: "Gemini rewrite" };
  if (elsewhere) {
    // minutes, not a clock time: the server's clock is UTC, not the reader's time zone
    const mins = Math.max(0, Math.round((Date.now() - Date.parse(elsewhere.started_at)) / 60_000));
    throw new Told(`A ${label[kind] ?? kind} is already running (started ${mins < 1 ? "just now" : `${mins} min ago`}). Wait for it to finish.`);
  }
  // Rows left "running" by a crash or restart are closed.
  conn.prepare("UPDATE runs SET status = 'failed', message = 'Interrupted (server restarted)', finished_at = ? WHERE kind = ? AND status = 'running'").run(now(), kind);
  const at = now();
  const id = Number((conn.prepare("INSERT INTO runs (kind, started_at, beat_at) VALUES (?, ?, ?) RETURNING id").get(kind, at, at) as { id: number }).id);
  // statements go through db() each time, so a dropped database session is replaced instead of failing the run
  const log: RunLogger = (line) => {
    const stamp = new Date().toISOString().slice(11, 19);
    try {
      db().prepare("UPDATE runs SET log = log || ? WHERE id = ?").run(`${stamp} ${line}\n`, id);
    } catch {
      // the log is a convenience; the job itself goes on
    }
  };
  active().add(kind);
  // the job belongs to whoever started it, also once the page has answered (after())
  const owner = currentTenant();
  const bound = <T>(fn: () => T): T => (owner ? runAs(owner, fn) : fn());
  const activeSet = active();
  const work = () => bound(async () => {
    const beat = setInterval(
      () =>
        bound(() => {
          try {
            db().prepare("UPDATE runs SET beat_at = ? WHERE id = ?").run(now(), id);
          } catch {
            // the next one will do
          }
        }),
      60_000,
    );
    beat.unref();
    try {
      const message = (await task(log)) || "Done";
      db().prepare("UPDATE runs SET status = 'done', message = ?, finished_at = ? WHERE id = ?").run(message, now(), id);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log(`ERROR ${message}`);
      db().prepare("UPDATE runs SET status = 'failed', message = ?, finished_at = ? WHERE id = ?").run(message, now(), id);
    } finally {
      clearInterval(beat);
      activeSet.delete(kind);
    }
  });
  // On Vercel the function would stop as soon as the page answers; after() keeps it alive
  // until the job ends (within the 5-minute limit). Locally the job just runs in the server.
  if (process.env.VERCEL) after(work);
  else void work();
  return id;
}

export function getRun(id: number): RunRow | undefined {
  return db().prepare("SELECT * FROM runs WHERE id = ?").get(id) as RunRow | undefined;
}

export function latestRuns(limit = 12): RunRow[] {
  return db().prepare("SELECT * FROM runs ORDER BY id DESC LIMIT ?").all(limit) as RunRow[];
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs `fn` over items with a small concurrency limit (polite to the sites we read). */
export async function pool<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
