import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { HOUR, iso, throwawayAccounts } from "./helpers";

/** What an owner hears before it hurts: the database plan at half and four fifths, and no look for jobs in two hours. Made-up counts; nothing is sent. */
throwawayAccounts();
let m: { s: typeof import("../lib/scheduler"); a: typeof import("../lib/accounts"); w: typeof import("../lib/owner-watch"); r: typeof import("../lib/refresh"); n: typeof import("../lib/ingest/names") };
const AT = Date.parse("2027-01-16T12:00:00Z");
let told: string[] = [];
const tell = async (t: string) => (told.push(t), 1);
const used = (read: number, at = AT) => m.a.setAppSetting("db_usage", JSON.stringify({ at: iso(at), month: iso(at).slice(0, 7), read, written: 0 }));
const ran = (hoursAgo: number, status: string, error: string | null = null, at = AT) => {
  const id = m.s.beginRun("jobs", at - hoursAgo * HOUR, "schedule");
  m.a.homeDb().prepare("UPDATE pipeline_runs SET status = ?, error = ?, finished_at = ? WHERE id = ?").run(status, error, iso(at - hoursAgo * HOUR + 60_000), id);
};
before(async () => {
  m = { s: await import("../lib/scheduler"), a: await import("../lib/accounts"), w: await import("../lib/owner-watch"), r: await import("../lib/refresh"), n: await import("../lib/ingest/names") };
});
beforeEach(() => {
  told = [];
  m.a.homeDb().exec("DELETE FROM pipeline_runs");
  for (const k of ["db_usage", "usage_told", "stop_told"]) m.a.setAppSetting(k, "");
  ran(0.5, "done");
});

test("the plan: said once at half and once at four fifths, with the pace and how old the count is; a new month starts again", async () => {
  used(200e6);
  assert.deepEqual(await m.w.ownerWatch(AT, tell), []);
  used(260e6);
  assert.deepEqual(await m.w.ownerWatch(AT, tell), ["usage 50%"]);
  assert.match(told[0], /52% of this month's free database reads are used, with 16 days to go; at this pace it will be 10\d% by the end.*Turso's own count, asked 2027-01-16 12:00 UTC; it can be some hours behind/s);
  assert.deepEqual(await m.w.ownerWatch(AT + HOUR, tell), [], "not once an hour");
  used(410e6);
  assert.deepEqual(await m.w.ownerWatch(AT, tell), ["usage 80%"]);
  assert.match(told[1], /Past 100% every page/);
  const feb = Date.parse("2027-02-20T12:00:00Z");
  ran(0.5, "done", null, feb);
  used(300e6, feb);
  assert.deepEqual(await m.w.ownerWatch(feb, tell), ["usage 50%"]);
  // straight past all of them: one word, the one that matters
  m.a.setAppSetting("usage_told", "");
  used(449e6);
  assert.deepEqual(await m.w.ownerWatch(AT, tell), ["usage 80%"]);
  used(450e6);
  assert.deepEqual(await m.w.ownerWatch(AT, tell), ["usage 90%"], "and once more at nine tenths");
  assert.deepEqual(await m.w.ownerWatch(AT, tell), []);
});

test("no good look for two hours: once per stop, with the reason, and a word when it's over", async () => {
  const clear = () => (m.a.homeDb().exec("DELETE FROM pipeline_runs"), m.a.setAppSetting("stop_told", ""));
  for (const [rows, why, words] of [
    [[[3, "done"]], "not-started", /no run has started: look at cron-job\.org/],
    [[[3, "done"], [1, "failed", "limit"]], "limit", /the database plan's limit is reached/],
    [[[3, "done"], [1, "failed", "connection"]], "connection", /couldn't be reached/],
    [[[3, "done"], [1, "failed", "error"], [0.2, "skipped"]], "error", /the last runs failed/],
  ] as [[number, string, string?][], string, RegExp][]) {
    clear();
    for (const [h, s, e] of rows) ran(h, s, e ?? null);
    told = [];
    assert.deepEqual(await m.w.ownerWatch(AT, tell), [`stopped: ${why}`]);
    assert.match(told[0], words);
    assert.deepEqual(await m.w.ownerWatch(AT + 600_000, tell), [], "the same stop isn't said again");
  }
  ran(0, "done");
  assert.deepEqual(await m.w.ownerWatch(AT, tell), ["going again"]);
  clear();
  ran(2, "done");
  assert.deepEqual(await m.w.ownerWatch(AT, tell), [], "one hourly run that started a little late isn't a stop");
});

test("the daily full refresh: due from 00:37 UTC, once, and tried three times at most", () => {
  const { fullDay, fullIsDue } = m.r;
  assert.equal(fullDay(Date.parse("2027-01-02T00:36:00Z")), "2027-01-01T00:37:00.000Z");
  assert.equal(fullDay(Date.parse("2027-01-02T00:45:00Z")), "2027-01-02T00:37:00.000Z");
  assert.deepEqual([fullIsDue([]), fullIsDue(["failed"]), fullIsDue(["failed", "done"]), fullIsDue(["failed", "failed", "failed"])], [true, true, false, false]);
});

test("a company's board is read again by how active it is", () => {
  const { moodOf, BOARD_HOURS } = m.n;
  const r = { kept: 0, recent: 0, touched: false, total: 0 };
  assert.deepEqual([moodOf({ ...r, kept: 2, recent: 1, total: 9 }), moodOf({ ...r, kept: 2, total: 9 }), moodOf({ ...r, touched: true, total: 9 }), moodOf({ ...r, total: 9 }), moodOf(r)], ["hot", "warm", "warm", "quiet", "empty"]);
  assert.ok(BOARD_HOURS.hot <= 4 && BOARD_HOURS.quiet === 72);
});
