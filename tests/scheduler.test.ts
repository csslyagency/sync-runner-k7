import assert from "node:assert/strict";
import { test } from "node:test";
import { DAY, HOUR, iso, throwawayAccounts } from "./helpers";

throwawayAccounts();
const S = import("../lib/scheduler");
const MIN = 60_000;

test("after failures a source rests longer each time, at most six hours, and Retry-After is respected", async () => {
  const { nextDue } = await S;
  assert.equal(nextDue(60, 0, null, 0, 0.5), HOUR);
  assert.equal(nextDue(60, 1, null, 0, 0.5), 15 * MIN);
  assert.equal(nextDue(60, 3, null, 0, 0.5), HOUR);
  assert.equal(nextDue(60, 12, null, 0, 0.5), 6 * HOUR);
  assert.equal(nextDue(60, 1, 2 * HOUR, 0, 0.5), 2 * HOUR);
  assert.notEqual(nextDue(60, 1, null, 0, 0), nextDue(60, 1, null, 0, 1), "spread, so sources don't all come back at once");
});

test("due: never read, or its time has come; a run a few minutes early counts", async () => {
  const { isDue } = await S;
  assert.ok(isDue(undefined));
  assert.ok(isDue({ next_due_at: iso(2 * MIN) }, 0));
  assert.ok(!isDue({ next_due_at: iso(10 * MIN) }, 0));
});

test("one worker at a time; a dead worker's lease runs out and is taken over", async () => {
  const { takeLease, LeaseLost } = await S;
  const { homeDb } = await import("../lib/accounts");
  const a = takeLease("t", HOUR)!;
  assert.ok(a);
  assert.equal(takeLease("t", HOUR), null);
  homeDb().prepare("UPDATE leases SET expires_at = ? WHERE name = 't'").run(iso(Date.now() - 1));
  const b = takeLease("t", 30)!;
  assert.ok(b, "taken over");
  a.release();
  assert.equal(takeLease("t", HOUR), null, "the old holder can't release the new one's");
  await new Promise((r) => setTimeout(r, 40)); // past its length, but its worker is alive: renewed when it next checks
  b.check();
  assert.equal(takeLease("t", HOUR), null);
  homeDb().prepare("UPDATE leases SET holder = 'someone else' WHERE name = 't'").run();
  await new Promise((r) => setTimeout(r, 40));
  assert.throws(() => b.check(), LeaseLost);
  b.release();
});

test("reads are noted: failures count up and rest, one good read clears them and keeps the history", async () => {
  const { recordReads, sourceHealth } = await S;
  const read = (count: number | null, at: number) => recordReads("t", [{ source: "s", everyMinutes: 60, startedAt: at, ms: 5, count, added: 1, error: "http_500" }], sourceHealth("t"), at);
  read(10, DAY);
  read(null, DAY + HOUR);
  read(null, DAY + 2 * HOUR);
  let h = sourceHealth("t").get("s")!;
  assert.deepEqual([h.failures, h.last_error, h.last_count, h.last_success_at], [2, "http_500", 10, iso(DAY)]);
  read(12, DAY + 3 * HOUR);
  h = sourceHealth("t").get("s")!;
  assert.deepEqual([h.failures, h.last_error, h.last_count, h.next_due_at], [0, null, 12, iso(DAY + 4 * HOUR)]);
});

test("a source that says \"too many requests\" isn't asked again sooner than when it answers; its own word counts first", async () => {
  const { recordReads, sourceHealth } = await S;
  const failed = (error: string, retryAfterMs: number | null = null) => recordReads("t", [{ source: error, everyMinutes: 120, startedAt: DAY, ms: 5, count: null, error, retryAfterMs }], sourceHealth("t"), DAY).get(error)! - DAY;
  assert.equal(failed("rate_limited"), 2 * HOUR);
  assert.ok(failed("http_500") < 20 * MIN, "one that's broken is tried soon");
  assert.ok(failed("rate_limited", MIN) < HOUR, "it said when to come back");
});
