import type { RunLine } from "./health";

/** Words the Health page and its chart share (no server code here: it's sent to the browser). */
export const RUN_WORDS: Record<RunLine["status"], string> = {
  done: "Worked",
  partial: "Worked, not everything",
  running: "Working now",
  failed: "Failed",
  skipped: "Nothing to do",
  "cut off": "Cut off half-way",
};

export const took = (ms: number): string => (ms < 1000 ? "under 1 s" : ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${(ms / 60_000).toFixed(ms < 600_000 ? 1 : 0)} min`);

export const minutes = (m: number): string => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);

const N = (n: number | undefined) => (n ?? 0).toLocaleString("en");
const S = (n: number | undefined, one: string) => `${N(n)} ${one}${n === 1 ? "" : "s"}`;

/** What one run did, from its counts. */
export function whatItDid(stage: "jobs" | "freelance" | "autopilot", c: Record<string, number>): string {
  if (stage === "jobs") return `${S(c.jobs, "job")} new or changed · ${S(c.accounts, "account")} updated${c.failedAccounts ? `, ${N(c.failedAccounts)} not` : ""}${c.failedSources ? ` · ${S(c.failedSources, "source")} failed` : ""}`;
  if (stage === "freelance")
    return `${N(c.new)} new, ${N(c.changed)} changed, ${N(c.closed)} taken down · ${S(c.workspaces, "workspace")} updated${c.failedWorkspaces ? `, ${N(c.failedWorkspaces)} not` : ""}${c.failedSources ? ` · ${S(c.failedSources, "source")} failed` : ""}`;
  return `${N(c.accounts)} ran, ${N(c.upToDate)} not due${c.failedAccounts ? `, ${N(c.failedAccounts)} failed` : ""}${c.left ? `, ${N(c.left)} left for next time` : ""}`;
}
