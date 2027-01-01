import assert from "node:assert/strict";
import { test } from "node:test";
import type { readBoard } from "../lib/ingest/ats";
import type { Tenant } from "../lib/tenant";
import { DAY, iso, throwawayAccounts } from "./helpers";

// 25 Dec 2026: 8,055 boards were due at once, the daily run was cut off after 45 minutes, and nothing of it was kept.
const dir = throwawayAccounts();
const catalogue: Tenant = { userId: 0, email: "c", name: "c", role: "admin", dbUrl: `file:${dir}/time.db`, secretMaterial: "c" };

test("the daily run stops reading boards in time: those with roles first, then the longest unread, and the next run goes on from there", async () => {
  const { runAs } = await import("../lib/tenant");
  const { db } = await import("../lib/db");
  const { collectCompanyBoards } = await import("../lib/ingest/ats");
  const seed = (await import("../lib/ingest/ats-seed.json")).default as unknown as { known: Record<string, string[]> };
  const boards = Object.entries(seed.known).flatMap(([p, slugs]) => slugs.map((s) => `${p}:${s.toLowerCase()}`));
  const [roles, old] = [boards.at(-1)!, boards.at(-2)!];
  await runAs(catalogue, async () => {
    const put = db().prepare("INSERT OR REPLACE INTO source_checks (source, key, checked_at, ok, note) VALUES (?, ?, ?, ?, NULL)");
    db().transaction(() => {
      for (const b of boards) put.run("atsboard", b, iso(Date.now() - 4 * DAY), 1);
      for (const b of boards) put.run("atsquiet", b, iso(Date.now() - 4 * DAY), 1);
      put.run("atsquiet", roles, iso(Date.now() - DAY), 0);
      put.run("atsboard", roles, iso(Date.now() - DAY), 1);
      put.run("atsboard", old, iso(Date.now() - 30 * DAY), 1);
    })();
    const seen: string[] = [];
    const lines: string[] = [];
    const read: typeof readBoard = async (r) => {
      seen.push(`${r.provider}:${r.slug.toLowerCase()}`);
      await new Promise((d) => setTimeout(d, 5));
      return { status: 200, total: 1, kept: 0, recent: 0, touched: false, companyId: null };
    };
    const go = async () => ((seen.length = 0), (lines.length = 0), collectCompanyBoards((l) => void lines.push(l), { forMs: 300, read }));
    const r = await go();
    assert.deepEqual(seen.slice(0, 2), [roles, old]);
    assert.ok(seen.length > 8 && seen.length < boards.length && r.boards === seen.length, `${seen.length} of ${boards.length}`);
    assert.match(lines.at(-1)!, /^Time's up for boards: \d+ wait/);
    const first = new Set(seen);
    await go();
    assert.ok(seen.length > 8 && seen.every((b) => !first.has(b)), "nothing twice, and on from there");
  });
});
