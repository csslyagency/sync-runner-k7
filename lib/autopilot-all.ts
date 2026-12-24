import { homeDb, listUsers, tenantOf, type UserRow } from "./accounts";
import { runAutopilot } from "./autopilot";
import { getRun, pool, sleep, startRun, type RunLogger } from "./runner";
import { beginRun, endRun, faultCode, LeaseLost, takeLease } from "./scheduler";
import { askUnclear } from "./relevance/ask-unclear";
import { runAs, type Tenant } from "./tenant";

/**
 * Everyone's email autopilot (replies, new emails, follow-ups, approval, planning, handing over to
 * their sender), as a step of its own after the job refresh (scripts/autopilot-all.ts):
 *
 * - due when new jobs reached the account since its last one, or an hour has passed (replies and
 *   follow-ups don't wait for new jobs);
 * - three people at a time, whoever has waited longest first; a slow one holds up nobody else;
 * - after `budgetMs` no new one is started: those left go first next time;
 * - each person's own settings, limits and send mode decide everything inside it (lib/autopilot.ts).
 *
 * The log is public: which number, how it ended, never what was written or to whom.
 */

export interface AutopilotAllOptions {
  log?: (line: string) => void;
  budgetMs?: number;
  /** one person's autopilot at most this long: it goes on, but this run doesn't wait longer */
  waitMs?: number;
  /** tests bring their own */
  work?: (log: RunLogger) => Promise<string>;
}
export interface AutopilotAllResult {
  status: "done" | "partial" | "failed" | "skipped";
  total: number;
  ran: number;
  upToDate: number;
  failed: number;
  left: number;
}

const HOURLY = 55 * 60_000;

interface Last {
  user_id: number;
  new_jobs_at: string | null;
  autopilot_at: string | null;
}

/** New jobs since the last one, or an hour gone by. */
export function autopilotDue(l: Pick<Last, "new_jobs_at" | "autopilot_at"> | undefined, at = Date.now()): boolean {
  if (!l?.autopilot_at) return true;
  return at - Date.parse(l.autopilot_at) > HOURLY || (l.new_jobs_at ?? "") > l.autopilot_at;
}

/** Its message without anything that names a company or an address (the run log is public). */
const short = (message: string) => (/^Paused/.test(message) ? "paused" : /isn't connected/.test(message) ? "nothing connected to write with" : /dry run/.test(message) ? "dry run" : "done");

export async function autopilotAll({ log = () => {}, budgetMs = 25 * 60_000, waitMs = 20 * 60_000, work = runAutopilot }: AutopilotAllOptions = {}): Promise<AutopilotAllResult> {
  const begun = Date.now();
  const r: AutopilotAllResult = { status: "done", total: 0, ran: 0, upToDate: 0, failed: 0, left: 0 };
  const users = listUsers().filter((u) => u.status === "active");
  r.total = users.length;
  if (!users.length) return { ...r, status: "skipped" };
  const lease = takeLease("autopilots");
  if (!lease) {
    log("Autopilots: another run is on them; nothing to do.");
    return { ...r, status: "skipped" };
  }
  const run = beginRun("autopilot", begun);
  let error: string | null = null;
  try {
    const last = new Map((homeDb().prepare("SELECT user_id, new_jobs_at, autopilot_at FROM account_feeds").all() as Last[]).map((x) => [x.user_id, x]));
    const due = users
      .filter((u) => autopilotDue(last.get(u.id), begun))
      .sort((a, b) => (last.get(a.id)?.autopilot_at ?? "").localeCompare(last.get(b.id)?.autopilot_at ?? ""));
    r.upToDate = users.length - due.length;
    const one = async (u: UserRow) => {
      if (Date.now() - begun > budgetMs) {
        r.left++;
        return;
      }
      lease.check();
      const label = `Account #${u.id} autopilot`;
      const at = new Date().toISOString();
      try {
        // the few listings the rules can't place, for whoever wants them asked about (off unless switched on)
        const read = await runAs(tenantOf(u), () => askUnclear({ until: Math.min(Date.now() + 2 * 60_000, begun + budgetMs) })).catch(() => 0);
        if (read) log(`${label}: ${read} unclear listing${read === 1 ? "" : "s"} read by their AI`);
        const ended = await waited(tenantOf(u), work, waitMs);
        if (ended === "running") {
          r.left++;
          log(`${label}: still at work; not waiting longer`);
          return;
        }
        homeDb()
          .prepare("INSERT INTO account_feeds (user_id, autopilot_at) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET autopilot_at = excluded.autopilot_at")
          .run(u.id, at);
        if (ended.status === "done") r.ran++;
        else r.failed++;
        log(`${label}: ${ended.status === "done" ? short(ended.message) : "failed"}`);
      } catch (err) {
        if (err instanceof LeaseLost) throw err;
        if (/already running/.test(String(err))) {
          r.upToDate++;
          log(`${label}: one is running already`);
          return;
        }
        r.failed++;
        log(`${label}: failed (${faultCode(err)})`);
      }
    };
    await pool(due, 3, one);
    if (r.upToDate) log(`Autopilots: ${r.upToDate} of ${users.length} had nothing due`);
    if (r.left) log(`Autopilots: ${r.left} left for the next run`);
    if (r.failed || r.left) r.status = r.failed && !r.ran && r.failed === due.length ? "failed" : "partial";
  } catch (err) {
    r.status = "failed";
    error = err instanceof LeaseLost ? "lease_lost" : faultCode(err);
    throw err;
  } finally {
    try {
      endRun(run, r.status, { accounts: r.ran, upToDate: r.upToDate, failedAccounts: r.failed, left: r.left, ms: Date.now() - begun }, error);
    } finally {
      lease.release();
    }
  }
  return r;
}

async function waited(tenant: Tenant, work: (log: RunLogger) => Promise<string>, waitMs: number): Promise<{ status: string; message: string } | "running"> {
  const until = Date.now() + waitMs;
  return runAs(tenant, async () => {
    const id = startRun("autopilot", work);
    for (let pause = 200; ; pause = Math.min(2000, pause * 2)) {
      await sleep(pause);
      const run = getRun(id);
      if (run && run.status !== "running") return { status: run.status, message: run.message ?? "" };
      if (Date.now() > until) return "running";
    }
  });
}
