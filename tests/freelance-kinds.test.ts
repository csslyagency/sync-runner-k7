import assert from "node:assert/strict";
import { before, test } from "node:test";
import { CLASS_LABEL, FREELANCE_CLASSES, type OpportunityClass } from "../lib/freelance/classify";
import { belongs, belongsWith, KINDS_OF, tidyKinds, workSql } from "../lib/freelance/kinds";
import type { Tenant } from "../lib/tenant";
import { DEV_WORK, DAY, iso, listing, madeUpPerson, throwawayAccounts } from "./helpers";

throwawayAccounts();
type Store = typeof import("../lib/freelance/store");
let store: Store;
let crm: typeof import("../lib/freelance/crm");
let review: typeof import("../lib/freelance/review").review;
let runAs: typeof import("../lib/tenant").runAs;
let db: typeof import("../lib/db").db;
const T: Record<string, Tenant> = {};
const inside = <V>(who: string, f: () => V): V => runAs(T[who], f);
const all = { view: "open", cls: "", source: "", age: "all", page: 1 } as const;
const titles = (who: string, f: Partial<Parameters<Store["listOpportunities"]>[0]> = {}) => inside(who, () => store.listOpportunities({ ...all, ...f }).rows.map((o) => o.title).sort());
const idOf = (who: string, title: string) => inside(who, () => (db().prepare("SELECT id FROM opportunities WHERE title = ?").get(title) as { id: number }).id);

// one listing of each kind the rules can tell from its label or words
const SAMPLES = [
  listing({ externalId: "c", title: "Go developer, contract", employment: "Contract" }),
  listing({ externalId: "p", title: "Part-time React developer", employment: "Part-time" }),
  listing({ externalId: "f", title: "Freelance web developer", employment: "Freelance" }),
  listing({ externalId: "a", title: "Looking for a web agency", employment: "", text: "To build our online shop." }),
  listing({ externalId: "u", title: "Someone to help with our website", employment: "", text: `Please get in touch.${DEV_WORK}` }),
  listing({ externalId: "j", title: "Senior engineer", employment: "Full-time", text: "Permanent full-time role." }),
];

before(async () => {
  const me = await madeUpPerson("me@example.test");
  const ws = await import("../lib/workspaces");
  for (const mode of ["contractor", "freelance", "combined"] as const) {
    // the three most one account can have
    T[mode] = ws.tenantIn(me, await ws.createFreelanceWorkspace(me.id, { name: mode, mode }));
  }
  store = await import("../lib/freelance/store");
  crm = await import("../lib/freelance/crm");
  ({ review } = await import("../lib/freelance/review"));
  ({ runAs } = await import("../lib/tenant"));
  ({ db } = await import("../lib/db"));
});

test("every kind of client work is looked for somewhere, and what's in both is in both on purpose", () => {
  const { contractor, freelance, combined } = KINDS_OF;
  assert.deepEqual([...new Set([...contractor, ...freelance])].sort(), [...combined].sort());
  assert.deepEqual(contractor.filter((k) => freelance.includes(k)).sort(), ["consulting", "uncertain"]);
  assert.deepEqual(tidyKinds(["agency", "nonsense", "contract", "agency"]).sort(), ["agency", "contract"]);
});

test("a listing is only called contractor or freelance work when it says so well enough", () => {
  assert.deepEqual([belongs({ cls: "contract", confidence: 0.9, reason: "It says so." }).work, belongs({ cls: "agency", confidence: 0.9, reason: "" }).work], ["contractor", "freelance"]);
  const guess = belongs({ cls: "contract", confidence: 0.5, reason: "One word of it." });
  assert.deepEqual([guess.work, guess.by], ["unclear", "nobody"]);
  assert.match(guess.why, /isn't enough to be sure/);
  assert.equal(belongs({ cls: "uncertain", confidence: 0.9, reason: "" }).work, "unclear");
  const said = belongs({ cls: "contract", confidence: 0.9, reason: "", kindSet: "freelance" });
  assert.deepEqual([said.work, said.by], ["freelance", "you"], "what you say wins");
  assert.deepEqual([belongsWith(null, null).work, belongsWith("contractor", guess).work, belongsWith(null, said).by], ["unclear", "contractor", "rule"]);
});

test("the database sorts them exactly as the page does", () => {
  inside("combined", () => {
    const rows = FREELANCE_CLASSES.concat("full_time" as OpportunityClass).flatMap((cls) => [null, ...FREELANCE_CLASSES].flatMap((kindSet) => [0.4, 0.6, 0.61, 1].map((confidence) => ({ cls, kindSet, confidence }))));
    const ask = db().prepare(`SELECT ${workSql("o")} AS work FROM (SELECT ? AS class, ? AS confidence, ? AS kind_set) o`);
    for (const r of rows) assert.equal((ask.get(r.cls, r.confidence, r.kindSet) as { work: string }).work, belongs({ ...r, reason: "" }).work, JSON.stringify(r));
  });
});

test("each workspace is given only its own kinds; both together get everything", () => {
  for (const who of ["contractor", "freelance", "combined"]) inside(who, () => store.takeFound(SAMPLES));
  // 29 Dec 2026: part-time employment isn't client work, and what doesn't say its terms waits apart, uncounted
  assert.deepEqual(titles("contractor"), ["Go developer, contract"]);
  assert.deepEqual(titles("contractor", { work: "unclear" }), ["Someone to help with our website"]);
  assert.deepEqual(titles("freelance"), ["Freelance web developer", "Looking for a web agency"]);
  assert.equal(titles("combined").length, 3, "never the full-time or the part-time job");
  assert.deepEqual(titles("combined", { work: "contractor" }), ["Go developer, contract"]);
  assert.deepEqual(titles("combined", { work: "freelance" }), ["Freelance web developer", "Looking for a web agency"]);
  assert.deepEqual(titles("combined", { work: "unclear" }), ["Someone to help with our website"]);
  assert.deepEqual(inside("combined", () => store.opportunityCounts().byWork.new), { contractor: 1, freelance: 2, unclear: 1 });
});

test("looking for fewer kinds hides nothing: the others are counted, listed apart, and stay up to date", () => {
  inside("combined", () => {
    assert.deepEqual(store.setCollectedKinds(["contract", "part_time"]), tidyKinds(["contract", "part_time"]));
    const n = store.opportunityCounts();
    assert.deepEqual([n.open, n.other], [1, 3]);
    assert.equal(store.toLookAt().count, 1);
  });
  assert.deepEqual(titles("combined", { other: true }), ["Freelance web developer", "Looking for a web agency", "Someone to help with our website"]);
  inside("combined", () => {
    const again = store.takeFound([{ ...SAMPLES[2], budget: { min: 40, max: 60, currency: "USD", period: "hour" } }, listing({ externalId: "f2", title: "Another freelance developer", employment: "Freelance" })]);
    assert.deepEqual([again.updated, again.skipped, again.added], [1, 1, 0], "one it has is kept current; a new one of that kind isn't added");
    assert.deepEqual(store.setCollectedKinds([]), KINDS_OF.combined, "back to the usual ones");
    assert.equal(store.opportunityCounts().other, 0);
  });
});

test("what you say a listing is stays, whatever its source sends next, and can be undone", () => {
  const id = idOf("combined", "Someone to help with our website");
  inside("combined", () => {
    store.setOpportunityKind(id, "freelance");
    store.takeFound([{ ...SAMPLES[4], text: "Please get in touch. This is a contract role." }]);
    const o = store.getOpportunity(id)!;
    assert.deepEqual([o.cls, o.belongs.work, o.belongs.by], ["freelance", "freelance", "you"]);
    store.setOpportunityKind(id, null);
    const back = store.getOpportunity(id)!;
    assert.equal(back.kindSet, null);
    assert.notEqual(back.belongs.by, "you");
    store.takeFound([{ ...SAMPLES[4] }]);
  });
});

test("the review counts everything once, changes nothing, and lists what only you can sort", () => {
  const before = inside("combined", () => db().prepare("SELECT * FROM opportunities ORDER BY id").all());
  const contract = idOf("combined", "Go developer, contract");
  const vague = idOf("combined", "Someone to help with our website");
  inside("combined", () => {
    crm.clientForOpportunity(store.getOpportunity(contract)!); // a card by its listing
    crm.createClient({ name: "By hand" }); // nothing says what this one is
    store.setOpportunityStatus(vague, "saved");
  });
  const r = inside("combined", review);
  assert.deepEqual(r.clients, { contractor: 1, freelance: 0, unclear: 1 });
  assert.deepEqual(r.saved, { contractor: 0, freelance: 0, unclear: 1 });
  assert.deepEqual(r.unclear.map((x) => [x.what, x.title]), [["client", "By hand"], ["opportunity", "Someone to help with our website"]]);
  inside("combined", () => {
    const card = crm.listClients().find((c) => c.name === "By hand")!;
    crm.setClientWork(card.id, "freelance");
    store.setOpportunityStatus(vague, "new");
  });
  const after = inside("combined", review);
  assert.deepEqual([after.clients, after.unclearTotal], [{ contractor: 1, freelance: 1, unclear: 0 }, 0]);
  const strip = (rows: unknown[]) => (rows as Record<string, unknown>[]).map(({ updated_at: _, ...x }) => x);
  assert.deepEqual(strip(inside("combined", () => db().prepare("SELECT * FROM opportunities ORDER BY id").all())), strip(before), "the listings are as they were");
});

test("an older workspace gets the new columns without losing anything", async () => {
  const { homeDb, findUserByEmail } = await import("../lib/accounts");
  const me = findUserByEmail("me@example.test")!;
  const ws = await import("../lib/workspaces");
  ws.archiveWorkspace(me.id, T.freelance.workspace!.id); // room for one more
  const w = await ws.createFreelanceWorkspace(me.id, { name: "From before" });
  const old = ws.tenantIn(me, w);
  runAs(old, () => {
    // its tables as version 1 made them
    db().exec(`CREATE TABLE opportunities (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, external_id TEXT NOT NULL, url TEXT NOT NULL, apply_url TEXT, title TEXT NOT NULL, client TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', posted_at TEXT, expires_at TEXT, employment TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', location TEXT NOT NULL DEFAULT '', budget TEXT, class TEXT NOT NULL, confidence REAL NOT NULL, reason TEXT NOT NULL, flags TEXT NOT NULL DEFAULT '[]', score INTEGER, score_why TEXT NOT NULL DEFAULT '[]', fingerprint TEXT NOT NULL, also_on TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'saved', 'dismissed', 'applied')), first_seen_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE (source, external_id))`);
    const t = iso(Date.now() - DAY);
    db().prepare("INSERT INTO opportunities (source, external_id, url, title, class, confidence, reason, fingerprint, status, first_seen_at, updated_at) VALUES ('jobicy', 'old', 'https://example.test/old', 'Saved long ago', 'contract', 0.9, 'Its label says contract.', 'x', 'saved', ?, ?)").run(t, t);
    const [o] = store.listOpportunities({ ...all, view: "saved" }).rows;
    assert.deepEqual([o.title, o.belongs.work, o.kindSet], ["Saved long ago", "contractor", null]);
    assert.equal(review().saved.contractor, 1);
    crm.createClient({ name: "New card" });
    assert.equal(crm.listClients().length, 1);
  });
  assert.equal((homeDb().prepare("SELECT mode FROM workspaces WHERE id = ?").get(w.id) as { mode: string | null }).mode, null);
});

test("every kind has a name people read", () => {
  for (const k of FREELANCE_CLASSES) assert.ok(CLASS_LABEL[k], k);
});
