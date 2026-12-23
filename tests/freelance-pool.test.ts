import assert from "node:assert/strict";
import { test } from "node:test";
import Database from "libsql";
import { drawSince, newestSeq, pourIn, preparePool, tidyPool, type PoolConn } from "../lib/freelance/pool";
import { DAY, HOUR, iso, listing } from "./helpers";

const t0 = Date.now();
const list = Array.from({ length: 30 }, (_, i) => listing({ externalId: String(i), title: `Role ${i}`, client: `Client ${i}`, postedAt: iso(t0 - i * HOUR) }));
const pay = { min: 40, max: 60, currency: "USD", period: "hour" };
const pool = (): PoolConn => {
  const c = new Database(":memory:") as unknown as PoolConn;
  preparePool(c);
  return c;
};
const pour = (c: PoolConn, seq: number, found = list, closed?: string[]) => pourIn(c, [{ source: "jobicy", found, closed }], seq, t0).get("jobicy")!;

test("the same read twice changes nothing the second time", () => {
  const c = pool();
  assert.deepEqual(pour(c, 100, [...list, list[0]]), { read: 31, added: 30, changed: 0, closed: 0 });
  assert.deepEqual(pour(c, 101), { read: 30, added: 0, changed: 0, closed: 0 });
  assert.equal(newestSeq(c), 100);
});

test("a workspace draws only what changed after its checkpoint", () => {
  const c = pool();
  pour(c, 100);
  const r = pour(c, 102, [{ ...list[3], budget: pay }, { ...list[4], postedAt: iso(t0) }, ...list.slice(5)]);
  assert.deepEqual([r.changed, r.closed], [1, 0], "changed pay counts; a renewed date and a missing listing don't");
  const d = drawSince(c, 100);
  assert.equal(d.items.length, 1);
  assert.equal(d.items[0].f.budget?.max, 60);
  assert.equal(d.upTo, 102);
  assert.equal(drawSince(c, 0).items.length, 30, "a new workspace draws everything open");
});

test("a listing is closed only when its source says so, and can open again", () => {
  const c = pool();
  pour(c, 100);
  assert.equal(pour(c, 101, list, ["7"]).closed, 0, "still listed beats closed");
  assert.equal(pour(c, 102, list.slice(10), ["7", "8", "404"]).closed, 2, "an unknown id is ignored");
  assert.deepEqual(drawSince(c, 101).closed.map((k) => k.externalId).sort(), ["7", "8"]);
  assert.equal(drawSince(c, 0).items.length, 28);
  assert.equal(pour(c, 103, [list[7]]).changed, 1);
  assert.equal(drawSince(c, 102).items[0].f.externalId, "7");
});

test("tidying keeps the last month", () => {
  const c = pool();
  pour(c, 100);
  assert.equal(tidyPool(c, t0), 0);
  assert.equal(tidyPool(c, t0 + 33 * DAY), 30);
});

test("broken characters are stored repaired", () => {
  const c = pool();
  pour(c, 100, [listing({ externalId: "odd", title: "Broken \ud83d", text: "cut\ud83d", client: "Nul\u0000 Co" })]);
  const { f } = drawSince(c, 0).items[0];
  assert.deepEqual([f.title, f.text, f.client], ["Broken \ufffd", "cut\ufffd", "Nul Co"]);
});
