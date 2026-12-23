import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { madeUpPerson, throwawayAccounts } from "./helpers";

/**
 * Turso hands a column or alias that is an SQL word back in capitals ("attach" comes back as
 * "ATTACH"), while a local file keeps it as written: the code then reads undefined, in production
 * only. So no table has such a column, except a few old ones that every statement puts in quotes.
 */

throwawayAccounts();

const WORDS = new Set(
  `abort action add after all alter always analyze and as asc attach autoincrement before begin between by cascade case cast check collate column commit conflict constraint create cross current
   current_date current_time current_timestamp database default deferrable deferred delete desc detach distinct do drop each else end escape except exclude exclusive exists explain fail filter first
   following for foreign from full generated glob group groups having if ignore immediate in index indexed initially inner insert instead intersect into is isnull join key last left like limit match
   materialized natural no not nothing notnull null nulls of offset on or order others outer over partition plan pragma preceding primary query raise range recursive references regexp reindex release
   rename replace restrict returning right rollback row rows savepoint select set table temp temporary then ties to transaction trigger unbounded union unique update using vacuum values view virtual
   when where window with without`.split(/\s+/),
);
/** Old columns with such a name: always written in quotes ("key"). */
const QUOTED = new Set(["key", "cursor", "trigger"]);

test("no column is named like an SQL word", async () => {
  const { homeDb, tenantOf } = await import("../lib/accounts");
  const { runAs } = await import("../lib/tenant");
  const { db } = await import("../lib/db");
  const { freelanceDb } = await import("../lib/freelance/schema");
  const { createFreelanceWorkspace, tenantIn } = await import("../lib/workspaces");
  const { preparePool } = await import("../lib/freelance/pool");
  const me = await madeUpPerson("names@example.test");
  const jobs = tenantOf(me);
  const work = tenantIn(me, await createFreelanceWorkspace(me.id, { name: "Names" }));
  const pool = { ...jobs, userId: 0, dbUrl: process.env.FOUNDERLINE_CATALOG_DB_URL! };
  runAs(work, () => freelanceDb());
  runAs(pool, () => preparePool(db() as never));
  const columns = (c: { prepare: (sql: string) => { all: () => unknown } }) => c.prepare("SELECT m.name AS tbl, p.name AS col FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table'").all() as { tbl: string; col: string }[];
  const all = { accounts: columns(homeDb()), "job search": runAs(jobs, () => columns(db())), "client work": runAs(work, () => columns(db())), catalogue: runAs(pool, () => columns(db())) };
  for (const [name, rows] of Object.entries(all)) {
    assert.ok(rows.length > 50, `${name}: ${rows.length} columns seen`);
    assert.deepEqual(rows.filter((r) => WORDS.has(r.col.toLowerCase()) && !QUOTED.has(r.col)).map((r) => `${r.tbl}.${r.col}`), [], name);
  }
});

test("no result is named like an SQL word, unless it's in quotes", () => {
  const found: string[] = [];
  const look = (dir: string) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, f.name);
      if (f.isDirectory()) look(at);
      else if (/\.tsx?$/.test(f.name))
        fs.readFileSync(at, "utf8")
          .split("\n")
          .forEach((line, i) => {
            // SQL writes AS in capitals; the name after it is what the code reads
            for (const m of line.matchAll(/\bAS ([a-z_]+)\b/g)) if (WORDS.has(m[1])) found.push(`${path.relative(process.cwd(), at)}:${i + 1} AS ${m[1]}`);
          });
    }
  };
  for (const dir of ["lib", "app", "scripts"]) look(path.join(process.cwd(), dir));
  assert.deepEqual(found, []);
});
