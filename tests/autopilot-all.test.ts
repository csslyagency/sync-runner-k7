import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { before, test } from "node:test";
import { HOUR, iso, throwawayAccounts } from "./helpers";

// Everyone's autopilot as a step of its own, over made-up accounts; what an autopilot does is made up too.
const dir = throwawayAccounts();
const accounts = import("../lib/accounts");
const all = import("../lib/autopilot-all");
const tenant = import("../lib/tenant");
const dbm = import("../lib/db");
const home = async (sql: string, ...args: unknown[]) => (await accounts).homeDb().prepare(sql).run(...(args as never[]));
const lines: string[] = [];
const log = (l: string) => void lines.push(l);
let ran: number[] = [];
const work = async () => {
  const { currentTenant } = await tenant;
  ran.push(currentTenant()!.userId);
  return "Wrote 2 emails to Someone Ltd (hr@someone.example)";
};
const go = async (o: object = {}) => {
  lines.length = 0;
  ran = [];
  return (await all).autopilotAll({ log, work, ...o });
};

before(async () => {
  for (const i of [1, 2, 3])
    await home("INSERT INTO users (email, name, role, password_hash, db_name, db_url, created_at) VALUES (?, ?, ?, 'none$google', ?, ?, ?)", `p${i}@example.test`, `Person ${i}`, i > 1 ? "member" : "admin", `fl-u-ap${i}`, path.join(dir, `ap${i}.db`), iso(Date.now()));
  const { listUsers, tenantOf } = await accounts;
  for (const u of listUsers()) (await tenant).runAs(tenantOf(u), () => dbm.then((m) => m.db()));
});

test("everyone's runs once, then not again until there's a reason", async () => {
  const first = await go();
  assert.deepEqual([first.status, first.ran, first.upToDate], ["done", 3, 0]);
  assert.deepEqual([...ran].sort(), [1, 2, 3]);
  const second = await go();
  assert.deepEqual([second.ran, second.upToDate, ran.length], [0, 3, 0]);
  await home("UPDATE account_feeds SET new_jobs_at = ? WHERE user_id = 2", iso(Date.now() + 1000));
  await go();
  assert.deepEqual(ran, [2], "new jobs reached one of them");
  await home("UPDATE account_feeds SET autopilot_at = ?, new_jobs_at = NULL WHERE user_id = 3", iso(Date.now() - 2 * HOUR));
  await home("UPDATE account_feeds SET new_jobs_at = NULL WHERE user_id = 2");
  await go();
  assert.deepEqual(ran, [3], "an hour went by for another: replies and follow-ups don't wait for jobs");
});

test("one that fails, is switched off or already runs holds up nobody", async () => {
  await home("UPDATE account_feeds SET autopilot_at = NULL");
  await home("UPDATE users SET status = 'disabled' WHERE id = 1");
  const { listUsers, tenantOf } = await accounts;
  const { runAs } = await tenant;
  const { db } = await dbm;
  const two = listUsers().find((u) => u.id === 2)!;
  runAs(tenantOf(two), () => db().prepare("INSERT INTO runs (kind, started_at, beat_at) VALUES ('autopilot', ?, ?)").run(iso(Date.now()), iso(Date.now())));
  const r = await go({
    work: async () => {
      await work();
      throw new Error("Gemini said no to hr@someone.example");
    },
  });
  assert.deepEqual([r.total, r.failed, r.upToDate, ran], [2, 1, 1, [3]]);
  assert.ok(!lines.some((l) => /someone|@/i.test(l)), lines.join("\n"));
  await home("UPDATE users SET status = 'active' WHERE id = 1");
  runAs(tenantOf(two), () => db().prepare("DELETE FROM runs WHERE kind = 'autopilot' AND status = 'running'").run());
});

test("out of time: the rest go first next time", async () => {
  await home("UPDATE account_feeds SET autopilot_at = NULL");
  const none = await go({ budgetMs: -1 });
  assert.deepEqual([none.status, none.ran, none.left], ["partial", 0, 3]);
  await home("UPDATE account_feeds SET autopilot_at = ? WHERE user_id = 1", iso(Date.now() - 3 * HOUR));
  await home("UPDATE account_feeds SET autopilot_at = ? WHERE user_id = 2", iso(Date.now() - 5 * HOUR));
  await go();
  assert.equal(ran[0], 3, "never ran");
  assert.equal(ran.length, 3);
});

test("two of these never overlap", async () => {
  const { takeLease } = await import("../lib/scheduler");
  const held = takeLease("autopilots")!;
  assert.equal((await go()).status, "skipped");
  held.release();
});

test("deleting an account takes its freelance workspaces' databases with it, and only those", async () => {
  const { deleteAccount, dropPersonalDatabase, homeDb } = await accounts;
  const { createFreelanceWorkspace } = await import("../lib/workspaces");
  const w = await createFreelanceWorkspace(2, { name: "Made-up studio" });
  const other = await createFreelanceWorkspace(3, { name: "Someone else's" });
  for (const x of [w, other]) fs.writeFileSync(path.join(dir, `${x.db_name}.db`), "");
  await deleteAccount(2);
  assert.equal(fs.existsSync(path.join(dir, `${w.db_name}.db`)), false);
  assert.equal(fs.existsSync(path.join(dir, `${other.db_name}.db`)), true);
  const count = (sql: string) => (homeDb().prepare(sql).get() as { n: number }).n;
  assert.deepEqual([count("SELECT COUNT(*) AS n FROM users WHERE id = 2"), count("SELECT COUNT(*) AS n FROM workspaces WHERE owner_user_id = 2"), count("SELECT COUNT(*) AS n FROM workspaces"), count("SELECT COUNT(*) AS n FROM account_feeds WHERE user_id = 2")], [0, 0, 1, 0]);
  for (const name of ["fl-catalog", "fl-home", "founderline", "fl-u-../x", "fl-w-", ""]) await assert.rejects(dropPersonalDatabase(name), /Only account and workspace databases/);
});
