import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Tenant } from "../lib/tenant";
import { DAY, HOUR, iso, listing, madeUpPerson, standInForNext, throwawayAccounts } from "./helpers";

/** The Numbers pages: what came in and whom it was for, what was sent and what came back. Counted, never estimated. */

throwawayAccounts();
standInForNext();
let N: typeof import("../lib/relevance/numbers");
let page: typeof import("../lib/relevance/numbers-page");
let runAs: typeof import("../lib/tenant").runAs;
let db: typeof import("../lib/db").db;
before(async () => {
  N = await import("../lib/relevance/numbers");
  page = await import("../lib/relevance/numbers-page");
  ({ runAs } = await import("../lib/tenant"));
  ({ db } = await import("../lib/db"));
});

const WORLD = "Work from anywhere in the world. You'll write React and Node.js code every day.";
let n = 0;
async function somebody(email: string): Promise<Tenant> {
  const { tenantOf } = await import("../lib/accounts");
  const { getProfile, saveProfile } = await import("../lib/profile");
  const { NO_WISHES } = await import("../lib/wishes");
  const t = tenantOf(await madeUpPerson(email));
  runAs(t, () => {
    const p = getProfile();
    saveProfile({ ...p, name: "Test Person", location: "Pune, India", preferences: { ...p.preferences, skills: ["React", "Node.js"], wishes: { ...NO_WISHES, titles: ["Software engineer"] } } });
  });
  return t;
}
async function job(t: Tenant, title: string, o: { text?: string; location?: string; country?: string; source?: string; found?: number } = {}): Promise<number> {
  const store = await import("../lib/ingest/store");
  return runAs(t, () => {
    const id = ++n;
    const co = store.upsertCompany({ name: `Co ${id}`, website: `https://n${id}.example.test`, domain: `n${id}.example.test`, country: o.country });
    const j = store.upsertJob({ source: (o.source ?? "greenhouse") as never, source_id: `n${id}`, company_id: co, title, location: o.location ?? "Worldwide", text: o.text ?? WORLD, url: `https://example.test/n${id}`, posted_at: iso(Date.now() - HOUR) });
    if (o.found) db().prepare("UPDATE jobs SET created_at = ? WHERE id = ?").run(iso(Date.now() - o.found * DAY), j);
    return j;
  });
}

test("Regular Jobs: every job that came in is counted once, by what it was found to be, for any country and time", async () => {
  const { rescoreAll } = await import("../lib/score");
  const { whoLooks } = await import("../lib/relevance/regular");
  const { jobAttempts } = await import("../lib/relevance/results");
  const me = await somebody("counts@example.test");
  const other = await somebody("counts-other@example.test");
  const applied = await job(me, "Software Engineer", { country: "United States" });
  await job(me, "Software Engineer", { country: "Germany", source: "hn" });
  await job(me, "Software Engineer", { location: "Bengaluru, India", country: "India", text: "On site. React and Node.js code." });
  await job(me, "Software Engineer", { location: "Remote", text: "Fully remote. React and Node.js code." });
  await job(me, "Software Engineer", { location: "Remote (US)", text: "US residents only. React code.", country: "United States" });
  await job(me, "Copywriter", { country: "United States", text: "Write articles. Work from anywhere in the world." });
  await job(me, "Software Engineer", { country: "United States", found: 60 });
  await job(other, "Software Engineer", { country: "France" });
  const see = (sp: { days?: string; place?: string } = {}) => runAs(me, () => page.pageNumbers(sp, whoLooks(), 72, (d) => jobAttempts(Date.now(), d)));
  assert.equal(see().found.waiting, 6, "not compared yet, and it says so");
  runAs(me, () => {
    rescoreAll();
    const co = (db().prepare("SELECT company_id AS c FROM jobs WHERE id = ?").get(applied) as { c: number }).c;
    const at = iso(Date.now() - 20 * DAY);
    db().prepare("INSERT INTO drafts (company_id, job_id, to_email, subject, body, kind, status, sent_at, reply_at, reply_kind, created_at, updated_at) VALUES (?, ?, 'x@example.test', 's', 'b', 'first', 'interview', ?, ?, 'interview', ?, ?)").run(co, applied, at, at, at, at);
  });
  const { tenantBag } = await import("../lib/tenant");
  runAs(me, () => delete (tenantBag() as Record<string, unknown>).__flCells);
  const { found: f, results: r } = see();
  assert.deepEqual([f.all, f.waiting, f.work, f.open, f.unsaid, f.shut, f.fit, f.review], [6, 0, 5, 3, 1, 1, 3, 1]);
  assert.deepEqual(f.out.map((o) => [o.code, o.n]), [["profession", 1], ["place", 1]]);
  assert.deepEqual(f.access.map((a) => [a.access, a.n]), [["world", 2], ["office", 1], ["unsaid", 1], ["no", 1]]);
  assert.equal(f.abroad, 2, "worldwide counts, an office at home doesn't");
  assert.equal(f.sources.reduce((a, s) => a + s.n, 0), 6);
  assert.deepEqual([r.sent, r.answered, r.good, r.talk, r.won], [1, 1, 1, 1, 0]);
  // the longer period has the older one too; a country narrows everything
  assert.equal(see({ days: "90" }).found.all, 7);
  const us = see({ place: "US" });
  assert.deepEqual([us.found.all, us.found.work, us.found.fit, us.results.sent], [3, 2, 1, 1]);
  assert.deepEqual([see({ place: "europe" }).found.all, see({ place: "europe" }).results.sent], [1, 0]);
  assert.equal(see({ place: "world" }).found.work, 2);
  assert.deepEqual([see({ place: "' OR 1=1", days: "9999" }).place, see({ days: "9999" }).days], ["", 30], "only what the page offers");
  assert.ok(see().places.some(([v]) => v === "AE") && see().places.some(([v]) => v === "world"));
  assert.equal(runAs(other, () => page.pageNumbers({}, whoLooks(), 72, (d) => jobAttempts(Date.now(), d))).found.all, 1, "nobody else's");
});

test("client work: counted as it arrives, so what's tidied away later stays counted", async () => {
  const { createFreelanceWorkspace, tenantIn } = await import("../lib/workspaces");
  const { freelanceDb } = await import("../lib/freelance/schema");
  const { saveWorkSearch, EMPTY_SEARCH } = await import("../lib/freelance/search");
  const { seekerOf } = await import("../lib/freelance/match");
  const { takeFound, whoIsLooking } = await import("../lib/freelance/store");
  const { workAttempts } = await import("../lib/freelance/results");
  const owner = await madeUpPerson("counts-work@example.test");
  const w = tenantIn(owner, await createFreelanceWorkspace(owner.id, { name: "Contracts", mode: "contractor" }));
  const { tenantBag } = await import("../lib/tenant");
  const see = (place = "") => runAs(w, () => (delete (tenantBag() as Record<string, unknown>).__flCells, page.pageNumbers({ place }, seekerOf(whoIsLooking()), 50, (d) => workAttempts(Date.now(), d)).found));
  runAs(w, () => {
    saveWorkSearch({ ...EMPTY_SEARCH, titles: ["React developer"], places: ["India"] });
    takeFound([
      listing({ externalId: "c1", client: "One", title: "React developer", text: `Contract. ${WORLD}`, location: "Worldwide" }),
      listing({ externalId: "c2", client: "Two", title: "React developer", text: "Contract. React code. US residents only.", location: "Remote, USA only" }),
      listing({ externalId: "c3", client: "Three", title: "Translator", text: `Contract. Translate books. Work from anywhere in the world.`, location: "Worldwide" }),
    ]);
  });
  const f = see();
  assert.deepEqual([f.all, f.work, f.open, f.shut, f.fit], [3, 2, 1, 1, 1]);
  assert.deepEqual([see("US").all, see("world").work], [1, 1], "a listing that names one country belongs to it");
  runAs(w, () => {
    freelanceDb().exec("DELETE FROM opportunities"); // as the tidying does with old ones
    takeFound([listing({ externalId: "c4", client: "Four", title: "React developer", text: `Contract. ${WORLD}`, location: "Worldwide" })]);
  });
  assert.equal(see().all, 4);
});

test("month by month, and what's too recent to say is said apart", () => {
  const at = (days: number) => iso(Date.UTC(2026, 11, 20) - days * DAY);
  const xs = [
    { at: at(0), result: "waiting" as const, traits: {} },
    { at: at(5), result: "good" as const, got: "won" as const, traits: {} },
    { at: at(40), result: "answered" as const, traits: {} },
    { at: at(41), result: "none" as const, traits: {} },
  ];
  assert.deepEqual(N.byMonth(xs).map((m) => [m.month, m.sent, m.answered, m.good, m.won, m.waiting]), [["2026-11", 2, 1, 0, 0, 0], ["2026-12", 2, 1, 1, 1, 1]]);
});
