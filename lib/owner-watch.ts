import { appSetting, homeDb, listUsers, setAppSetting, tenantOf } from "./accounts";
import { sendTelegram, telegramStatus } from "./alerts";
import { knownUsage, planNow, READ_LIMIT, readPlan, resetsAt } from "./db-usage";
import { parseJson } from "./db";
import { siteUrl } from "./hosted";
import { STALE_AFTER_MS } from "./scheduler";
import { runAs } from "./tenant";

/**
 * Two things an owner has to hear of before they hurt (1 January 2027: the database plan ran out and nothing
 * was found or sent for 37 hours): the month's reads passing half and then four fifths of the plan, and no good
 * look for jobs in two hours. Each is said once: per mark and month, and per stop, with a word when it's over.
 * It goes to the owners' own Telegram when that's connected; the Dashboard and Health say it in any case.
 * Asked by every scheduled run and by the website's clocks, so it doesn't depend on the run that stopped.
 */
const MARKS = (process.env.FOUNDERLINE_USAGE_ALERTS || "50,80,90").split(",").map(Number).filter((n) => n > 0 && n < 100).sort((a, b) => a - b);
const pct = (n: number) => `${Math.round(n * 100)}%`;
const when = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;

export interface UsageMark {
  mark: number;
  month: string;
  text: string;
}
/** The highest mark this month's reads have passed; null below the first, or when the count isn't known. */
export function usageMark(at = Date.now(), limit = READ_LIMIT): UsageMark | null {
  const u = knownUsage(at);
  if (!u) return null;
  const mark = MARKS.filter((m) => u.read >= (limit * m) / 100).at(-1);
  if (!mark) return null;
  const p = readPlan(u, 0, at, limit);
  const left = Math.max(1, Math.ceil((Date.parse(resetsAt(at)) - at) / 86_400_000));
  return {
    mark,
    month: u.month,
    text: `${pct(u.read / limit)} of this month's free database reads are used, with ${left} ${left === 1 ? "day" : "days"} to go${p.projected ? `; at this pace it will be ${pct(p.projected / limit)} by the end` : ""}. Turso's own count, asked ${when(u.at)}; it can be some hours behind.`,
  };
}

export type StopReason = "limit" | "connection" | "error" | "not-started" | "saving";
/** No good look for jobs for two hours: since when, and what the last try says of why. */
export function jobsStopped(at = Date.now()): { since: string; why: StopReason } | null {
  const rows = homeDb().prepare("SELECT status, error, started_at FROM pipeline_runs WHERE stage = 'jobs' AND status <> 'skipped' ORDER BY id DESC LIMIT 60").all() as { status: string; error: string | null; started_at: string }[];
  const good = rows.find((r) => r.status === "done" || r.status === "partial");
  if (!good || at - Date.parse(good.started_at) <= STALE_AFTER_MS) return null;
  const last = rows[0];
  const tried = last !== good && at - Date.parse(last.started_at) < STALE_AFTER_MS;
  return { since: good.started_at, why: planNow(0, at).level === "stop" ? "saving" : !tried ? "not-started" : last.error === "limit" ? "limit" : last.error === "connection" ? "connection" : "error" };
}
export const WHY: Record<StopReason, string> = {
  limit: "the database plan's limit is reached",
  saving: "database reads in the background are stopped, to keep the pages going",
  connection: "the database couldn't be reached",
  error: "the last runs failed",
  "not-started": "no run has started: look at cron-job.org and at GitHub's Actions page",
};

type Tell = (html: string) => Promise<number>;
/** To every owner with Telegram connected; how many got it. */
const tellOwners: Tell = async (html) => {
  let n = 0;
  for (const u of listUsers().filter((x) => x.status === "active" && x.role === "admin"))
    n += await runAs(tenantOf(u), async () => (telegramStatus().connected ? sendTelegram(html).then(() => 1, () => 0) : 0));
  return n;
};

/** Looks at both, and says what's new. Returns what was said, for the log. */
export async function ownerWatch(at = Date.now(), tell: Tell = tellOwners): Promise<string[]> {
  const said: string[] = [];
  const more = `<a href="${siteUrl()}/health">See Health</a>.`;
  const mark = usageMark(at);
  const told = parseJson<{ month: string; mark: number }>(appSetting("usage_told", ""), { month: "", mark: 0 });
  if (mark && (told.month !== mark.month || told.mark < mark.mark)) {
    setAppSetting("usage_told", JSON.stringify({ month: mark.month, mark: mark.mark })); // before sending: better one too few than one an hour
    await tell(`⚠️ ${mark.text} ${mark.mark >= 80 ? "Past 100% every page and every planned email stops until the month is over. ColdDoor goes slower by itself before that. " : ""}${more}`);
    said.push(`usage ${mark.mark}%`);
  }
  const stop = jobsStopped(at);
  const stopTold = appSetting("stop_told", "");
  if (stop && stopTold !== stop.since) {
    setAppSetting("stop_told", stop.since);
    await tell(`⚠️ ColdDoor hasn't looked for new jobs since ${when(stop.since)}: ${WHY[stop.why]}. ${more}`);
    said.push(`stopped: ${stop.why}`);
  } else if (!stop && stopTold) {
    setAppSetting("stop_told", "");
    await tell("✅ ColdDoor is looking for new jobs again.");
    said.push("going again");
  }
  return said;
}
