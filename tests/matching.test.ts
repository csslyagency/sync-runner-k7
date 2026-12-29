import assert from "node:assert/strict";
import { before, test } from "node:test";
import { factsOf } from "../lib/freelance/facts";
import { matchOne, missingSkills } from "../lib/freelance/match";
import { EMPTY_PROFILE } from "../lib/freelance/profile";
import { EMPTY_SEARCH, meFrom, searchFromForm, searchIsSet, type WorkSearch } from "../lib/freelance/search";
import type { Found } from "../lib/freelance/fetch";
import type { Tenant } from "../lib/tenant";
import { DEV_WORK, DAY, HOUR, iso, listing, madeUpPerson, throwawayAccounts } from "./helpers";

throwawayAccounts();
let store: typeof import("../lib/freelance/store");
let search: typeof import("../lib/freelance/search");
let putWorkSetting: typeof import("../lib/freelance/schema").putWorkSetting;
let runAs: typeof import("../lib/tenant").runAs;
let db: typeof import("../lib/db").db;
let A: Tenant;
let B: Tenant;

before(async () => {
  const me = await madeUpPerson("match@example.test");
  const ws = await import("../lib/workspaces");
  A = ws.tenantIn(me, await ws.createFreelanceWorkspace(me.id, { name: "A", mode: "contractor" }));
  B = ws.tenantIn(me, await ws.createFreelanceWorkspace(me.id, { name: "B", mode: "freelance" }));
  store = await import("../lib/freelance/store");
  search = await import("../lib/freelance/search");
  ({ putWorkSetting } = await import("../lib/freelance/schema"));
  ({ runAs } = await import("../lib/tenant"));
  ({ db } = await import("../lib/db"));
});

const looking = (s: Partial<WorkSearch>, skills: string[] = ["React", "Node.js"]) => meFrom({ ...EMPTY_SEARCH, ...s }, { ...EMPTY_PROFILE, skills }, new Date("2026-12-22T00:00:00Z"));
const judge = (f: Partial<Found>, s: Partial<WorkSearch> = {}, skills?: string[]) => {
  const l = listing(f);
  return matchOne(l, "contract", factsOf(l), looking(s, skills));
};

test("nothing set: nothing is ruled out, and the fit is the skills'", () => {
  const m = judge({ title: "React developer", text: "Build a React and Node.js app. $20/hour, US only, on-site." });
  assert.equal(m.can, "yes");
  assert.deepEqual(m.canWhy, []);
  assert.ok((m.score ?? 0) > 0);
});

test("not open to you only when the post, or a limit of yours, says so", () => {
  const me = { places: ["India"], as: "individual" as const };
  assert.match(judge({ text: "Must be based in the US." }, me).canWhy[0], /Only open to people in/);
  assert.equal(judge({ text: "Work from anywhere in the world.", location: "Anywhere" }, me).can, "yes");
  // since 24 Dec 2026 "remote" alone isn't taken as open to everybody: it's shown, and nothing is written about it unasked
  const unsaid = judge({ location: "Remote", text: "Fully remote." }, me);
  assert.equal(unsaid.can, "check", "remote with no country named isn't ruled out, and isn't taken for granted");
  assert.match(unsaid.canWhy[0], /doesn't say where you may be/);
  assert.deepEqual([judge({ location: "Berlin", text: "On-site in our office." }, me).can, judge({ location: "Pune, India", text: "On-site in our office." }, me).can], ["no", "yes"]);
  assert.equal(judge({ location: "Pune, India", text: "On-site in our office." }, { ...me, remoteOnly: true }).can, "no");
  assert.equal(judge({ text: "Must have the right to work in the UK." }, me).can, "no");
  assert.equal(judge({ text: "Fully remote. Must have the right to work in the UK." }, { ...me, allowed: ["United Kingdom"] }).can, "yes");
  assert.deepEqual(judge({ text: "Build things." }, me).canWhy, ["The post doesn't say whether it's remote."]);
  assert.equal(judge({ text: "Agencies only, no freelancers." }, me).can, "no");
  assert.equal(judge({ text: "No agencies please." }, { as: "company" }).can, "no");
});

test("pay is compared in its own currency only, by the hour; another currency is left for you to check", () => {
  const me = { least: 40, leastPer: "hour" as const, currency: "USD" };
  assert.equal(judge({ text: "$60-70 per hour" }, me).can, "yes");
  assert.match(judge({ text: "Rate: $20/hour" }, me).canWhy[0], /under the least/);
  assert.equal(judge({ text: "Pays €20 per hour" }, me).can, "check", "euros aren't turned into dollars");
  assert.equal(judge({ text: "Rate: $200 a day" }, me).can, "no", "a day is eight hours");
  assert.equal(judge({ text: "Great pay" }, me).can, "yes", "a post that names no pay isn't ruled out");
  assert.equal(judge({ text: "Budget: $900 for the project" }, { currency: "USD", leastProject: 2000 }).can, "no");
  assert.deepEqual(judge({ text: "We pay $25 per article." }, me).canWhy.filter((w) => /pays/.test(w)), ["It pays by the piece (USD 25 an article), so work out what an hour comes to."]);
});

test("hours, length, time zone and what you leave out", () => {
  assert.equal(judge({ text: "40 hours a week" }, { hours: 20 }).can, "no");
  assert.equal(judge({ text: "10 hours a week" }, { hours: 20 }).can, "yes");
  assert.equal(judge({ text: "2-month contract" }, { shortest: 3 }).can, "no");
  assert.equal(judge({ text: "12 month contract" }, { longest: 6 }).can, "no");
  assert.equal(judge({ text: "You work PST hours." }, { zone: "Asia/Kolkata", apart: 5 }).can, "no");
  assert.equal(judge({ text: "You work CET hours." }, { zone: "Asia/Kolkata", apart: 5 }).can, "yes");
  assert.match(judge({ title: "WordPress developer" }, { exclude: ["wordpress"] }).canWhy[0], /you leave out/);
});

test("a role you look for counts most, then your skills; years asked and skills missing are named", () => {
  const wants = { presets: ["react"], years: 2 };
  const same = judge({ title: "Senior React Engineer", text: "React and Node.js." }, wants);
  const other = judge({ title: "Accountant", text: "Books and tax." }, wants);
  assert.ok(same.score! >= 50 && other.score! < 25, `${same.score} and ${other.score}`);
  assert.match(same.why[0], /what you look for \(React developer\)/);
  // another profession isn't a weaker match any more: it isn't one, and it says why
  assert.equal(other.can, "no");
  assert.match(other.why[0], /finance and accounting \(“Accountant”\), and you look for software work/);
  const more = judge({ title: "React Engineer", text: "React. 4+ years of experience. Experience with GraphQL and Kubernetes." }, wants);
  assert.ok(more.score! < same.score! && more.missing[0].startsWith("4+ years") && more.missing.includes("GraphQL") && more.missing.includes("Kubernetes"), JSON.stringify(more));
  assert.equal(more.can, "yes", "fewer years lowers the fit; it doesn't rule you out");
  // past the most you want to be asked for (4 unless you say): out
  assert.deepEqual([judge({ title: "React Engineer", text: "React. 6+ years of experience." }, wants).can, judge({ title: "React Engineer", text: "React. 3-5 years of experience." }, wants).can], ["no", "yes"]);
  assert.deepEqual(missingSkills({ title: "", text: "Experience with React, Next.js and AWS.", tags: ["Postgres"] }, ["react", "PostgreSQL"]), ["Next.js", "AWS"]);
  assert.equal(judge({ title: "React Engineer", text: "" }, wants).sure, "low");
});

test("the form: numbers, currencies and time zones are checked, and fields it lacks are kept", () => {
  const form = (o: Record<string, string | string[]>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x);
    return f;
  };
  const was = { ...EMPTY_SEARCH, titles: ["Nurse"], least: 30, currency: "GBP" };
  const r = searchFromForm(form({ presetsShown: "1", preset: ["react", "made-up"], places: "India, Atlantis", hours: "20", currency: "usd" }), was);
  assert.ok("search" in r);
  assert.deepEqual([r.search.presets, r.search.titles, r.search.least, r.search.hours, r.search.currency], [["react"], ["Nurse"], 30, 20, "USD"]);
  assert.match(r.notes[0], /"Atlantis"/);
  for (const bad of [{ hours: "lots" }, { least: "-3" }, { currency: "dollars" }, { zone: "Mars/Olympus" }, { shortest: "9", longest: "3" }] as Record<string, string>[]) assert.ok("error" in searchFromForm(form(bad), EMPTY_SEARCH), JSON.stringify(bad));
  assert.deepEqual([searchIsSet(EMPTY_SEARCH), searchIsSet(r.search)], [false, true]);
});

// what these listings are called says when or where, so their words say that it's an engineer's work
const dev = (o: Parameters<typeof listing>[0] = {}) => listing({ ...o, text: `${o?.text ?? ""}${DEV_WORK}` });
const all = { view: "open", cls: "", source: "", age: "all", page: 1 } as const;
const titles = (t: Tenant, f: object = {}) => runAs(t, () => store.listOpportunities({ ...all, ...f }).rows.map((o) => o.title));

test("the list: by when it was posted whatever its source, unknown times last, a better fit first when posted together", () => {
  const t = Date.now();
  const at = (ms: number) => iso(t - ms);
  runAs(A, () => {
    store.takeFound([
      dev({ externalId: "old", title: "Five days old, just found", postedAt: at(5 * DAY) }),
      dev({ externalId: "new", source: "remoteok", title: "Ten minutes old", postedAt: at(10 * 60_000) }),
      dev({ externalId: "mid", source: "hn", title: "Three hours old", postedAt: at(3 * HOUR) }),
      dev({ externalId: "none", title: "No time given", postedAt: null }),
      dev({ externalId: "soon", title: "Posted tomorrow, says its clock", postedAt: iso(t + 2 * HOUR) }),
      dev({ externalId: "far", title: "Posted next month", postedAt: iso(t + 30 * DAY) }),
    ]);
  });
  const shown = titles(A);
  assert.equal(shown[0], "Posted tomorrow, says its clock", "a clock a few hours ahead counts as now");
  assert.deepEqual(shown.slice(1, 4), ["Ten minutes old", "Three hours old", "Five days old, just found"]);
  assert.deepEqual(shown.slice(4).sort(), ["No time given", "Posted next month"], "unknown last");
  const bands = runAs(A, () => store.listOpportunities({ ...all }).rows.map((o) => o.freshness));
  assert.deepEqual([bands[1], bands[2], bands[3], bands[4]], ["critical", "high", "old", "unknown"]);
});

test("filters: where, pay in one currency, length, hours, and words; and what isn't open to you is one tap away", () => {
  runAs(B, () => {
    search.saveWorkSearch({ ...EMPTY_SEARCH, places: ["India"] });
    store.takeFound([
      dev({ externalId: "1", title: "Remote, anywhere, 60 dollars", employment: "Freelance", location: "Anywhere", text: "Fully remote. $60/hour. 10 hours a week. 2-month project." }),
      dev({ externalId: "2", title: "Remote, US only", employment: "Freelance", location: "Remote (US)", text: "Must be based in the US. $90/hour." }),
      dev({ externalId: "3", title: "Euros", employment: "Freelance", location: "Remote", text: "Fully remote. €80/hour. 12 month contract." }),
      dev({ externalId: "4", title: "Office in Pune", employment: "Freelance", location: "Pune, India", text: "On-site in our Pune office." }),
    ]);
  });
  assert.deepEqual(titles(B).sort(), ["Euros", "Office in Pune", "Remote, anywhere, 60 dollars"]);
  assert.deepEqual(titles(B, { can: "no" }), ["Remote, US only"]);
  assert.equal(titles(B, { can: "all" }).length, 4);
  assert.deepEqual(titles(B, { mode: "onsite" }), ["Office in Pune"]);
  assert.deepEqual(titles(B, { can: "all", pay: { amount: 50, currency: "USD", per: "hour" } }).sort(), ["Remote, US only", "Remote, anywhere, 60 dollars"]);
  assert.deepEqual(titles(B, { can: "all", pay: { amount: 70, currency: "USD", per: "hour" } }), ["Remote, US only"]);
  assert.deepEqual(titles(B, { length: "long" }), ["Euros"]);
  assert.deepEqual(titles(B, { length: "short" }), ["Remote, anywhere, 60 dollars"]);
  assert.deepEqual(titles(B, { hours: 15 }), ["Remote, anywhere, 60 dollars"]);
  assert.deepEqual(titles(B, { place: "United States", can: "all" }).sort(), ["Remote, US only", "Remote, anywhere, 60 dollars"]);
  assert.deepEqual(titles(B, { place: "anyone" }), ["Remote, anywhere, 60 dollars"]);
  assert.deepEqual(titles(B, { q: "pune" }), ["Office in Pune"]);
  assert.deepEqual(titles(B, { q: "100%" }), [], "a typed % is only a %");
  const counts = runAs(B, () => store.opportunityCounts());
  assert.deepEqual([counts.open, counts.notOpen], [3, 1]);
});

test("changing what you look for changes the answer for what's already here, and only here", () => {
  runAs(B, () => {
    search.saveWorkSearch({ ...EMPTY_SEARCH, places: ["United States"] });
    store.rescoreOpportunities();
  });
  assert.ok(titles(B).includes("Remote, US only"));
  assert.ok(!titles(B).includes("Office in Pune"), "on site in India, and you work from the US");
  assert.equal(titles(A).length, 6, "the other workspace is as it was");
});

test("listings from before these rules are read again once: kind, warning signs, facts and fit; yours aren't re-sorted", () => {
  runAs(A, () => {
    db().prepare("UPDATE opportunities SET facts = NULL, can = NULL, class = 'freelance', flags = '[]'").run();
    db().prepare("UPDATE opportunities SET status = 'saved' WHERE title = 'Three hours old'").run();
    putWorkSetting("match_rules", "1"); // as an older version left it
    db().prepare("UPDATE opportunities SET title = 'For hire: React developer', description = 'I am a developer looking for new clients.', employment = '' WHERE title = 'Ten minutes old'").run();
    store.takeFound([]);
    const rows = db().prepare("SELECT title, class, facts IS NOT NULL AS known, status, expires_at FROM opportunities").all() as { title: string; class: string; known: number; status: string; expires_at: string | null }[];
    assert.ok(rows.every((r) => r.known), "every one has its facts");
    assert.equal(rows.find((r) => r.status === "saved")?.class, "freelance", "what you saved keeps the kind it had");
    assert.ok(rows.filter((r) => r.status === "new").every((r) => r.class === "contract"));
    assert.ok(!rows.some((r) => r.title.startsWith("For hire")), "somebody offering their own work isn't an opportunity");
  });
});

test("Google for Jobs: the roles you look for take turns, and none waits longer than a search looks back", () =>
  runAs(A, async () => {
    const js = await import("../lib/freelance/jsearch");
    const { saveWorkSearch } = search;
    const asked: string[] = [];
    const real = globalThis.fetch;
    let broken = false;
    globalThis.fetch = (async (u: string | URL) => {
      asked.push(new URL(String(u)).searchParams.get("query")!);
      return new Response(JSON.stringify({ status: "OK", data: { jobs: [] } }), { status: broken ? 500 : 200 });
    }) as typeof fetch;
    try {
      const plain = js.jsearchQueries().map((q) => q.query);
      assert.equal(new Set(plain).size, 1, "no roles set: one search, asked twice (everything, then remote)");
      saveWorkSearch({ ...EMPTY_SEARCH, titles: ["React developer"] });
      assert.deepEqual(js.jsearchSettings().turns, ["React developer", "worldwide remote React developer contract", "React developer contract", "React developer consulting", "React developer immediate requirement"]);
      saveWorkSearch({ ...EMPTY_SEARCH, titles: Array.from({ length: 20 }, (_, i) => `Role ${String.fromCharCode(97 + i)} writer`), remoteOnly: true });
      assert.equal(js.jsearchSettings().turns.length, js.TURNS);
      assert.ok(js.jsearchQueries().every((q) => q.work_from_home === "true"));
      for (let read = 0; read < js.TURNS / 2; read++) {
        putWorkSetting("jsearch_day", ""); // another day
        await js.readJSearch("test-key");
      }
      assert.equal(new Set(asked).size, js.TURNS, "six reads (three days) ask every one of them once");
      // one that couldn't be asked keeps its turn
      const next = js.jsearchQueries()[0].query;
      broken = true;
      await assert.rejects(js.readJSearch("test-key"));
      assert.equal(js.jsearchQueries()[0].query, next);
      assert.equal(js.saveJSearchSettings("Go developer", "in"), null);
      assert.deepEqual(js.jsearchQueries().map((q) => q.query), ["Go developer", "Go developer"], "words of your own come first");
    } finally {
      globalThis.fetch = real;
      js.saveJSearchSettings("", "in");
      saveWorkSearch(EMPTY_SEARCH);
    }
  }));

test("links to the job sites: the role, a country and the time, nothing else", async () => {
  const { jobSiteLinks, jobSiteList } = await import("../lib/search-links");
  const at = (r: ReturnType<typeof jobSiteLinks>, site: string) => new URL(r.links.find((l) => l.site === site)!.url);
  const india = jobSiteLinks("Next.js developer", "IN");
  assert.equal(at(india, "Naukri").pathname, "/next-js-developer-jobs");
  assert.equal(at(india, "Indeed").hostname, "in.indeed.com");
  const uk = jobSiteLinks("Nurse", "GB", true);
  assert.equal(at(uk, "Indeed").hostname, "uk.indeed.com");
  assert.equal(at(uk, "Indeed").searchParams.get("l"), "Remote");
  assert.ok(!uk.links.some((l) => l.site === "Naukri" || l.site === "Foundit"));
  assert.equal(at(jobSiteLinks("Nurse", "IS"), "Indeed").searchParams.get("l"), "Remote", "no Indeed for that country");
  // nobody's country is taken for granted: without one they look everywhere, for remote work
  const anywhere = jobSiteLinks("Next.js developer", null);
  assert.deepEqual([at(anywhere, "Indeed").hostname, at(anywhere, "Indeed").searchParams.get("l")], ["www.indeed.com", "Remote"]);
  assert.ok(!anywhere.links.some((l) => l.site === "Naukri" || l.site === "Foundit") && !anywhere.links.some((l) => /India/.test(l.url)));
  assert.equal(jobSiteList(["SDE 1", "Software engineer 1", "Go developer", "Golang developer"], "DE").length, 2);
});
