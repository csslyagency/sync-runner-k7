import { homeDb } from "../accounts";
import { forgetConnection } from "../db";
import { pool } from "../runner";
import { beginRun, endRun, faultCode, takeLease } from "../scheduler";
import { stoppedForAll } from "../stop";
import { runAs } from "../tenant";
import { allFreelanceWorkspaces, tenantIn } from "../workspaces";
import { workOn } from "./automation";

/**
 * The second half of a scheduled freelance run: what workspaces do by themselves (send what's
 * planned, settle what isn't sure, look for answers where that's allowed, write and check when their
 * owner switched that on). Apart from
 * the listings (lib/freelance/pass.ts), so neither can hold up or fail the other: its own lease, its
 * own time, its own line on the Health page.
 *
 * Only workspaces with something to do are opened: those whose time has come (next_work_at,
 * lib/freelance/work-next.ts) and those that were just given new listings and have it switched on.
 * The log is public: counts only.
 */

export interface WorkPassResult {
  /** null: nothing to do, so nothing was recorded */
  status: "done" | "partial" | "failed" | null;
  opened: number;
  failed: number;
  left: number;
  written: number;
  held: number;
  planned: number;
  sent: number;
  unsure: number;
  /** new answers from people, in the mailboxes their owners allowed */
  answers: number;
}

export interface WorkPassOptions {
  log?: (line: string) => void;
  /** nothing new is begun after this long */
  budgetMs?: number;
  trigger?: string;
  /** workspaces that were given new listings a moment ago */
  fresh?: number[];
  gapMs?: () => number;
}

const LEASE = "freelance-work";
const MINUTE = 60_000;

export async function workPass({ log = () => {}, budgetMs = 6 * MINUTE, trigger, fresh = [], gapMs }: WorkPassOptions = {}): Promise<WorkPassResult> {
  const r: WorkPassResult = { status: null, opened: 0, failed: 0, left: 0, written: 0, held: 0, planned: 0, sent: 0, unsure: 0, answers: 0 };
  if (stoppedForAll()) {
    log("Freelance: working by itself is stopped for every workspace");
    return r;
  }
  const started = Date.now();
  const rows = homeDb().prepare("SELECT workspace_id AS id, next_work_at AS at FROM workspace_feeds WHERE next_work_at IS NOT NULL ORDER BY next_work_at").all() as { id: number; at: string }[];
  const ready = new Set(rows.filter((x) => Date.parse(x.at) <= started + MINUTE || fresh.includes(x.id)).map((x) => x.id));
  if (!ready.size) return r;
  const spaces = allFreelanceWorkspaces().map((w, i) => ({ w, n: i + 1 }));
  const place = new Map(rows.map((x, i) => [x.id, i]));
  const turn = spaces.filter((x) => ready.has(x.w.id)).sort((a, b) => place.get(a.w.id)! - place.get(b.w.id)!);
  if (!turn.length) return r;
  const lease = takeLease(LEASE);
  if (!lease) {
    log("Freelance: another run is working on the workspaces already");
    return r;
  }
  const run = beginRun("freelance_work", started, trigger);
  r.status = "done";
  try {
    await pool(turn, 3, async ({ w, n }) => {
      if (Date.now() - started > budgetMs) {
        r.left++;
        return;
      }
      lease.check();
      const line = `Freelance: workspace ${n} of ${spaces.length} by itself`;
      const tenant = tenantIn(w.user, w);
      try {
        const x = await runAs(tenant, () => workOn({ until: started + budgetMs, gapMs }));
        r.opened++;
        r.written += x.written;
        r.held += x.held + x.back;
        r.planned += x.planned;
        r.sent += x.sent;
        r.unsure += x.unsure;
        r.answers += x.answers;
        const said = [x.written && `${x.written} written`, x.held + x.back && `${x.held + x.back} waiting for its owner`, x.planned && `${x.planned} planned`, x.trial && `${x.trial} in a trial run`, x.sent && `${x.sent} sent`, x.unsure && `${x.unsure} not sure`, x.answers && `${x.answers} ${x.answers === 1 ? "answer" : "answers"} found`].filter(Boolean);
        log(`${line}: ${said.join(", ") || "nothing to do"}`);
      } catch (err) {
        r.failed++;
        log(`${line}: failed (${faultCode(err)}); it's tried again later`);
        forgetConnection(tenant);
        homeDb().prepare("UPDATE workspace_feeds SET next_work_at = ? WHERE workspace_id = ?").run(new Date(Date.now() + 30 * MINUTE).toISOString(), w.id);
      }
    });
    if (r.left) log(`Freelance: out of time; ${r.left} workspaces go first next run`);
    if (r.failed || r.left) r.status = "partial";
    return r;
  } catch (err) {
    r.status = "failed";
    throw err;
  } finally {
    try {
      endRun(run, r.status, { workspaces: r.opened, failedWorkspaces: r.failed, left: r.left, written: r.written, held: r.held, planned: r.planned, sent: r.sent, unsure: r.unsure, answers: r.answers, ms: Date.now() - started }, r.status === "failed" ? "error" : null);
    } finally {
      lease.release();
    }
  }
}
