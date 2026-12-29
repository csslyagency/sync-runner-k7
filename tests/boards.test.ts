import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import type { SourceOutcome } from "../lib/ingest";
import type { BoardId } from "../lib/ingest/names";
import type { SourceHealth } from "../lib/scheduler";
import { DEFAULT_PREFERENCES } from "../lib/profile";
import { NO_PREFS } from "../lib/relevance/prefs";
import { regularSeeker } from "../lib/relevance/seeker";
import type { Tenant } from "../lib/tenant";
import { NO_WISHES } from "../lib/wishes";
import { DAY, HOUR, iso, throwawayAccounts } from "./helpers";

// The remote job boards and job APIs, against made-up answers from a server on this computer.
const dir = throwawayAccounts();
const catalogue: Tenant = { userId: 0, email: "c", name: "c", role: "admin", dbUrl: `file:${dir}/boards.db`, secretMaterial: "c" };

interface Call {
  at: string;
  ua: string;
  method: string;
  body: string;
}
type Answer = { status?: number; headers?: Record<string, string>; body: unknown };
let calls: Call[] = [];
/** address (host/path…) → what it answers; the longest one that fits wins */
let answers: Record<string, Answer | ((url: URL) => Answer)> = {};
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const at = req.url!.slice(1);
    calls.push({ at, ua: String(req.headers["user-agent"]), method: req.method!, body });
    const key = Object.keys(answers).filter((k) => at.startsWith(k)).sort((a, b) => b.length - a.length)[0];
    const a = key === undefined ? { status: 404, body: "" } : typeof answers[key] === "function" ? (answers[key] as (u: URL) => Answer)(new URL(`https://${at}`)) : (answers[key] as Answer);
    res.writeHead(a.status ?? 200, a.headers).end(typeof a.body === "string" ? a.body : JSON.stringify(a.body));
  });
});

let boards: typeof import("../lib/ingest/boards");
let apis: typeof import("../lib/ingest/apis");
let runAs: typeof import("../lib/tenant").runAs;
let db: typeof import("../lib/db").db;
let names: typeof import("../lib/ingest/names");
let asking: typeof import("../lib/relevance/asking");
before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.COLDDOOR_FREELANCE_TEST_BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  boards = await import("../lib/ingest/boards");
  apis = await import("../lib/ingest/apis");
  names = await import("../lib/ingest/names");
  asking = await import("../lib/relevance/asking");
  ({ runAs } = await import("../lib/tenant"));
  ({ db } = await import("../lib/db"));
});
after(() => server.close());
beforeEach(() => {
  calls = [];
  answers = {};
  runAs(catalogue, () => db().exec("DELETE FROM jobs"));
});

const ago = (ms: number) => iso(Date.now() - ms);
const seconds = (ms: number) => Math.floor((Date.now() - ms) / 1000);
const remoteOk = (...jobs: [id: string, company: string, ago: number][]): Answer => ({
  body: [{ legal: "notice" }, ...jobs.map(([id, company, t]) => ({ id, date: ago(t), company, position: `Backend engineer ${id}`, url: `https://remoteok.example.test/${id}`, location: "Worldwide" }))],
});
const himalayas = (jobs: [id: string, ago: number][]) => (u: URL): Answer => {
  const page = Number(u.searchParams.get("page"));
  const list = u.searchParams.get("worldwide") && u.searchParams.get("q") === "backend" ? jobs.slice((page - 1) * 2, page * 2) : [];
  return { body: { jobs: list.map(([id, t]) => ({ title: `Backend engineer ${id}`, companyName: `H ${id}`, guid: `https://himalayas.example.test/${id}`, applicationLink: `https://himalayas.example.test/${id}/apply`, pubDate: seconds(t), locationRestrictions: [] })) } };
};
/** Somebody the sources are read for: a job title or more, and where they live. */
const person = (titles: string[], location = "Pune, India", more: object = {}) => regularSeeker({ profile: { headline: "", location, analysis: null, preferences: { ...DEFAULT_PREFERENCES, wishes: { ...NO_WISHES, titles }, ...more } } as never, prefs: NO_PREFS });
const ENGINEER = () => person(["Software engineer", "Full stack developer", "Frontend developer", "Backend developer", "React developer", "Node.js developer", "AI engineer", "Python developer"]);
const read = async (only: BoardId[], o: { deep?: boolean; last?: number | null; for?: ReturnType<typeof person>[] } = {}) => {
  const outcomes: SourceOutcome[] = [];
  const lines: string[] = [];
  const r = await asking.collectingFor(asking.askOf(o.for ?? [ENGINEER()]), () => runAs(catalogue, () => boards.collectBoards((l) => void lines.push(l), { only, deep: o.deep ?? true, lastRead: () => o.last ?? null, onRead: (x) => void outcomes.push(x) })));
  return { r, lines, outcomes: new Map(outcomes.map((x) => [x.source, x])) };
};
const jobs = (where = "closed_at IS NULL") => runAs(catalogue, () => (db().prepare(`SELECT source_id FROM jobs WHERE ${where} ORDER BY source_id`).all() as { source_id: string }[]).map((j) => j.source_id));

test("one board's fault is told and costs the others nothing", async () => {
  answers = {
    "remoteok.com/api": remoteOk(["r1", "Acme", HOUR]),
    "weworkremotely.com/": { status: 403, body: "no" },
    "www.workingnomads.com/api/exposed_jobs": { status: 429, headers: { "retry-after": "7200" }, body: "slow down" },
    "jobicy.com/api/jobs": { body: "<html>not json" },
  };
  const { r, outcomes, lines } = await read(["remoteok", "wwr", "workingnomads", "jobicy"]);
  assert.deepEqual([r.jobs, r.read, jobs()], [1, 1, ["r1"]]);
  assert.deepEqual([outcomes.get("remoteok")!.count, outcomes.get("wwr")!.count, outcomes.get("wwr")!.error], [1, null, "http_403"]);
  assert.deepEqual([outcomes.get("workingnomads")!.error, outcomes.get("workingnomads")!.retryAfterMs], ["rate_limited", 2 * HOUR]);
  assert.equal(outcomes.get("jobicy")!.error, "format");
  assert.ok(lines.includes("We Work Remotely: failed (http_403)"), lines.join("\n"));
});

test("requests say who's asking, and Remotive isn't asked at all", async () => {
  await read([...names.BOARD_IDS]);
  assert.ok(calls.length >= 8);
  assert.ok(calls.every((c) => /^ColdDoor\//.test(c.ua)), "no browser's name");
  assert.ok(!calls.some((c) => /remotive/.test(c.at)));
  assert.ok(!("remotive" in names.BOARDS));
});

test("a role that only moved down a long list isn't closed; one the list should show and doesn't is", async () => {
  answers["remoteok.com/api"] = remoteOk(["new", "A", HOUR], ["mid", "B", 5 * HOUR], ["old", "C", 9 * HOUR]);
  await read(["remoteok"]);
  // later: two newer ones pushed "old" off the end, and "mid" was taken down
  answers["remoteok.com/api"] = remoteOk(["newer", "D", HOUR / 2], ["new", "A", HOUR], ["other", "E", 6 * HOUR]);
  await read(["remoteok"]);
  assert.deepEqual(jobs(), ["new", "newer", "old", "other"]);
  assert.deepEqual(jobs("closed_at IS NOT NULL"), ["mid"]);
});

test("an empty or broken answer closes nothing", async () => {
  answers["remoteok.com/api"] = remoteOk(["a", "A", HOUR]);
  await read(["remoteok"]);
  answers["remoteok.com/api"] = { body: [{ legal: "notice" }] };
  await read(["remoteok"]);
  answers["remoteok.com/api"] = { status: 500, body: "" };
  await read(["remoteok"]);
  assert.deepEqual(jobs(), ["a"]);
});

test("Himalayas is asked for client work by people's titles and countries, and for the newest of everything only while a workspace never answered", async () => {
  const { fromHimalayas } = await import("../lib/freelance/fetch");
  answers["himalayas.app/jobs/api/search"] = (u) => ({ body: { jobs: [{ title: `Work ${u.searchParams.get("q") ?? "of any kind"}`, companyName: "H", guid: `https://himalayas.example.test/${u.search.length}-${u.searchParams.get("q") ?? ""}-${u.searchParams.get("employment_type")}`, employmentType: u.searchParams.get("employment_type"), pubDate: seconds(HOUR) }] } });
  const ask = async (...people: ReturnType<typeof person>[]) => {
    calls = [];
    const a = asking.askOf(people);
    // as lib/relevance/everybody.ts puts it while a workspace's database has never answered
    const found = await asking.collectingFor(people.length < 2 ? a : { ...a, unsaid: true, unplaced: true }, fromHimalayas);
    return { found, asked: calls.map((c) => new URL(`https://${c.at}`).searchParams).map((p) => [p.get("q"), p.get("country") ?? (p.get("worldwide") ? "anywhere" : "any place"), p.get("employment_type")].join(" / ")) };
  };
  const [said, quiet] = [person(["Backend developer"]), person([], "")];
  const one = await ask(said);
  assert.ok(one.asked.includes("backend / anywhere / Contractor") && one.asked.includes("backend / IN / Contractor") && one.asked.every((x) => !x.includes("Part Time")), one.asked.join("\n"));
  assert.ok(one.asked.every((x) => !x.startsWith(" /") && !x.includes("any place")), "nobody left it open");
  // nobody has said anything: software work, open to anybody
  const none = await ask(quiet);
  assert.ok(none.asked.length >= 10 && none.asked.includes("software engineer / anywhere / Contractor"), none.asked.join("\n"));
  assert.ok(none.asked.every((x) => !x.startsWith(" /")) && none.found.every((f) => f.title !== "Work of any kind"));
  // one has and one hasn't: both get theirs, and most of what may be asked goes to the titles
  const both = await ask(ENGINEER(), quiet);
  const titled = both.asked.filter((x) => !x.startsWith(" /"));
  assert.deepEqual([both.asked.length <= 48, titled.length >= both.asked.length - 4, both.asked[0]], [true, true, " / anywhere / Contractor"], both.asked.join("\n"));
  assert.ok(titled.every((x) => !x.includes("any place")), both.asked.join("\n"));
});

test("Himalayas: a short look stops where the last one was and closes nothing; the daily one reads on and does", async () => {
  const list: [string, number][] = [["h1", HOUR], ["h2", 2 * HOUR], ["h3", 3 * DAY], ["h4", 4 * DAY], ["h5", 5 * DAY]];
  const id = (n: string) => `https://himalayas.example.test/${n}`;
  answers["himalayas.app/jobs/api/search"] = himalayas(list);
  await read(["himalayas"]);
  assert.deepEqual(jobs(), list.map(([n]) => id(n)));
  const all = calls.filter((c) => /q=backend.*worldwide/.test(c.at)).length;
  calls = [];
  answers["himalayas.app/jobs/api/search"] = himalayas(list.filter(([n]) => n !== "h4").map(([n, t]) => [n, t]));
  await read(["himalayas"], { deep: false, last: Date.now() - HOUR });
  assert.ok(calls.filter((c) => /q=backend.*worldwide/.test(c.at)).length < all, "fewer pages");
  assert.ok(jobs().includes(id("h4")), "not seen is not gone in a short look");
  // it turned up in their search only now, though its date is from before the last look
  answers["himalayas.app/jobs/api/search"] = himalayas([["h1", HOUR], ["late", 9 * HOUR], ...list.slice(2)]);
  await read(["himalayas"], { deep: false, last: Date.now() - HOUR });
  assert.ok(jobs().includes(id("late")), "a page that was read is kept whole");
  await read(["himalayas"]);
  assert.deepEqual(jobs("closed_at IS NOT NULL"), [id("h2")]);
  const apply = runAs(catalogue, () => db().prepare("SELECT apply_url FROM jobs WHERE source_id = ?").get(id("h1"))) as { apply_url: string };
  assert.equal(apply.apply_url, `${id("h1")}/apply`, "Apply uses their own link");
});

test("Workable: nine requests a look at most, all its searches in two looks, and a refusal keeps what came first", async () => {
  answers["jobs.workable.com/api/v1/jobs"] = { body: { nextPageToken: "more", jobs: [] } };
  await read(["workablejobs"]);
  assert.equal(calls.length, 9);
  assert.equal(new Set([...boards.workableTurn(0), ...boards.workableTurn(2 * HOUR)]).size, 6);
  let n = 0;
  answers["jobs.workable.com/api/v1/jobs"] = () => (++n > 4 ? { status: 429, body: "slow down" } : { body: { jobs: [{ id: `w${n}`, title: `Backend engineer ${n}`, url: `https://jobs.example.test/w${n}`, created: ago(HOUR), workplace: "remote", location: { countryName: "India" }, company: { title: `W ${n}` }, description: "Build things" }] } });
  const { lines, outcomes } = await read(["workablejobs"]);
  assert.equal(outcomes.get("workablejobs")!.error, "rate_limited");
  assert.ok(lines.includes("Workable job search: failed (rate_limited) after 4 roles, 4 kept"), lines.join("\n"));
  assert.deepEqual(jobs(), ["w1", "w2", "w3", "w4"]);
});

test("the boards are asked for what people here look for, in their countries, and nothing else is kept", async () => {
  const wwr = (items: [title: string, region: string][]) => ({ body: `<rss>${items.map(([t, r], i) => `<item><title>Co ${i}: ${t}</title><region>${r}</region><link>https://wwr.example.test/${encodeURIComponent(t)}</link><pubDate>${new Date(Date.now() - HOUR).toUTCString()}</pubDate><description>&lt;p&gt;Made up.&lt;/p&gt;</description></item>`).join("")}</rss>` });
  answers["weworkremotely.com/"] = wwr([["Backend Engineer", "Anywhere in the World"], ["React Developer", "USA Only"], ["Product Designer", "Anywhere in the World"], ["Copywriter", "Anywhere in the World"], ["Platform Engineer", "Asia Only"]]);
  answers["himalayas.app/jobs/api/search"] = { body: { jobs: [] } };
  answers["jobicy.com/api/jobs"] = { body: { jobs: [] } };
  const kept = () => jobs().map((x) => decodeURIComponent(x.split("/").at(-1)!)).sort();
  await read(["wwr", "himalayas", "jobicy"]);
  assert.deepEqual(kept(), ["Backend Engineer", "Platform Engineer"], "nobody here is in the USA, and nobody designs or writes");
  const at = (host: string) => calls.filter((c) => c.at.startsWith(host)).map((c) => new URL(`https://${c.at}`).searchParams);
  const h = at("himalayas.app");
  assert.deepEqual([...new Set(h.map((q) => q.get("country") ?? `worldwide=${q.get("worldwide")}`))], ["worldwide=true", "IN"]);
  assert.ok(h.every((q) => q.get("ai_training") === "hide") && h.some((q) => q.get("q") === "react"));
  assert.deepEqual([at("jobicy.com")[0].get("industry")!.split(",")[0], at("jobicy.com")[0].get("geo"), at("jobicy.com")[0].get("type")], ["engineering", "anywhere,apac", "full-time"]);
  assert.ok(calls.some((c) => /remote-back-end-programming-jobs/.test(c.at)) && !calls.some((c) => /remote-design-jobs/.test(c.at)));

  // a designer in Texas and that engineer: what either could take, each source read once for both
  runAs(catalogue, () => db().exec("DELETE FROM jobs"));
  calls = [];
  await read(["wwr"], { for: [ENGINEER(), person(["Product designer"], "Austin, TX")] });
  assert.deepEqual(kept(), ["Backend Engineer", "Platform Engineer", "Product Designer", "React Developer"]);
  assert.ok(calls.some((c) => /remote-design-jobs/.test(c.at)));
  // no name, no address, no preference ever reaches a source: titles and countries only
  assert.ok(calls.every((c) => !/Pune|Austin|Test/.test(c.at)));
});

test("directors and principals are left where they are until somebody goes that far", () => {
  const wants = (title: string, ...people: ReturnType<typeof person>[]) => asking.wantsTitle(title, asking.askOf(people));
  for (const title of ["Principal Software Engineer", "Engineering Manager", "VP Engineering", "Staff Backend Engineer"]) {
    assert.equal(wants(title, person(["Backend developer"], "India", { max_years_required: 4 })), false, title);
    assert.equal(wants(title, person(["Backend developer"], "India", { max_years_required: 4 }), person(["Engineering manager"], "India")), true, title);
  }
  assert.equal(wants("Lead Backend Engineer", person(["Backend developer"], "India", { max_years_required: 4 })), true);
  // the same words another trade's: none of these builds software
  for (const title of ["Mechanical Engineer", "Mining Engineer", "Sales Engineer", "Audio Engineer", "Curriculum Developer"]) assert.equal(wants(title, ENGINEER()), false, title);
  assert.equal(wants("Mechanical Engineer", person(["Mechanical engineer"])), true);
});

test("a long list of countries is kept whole, not cut to what a card shows", async () => {
  const countries = ["Albania", "Algeria", "Angola", "Argentina", "Australia", "Austria", "Bahrain", "Bangladesh", "Belgium", "Brazil", "India", "Kenya", "Poland"];
  answers["himalayas.app/jobs/api/search"] = (u) => ({ body: { jobs: u.searchParams.get("page") === "1" && u.searchParams.get("q") === "backend" && u.searchParams.get("worldwide") ? [{ title: "Backend engineer", companyName: "Acme", guid: "https://himalayas.example.test/long", pubDate: seconds(HOUR), locationRestrictions: countries, description: "Build things." }] : [] } });
  await read(["himalayas"]);
  const row = runAs(catalogue, () => db().prepare("SELECT location, remote, text FROM jobs").get()) as { location: string; remote: string; text: string };
  assert.deepEqual([row.location, row.remote], ["13 countries", "Remote (13 countries)"]);
  const { openOf } = await import("../lib/relevance/open");
  const o = openOf({ title: "Backend engineer", text: row.text, location: row.location, remote: row.remote });
  assert.ok(o.only.includes("IN") && o.only.includes("PL") && !o.only.includes("US"), o.only.join());
});

test("a fault half-way keeps what came before it, and closes nothing", async () => {
  answers["himalayas.app/jobs/api/search"] = himalayas([["k1", HOUR], ["k2", 2 * HOUR]]);
  await read(["himalayas"]);
  answers["himalayas.app/jobs/api/search"] = (u) => (Number(u.searchParams.get("page")) > 1 ? { status: 500, body: "" } : himalayas([["k3", HOUR / 2]])(u));
  const { outcomes } = await read(["himalayas"]);
  assert.equal(outcomes.get("himalayas")!.count, 1);
  assert.deepEqual(jobs(), ["k1", "k2", "k3"].map((n) => `https://himalayas.example.test/${n}`));
});

test("each board has its own interval; a full run also tries the ones that failed", async () => {
  const { dueNow } = await import("../lib/scheduler");
  const at = Date.now();
  const row = (o: Partial<SourceHealth>) => o as SourceHealth;
  const known = new Map([
    ["remoteok", row({ failures: 0, next_due_at: iso(at + 30 * 60_000) })],
    ["jobicy", row({ failures: 0, next_due_at: iso(at + 60_000) })],
    ["wwr", row({ failures: 3, next_due_at: iso(at + HOUR) })],
  ]);
  const ids: BoardId[] = ["remoteok", "jobicy", "wwr", "arbeitnow"];
  assert.deepEqual(dueNow(ids, known, { at }), ["jobicy", "arbeitnow"], "a minute early still counts, never read is due");
  assert.deepEqual(dueNow(ids, known, { at, failing: true }), ["jobicy", "wwr", "arbeitnow"]);
  for (const b of Object.values(names.BOARDS)) assert.ok(b.everyMinutes >= 60, b.name);
});

test("the scheduled refresh reads a board once, then leaves it alone until it's due", async () => {
  const { homeDb } = await import("../lib/accounts");
  const { refreshAll } = await import("../lib/refresh");
  const { sourceHealth } = await import("../lib/scheduler");
  const { jobSources, sourceLines } = await import("../lib/health");
  homeDb().prepare("INSERT INTO users (email, name, role, password_hash, db_name, db_url, created_at) VALUES ('o@example.test', 'O', 'admin', 'none$google', 'fl-u-o', ?, ?)").run(`file:${dir}/o.db`, iso(Date.now()));
  const { listUsers, tenantOf } = await import("../lib/accounts");
  for (const t of [tenantOf(listUsers()[0]), { ...catalogue, dbUrl: process.env.FOUNDERLINE_CATALOG_DB_URL! }]) runAs(t, () => db());
  process.env.FOUNDERLINE_CATALOG_WORK = `${dir}/work.db`;
  answers = { "remoteok.com/api": remoteOk(["s1", "Acme", HOUR]), "weworkremotely.com/": { status: 503, body: "" } };
  const lines: string[] = [];
  const go = () => refreshAll({ sources: ["boards"], log: (l) => void lines.push(l), lookUp: { sites: async () => [], emails: async () => 0 } });
  const first = await go();
  assert.equal(first.status, "partial", "some boards answered, some didn't");
  const known = sourceHealth("jobs");
  assert.deepEqual([known.get("remoteok")!.last_count, known.get("remoteok")!.every_minutes, known.get("wwr")!.last_error], [1, 60, "http_503"]);
  const said = sourceLines(jobSources(known), known);
  assert.equal(said.find((s) => s.id === "remoteok")!.state, "ok");
  assert.equal(said.find((s) => s.id === "wwr")!.problem, "had a fault of its own (503)");
  assert.ok(!said.some((s) => s.id === "boards" || s.id === "adzuna"), "the group and an API without a key aren't listed");
  calls = [];
  await go();
  assert.deepEqual(calls.map((c) => c.at), [], "nothing is due a moment later");
  assert.ok(!lines.some((l) => /Acme|example\.test/.test(l)), "the public log names no company");
});

test("YC startups' job ads come from Hacker News's official API, each opened once", async () => {
  const { collectJobAds, parseJobAd } = await import("../lib/ingest/hn-jobs");
  assert.deepEqual(parseJobAd("Acme (YC S24) Is Hiring a Founding Engineer in NYC"), { company: "Acme", batch: "S24", role: "Founding Engineer", location: "NYC" });
  assert.deepEqual(parseJobAd("Bolt Works (YC W25) is hiring a product engineer (London)"), { company: "Bolt Works", batch: "W25", role: "Product engineer", location: "London" });
  assert.equal(parseJobAd("Cove (YC F24) Is Hiring")!.role, "");
  assert.equal(parseJobAd("YC wrote software to run our internship expo"), null);
  const API = "hacker-news.firebaseio.com/v0";
  const item = (id: number, title: string, url: string, old = HOUR) => [`${API}/item/${id}.json`, { body: { id, by: "x", time: seconds(old), title, url, type: "job" } }] as const;
  answers = {
    [`${API}/jobstories.json`]: { body: [1, 2, 3, 4, 5] },
    ...Object.fromEntries([
      item(1, "Acme (YC S24) Is Hiring a Founding Engineer in NYC", "https://jobs.ashbyhq.com/acme"),
      item(2, "Dune (YC P26) is hiring MTS and an SDR", "https://dune.example.test/careers"),
      item(3, "Echo (YC F25) Is Hiring a Founding GTM in Chicago", "https://echo.example.test/jobs"),
      item(4, "Fable Labs (YC W24) Is Hiring Engineers", "https://www.ycombinator.com/companies/fable", 80 * DAY),
      item(5, "YC wrote software to run our internship expo", ""),
    ]),
  };
  const go = () => runAs(catalogue, () => collectJobAds(() => {}));
  assert.deepEqual(await go(), { listed: 5, added: 2 });
  assert.deepEqual(jobs(), ["hn-1", "hn-2"]);
  const saved = runAs(catalogue, () => db().prepare("SELECT j.title, j.location, j.url, c.name, c.batch, c.domain FROM jobs j JOIN companies c ON c.id = j.company_id ORDER BY j.source_id").all());
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), [
    { title: "Founding Engineer", location: "NYC", url: "https://jobs.ashbyhq.com/acme", name: "Acme", batch: "S24", domain: null },
    { title: "MTS and an SDR", location: null, url: "https://dune.example.test/careers", name: "Dune", batch: "P26", domain: "dune.example.test" },
  ]);
  const echo = runAs(catalogue, () => db().prepare("SELECT batch FROM companies WHERE domain = 'echo.example.test'").get()) as { batch: string };
  assert.equal(echo.batch, "F25", "a startup with no engineering role is remembered, so its own careers page is looked at");
  calls = [];
  answers[`${API}/jobstories.json`] = { body: [2, 3, 4, 5] };
  await go();
  assert.deepEqual(calls.map((c) => c.at), [`${API}/jobstories.json`], "nothing is opened twice");
  assert.deepEqual([jobs(), jobs("closed_at IS NOT NULL")], [["hn-2"], ["hn-1"]]);
  assert.ok(!calls.some((c) => c.at.startsWith("www.ycombinator.com")));
});

test("YC's own pages are left alone without its permission, and roles nobody checks any more go in the end", async () => {
  const { refreshStartups } = await import("../lib/ingest");
  const { upsertCompany, upsertJob } = await import("../lib/ingest/store");
  runAs(catalogue, () => {
    const company_id = upsertCompany({ name: "Gale", website: "https://gale.example.test", domain: "gale.example.test", batch: "S21" });
    for (const [id, seen] of [["y-old", 22 * DAY], ["y-new", 2 * DAY]] as const) {
      upsertJob({ source: "yc", source_id: id, company_id, title: "Engineer", board: "yc:gale" });
      db().prepare("UPDATE jobs SET last_seen_at = ? WHERE source_id = ?").run(ago(seen), id);
    }
  });
  answers = {
    "hn.algolia.com/api/v1/search_by_date": { body: { hits: [{ objectID: "9", title: "Ask HN: Who is hiring?", created_at: ago(DAY), num_comments: 0 }] } },
    "hn.algolia.com/api/v1/items/9": { body: { id: 9, children: [{ id: 91, author: "someone", created_at: ago(HOUR), text: "Harbor | Backend Engineer | Remote (worldwide) | https://harbor.example.test<p>We build tide charts. Write to jobs@harbor.example.test" }] } },
    "hacker-news.firebaseio.com/v0/jobstories.json": { status: 500, body: "" },
  };
  const outcomes: SourceOutcome[] = [];
  const lines: string[] = [];
  await runAs(catalogue, () => refreshStartups((l) => void lines.push(l), ["yc", "hn"], { catalog: true, onSource: (o) => void outcomes.push(o) }));
  assert.deepEqual(outcomes.map((o) => [o.source, o.count]), [["hn", 1]]);
  assert.ok(lines.includes("YC startups' job ads on Hacker News: failed (http_500)"), "one of the two failing doesn't lose the other");
  assert.deepEqual([jobs(), jobs("closed_at IS NOT NULL")], [["91", "y-new"], ["y-old"]]);
  assert.ok(!calls.some((c) => /ycombinator\.com|yc-oss/.test(c.at)));
});

test("funding news: only the feeds are read, and a startup's site comes from the feed's own links", async () => {
  const { collectFunding } = await import("../lib/ingest/funding");
  const item = (title: string, link: string, more = "") => `<item><title>${title}</title><link>${link}</link><pubDate>${new Date(Date.now() - HOUR).toUTCString()}</pubDate>${more}</item>`;
  answers = {
    "www.eu-startups.com/feed/": { body: `<rss>${item("Brightloom raises €4 million seed round", "https://www.eu-startups.com/a", '<content:encoded><![CDATA[<a href="https://www.linkedin.com/x">x</a> <a href="https://brightloom.example.test/about">them</a>]]></content:encoded>')}</rss>` },
    "techcrunch.com/": { status: 503, body: "" },
  };
  const lines: string[] = [];
  const r = await runAs(catalogue, () => collectFunding((l) => void lines.push(l)));
  assert.deepEqual([r.headlines, r.rounds, r.withSite], [1, 1, 1]);
  const row = runAs(catalogue, () => db().prepare("SELECT domain, funding_url FROM companies WHERE name = 'Brightloom'").get()) as Record<string, string>;
  assert.deepEqual([row.domain, row.funding_url], ["brightloom.example.test", "https://www.eu-startups.com/a"]);
  assert.ok(calls.every((c) => /feed|rss/.test(c.at)), "never an article");
  assert.ok(!calls.some((c) => /google|inc42|crunchbase/.test(c.at)));
  answers = {};
  await assert.rejects(runAs(catalogue, () => collectFunding(() => {})), /404/, "no feed at all is a fault, not a day without news");
});

test("job APIs: the titles people are after, a small allowance, and no key in any log or error", async () => {
  process.env.ADZUNA_APP_ID = "id-made-up";
  process.env.ADZUNA_APP_KEY = "key-made-up-123";
  process.env.JOOBLE_API_KEY = "jooble-made-up-456";
  try {
    // a job title and nothing else: no address, no number that could be somebody's
    const odd = asking.askOf([person(["Golang developer", "Senior Data Engineer", "x", "me@example.test", "+971 501234567", "C++ developer <b>"])]);
    assert.deepEqual(apis.apiQueries(odd).slice(0, 3), ["golang developer", "senior data engineer", "c++ developer b"]);
    const page = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `${Math.random()}${i}`, title: `React developer ${i}`, description: "Remote", created: ago((i + 1) * HOUR), redirect_url: "https://adzuna.example.test/x", company: { display_name: `Co ${i}` }, location: { display_name: "Pune" } }));
    answers = { "api.adzuna.com/": { body: { results: page(50) } }, "jooble.org/api/": { status: 403, body: "" } };
    const lines: string[] = [];
    const outcomes: SourceOutcome[] = [];
    const sought = asking.askOf([person(["Golang developer", "Rust developer", "Python developer", "Java developer", "React developer", "Backend developer", "Frontend developer", "Full stack developer", "Node.js developer", "PHP developer", "Ruby developer", "AI engineer"])]);
    const r = await asking.collectingFor(sought, () => runAs(catalogue, () => apis.collectApis((l) => void lines.push(l), { onRead: (o) => void outcomes.push(o) })));
    assert.deepEqual([r.keys, r.read], [2, 1]);
    const asked = calls.filter((c) => c.at.startsWith("api.adzuna.com"));
    assert.equal(asked.length, 20, "at most twenty searches a read, however many pages there are");
    assert.ok(asked.some((c) => /what=golang/.test(c.at)) && asked.every((c) => c.at.includes("/jobs/in/search/")), "in their own country");
    assert.deepEqual([calls.find((c) => c.at.startsWith("jooble.org"))!.method, JSON.parse(calls.find((c) => c.at.startsWith("jooble.org"))!.body).location], ["POST", "India"]);
    assert.equal(outcomes.find((o) => o.source === "jooble")!.error, "http_403");
    assert.ok(!/made-up/.test(JSON.stringify([lines, outcomes])));
  } finally {
    for (const k of ["ADZUNA_APP_ID", "ADZUNA_APP_KEY", "JOOBLE_API_KEY"]) delete process.env[k];
  }
  calls = [];
  assert.deepEqual(await runAs(catalogue, () => apis.collectApis(() => {}, {})), { jobs: 0, read: 0, keys: 0 });
  assert.equal(calls.length, 0, "no key, no request");
});
