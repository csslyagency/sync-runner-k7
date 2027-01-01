import assert from "node:assert/strict";
import { test } from "node:test";
import type { PipelineRun } from "../lib/scheduler";
import { DAY, HOUR, iso, throwawayAccounts } from "./helpers";

throwawayAccounts();
const health = import("../lib/health");
const scheduler = import("../lib/scheduler");
const accounts = import("../lib/accounts");

const MIN = 60_000;
const NOW = Date.parse("2026-12-22T12:00:00Z");
/** Runs that began this many minutes ago, newest first; each took two minutes. */
const runs = (ago: number[], over: Partial<PipelineRun> = {}): PipelineRun[] =>
  ago.map((m, i) => ({ id: 1000 - i, stage: "jobs", trigger: "schedule", status: "done", started_at: iso(NOW - m * MIN), beat_at: iso(NOW - m * MIN), finished_at: iso(NOW - m * MIN + 2 * MIN), counts: '{"every":20,"jobs":5}', error: null, ...over }));

test("regular checks: how often, when next, nothing wrong", async () => {
  const { stageReport } = await health;
  const s = stageReport("jobs", runs(Array.from({ length: 80 }, (_, i) => 5 + i * 20)), null, NOW);
  assert.deepEqual([s.everyMinutes, s.usualGapMin, s.day.runs, s.day.meant, s.day.longestGapMin, s.day.failed, s.stale], [20, 20, 72, 72, 20, 0, false]);
  assert.equal(s.nextExpected, iso(NOW + 15 * MIN));
  assert.equal(s.runs[0].ms, 2 * MIN);
});

test("a hole counts while it's still open, and two hours of nothing is stale", async () => {
  const { stageReport } = await health;
  const s = stageReport("jobs", runs([200, 440, 460, 700]), null, NOW);
  assert.equal(s.day.longestGapMin, 240);
  assert.equal(s.stale, true);
  assert.equal(stageReport("jobs", runs([125, 190]), null, NOW).stale, false);
  assert.equal(stageReport("jobs", runs([135, 190]), null, NOW).stale, true);
  assert.equal(stageReport("jobs", runs([300, 320]), null, NOW).day.longestGapMin, 300, "the one that's open now");
});

test("failed runs aren't good ones, and a run nobody works on any more was cut off", async () => {
  const { stageReport } = await health;
  const rows = [...runs([10], { status: "running", finished_at: null }), ...runs([30], { status: "failed", error: "connection" }), ...runs([240])];
  const cut = stageReport("jobs", rows, null, NOW);
  assert.deepEqual([cut.runs.map((r) => r.status), cut.day.failed, cut.stale, cut.lastGoodAt], [["cut off", "failed", "done"], 2, true, iso(NOW - 240 * MIN)]);
  const working = stageReport("jobs", rows, { since: iso(NOW - 10 * MIN) }, NOW);
  assert.deepEqual([working.runs[0].status, working.workingSince, working.last?.status], ["running", iso(NOW - 10 * MIN), "failed"]);
});

test("nothing on record yet says so, and nothing is called stale", async () => {
  const { stageReport } = await health;
  const s = stageReport("freelance", [], null, NOW);
  assert.deepEqual([s.last, s.nextExpected, s.stale, s.day.runs, s.day.meant, s.day.longestGapMin], [null, null, false, 0, 0, null]);
  // a record that began two hours ago is held to two hours, not to a day
  assert.equal(stageReport("jobs", runs([20, 40, 60, 80, 100, 120]), null, NOW).day.meant, 6);
});

test("sources in plain words", async () => {
  const { sourceLines, inWords } = await health;
  const h = (over: object) => ({ source: "x", every_minutes: 60, last_started_at: null, last_success_at: iso(NOW - 30 * MIN), last_ms: 900, last_count: 40, last_added: 3, last_changed: 1, last_error: null, failures: 0, next_due_at: iso(NOW + 30 * MIN), ...over }) as never;
  const list = ["fine", "down", "old", "new"].map((id) => ({ id, name: id, everyMinutes: 60 }));
  const got = sourceLines(list, new Map([["fine", h({})], ["down", h({ failures: 3, last_error: "http_503" })], ["old", h({ last_success_at: iso(NOW - 5 * HOUR) })]]), NOW);
  assert.deepEqual(got.map((s) => s.state), ["ok", "resting", "late", "never"]);
  assert.equal(got[1].problem, "had a fault of its own (503), 3 times in a row");
  assert.deepEqual([inWords("http_403"), inWords("rate_limited"), inWords("something new"), inWords(null)], ["refused us (403)", "asked us to come back later", "failed", "failed"]);
});

test("the notice on every page: only when there's a record and it's old", async () => {
  const { discoveryStale, beginRun, endRun } = await scheduler;
  const g = globalThis as { __flStale?: Map<string, unknown> };
  assert.equal(discoveryStale("jobs"), null, "no record, no alarm");
  const at = Date.now();
  endRun(beginRun("jobs", at - 5 * HOUR), "done", {});
  assert.equal(discoveryStale("jobs"), null, "kept for a minute, so pages don't all ask");
  g.__flStale = undefined;
  assert.equal(discoveryStale("jobs"), iso(at - 5 * HOUR));
  endRun(beginRun("jobs", at - 1 * HOUR), "failed", {});
  g.__flStale = undefined;
  assert.equal(discoveryStale("jobs"), iso(at - 5 * HOUR), "a failed run finds nothing");
  endRun(beginRun("jobs", at - 10 * MIN), "partial", {});
  g.__flStale = undefined;
  assert.equal(discoveryStale("jobs"), null);
});

test("a schedule's key: the right one, whole, and nothing when none is set", async () => {
  const { cronAllowed } = await import("../lib/cron-key");
  const req = (auth?: string) => new Request("http://localhost/api/cron/freelance", { headers: auth ? { authorization: auth } : {} });
  const names = ["COLDDOOR_TRIGGER_KEY", "CRON_SECRET"];
  delete process.env.CRON_SECRET;
  delete process.env.COLDDOOR_TRIGGER_KEY;
  assert.equal(cronAllowed(req("Bearer "), names), false);
  assert.equal(cronAllowed(req("Bearer undefined"), names), false);
  process.env.COLDDOOR_TRIGGER_KEY = "short";
  assert.equal(cronAllowed(req("Bearer short"), names), false, "too short to be a key");
  process.env.COLDDOOR_TRIGGER_KEY = "a-long-enough-trigger-key";
  process.env.CRON_SECRET = "the-daily-secret-0123";
  assert.equal(cronAllowed(req("Bearer a-long-enough-trigger-key"), names), true);
  assert.equal(cronAllowed(req("Bearer a-long-enough-trigger-key")), false, "it can't start the autopilots");
  assert.equal(cronAllowed(req("Bearer the-daily-secret-0123")), true);
  assert.equal(cronAllowed(req("Bearer the-daily-secret-012")), false);
  assert.equal(cronAllowed(req("the-daily-secret-0123")), false);
  assert.equal(cronAllowed(req()), false);
  delete process.env.CRON_SECRET;
  delete process.env.COLDDOOR_TRIGGER_KEY;
});

test("the employer's domains are blocked in every process, with their subdomains", async () => {
  const { isWorkAddress, keepBlockedDomains } = await import("../lib/settings");
  const g = globalThis as { __flBlocked?: unknown };
  const before = process.env.FOUNDERLINE_BLOCKED_SENDER_DOMAINS;
  process.env.FOUNDERLINE_BLOCKED_SENDER_DOMAINS = "Employer.example, other.example";
  keepBlockedDomains(); // the website's daily run
  delete process.env.FOUNDERLINE_BLOCKED_SENDER_DOMAINS; // the scheduled runs elsewhere
  g.__flBlocked = undefined;
  assert.deepEqual(["me@employer.example", "me@Mail.Employer.example", "me@other.example", "me@notemployer.example", "me@gmail.example", "nonsense"].map(isWorkAddress), [true, true, true, false, false, false]);
  keepBlockedDomains();
  assert.equal((await accounts).appSetting("blocked_sender_domains", ""), "employer.example,other.example", "an empty setting elsewhere never clears it");
  if (before !== undefined) process.env.FOUNDERLINE_BLOCKED_SENDER_DOMAINS = before;
});

void DAY;
