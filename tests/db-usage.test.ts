import assert from "node:assert/strict";
import { before, test } from "node:test";
import { DAY, HOUR, iso, listing, madeUpPerson, standInForNext, throwawayAccounts } from "./helpers";

/**
 * The database plan's monthly limit (30 Dec 2026): ColdDoor thought it had read 22 million rows when Turso had
 * counted 500 million and shut every database. Runs go by Turso's own count now and slow down in time, the big
 * rounds that changed nothing are gone, and a page says what's the matter.
 */

throwawayAccounts();
standInForNext();
let u: typeof import("../lib/db-usage");
let accounts: typeof import("../lib/accounts");
before(async () => {
  accounts = await import("../lib/accounts");
  u = await import("../lib/db-usage");
  accounts.homeDb();
});
const M = 1_000_000;
const at = (day: number, hour = 0) => Date.UTC(2027, 0, day, hour);
const used = (read: number, t: number) => ({ at: iso(t), month: "2027-01", read: read * M, written: 0 });

test("how fast to go: by Turso's count and the days that are left", () => {
  const plan = (read: number, day: number) => u.readPlan(used(read, at(day)), 0, at(day));
  assert.deepEqual([plan(100, 11).level, plan(100, 11).every], ["fine", 0], "310 million at this pace");
  assert.deepEqual([plan(200, 11).level, plan(200, 11).every], ["careful", 3], "620 million at this pace");
  assert.deepEqual([plan(455, 28).level, plan(455, 28).every], ["last", 12]);
  assert.equal(plan(30, 1).level, "fine", "the first day alone says little");
  // the count isn't known (the website was away): its own copies, which are only part of it, counted threefold
  assert.equal(u.readPlan(null, 22 * M, at(30)).level, "fine");
  assert.equal(u.readPlan(null, 155 * M, at(30)).level, "last");
  assert.match(u.sayPlan(plan(200, 11)), /200M of 500M this month by Turso's count, 620M at this pace; accounts and client work every 3 hours/);
  assert.match(u.sayPlan(u.readPlan(null, 0, at(5))), /not known from Turso/);
  assert.deepEqual([u.resetsAt(Date.UTC(2026, 11, 30, 12)), u.resetsAt(at(31, 23))], ["2027-01-01T00:00:00.000Z", "2027-02-01T00:00:00.000Z"]);
});

test("by the day: a heavy day slows that day only, and the month's end is kept", () => {
  // 207 million gone on the first day (1 January 2027): 243 million are left to spend over thirty days, 8.1 a day
  const plan = (day: number, hour: number, before: number, today: number, more = {}) =>
    u.readPlan({ ...used(before + today, at(day, hour)), from: { at: iso(at(day, 0) + 5 * 60_000), read: before * M }, ...more }, 0, at(day, hour));
  const p = plan(2, 12, 207, 3);
  assert.deepEqual([p.level, p.every, Math.round(p.today!.share / 1e5) / 10, p.today!.used / M], ["fine", 0, 8.1, 3], "the usual pace, though the month's average says 3 billion");
  assert.deepEqual([plan(2, 3, 207, 5).level, plan(2, 3, 207, 5).every], ["careful", 3], "too much for three in the morning");
  assert.deepEqual([plan(2, 20, 207, 9).level, plan(2, 20, 207, 9).every], ["careful", 6], "the day's share is gone");
  assert.equal(plan(3, 1, 216, 0.3).level, "fine", "and the next day starts afresh, with a little less");
  assert.ok(plan(3, 1, 216, 0.3).today!.share < 8.1 * M);
  // every day spent to its share ends the month at 90%
  let read = 207;
  for (let d = 2; d <= 31; d++) read += plan(d, 23, read, 0.001).today!.share / M;
  assert.ok(Math.abs(read - 450) < 1, `${read}`);
  assert.deepEqual([plan(20, 9, 452, 0.1).level, plan(20, 9, 452, 0.1).every], ["last", 12]);
  const end = plan(30, 12, 484, 2);
  assert.deepEqual([end.level, end.every], ["stop", 36], "nothing in the background until the count starts again");
  assert.match(u.sayPlan(end), /nothing more in the background/);
  // the pace is today's once there's enough of it, else the days' before
  assert.equal(Math.round(plan(11, 12, 100, 5).projected! / M), 105 + Math.round((5 / (12 - 5 / 60)) * 24 * 20.5));
  assert.equal(Math.round(plan(11, 1, 100, 0, { days: [{ day: "2027-01-10", read: 4 * M }, { day: "2027-01-09", read: 8 * M }] }).projected! / M), 100 + Math.round(6 * (20 + 23 / 24)));
  // a count from yesterday says nothing of today
  assert.equal(u.readPlan({ ...used(210, at(2, 20)), from: { at: iso(at(2, 1)), read: 207 * M } }, 0, at(3, 2)).today, null);
});

test("the day's first count is kept, and closes the day before; the owner's switch stops background reads", async () => {
  const say = (n: number) => async () => ({ rowsRead: n * M, rowsWritten: 5, storageBytes: 1, databases: 9 });
  const day = Math.ceil(Date.now() / DAY + 400) * DAY;
  const t = Date.UTC(new Date(day).getUTCFullYear(), new Date(day).getUTCMonth(), 10);
  await u.noteUsage(t + HOUR, say(20));
  await u.noteUsage(t + 9 * HOUR, say(26));
  assert.deepEqual([u.knownUsage(t + 9 * HOUR)!.from!.read, u.planNow(0, t + 9 * HOUR).today!.used], [20 * M, 6 * M]);
  const next = await u.noteUsage(t + 25 * HOUR, say(29));
  assert.deepEqual([next!.from!.read, next!.days!.map((d) => d.read)], [29 * M, [9 * M]]);
  const month = await u.noteUsage(t + 40 * DAY, say(1));
  assert.deepEqual([month!.from!.read, month!.days], [1 * M, undefined], "a new month starts from nothing");
  u.stopReads(true);
  assert.ok(u.readsStopped() && u.planNow(0, t + 40 * DAY).level === "stop");
  u.stopReads(false);
  assert.equal(u.planNow(0, t + 40 * DAY).level, "fine");
});

test("Turso is asked every half hour at most, last month's count says nothing about this one, and no answer harms nobody", async () => {
  let asked = 0;
  const say = (n: number | null) => async () => (asked++, n === null ? null : { rowsRead: n, rowsWritten: 5, storageBytes: 1, databases: 9 });
  const t = Date.now() + 40 * DAY;
  assert.equal((await u.noteUsage(t, say(7 * M)))?.read, 7 * M);
  assert.equal((await u.noteUsage(t + 5 * 60_000, say(8 * M)))?.read, 7 * M);
  assert.equal(asked, 1);
  assert.equal((await u.noteUsage(t + 31 * 60_000, say(null)))?.read ?? 7 * M, 7 * M);
  assert.equal(u.knownUsage(t + 40 * DAY), null);
});

test("who is away: not opened for three days, and never one nobody knows about yet", () => {
  const t = Date.now();
  assert.equal(u.awayFor(71, t), false, "starts as here");
  assert.equal(u.awayFor(71, t + 2 * DAY), false);
  assert.equal(u.awayFor(71, t + 4 * DAY), true);
  u.noteSeen(71, t + 4 * DAY);
  assert.equal(u.awayFor(71, t + 4 * DAY + HOUR), false);
});

test("a look for client work with nothing new reads next to nothing; fits still follow a listing's age", async () => {
  const ws = await import("../lib/workspaces");
  const { runAs } = await import("../lib/tenant");
  const store = await import("../lib/freelance/store");
  const { freelanceDb } = await import("../lib/freelance/schema");
  const { prepareFound } = await import("../lib/freelance/prepare");
  const { saveWorkSearch, EMPTY_SEARCH } = await import("../lib/freelance/search");
  const p = await madeUpPerson("reads@example.test");
  const space = ws.tenantIn(p, await ws.createFreelanceWorkspace(p.id, { name: "Reads", mode: "contractor" }));
  runAs(space, () => {
    saveWorkSearch({ ...EMPTY_SEARCH, titles: ["React developer"], places: ["India"] });
    const t = Date.now();
    const one = (i: number, more = {}) => listing({ source: "remoteok", externalId: `${i}`, title: "React Developer", text: "React and Node, 2 years of experience, contract.", client: `C${i}`, employment: "Contract", location: "Worldwide", postedAt: iso(t - i * HOUR), ...more });
    store.takePrepared(prepareFound([1, 2, 3].map((i) => one(i)).concat(one(4, { expiresAt: iso(t + 2 * HOUR) }))), { at: t });
    const c = freelanceDb();
    const count = () => (c.prepare("SELECT COUNT(*) AS n FROM opportunities").get() as { n: number }).n;
    assert.equal(count(), 4);
    const asked: string[] = [];
    const real = c.prepare.bind(c);
    (c as { prepare: unknown }).prepare = (sql: string) => (asked.push(sql), real(sql));
    try {
      store.takePrepared([], { at: t + 20 * 60_000 });
      assert.ok(!asked.some((s) => /SELECT id, posted_at, score, fit_parts/.test(s)), "twenty minutes on, nothing is gone through");
      store.takePrepared([], { at: t + 3 * HOUR });
      assert.equal(count(), 3, "one that ran out still goes with the next look");
      const fit = () => (real("SELECT score FROM opportunities WHERE external_id = '1'").get() as { score: number }).score;
      const before = fit();
      store.takePrepared([], { at: t + 10 * DAY });
      assert.ok(fit() < before, "ten days on it fits less, as before");
    } finally {
      (c as { prepare: unknown }).prepare = real;
    }
    // tidying goes by the dates' own index, not through every new listing
    const plan = (real("EXPLAIN QUERY PLAN SELECT id FROM opportunities WHERE +status = 'new' AND expires_at IS NOT NULL AND expires_at < '2027'").all() as { detail: string }[]).map((r) => r.detail).join();
    assert.match(plan, /opportunities_expires/);
  });
});

test("the plan's limit is told apart from a slow database", async () => {
  const { overLimit, LIMIT_CODE } = await import("../lib/db");
  const said = 'Hrana(StreamError(Error { message: "Operation was blocked: SQL read operations are forbidden (reads are blocked, do you need to upgrade your plan?)", code: "BLOCKED" }))';
  assert.ok(overLimit(new Error(said)));
  assert.ok(!overLimit(new Error("connection reset")) && !overLimit(new Error("this sender is blocked")));
  const { readFileSync } = await import("node:fs");
  assert.ok(readFileSync("components/PageError.tsx", "utf8").includes(`"${LIMIT_CODE}"`), "the page knows the same code");
});
