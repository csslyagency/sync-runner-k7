import { homeDb } from "../accounts";
import { currentTenant, multiUser } from "../tenant";
import { freelanceDb } from "./schema";
import { nextRead, nextTidy } from "./reply-settings";
import { getAutomation, resting } from "./work-settings";

/**
 * When this workspace next has something to do by itself, kept where the scheduled run looks
 * (workspace_feeds in the accounts database): it opens only the workspaces whose time has come, or
 * that were just given new listings while their automation is on.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The next moment, or null when nothing here happens by itself. `idle`: the last look found nothing to write to. `soon`: the next run should look (it was just switched on). */
export function nextWork(at = Date.now(), { idle = false, soon = false }: { idle?: boolean; soon?: boolean } = {}): number | null {
  const a = getAutomation();
  // looking for answers and deleting old previews sends nothing and writes nothing: a stop doesn't end it, as in the job search
  const times = [nextRead(at), nextTidy()].filter((t): t is number => t !== null);
  if (a.stoppedAt) return times.length ? Math.max(at, Math.min(...times)) : null;
  const c = freelanceDb();
  const due = (c.prepare("SELECT MIN(due_at) AS t FROM proposal_sends WHERE state = 'scheduled'").get() as { t: string | null }).t;
  if (due) times.push(Date.parse(due));
  if (c.prepare("SELECT 1 AS ok FROM proposal_sends WHERE state IN ('sending', 'unknown') LIMIT 1").get()) times.push(at + 15 * MINUTE);
  if (c.prepare("SELECT 1 AS ok FROM proposal_sends WHERE state = 'accepted' AND mailbox IS NOT NULL AND sent_at > ? LIMIT 1").get(new Date(at - 3 * DAY).toISOString())) times.push(at + HOUR);
  if (a.mode !== "off") {
    const r = resting(at);
    // new listings bring it back sooner (lib/freelance/pass.ts)
    times.push(r ? Date.parse(r.until) : soon ? at : at + (idle ? 3 * HOUR : 15 * MINUTE));
  }
  return times.length ? Math.max(at, Math.min(...times)) : null;
}

export function touchWork(at = Date.now(), o: { idle?: boolean; soon?: boolean } = {}): void {
  const id = currentTenant()?.workspace?.id;
  if (!id || !multiUser()) return;
  const t = nextWork(at, o);
  homeDb()
    .prepare("INSERT INTO workspace_feeds (workspace_id, next_work_at) VALUES (?, ?) ON CONFLICT (workspace_id) DO UPDATE SET next_work_at = excluded.next_work_at")
    .run(id, t === null ? null : new Date(t).toISOString());
}
