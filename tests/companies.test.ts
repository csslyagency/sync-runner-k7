import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import type { CompanyListing } from "../lib/companies/signals";
import type { Tenant } from "../lib/tenant";
import { DAY, HOUR, iso, listing, madeUpPerson, standInForNext, throwawayAccounts } from "./helpers";

/** The company directory: what companies' own listings say about hiring abroad, with the words, and nothing more. */

throwawayAccounts();
standInForNext();
let book: typeof import("../lib/companies/book");
let build: typeof import("../lib/companies/build");
let signals: typeof import("../lib/companies/signals");
let readPost: typeof import("../lib/relevance/read").readPost;
let accounts: typeof import("../lib/accounts");
let runAs: typeof import("../lib/tenant").runAs;
let db: typeof import("../lib/db").db;
let regular: typeof import("../lib/relevance/regular");
let store: typeof import("../lib/ingest/store");
let master: Tenant;

before(async () => {
  book = await import("../lib/companies/book");
  build = await import("../lib/companies/build");
  signals = await import("../lib/companies/signals");
  ({ readPost } = await import("../lib/relevance/read"));
  accounts = await import("../lib/accounts");
  ({ runAs } = await import("../lib/tenant"));
  ({ db } = await import("../lib/db"));
  regular = await import("../lib/relevance/regular");
  store = await import("../lib/ingest/store");
  master = { userId: 0, email: "catalog", name: "Catalogue", role: "admin", dbUrl: process.env.FOUNDERLINE_CATALOG_DB_URL!, secretMaterial: "x" };
});
beforeEach(() => {
  for (const t of ["company_book", "company_changes", "app_settings"]) accounts.homeDb().exec(`DELETE FROM ${t}`);
  runAs(master, () => { for (const t of ["jobs", "companies"]) db().exec(`DELETE FROM ${t}`); });
});

const day = (t: number) => iso(t).slice(0, 10);
let n = 0;
const says = (title: string, text: string, location = "", o: Partial<CompanyListing> = {}): CompanyListing => ({ title, url: `https://example.test/${++n}`, on: day(Date.now()), open: true, postedAt: iso(Date.now() - HOUR), reading: readPost({ title, text, location }), text, ...o });

test("each point keeps the words it was read from; silence says nothing", () => {
  const f = signals.factsOf([
    says("Backend Engineer", "Work from anywhere in the world. We're a remote-first company. TypeScript code.", "Worldwide"),
    says("Frontend Engineer", "We hire outside the US through Deel, our employer of record. React code.", "Remote"),
    says("Data Engineer", "On site. We will sponsor your visa.", "Berlin, Germany"),
    says("Office Manager", "Run our office.", "Pune, India"),
    says("Platform Engineer", "Kubernetes and Go.", "Remote"),
  ]);
  assert.deepEqual(Object.keys(f.says).sort(), ["eor", "remotefirst", "visa", "worldwide"]);
  assert.match(f.says.worldwide!.q, /anywhere in the world/i);
  assert.match(f.says.eor!.q, /Deel|employer of record/);
  assert.match(f.says.visa!.q, /sponsor your visa/i);
  assert.deepEqual([f.offices.map((o) => o.c).sort(), f.engineering], [["DE", "IN"], ["DE"]], "an office manager's office isn't an engineering one");
  assert.deepEqual([f.open, f.remote, f.fields.software], [5, 3, 4]);
  assert.deepEqual(signals.factsOf([says("Platform Engineer", "Kubernetes and Go.", "Remote")]).says, {}, "remote alone isn't worldwide");
  assert.equal(signals.factsOf([says("Engineer", "We are not a remote-first company.", "Oslo, Norway")]).says.remotefirst, undefined);
  const odd = signals.factsOf([says("Engineer", "Work from anywhere in the world. TypeScript.", "Worldwide", { url: "javascript:alert(1)" }), says("Engineer", "TypeScript.", "Pune, India", { url: "data:text/html,x" })]);
  assert.deepEqual([odd.says, odd.offices], [{}, []], "a listing whose address isn't a web address backs nothing");
  // open to anyone, but only with a right to work somewhere: not worldwide
  assert.equal(signals.factsOf([says("Engineer", "Remote, worldwide. Must be a US citizen. TypeScript.", "Worldwide")]).says.worldwide, undefined);
});

test("who's in it: only companies whose listings say something about other countries", () => {
  const only = (l: CompanyListing[], hq: string | null) => signals.worthKeeping(signals.factsOf(l), hq);
  assert.equal(only([says("Engineer", "TypeScript.", "Austin, TX")], "US"), false, "a US company with a US office");
  assert.equal(only([says("Engineer", "US residents only. TypeScript.", "Remote (US)")], "US"), false);
  assert.equal(only([says("Engineer", "TypeScript.", "Pune, India")], "US"), true, "a US company with an office in India");
  assert.equal(only([says("Engineer", "TypeScript.", "Pune, India")], null), false, "nobody knows where it's from: nothing is concluded");
  assert.equal(only([says("Engineer", "TypeScript.", "Remote, India"), says("Engineer", "TypeScript.", "Remote, Poland")], null), true);
});

const catalogue = (name: string, jobs: { title: string; text: string; location?: string; source_id: string; posted_at?: string }[], more: object = {}) =>
  runAs(master, () => {
    const id = store.upsertCompany({ name, website: `https://${name.toLowerCase()}.example.test`, domain: `${name.toLowerCase()}.example.test`, ...more });
    for (const j of jobs) store.upsertJob({ source: "greenhouse", company_id: id, url: `https://boards.example.test/${name}/${j.source_id}`, board: `greenhouse:${name.toLowerCase()}`, posted_at: iso(Date.now() - DAY), location: "Remote", ...j, source_id: `${name}:${j.source_id}` });
    regular.readJobs();
    return id;
  });
const note = (ids: number[], at = Date.now()) => runAs(master, () => build.noteCompanies(db(), ids, at));

test("filled from what the runs have read; the same again writes nothing; what changed is told once", () => {
  const id = catalogue("Acme", [{ source_id: "1", title: "Backend Engineer", text: "Work from anywhere in the world. TypeScript.", location: "Worldwide" }], { country: "United States", batch: "W24", team_size: 40 });
  catalogue("Homebody", [{ source_id: "1", title: "Backend Engineer", text: "TypeScript.", location: "Austin, TX" }], { country: "United States" });
  assert.deepEqual(note([]), { added: 1, changed: 0, news: 0 }, "all of them the first time; no news about a company nobody could have watched");
  const [a] = book.findCompanies({ ...book.NO_FILTER, takes: "" }, [], "software").rows;
  assert.deepEqual([a.key, a.hq, a.stage, a.board, a.takes, a.facts.open], ["acme.example.test", "US", ["YC W24", "40 people"], "greenhouse:acme", ["*"], 1]);
  assert.deepEqual(a.tags, ["worldwide", "startup"]);
  assert.equal(a.facts.says.worldwide!.u, "https://boards.example.test/Acme/1");
  assert.deepEqual(note([id]), { added: 0, changed: 0, news: 0 });

  // a new listing says something new
  catalogue("Acme", [{ source_id: "2", title: "Frontend Engineer", text: "We employ people abroad through an employer of record. React.", location: "Remote" }]);
  assert.deepEqual(note([id]), { added: 0, changed: 1, news: 1 });
  const [c] = book.changesAt(["acme.example.test"]);
  assert.deepEqual([c.what, c.url], ["+eor", "https://boards.example.test/Acme/2"]);
  assert.equal(book.sayChange(c.what), "now says it employs people abroad through an Employer of Record");
  assert.equal(note([id]).news, 0, "told once");

  // the worldwide role is gone: what it said stays for two months, then it's news that nobody says it any more
  runAs(master, () => db().prepare("UPDATE jobs SET closed_at = ? WHERE source_id = 'Acme:1'").run(iso(Date.now())));
  assert.equal(note([id]).news, 0);
  const later = Date.now() + 61 * DAY;
  assert.equal(note([id], later).news, 1);
  assert.equal(book.sayChange(book.changesAt(["acme.example.test"]).at(-1)!.what), "hasn't said for two months that it has remote roles open to people anywhere");
  // nothing open at all: nothing is concluded from that
  runAs(master, () => db().prepare("UPDATE jobs SET closed_at = ?").run(iso(Date.now())));
  assert.equal(note([id], later + 90 * DAY).news, 0);
  assert.ok(book.companiesByKey(["acme.example.test"]).get("acme.example.test")!.facts.says.eor, "what it said last is still there, with its date");
});

test("changes nobody asks about any more go after half a year, with the daily look at everything", () => {
  const put = (what: string, days: number) => accounts.homeDb().prepare('INSERT INTO company_changes ("key", what, at) VALUES (?, ?, ?)').run("acme", what, iso(Date.now() - days * DAY));
  put("+visa", 200);
  put("+eor", 100);
  const left = () => (accounts.homeDb().prepare("SELECT what FROM company_changes ORDER BY id").all() as { what: string }[]).map((r) => r.what);
  accounts.setAppSetting("company_book_full_at", iso(Date.now() - HOUR));
  runAs(master, () => build.noteCompanies(db(), [1]));
  assert.deepEqual(left(), ["+visa", "+eor"], "not between two daily looks");
  runAs(master, () => build.noteCompanies(db(), [1], Date.now() + DAY));
  assert.deepEqual(left(), ["+eor"]);
});

test("contract work tells who takes contractors and agencies; it never wipes what the boards said, and the same company is one", () => {
  const id = catalogue("Acme", [{ source_id: "1", title: "Backend Engineer", text: "Work from anywhere in the world. TypeScript.", location: "Worldwide" }]);
  note([]);
  const feed = [
    listing({ source: "himalayas", externalId: "a", client: "ACME", title: "React contractor", text: "We work with international contractors. React.", location: "Worldwide" }),
    listing({ source: "jobicy", externalId: "b", client: "Studio North", title: "Website rebuild", text: "Agencies welcome. We need a development agency for a website.", location: "Worldwide" }),
    listing({ source: "jobicy", externalId: "c", client: "Confidential", title: "React contractor", text: "Agencies welcome.", location: "Worldwide" }),
  ];
  assert.equal(build.noteClients(feed).added, 1, "Studio North; Acme is there already; “Confidential” is nobody");
  const acme = book.companiesByKey(["acme.example.test"]).get("acme.example.test")!;
  assert.deepEqual(acme.tags.filter((t) => t in signals.SIGNALS), ["worldwide", "contractor"]);
  assert.equal(book.bookSize(), 2);
  // the feed moved on to other listings: what the last one said isn't gone for that
  assert.equal(build.noteClients([listing({ source: "himalayas", externalId: "d", client: "Acme", title: "Go contractor", text: "Go services.", location: "Worldwide" })]).news, 0);
  note([id]);
  assert.ok(book.companiesByKey(["acme.example.test"]).get("acme.example.test")!.facts.says.contractor);
});

test("finding: takes people from my countries, where it's from, what kind it is; no request can bring its own SQL", () => {
  catalogue("World", [{ source_id: "1", title: "Backend Engineer", text: "Work from anywhere in the world. TypeScript.", location: "Worldwide" }], { country: "United States", batch: "S23" });
  catalogue("Polska", [{ source_id: "1", title: "Nurse", text: "Care for patients.", location: "Remote, Poland" }, { source_id: "2", title: "Nurse", text: "Care for patients.", location: "Remote, Germany" }], { country: "Germany" });
  catalogue("Indian", [{ source_id: "1", title: "Backend Engineer", text: "Node.js.", location: "Remote, India" }], { country: "United Kingdom" });
  note([]);
  const names = (f: object, home: string[] = []) => book.findCompanies(book.tidyFilter(f), home, "software").rows.map((r) => r.name).sort();
  assert.deepEqual(names({}, ["IN"]), ["Indian", "World"]);
  assert.deepEqual(names({}, ["PL"]), ["Polska", "World"]);
  assert.deepEqual(names({ takes: "" }, ["IN"]), ["Indian", "Polska", "World"]);
  assert.deepEqual(names({ takes: "", hq: "europe" }), ["Indian", "Polska"]);
  assert.deepEqual(names({ takes: "", hq: "US", kinds: "startup,worldwide" }), ["World"]);
  assert.deepEqual(names({ takes: "", q: "pol" }), ["Polska"]);
  assert.deepEqual(book.findCompanies(book.tidyFilter({ takes: "" }), [], "health").rows[0].name, "Polska", "roles in your field first");
  assert.deepEqual(book.tidyFilter({ q: "x".repeat(200), hq: "' OR 1=1", kinds: ["worldwide", "'; DROP TABLE users"], takes: 5 as never }), { q: "x".repeat(60), takes: "mine", hq: "", kinds: ["worldwide"] });
  assert.deepEqual(names({ takes: "", q: "%' OR '1'='1" }), []);
});

// ---------------------------------------------------------------- watching

const WORLD = "Work from anywhere in the world. You'll write code in React, Node.js and TypeScript.";
async function person(email: string, home = "India") {
  const t = accounts.tenantOf(await madeUpPerson(email));
  const { getProfile, saveProfile } = await import("../lib/profile");
  const { NO_WISHES } = await import("../lib/wishes");
  runAs(t, () => {
    const p = getProfile();
    saveProfile({ ...p, name: "Test Person", location: home, preferences: { ...p.preferences, skills: ["React", "Node.js"], locations: [], roles: [], relocate_ok: false, wishes: { ...NO_WISHES, titles: ["Software engineer", "Frontend developer"] } } });
  });
  return t;
}
/** The same job in somebody's own database, compared with them. */
const arrives = async (t: Tenant, company: string, title: string, o: object = {}) => {
  const { rescoreAll } = await import("../lib/score");
  return runAs(t, () => {
    const id = store.upsertCompany({ name: company, website: `https://${company.toLowerCase()}.example.test`, domain: `${company.toLowerCase()}.example.test` });
    const job = store.upsertJob({ source: "greenhouse", source_id: `${company}:${title}`, company_id: id, title, location: "Worldwide", text: WORLD, url: `https://example.test/${company}/${encodeURIComponent(title)}`, posted_at: iso(Date.now() - HOUR), ...o });
    rescoreAll();
    return job;
  });
};
const news = (t: Tenant) => runAs(t, () => watch.companyNews().map((x) => `${x.name} ${x.say}${x.quote ? `: ${x.quote}` : ""}`).sort());
let watch: typeof import("../lib/companies/watch");

test("a watched company: a change in what it says and each new role are told once, and only to who watches it", async () => {
  watch = await import("../lib/companies/watch");
  const id = catalogue("Acme", [{ source_id: "1", title: "Backend Engineer", text: "Work from anywhere in the world. TypeScript.", location: "Worldwide" }]);
  note([]);
  const me = await person("watcher@example.test");
  const other = await person("other@example.test");
  await arrives(me, "Acme", "Software Engineer from before");
  await new Promise((r) => setTimeout(r, 5));
  runAs(me, () => {
    assert.equal(watch.watchCompany("acme.example.test"), "Acme");
    assert.throws(() => watch.watchCompany("nobody.example.test"), /isn't in the directory/);
    assert.equal(watch.gatherNews(["IN"]), 0, "nothing new yet, and nothing from before");
  });
  await new Promise((r) => setTimeout(r, 5));
  const role = await arrives(me, "Acme", "Frontend Developer");
  await arrives(me, "Acme", "React Developer", { location: "Remote", text: "Fully remote. React." });
  await arrives(me, "Acme", "Copywriter", { text: "Write our emails. Work from anywhere in the world." });
  await arrives(me, "Elsewhere", "Frontend Developer");
  catalogue("Acme", [{ source_id: "2", title: "Frontend Engineer", text: "We employ people abroad through an employer of record. React.", location: "Remote" }]);
  assert.equal(note([id]).news, 1);
  runAs(me, () => assert.equal(watch.gatherNews(["IN"]), 3));
  const told = await news(me);
  assert.deepEqual(told.map((x) => x.replace(/ through an? .*$/, "")), ["Acme has a new role for you: Frontend Developer", "Acme has a new role to check first: React Developer", "Acme now says it employs people abroad"].sort());
  runAs(me, () => {
    assert.equal(watch.gatherNews(["IN"]), 0, "each once");
    assert.equal(watch.unseenNews(), 3);
    assert.equal(watch.companyNews().find((x) => x.ref_id === role)?.about, `role:${role}`);
    watch.markNewsSeen();
    assert.equal(watch.unseenNews(), 0);
    watch.unwatchCompany("acme.example.test");
    assert.equal(watch.gatherNews(["IN"]), 0);
  });
  runAs(other, () => assert.deepEqual([watch.watchedCompanies().length, watch.companyNews().length, watch.gatherNews(["IN"])], [0, 0, 0]));
});

test("a list fills itself: companies that join it, and only roles that passed every check", async () => {
  catalogue("First", [{ source_id: "1", title: "Backend Engineer", text: WORLD, location: "Worldwide" }], { country: "United States", batch: "W25" });
  note([]);
  const me = await person("lists@example.test");
  runAs(me, () => {
    assert.throws(() => watch.addWatchList({ takes: "mine" }, "", ["IN"]), /Pick what the list is for/);
    assert.match(watch.addWatchList({ hq: "US", kinds: ["startup"] }, "", ["IN"]), /“Startups from United States with roles for people in India”: 1 company now/);
    assert.throws(() => watch.addWatchList({ hq: "US", kinds: ["startup"] }, "again", ["IN"]), /already/);
    assert.equal(watch.gatherNews(["IN"]), 0);
  });
  await new Promise((r) => setTimeout(r, 5));
  const second = catalogue("Second", [{ source_id: "1", title: "Backend Engineer", text: WORLD, location: "Worldwide" }], { country: "United States", batch: "S26" });
  const german = catalogue("Dritte", [{ source_id: "1", title: "Backend Engineer", text: WORLD, location: "Worldwide" }], { country: "Germany", batch: "S26" });
  note([second, german]);
  await arrives(me, "Second", "Software Engineer");
  await arrives(me, "Second", "React Developer", { location: "Remote", text: "Fully remote. React." });
  runAs(me, () => watch.gatherNews(["IN"]));
  assert.deepEqual(await news(me), ["Second has a new role for you: Software Engineer", "Second is new on your list “Startups from United States with roles for people in India”"]);
  runAs(me, () => {
    assert.equal(watch.gatherNews(["IN"]), 0);
    watch.removeWatchList(watch.watchLists()[0].id);
    assert.equal(watch.watchLists().length, 0);
  });
});

test("Telegram gets the changes in one message, once; roles there go as job alerts, also when no board is watched", async () => {
  const id = catalogue("Acme", [{ source_id: "1", title: "Backend Engineer", text: "TypeScript.", location: "Remote, India" }], { country: "United States" });
  note([]);
  const me = await person("telegram@example.test");
  const { setSecret } = await import("../lib/secrets");
  const { putSetting } = await import("../lib/settings");
  const alerts = await import("../lib/alerts");
  const sent: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (_u: string, o: RequestInit) => (sent.push(JSON.parse(String(o.body)).text), new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 }))) as typeof fetch;
  try {
    runAs(me, () => {
      setSecret("telegram_bot_token", `123456:${"a".repeat(35)}`);
      putSetting("telegram_chat_id", "42");
      putSetting("job_alerts", JSON.stringify({ ...alerts.DEFAULT_ALERTS, skipSenior: false, minYears: 0, maxYears: 40 }));
      watch.watchCompany("acme.example.test");
    });
    await new Promise((r) => setTimeout(r, 5));
    catalogue("Acme", [{ source_id: "2", title: "Frontend Engineer", text: "We employ people abroad through an employer of record. <b>React</b>.", location: "Remote, Poland" }]);
    note([id]);
    const job = await arrives(me, "Acme", "Software Engineer");
    await runAs(me, async () => {
      watch.gatherNews(["IN"]);
      await alerts.runJobAlerts();
    });
    assert.equal(sent.length, 2, sent.join("\n---\n"));
    assert.match(sent[0], /<b>Companies you watch<\/b>[\s\S]*<b>Acme<\/b> now says it employs people abroad[\s\S]*<b>Acme<\/b> now has roles for people in Poland/);
    assert.match(sent[1], new RegExp(`Software Engineer[\\s\\S]*a company you watch[\\s\\S]*/jobs/${job}`));
    await runAs(me, async () => (watch.gatherNews(["IN"]), alerts.runJobAlerts()));
    assert.equal(sent.length, 2, "each once");
  } finally {
    globalThis.fetch = real;
  }
});

test("a workspace of client work watches for itself: its own companies, its own listings, nothing in Regular Jobs", async () => {
  const { createFreelanceWorkspace, tenantIn } = await import("../lib/workspaces");
  const { saveWorkSearch, EMPTY_SEARCH } = await import("../lib/freelance/search");
  const { takeFound } = await import("../lib/freelance/store");
  build.noteClients([listing({ source: "himalayas", externalId: "s1", client: "Studio North", title: "React contractor", text: "We work with international contractors. React.", location: "Worldwide" })]);
  const owner = await madeUpPerson("worker@example.test");
  const w = await createFreelanceWorkspace(owner.id, { name: "Contracts", mode: "contractor" });
  const there = tenantIn(owner, w);
  runAs(there, () => {
    saveWorkSearch({ ...EMPTY_SEARCH, titles: ["React developer"], places: ["India"] });
    watch.watchCompany("studio-north");
  });
  await new Promise((r) => setTimeout(r, 5));
  runAs(there, () => {
    takeFound([
      listing({ source: "himalayas", externalId: "s2", client: "Studio North", title: "React developer, 6 months", text: "Contract. Work from anywhere in the world. React.", location: "Worldwide" }),
      listing({ source: "himalayas", externalId: "s3", client: "Studio North", title: "German translator", text: "Contract. Work from anywhere in the world.", location: "Worldwide" }),
      listing({ source: "himalayas", externalId: "s4", client: "Studio South", title: "React developer", text: "Contract. Work from anywhere in the world. React.", location: "Worldwide" }),
    ]);
    assert.equal(watch.gatherNews(["IN"]), 1);
    assert.deepEqual(watch.companyNews().map((x) => x.quote), ["React developer, 6 months"]);
  });
  runAs(accounts.tenantOf(owner), () => assert.deepEqual([watch.watchedCompanies().length, watch.companyNews().length], [0, 0]));
  const { boardsWatchedByWorkspaces } = await import("../lib/relevance/everybody");
  assert.deepEqual(await boardsWatchedByWorkspaces(), [], "no careers board of theirs is known");
});
