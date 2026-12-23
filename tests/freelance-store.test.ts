import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Tenant } from "../lib/tenant";
import { DAY, HOUR, iso, listing, throwawayAccounts } from "./helpers";

throwawayAccounts();
type Store = typeof import("../lib/freelance/store");
let store: Store;
let A: Tenant;
let runAs: typeof import("../lib/tenant").runAs;
let db: typeof import("../lib/db").db;
const inA = <T>(f: () => T): T => runAs(A, f);
const row = (id: string) => inA(() => db().prepare("SELECT * FROM opportunities WHERE external_id = ?").get(id)) as Record<string, unknown> | undefined;
const take = (...f: Parameters<Store["takeFound"]>[0]) => inA(() => store.takeFound(f));
const pay = { min: 40, max: 60, currency: "USD", period: "hour" };
const t0 = Date.now();
const many = Array.from({ length: 300 }, (_, i) => listing({ externalId: `m${i}`, title: `React role ${i}`, client: `Client ${i}`, postedAt: iso(t0 - (i % 48) * HOUR) }));

before(async () => {
  const { homeDb, findUserByEmail } = await import("../lib/accounts");
  homeDb().prepare("INSERT INTO users (email, name, role, password_hash, db_name, db_url, created_at) VALUES ('person@example.test', 'Test Person', 'member', 'none$google', 'fl-u-test', 'file:/dev/null', ?)").run(iso(t0));
  const user = findUserByEmail("person@example.test")!;
  const { createFreelanceWorkspace, tenantIn } = await import("../lib/workspaces");
  A = tenantIn(user, await createFreelanceWorkspace(user.id, { name: "Test workspace" }));
  store = await import("../lib/freelance/store");
  ({ runAs } = await import("../lib/tenant"));
  ({ db } = await import("../lib/db"));
});

test("taking the same delivery twice adds nothing and writes nothing", () => {
  assert.equal(inA(() => store.takeFound(many)).added, 300);
  const again = inA(() => store.takeFound(many));
  assert.deepEqual([again.added, again.updated, again.unchanged], [0, 0, 300]);
  const n = inA(() => db().prepare("SELECT COUNT(*) AS n, COUNT(DISTINCT source || external_id) AS d FROM opportunities").get()) as { n: number; d: number };
  assert.deepEqual([n.n, n.d], [300, 300]);
});

test("a changed listing reaches new and saved ones; your choices and what you applied to stay", () => {
  inA(() => {
    for (const [id, status] of [["m1", "saved"], ["m2", "applied"], ["m3", "dismissed"]] as const) store.setOpportunityStatus(Number(row(id)!.id), status);
  });
  const r = take(...[0, 1, 2, 3].map((i) => ({ ...many[i], budget: pay })));
  assert.deepEqual([r.updated, r.unchanged], [2, 2]);
  assert.match(String(row("m1")!.budget), /60/);
  assert.equal(row("m2")!.budget, null);
  assert.deepEqual(["m1", "m2", "m3"].map((id) => row(id)!.status), ["saved", "applied", "dismissed"]);
  assert.equal(row("m0")!.posted_at, many[0].postedAt, "still dated when it was first posted");
});

test("taken down: a new one goes, yours stays and says so; listed again it's open again", () => {
  const closed = inA(() => store.takePrepared([], { closed: ["m0", "m1"].map((externalId) => ({ source: "jobicy", externalId })) }));
  assert.equal(closed.closed, 2);
  assert.equal(row("m0"), undefined);
  assert.ok(row("m1")!.closed_at);
  take(many[1]);
  assert.equal(row("m1")!.closed_at, null);
});

test("the same opening on two sources is one; the same title in two cities is two", () => {
  const twin = listing({ source: "himalayas", externalId: "tw", title: "React role 5 (Remote)", client: "Client 5" });
  assert.equal(take(twin).repeats, 1);
  assert.equal(take(twin).repeats, 1);
  assert.equal((JSON.parse(String(row("m5")!.also_on)) as unknown[]).length, 1, "noted once");
  const cities = take(listing({ source: "himalayas", externalId: "c1", title: "Field engineer", client: "Two Cities", location: "Berlin, Germany" }), listing({ externalId: "c2", title: "Field engineer", client: "Two Cities", location: "Munich, Germany" }));
  assert.equal(cities.added, 2);
});

test("two sources that lead to one application page have the same opening", () => {
  const r = take(
    listing({ source: "boards", externalId: "l1", title: "Backend contractor", client: "Linked GmbH", applyUrl: "https://boards.example.test/linked/jobs/77/apply" }),
    listing({ source: "jsearch", externalId: "l2", title: "Contract: Backend Developer (m/f/d)", client: "Linked", applyUrl: "https://boards.example.test/linked/jobs/77?utm_source=google_jobs" }),
  );
  assert.deepEqual([r.added, r.repeats], [1, 1]);
});

test("expired ones go, and one you dismissed can't come back", () => {
  take(listing({ externalId: "e1", title: "Short one", client: "Exp", expiresAt: iso(Date.now() + 26 * HOUR) }));
  inA(() => store.takePrepared([], { at: Date.now() + 27 * HOUR }));
  assert.equal(row("e1"), undefined);
  assert.equal(take(many[3]).added, 0);
  assert.equal(row("m3")!.status, "dismissed");
  assert.equal(take(listing({ externalId: "old", client: "Old", postedAt: iso(Date.now() - 31 * DAY) })).skipped, 1);
});

test("one that turns out to be full-time leaves the list", () => {
  take({ ...many[41], employment: "Full-Time" });
  assert.equal(row("m41"), undefined);
});

test("the columns of every table are read in one question, table by table only when that isn't possible", async () => {
  const { columnsNow, addColumns } = await import("../lib/db");
  inA(() => {
    const real = db();
    const asked: string[] = [];
    const watched = (broken: boolean) => ({
      prepare: (sql: string) => {
        asked.push(sql);
        if (broken && /pragma_table_info/.test(sql)) throw new Error("not authorized");
        return real.prepare(sql);
      },
      exec: (sql: string) => {
        asked.push(sql);
        return real.exec(sql);
      },
    }) as unknown as typeof real;
    const direct = new Set((real.prepare("PRAGMA table_info(opportunities)").all() as { name: string }[]).map((c) => c.name));
    for (const broken of [false, true]) {
      asked.length = 0;
      const have = columnsNow(watched(broken));
      assert.deepEqual([...have("opportunities")].sort(), [...direct].sort());
      assert.ok(have("clients").has("work"));
      assert.equal(asked.length, broken ? 3 : 1);
      addColumns(watched(broken), "opportunities", { title: "TEXT" }, have("opportunities"));
      assert.ok(!asked.some((sql) => /ALTER/.test(sql)), "what's there isn't added again");
    }
  });
});
