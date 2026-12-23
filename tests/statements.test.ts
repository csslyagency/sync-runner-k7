import assert from "node:assert/strict";
import { test } from "node:test";
import { madeUpPerson, throwawayAccounts } from "./helpers";

/**
 * A question asked before is kept and asked again with other values. With a database file the driver
 * then answers .get() for the values before, when the last one was .all(), .run() or .iterate(): for
 * one account's number with another account's row. After a question that was refused it's refused
 * again, whatever it asks. Every way of asking after every other way, on every kind of connection
 * the app has.
 */

const dir = throwawayAccounts();
type Asked = Record<"get" | "all" | "run" | "iterate", (...v: unknown[]) => unknown>;
type Conn = { exec(sql: string): unknown; prepare(sql: string): unknown };
const WAYS = ["get", "all", "run", "iterate"] as const;
const numbers = (way: (typeof WAYS)[number], r: unknown) => (way === "run" ? [] : [...(way === "get" ? [r] : (r as Iterable<unknown>))].map((x) => (x as { id: number } | undefined)?.id));

function everyWay(conn: Conn, what: string) {
  conn.exec("CREATE TABLE IF NOT EXISTS zz_tried (id INTEGER PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0)");
  for (const first of WAYS) {
    for (const then of WAYS) {
      const label = `${what}: ${first}(1), then ${then}(2) and ${then}(3)`;
      conn.exec("DELETE FROM zz_tried");
      conn.exec("INSERT INTO zz_tried (id) VALUES (1), (2), (3)");
      const ask = (sql: string, way: (typeof WAYS)[number], id: number) => numbers(way, (conn.prepare(sql) as Asked)[way](id));
      const reads = `SELECT id FROM zz_tried WHERE id = ? /* ${first} ${then} */`; // kept under its own text, so each pair starts afresh
      ask(reads, first, 1);
      if (then !== "run") for (const id of [2, 3]) assert.deepEqual(ask(reads, then, id), [id], label);
      const writes = `UPDATE zz_tried SET n = n + 1 WHERE id = ? /* ${first} ${then} */`;
      for (const [way, id] of [[first, 1], [then, 2], [then, 3]] as const) ask(writes, way, id);
      assert.deepEqual(((conn.prepare("SELECT n FROM zz_tried ORDER BY id") as Asked).all() as { n: number }[]).map((r) => r.n), [1, 1, 1], `${label}, writing`);

      // the first is refused (there's a 1 already); what's asked next isn't
      const adds = `INSERT INTO zz_tried (id) VALUES (?) RETURNING id /* ${first} ${then} */`;
      const add = (way: (typeof WAYS)[number], id: number) => ask(adds, way, id);
      assert.throws(() => add(first, 1), /UNIQUE/, `${label}, refused`);
      add(then, 4);
      assert.throws(() => add(then, 4), /UNIQUE/, `${label}, refused`);
      add(then, 5);
      assert.deepEqual(((conn.prepare("SELECT id FROM zz_tried ORDER BY id") as Asked).all() as { id: number }[]).map((r) => r.id), [1, 2, 3, 4, 5], `${label}, after a refusal`);
    }
  }
}

test("a kept question is always answered for the values it's asked with", async () => {
  const { homeDb, tenantOf, getUser } = await import("../lib/accounts");
  const { db, keepStatements, openDatabase, wrapConnection } = await import("../lib/db");
  const { runAs } = await import("../lib/tenant");
  const { createFreelanceWorkspace, tenantIn } = await import("../lib/workspaces");
  const { freelanceDb } = await import("../lib/freelance/schema");
  const u = await madeUpPerson("asha@example.test");
  everyWay(homeDb() as never, "the accounts");
  runAs(tenantOf(u), () => everyWay(db() as never, "a person's own"));
  const w = await createFreelanceWorkspace(u.id, { name: "Studio", mode: "freelance" });
  runAs(tenantIn(getUser(u.id)!, w), () => everyWay(freelanceDb() as never, "a workspace"));
  everyWay(keepStatements(openDatabase(`${dir}/shared.db`)) as never, "the shared listings");
  everyWay(wrapConnection(openDatabase(`file:${dir}/one.db`), false) as never, "one person's copy");
});

test("two people asked about in turn, both ways", async () => {
  const { homeDb, getUser, forgetUser } = await import("../lib/accounts");
  const [a, b] = [await madeUpPerson("one@example.test", "One"), await madeUpPerson("two@example.test", "Two")];
  const sql = "SELECT * FROM users WHERE id = ?"; // the very words getUser asks with
  for (let i = 0; i < 3; i++) {
    assert.equal((homeDb().prepare(sql).all(a.id)[0] as { name: string }).name, "One");
    forgetUser(b.id);
    assert.equal(getUser(b.id)?.name, "Two");
  }
});
