import assert from "node:assert/strict";
import { test } from "node:test";
import { jsonChunks, jsonRows, safeText } from "../lib/batch";

test("half an emoji becomes a replacement character and NULs go; whole ones stay", () => {
  assert.equal(safeText("ok\ud83d"), "ok\ufffd");
  assert.equal(safeText("a\u0000b"), "ab");
  assert.equal(safeText("fine 😀"), "fine 😀");
  assert.equal(JSON.parse(jsonRows([["x\ud83d"]]))[0][0], "x\ufffd");
});

test("rows travel in parts and none is lost", () => {
  const rows = Array.from({ length: 1001 }, (_, i) => ({ i, t: "x".repeat(100) }));
  const parts = jsonChunks(rows, { maxRows: 250 });
  assert.equal(parts.length, 5);
  assert.deepEqual(parts.flatMap((p) => JSON.parse(p)), rows);
  assert.deepEqual(jsonChunks([]), []);
});

test("a very long row still goes, in a part of its own", () => {
  assert.equal(jsonChunks([{ t: "x".repeat(900_000) }, { t: "y" }]).length, 2);
});
