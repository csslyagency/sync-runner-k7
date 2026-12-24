import { appSetting, homeDb, tursoUsage } from "./accounts";
import { db, parseJson } from "./db";
import { draftSql } from "./draft-sql";
import { ALL_SOURCES, BOARDS, BOARD_IDS, SOURCE_EVERY, SOURCE_NAMES } from "./ingest/names";
import type { AutoMode } from "./freelance/auto-modes";
import { freelanceDb } from "./freelance/schema";
import { integratedSources } from "./freelance/sources";
import { HEALTH_ID, JOB_SOURCES } from "./job-sources";
import type { FactsId } from "./source-facts";
import { toLookAt } from "./freelance/store";
import { workDays, type WorkDay } from "./freelance/work-days";
import { getAutomation } from "./freelance/work-settings";
import { leaseHeld, recentRuns, sourceHealth, STALE_AFTER_MS, type PipelineRun, type RunStatus, type SourceHealth } from "./scheduler";
import { stoppedForAll } from "./stop";
import { currentTenant, type Tenant } from "./tenant";
import { baseOf, MODES } from "./workspace-types";

/**
 * The Health page: is ColdDoor finding things, how often, and what's in the way. Read from the
 * records the scheduled runs keep (lib/scheduler.ts) and from the workspace's own database. People
 * see the shared sources and their own workspace; only an owner sees totals over every account.
 */

export type StageName = "jobs" | "freelance" | "autopilot";

export const STAGES: Record<StageName, { name: string; lease: string; everyMinutes: number }> = {
  jobs: { name: "Finding jobs", lease: "jobs-refresh", everyMinutes: 20 },
  freelance: { name: "Finding freelance and contract work", lease: "freelance-pass", everyMinutes: 20 },
  autopilot: { name: "Email autopilots", lease: "autopilots", everyMinutes: 60 },
};

export interface RunLine {
  id: number;
  at: string;
  /** minutes since the run before it began */
  gapMin: number | null;
  ms: number | null;
  status: RunStatus | "cut off";
  trigger: string;
  counts: Record<string, number>;
  error: string | null;
}

export interface StageReport {
  stage: StageName;
  name: string;
  /** how often it's meant to run */
  everyMinutes: number;
  workingSince: string | null;
  lastGoodAt: string | null;
  last: RunLine | null;
  usualGapMin: number | null;
  nextExpected: string | null;
  stale: boolean;
  day: { runs: number; meant: number; failed: number; longestGapMin: number | null };
  runs: RunLine[];
}

const MIN = 60_000;
const TRIGGERS: Record<string, string> = {
  schedule: "GitHub's own schedule",
  workflow_dispatch: "the outside trigger, or by hand",
  website: "the website",
  visit: "someone opened a page",
  web_cron: "the website's trigger address",
  manual: "by hand",
};
const median = (list: number[]): number | null => (list.length ? [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) / 2)] : null);

function parse(counts: string): Record<string, number> {
  try {
    return JSON.parse(counts) as Record<string, number>;
  } catch {
    return {};
  }
}

/** What the runs on record say about one stage (`rows` newest first). */
export function stageReport(stage: StageName, rows: PipelineRun[], held: { since: string } | null, at = Date.now()): StageReport {
  const { name } = STAGES[stage];
  const everyMinutes = parse(rows.find((r) => parse(r.counts).every)?.counts ?? "{}").every || STAGES[stage].everyMinutes;
  const lines = rows.map((r, i): RunLine => {
    const before = rows[i + 1];
    const ended = r.finished_at ? Date.parse(r.finished_at) : null;
    return {
      id: r.id,
      at: r.started_at,
      gapMin: before ? Math.max(0, Math.round((Date.parse(r.started_at) - Date.parse(before.started_at)) / MIN)) : null,
      ms: ended ? ended - Date.parse(r.started_at) : null,
      // still "running" with nobody holding the lease: its worker was stopped half-way
      status: r.status === "running" && (!held || i > 0) ? "cut off" : r.status,
      trigger: TRIGGERS[r.trigger] ?? "by hand",
      counts: parse(r.counts),
      error: r.error,
    };
  });
  const good = lines.find((l) => l.status === "done" || l.status === "partial")?.at ?? null;
  const day = lines.filter((l) => at - Date.parse(l.at) < 24 * 60 * MIN);
  const gaps = day.map((l) => l.gapMin).filter((g): g is number => g !== null);
  // the hole that's open right now counts as well
  const now = lines[0] ? Math.round((at - Date.parse(lines[0].at)) / MIN) : null;
  const usual = median(lines.slice(0, 12).flatMap((l) => (l.gapMin === null ? [] : [l.gapMin])));
  const last = lines.find((l) => l.status !== "running") ?? null;
  const next = lines[0] ? Date.parse(lines[0].at) + Math.max(usual ?? everyMinutes, everyMinutes) * MIN : null;
  // a day that began before the first run on record is only counted from there
  const covered = lines.length ? Math.min(24 * 60, Math.max(everyMinutes, (at - Date.parse(lines[lines.length - 1].at)) / MIN)) : 0;
  return {
    stage,
    name,
    everyMinutes,
    workingSince: held?.since ?? null,
    lastGoodAt: good,
    last,
    usualGapMin: usual,
    nextExpected: next ? new Date(next).toISOString() : null,
    stale: good !== null && at - Date.parse(good) > STALE_AFTER_MS,
    day: { runs: day.length, meant: Math.round(covered / everyMinutes), failed: day.filter((l) => l.status === "failed" || l.status === "cut off").length, longestGapMin: gaps.length || now !== null ? Math.max(...gaps, now ?? 0) : null },
    runs: day,
  };
}

/** When jobs are next looked for, from how often that has really been happening; null without a record. */
export function nextJobsRun(): string | null {
  const rows = recentRuns("jobs", 13);
  return rows.length ? stageReport("jobs", rows, null).nextExpected : null;
}

// ---------------------------------------------------------------- sources

/** idle: nobody looks for the only kind of work it has, so it isn't read */
export type SourceState = "ok" | "late" | "resting" | "never" | "idle";
export interface SourceLine {
  id: string;
  name: string;
  everyMinutes: number;
  state: SourceState;
  /** in plain words, when something's wrong */
  problem: string | null;
  lastGoodAt: string | null;
  nextDueAt: string | null;
  ms: number | null;
  found: number | null;
  added: number | null;
}

/** The short codes the runs keep, in words. */
export function inWords(code: string | null): string {
  if (!code) return "failed";
  const http = /^http_(\d+)$/.exec(code)?.[1];
  if (http) return http === "403" || http === "401" ? `refused us (${http})` : http === "404" ? "its page has moved (404)" : Number(http) >= 500 ? `had a fault of its own (${http})` : `answered ${http}`;
  return (
    {
      rate_limited: "asked us to come back later",
      timeout: "didn't answer in time",
      network: "couldn't be reached",
      format: "answered in a form ColdDoor doesn't know",
      not_ready: "waits for the job refresh",
      connection: "a database didn't answer",
      limit: "a free-plan limit was reached",
      lease_lost: "another run took over",
    } as Record<string, string>
  )[code] ?? "failed";
}

/** Shared sources nobody needs right now (lib/freelance/pass.ts writes it down). */
const unneeded = (): Set<string> => new Set(parseJson<string[]>(appSetting("freelance_unneeded", ""), []));

export function sourceLines(list: { id: string; name: string; everyMinutes: number }[], health: Map<string, SourceHealth>, at = Date.now(), idle = new Set<string>()): SourceLine[] {
  return list.map((s) => {
    const h = health.get(s.id);
    const every = h?.every_minutes ?? s.everyMinutes;
    const good = h?.last_success_at ?? null;
    const failing = (h?.failures ?? 0) > 0;
    // late: twice its own interval and at least three hours without a good read
    const late = good !== null && at - Date.parse(good) > Math.max(2 * every * MIN, STALE_AFTER_MS);
    return {
      id: s.id,
      name: s.name,
      everyMinutes: every,
      state: idle.has(s.id) ? "idle" : failing ? "resting" : !good ? "never" : late ? "late" : "ok",
      problem: idle.has(s.id) ? null : failing ? `${inWords(h!.last_error)}${h!.failures > 1 ? `, ${h!.failures} times in a row` : ""}` : null,
      lastGoodAt: good,
      nextDueAt: h?.next_due_at ?? null,
      ms: h?.last_ms ?? null,
      found: h?.last_count ?? null,
      added: h?.last_added ?? null,
    };
  });
}

/** Regular Jobs' sources: each board by itself, a job API once it has a key, YC's pages once they're read, and "the boards" as a whole only when that failed. */
export function jobSources(known: Map<string, SourceHealth>): { id: string; name: string; everyMinutes: number }[] {
  return [
    ...ALL_SOURCES.filter((id) => (id === "yc" ? known.has(id) : id === "boards" || id === "apis" ? (known.get(id)?.failures ?? 0) > 0 : true)).map((id) => ({ id, name: SOURCE_NAMES[id], everyMinutes: SOURCE_EVERY[id] })),
    ...BOARD_IDS.filter((id) => BOARDS[id].of === "boards" || known.has(id)).map((id) => ({ id, name: BOARDS[id].name, everyMinutes: BOARDS[id].everyMinutes })),
  ];
}

/** How each source on a "Job sources" page was last read, by its id there. Only the ones read for everybody have a record. */
export function sourceStates(area: "jobs" | "freelance"): Map<FactsId, SourceLine> {
  const known = sourceHealth(area);
  return new Map(
    (area === "jobs" ? JOB_SOURCES : integratedSources()).flatMap((s) => {
      const id = (area === "jobs" && HEALTH_ID[s.id]) || s.id;
      return s.everyMinutes && known.has(id) ? [[s.id, sourceLines([{ id, name: s.name, everyMinutes: s.everyMinutes }], known, Date.now(), area === "freelance" ? unneeded() : undefined)[0]] as const] : [];
    }),
  );
}

// ---------------------------------------------------------------- the page

export interface QueueLine {
  label: string;
  count: number;
  /** the oldest one's date, or the next one's when it's a plan */
  at: string | null;
  when: "oldest" | "next";
  href: string;
}
export interface HealthReport {
  stages: StageReport[];
  sources: SourceLine[];
  mine: { updatedAt: string | null; failures: number; problem: string | null; added: number | null };
  queues: QueueLine[];
  autopilot: { status: string; at: string; message: string } | null;
  /** client work: what this workspace does by itself */
  work: { mode: AutoMode; stopped: boolean; next: string | null; lastDay: WorkDay | null } | null;
  /** the owner: how often that happened anywhere, and with what result */
  workRuns: { runs: number; failed: number; lastAt: string | null; written: number; planned: number; sent: number; held: number; unsure: number } | null;
  plan: Awaited<ReturnType<typeof tursoUsage>>;
}

const RUNS_READ = 90; // a day at every 20 minutes, and a little

export async function healthReport(me: Tenant): Promise<HealthReport> {
  const free = me.workspace?.kind === "freelance";
  const owner = me.role === "admin";
  const report = (stage: StageName) => stageReport(stage, recentRuns(stage, RUNS_READ), leaseHeld(STAGES[stage].lease));
  const own: StageName = free ? "freelance" : "jobs";
  const stages: StageName[] = owner ? (free ? ["freelance", "jobs", "autopilot"] : ["jobs", "autopilot", "freelance"]) : [own];
  const known = sourceHealth(free ? "freelance" : "jobs");
  const sources = free
    ? sourceLines(integratedSources().map((s) => ({ id: s.id, name: s.name, everyMinutes: s.everyMinutes ?? 60 })), known, undefined, unneeded())
    : sourceLines(jobSources(known), known);
  const feed = (
    free
      ? homeDb().prepare("SELECT checked_at, failures, last_error, last_added AS added FROM workspace_feeds WHERE workspace_id = ?").get(me.workspace!.id)
      : homeDb().prepare("SELECT checked_at, failures, last_error, last_jobs AS added FROM account_feeds WHERE user_id = ?").get(me.userId)
  ) as { checked_at: string | null; failures: number; last_error: string | null; added: number | null } | undefined;
  return {
    stages: stages.map(report),
    sources,
    mine: { updatedAt: feed?.checked_at ?? null, failures: feed?.failures ?? 0, problem: feed?.failures ? inWords(feed.last_error?.split(":")[0] ?? null) : null, added: feed?.added ?? null },
    queues: free ? freelanceQueues() : jobQueues(),
    autopilot: free ? null : ((db().prepare("SELECT status, COALESCE(finished_at, started_at) AS at, COALESCE(message, '') AS message FROM runs WHERE kind = 'autopilot' ORDER BY id DESC LIMIT 1").get() as HealthReport["autopilot"] | undefined) ?? null),
    work: free ? ownWork(me.workspace!.id) : null,
    workRuns: owner ? workRuns() : null,
    plan: owner ? await tursoUsage() : null,
  };
}

function jobQueues(): QueueLine[] {
  const r = db()
    .prepare(
      `SELECT COALESCE(SUM(status = 'draft'), 0) AS review, MIN(CASE WHEN status = 'draft' THEN created_at END) AS reviewAt,
         COALESCE(SUM(${draftSql().approved}), 0) AS approved, MIN(CASE WHEN ${draftSql().approved} THEN updated_at END) AS approvedAt,
         COALESCE(SUM(${draftSql().planned}), 0) AS planned, MIN(CASE WHEN status = 'scheduled' THEN sent_at END) AS plannedAt,
         COALESCE(SUM(status = 'failed'), 0) AS failed, MIN(CASE WHEN status = 'failed' THEN updated_at END) AS failedAt,
         COALESCE(SUM(${draftSql().unsure}), 0) AS unsure, MIN(CASE WHEN ${draftSql().unsure} THEN claimed_at END) AS unsureAt
       FROM drafts WHERE status IN ('draft', 'approved', 'scheduled', 'failed', 'sending')`,
    )
    .get() as Record<string, number & string>;
  return [
    { label: "Emails to review", count: Number(r.review), at: r.reviewAt || null, when: "oldest", href: "/outbox" },
    { label: "Approved, waiting for a time", count: Number(r.approved), at: r.approvedAt || null, when: "oldest", href: "/outbox?tab=approved" },
    { label: "Planned", count: Number(r.planned), at: r.plannedAt || null, when: "next", href: "/outbox?tab=scheduled" },
    { label: "Failed, to look at again", count: Number(r.failed), at: r.failedAt || null, when: "oldest", href: "/outbox" },
    { label: "Not sure they went out", count: Number(r.unsure), at: r.unsureAt || null, when: "oldest", href: "/outbox" },
  ];
}

function freelanceQueues(): QueueLine[] {
  const conn = freelanceDb(); // makes the tables in a workspace nothing was opened in yet
  const o = toLookAt();
  const p = conn
    .prepare(
      `SELECT COALESCE(SUM(held = ''), 0) AS ready, MIN(CASE WHEN held = '' THEN created_at END) AS readyAt, COALESCE(SUM(held IS NULL OR held <> ''), 0) AS drafts, MIN(CASE WHEN held IS NULL OR held <> '' THEN created_at END) AS draftsAt
         FROM proposals WHERE status = 'draft' AND NOT EXISTS (SELECT 1 FROM proposal_sends s WHERE s.proposal_id = proposals.id AND s.state IN ('scheduled', 'sending', 'unknown'))`,
    )
    .get() as { ready: number; readyAt: string | null; drafts: number; draftsAt: string | null };
  const s = conn
    .prepare(
      `SELECT COALESCE(SUM(state = 'scheduled'), 0) AS planned, MIN(CASE WHEN state = 'scheduled' THEN due_at END) AS plannedAt, COALESCE(SUM(state = 'unknown'), 0) AS unsure, MIN(CASE WHEN state = 'unknown' THEN claimed_at END) AS unsureAt
         FROM proposal_sends WHERE state IN ('scheduled', 'unknown')`,
    )
    .get() as { planned: number; plannedAt: string | null; unsure: number; unsureAt: string | null };
  const mode = currentTenant()?.workspace?.mode ?? "combined";
  const at = baseOf(mode);
  const { Pieces } = MODES[mode];
  return [
    { label: "Opportunities to look at", count: o.count, at: o.oldest, when: "oldest", href: `${at}/opportunities?age=all` },
    { label: `${Pieces} ready for your OK`, count: Number(p.ready), at: p.readyAt, when: "oldest", href: `${at}/proposals` },
    { label: `${Pieces} to finish and send`, count: Number(p.drafts), at: p.draftsAt, when: "oldest", href: `${at}/proposals` },
    { label: "Planned", count: Number(s.planned), at: s.plannedAt, when: "next", href: `${at}/outbox?view=planned` },
    { label: "Not sure they went out", count: Number(s.unsure), at: s.unsureAt, when: "oldest", href: `${at}/outbox?view=unsure` },
  ];
}

/** What a workspace of client work does by itself, in a line (its Automation page says more). */
function ownWork(workspaceId: number): NonNullable<HealthReport["work"]> {
  const a = getAutomation();
  const next = (homeDb().prepare("SELECT next_work_at FROM workspace_feeds WHERE workspace_id = ?").get(workspaceId) as { next_work_at: string | null } | undefined)?.next_work_at ?? null;
  const [day] = workDays(1);
  return { mode: a.mode, stopped: Boolean(a.stoppedAt || stoppedForAll()), next, lastDay: day ?? null };
}

/** The runs in which workspaces of client work did something by themselves, over the last 24 hours (they're recorded only then). */
function workRuns(at = Date.now()): NonNullable<HealthReport["workRuns"]> {
  const rows = recentRuns("freelance_work", 90).filter((r) => at - Date.parse(r.started_at) < 24 * 60 * MIN);
  const total = (k: string) => rows.reduce((n, r) => n + (parse(r.counts)[k] ?? 0), 0);
  return { runs: rows.length, failed: rows.filter((r) => r.status === "failed").length + total("failedWorkspaces"), lastAt: rows[0]?.started_at ?? null, written: total("written"), planned: total("planned"), sent: total("sent"), held: total("held"), unsure: total("unsure") };
}
