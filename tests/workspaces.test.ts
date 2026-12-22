import assert from "node:assert/strict";
import { before, test } from "node:test";
import { areaOfPath, baseOf, homeOf, productOf, type WorkspaceMode } from "../lib/workspace-types";
import { madeUpPerson, throwawayAccounts } from "./helpers";

throwawayAccounts();
type Workspaces = typeof import("../lib/workspaces");
type User = Awaited<ReturnType<typeof madeUpPerson>>;
let ws: Workspaces;
let me: User;
let other: User;
const none = { last: 0, contractor: 0, freelance: 0 };
const make = (u: User, name: string, mode?: WorkspaceMode) => ws.createFreelanceWorkspace(u.id, { name, mode });
/** each test starts with no workspaces */
const clear = async () => {
  const { homeDb } = await import("../lib/accounts");
  homeDb().exec("DELETE FROM workspace_members; DELETE FROM workspaces;");
  for (const u of [me, other]) ws.forgetWorkspaces(u.id);
};

before(async () => {
  me = await madeUpPerson("me@example.test");
  other = await madeUpPerson("other@example.test");
  ws = await import("../lib/workspaces");
});

test("a page's address says which product it is", () => {
  for (const [path, area] of [
    ["/c", "contractor"], ["/c/opportunities?age=all", "contractor"], ["/c#x", "contractor"],
    ["/f", "freelance"], ["/f/clients/3", "freelance"],
    ["/", "jobs"], ["/fit", "jobs"], ["/careers", "jobs"], ["/clients", "jobs"], ["/api/export", "jobs"], ["/health", "jobs"],
    ["/start?choose=1", "account"], ["/account", "account"], ["/admin/x", "account"], ["/startups", "jobs"], [null, "account"], ["", "account"],
  ] as const)
    assert.equal(areaOfPath(path), area, String(path));
  assert.deepEqual([baseOf("contractor"), baseOf("freelance"), baseOf("combined")], ["/c", "/f", "/f"]);
  assert.equal(homeOf({ kind: "jobs", mode: null }), "/dashboard");
  assert.equal(homeOf({ kind: "freelance", mode: null }), "/f", "a workspace from before there were modes");
  assert.equal(productOf({ kind: "freelance", mode: null }), "Freelance & Contractor");
});

test("the address picks the workspace; what the browser remembers only picks among this person's own", async () => {
  await clear();
  const c1 = await make(me, "Contracts one", "contractor");
  const c2 = await make(me, "Contracts two", "contractor");
  const f = await make(me, "Studio", "freelance");
  const theirs = await make(other, "Not mine", "freelance");
  const at = (area: Parameters<Workspaces["workspaceFor"]>[1], r = none) => ws.workspaceFor(me.id, area, r)?.id ?? null;

  assert.equal(at("jobs", { last: f.id, contractor: c1.id, freelance: f.id }), 0, "a job search page is always Regular Jobs");
  assert.equal(at("contractor"), null, "two of them and nothing remembered: it asks");
  assert.equal(at("contractor", { ...none, contractor: c2.id }), c2.id);
  assert.equal(at("contractor", { ...none, last: c1.id }), c1.id);
  assert.equal(at("freelance"), f.id, "only one: that one");
  assert.equal(at("freelance", { last: c1.id, contractor: c1.id, freelance: c1.id }), f.id, "a contractor one isn't opened under /f");
  assert.equal(at("freelance", { last: theirs.id, contractor: 0, freelance: theirs.id }), f.id, "somebody else's is never opened");
  assert.equal(at("account", { ...none, last: theirs.id }), 0);
  assert.equal(at("account", { ...none, last: c2.id }), c2.id);
  assert.equal(ws.openableWorkspace(me.id, theirs.id), null);
  assert.equal(ws.openableWorkspace(me.id, 1.5), null);

  ws.archiveWorkspace(me.id, f.id);
  assert.equal(at("freelance", { ...none, freelance: f.id }), null, "an archived one is closed");
});

test("a workspace from before keeps both kinds of work until its owner changes it, and can go back", async () => {
  await clear();
  const { homeDb } = await import("../lib/accounts");
  const old = await make(me, "Both");
  assert.equal((homeDb().prepare("SELECT mode FROM workspaces WHERE id = ?").get(old.id) as { mode: string | null }).mode, null, "stored as before");
  assert.equal(old.mode, "combined");
  assert.equal(ws.workspaceFor(me.id, "freelance", none)?.id, old.id, "its address stays /f");

  homeDb().exec("CREATE TABLE IF NOT EXISTS workspace_feeds (workspace_id INTEGER PRIMARY KEY, filled_at TEXT)");
  homeDb().prepare("INSERT INTO workspace_feeds (workspace_id, filled_at) VALUES (?, '2026-12-22T00:00:00Z')").run(old.id);
  const now = ws.setWorkspaceMode(me.id, old.id, "contractor");
  assert.deepEqual([now.mode, now.db_url], ["contractor", old.db_url], "the same database: nothing moved");
  assert.equal((homeDb().prepare("SELECT filled_at FROM workspace_feeds WHERE workspace_id = ?").get(old.id) as { filled_at: string | null }).filled_at, null, "offered everything open again");
  assert.equal(ws.workspaceFor(me.id, "freelance", none), null);
  assert.equal(ws.setWorkspaceMode(me.id, old.id, "combined").mode, "combined");
  assert.throws(() => ws.setWorkspaceMode(me.id, old.id, "jobs"), /contractor or freelance/);
  assert.throws(() => ws.setWorkspaceMode(other.id, old.id, "freelance"), /owner/);
  assert.throws(() => ws.setWorkspaceMode(me.id, 0, "freelance"), /owner/, "Regular Jobs is never one of these");
});

test("three workspaces besides Regular Jobs at most, whichever kinds", async () => {
  await clear();
  await make(me, "One", "contractor");
  await make(me, "Two", "freelance");
  await make(me, "Three");
  await assert.rejects(make(me, "Four", "contractor"), /3 workspaces besides Regular Jobs/);
  await assert.rejects(make(other, "  "), /name/);
  await assert.rejects(ws.createFreelanceWorkspace(other.id, { name: "X", mode: "jobs" }), /contractor or freelance/);
});

test("work for several workspaces at once never lands in another one", async () => {
  await clear();
  const { runAs, tenantBag } = await import("../lib/tenant");
  const { putSetting, setting } = await import("../lib/settings");
  const { createClient, listClients } = await import("../lib/freelance/crm");
  const spaces = [await make(me, "Contracts", "contractor"), await make(me, "Studio", "freelance"), await make(other, "Theirs", "freelance")];
  const tenants = spaces.map((w, i) => ws.tenantIn(i < 2 ? me : other, w));
  const pause = () => new Promise((r) => setTimeout(r, Math.random() * 4));
  await Promise.all(
    Array.from({ length: 30 }, (_, n) =>
      runAs(tenants[n % 3], async () => {
        await pause();
        createClient({ name: `client ${n % 3} ${n}` });
        await pause();
        putSetting("whose", String(n % 3));
        await Promise.all([pause(), pause()]);
        assert.equal(setting("whose"), String(n % 3), "a setting read back (and its cache) is this workspace's");
        tenantBag<{ who?: number }>().who = n % 3;
        await pause();
        assert.equal(tenantBag<{ who?: number }>().who, n % 3);
      }),
    ),
  );
  tenants.forEach((t, i) => {
    const names = runAs(t, () => listClients()).map((c) => c.name);
    assert.equal(names.length, 10);
    assert.ok(names.every((x) => x.startsWith(`client ${i} `)), names.join());
  });
});

test("client work never runs on a job search's data", async () => {
  const { tenantOf } = await import("../lib/accounts");
  const { runAs } = await import("../lib/tenant");
  const { db } = await import("../lib/db");
  const { listOpportunities } = await import("../lib/freelance/store");
  const { NotClientWorkError } = await import("../lib/freelance/schema");
  const { saveBusinessProfile, EMPTY_PROFILE } = await import("../lib/freelance/profile");
  runAs(tenantOf(me), () => {
    assert.throws(() => listOpportunities({ view: "open", cls: "", source: "", age: "all", page: 1 }), NotClientWorkError);
    assert.throws(() => saveBusinessProfile({ ...EMPTY_PROFILE, displayName: "Wrong place" }), NotClientWorkError);
    const tables = (db().prepare("SELECT name FROM sqlite_master WHERE name IN ('opportunities', 'clients', 'proposals')").all() as { name: string }[]).map((x) => x.name);
    assert.deepEqual(tables, [], "and none of its tables are made there");
  });
});
