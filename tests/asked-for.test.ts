import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { UserRow } from "../lib/accounts";
import type { Found } from "../lib/freelance/fetch";
import type { WorkSearch } from "../lib/freelance/search";
import type { JobInput } from "../lib/ingest/store";
import { DEV_WORK, HOUR, iso, listing, madeUpPerson, standInForNext, throwawayAccounts } from "./helpers";

/** The shared sources are read once for everybody: for exactly what the people here look for, and nothing about them. */

const dir = throwawayAccounts();
standInForNext();
let asking: typeof import("../lib/relevance/asking");
let everybody: typeof import("../lib/relevance/everybody");
let spaces: typeof import("../lib/workspaces");
let fetches: typeof import("../lib/freelance/fetch");
let passes: typeof import("../lib/freelance/pass");
let accounts: typeof import("../lib/accounts");
let runAs: typeof import("../lib/tenant").runAs;
let db: typeof import("../lib/db").db;
let owner: UserRow;

before(async () => {
  asking = await import("../lib/relevance/asking");
  everybody = await import("../lib/relevance/everybody");
  spaces = await import("../lib/workspaces");
  fetches = await import("../lib/freelance/fetch");
  passes = await import("../lib/freelance/pass");
  accounts = await import("../lib/accounts");
  ({ runAs } = await import("../lib/tenant"));
  ({ db } = await import("../lib/db"));
  owner = await madeUpPerson("asked@example.test");
});

const search = async (o: Partial<WorkSearch>) => ({ ...(await import("../lib/freelance/search")).EMPTY_SEARCH, ...o });
async function space(name: string, mode: string, o: Partial<WorkSearch>) {
  const w = await spaces.createFreelanceWorkspace(owner.id, { name, mode });
  const { saveWorkSearch } = await import("../lib/freelance/search");
  const { EMPTY_PROFILE, saveBusinessProfile } = await import("../lib/freelance/profile");
  const s = await search(o);
  runAs(spaces.tenantIn(owner, w), () => {
    saveBusinessProfile({ ...EMPTY_PROFILE, displayName: "Test Person", email: "asked@example.test" });
    saveWorkSearch(s);
  });
  return w;
}

/** Every source answers with this, and says that it was asked. */
function sources(found: Partial<Record<string, Found[]>>): string[] {
  const asked: string[] = [];
  for (const id of Object.keys(fetches.READERS)) if (id !== "boards") fetches.READERS[id] = async () => (asked.push(id), found[id] ?? []);
  return asked;
}
const dueAgain = () => accounts.homeDb().exec("DELETE FROM source_health");
const kept = (w: { id: number }) => {
  const all = spaces.allFreelanceWorkspaces().find((x) => x.id === w.id)!;
  return runAs(spaces.tenantIn(owner, all), () => (db().prepare("SELECT title FROM opportunities ORDER BY title").all() as { title: string }[]).map((r) => r.title));
};
const pooled = async (): Promise<string[]> => {
  const { openDatabase } = await import("../lib/db");
  const c = openDatabase(process.env.FOUNDERLINE_CATALOG_DB_URL!);
  try {
    return (c.prepare("SELECT payload->>'$.f.title' AS a, payload->>'$.title' AS b FROM freelance_pool").all() as { a: string | null; b: string | null }[]).map((r) => r.a ?? r.b ?? "").sort();
  } finally {
    c.close();
  }
};

const FEED = [
  listing({ externalId: "1", title: "Backend developer, contract", text: "Work from anywhere in the world. Node.js APIs, code reviews.", location: "Worldwide" }),
  listing({ externalId: "2", title: "Social Studies Assessment Item Writer/Editor", text: "Write and edit assessment items for schools.", location: "Worldwide" }),
  listing({ externalId: "3", title: "React developer, contract", text: "You must be authorized to work in the United States.", location: "Remote, USA only" }),
  listing({ externalId: "4", title: "Frontend developer, 3 months", text: "React and TypeScript code. Remote.", location: "" }),
];

test("nothing but job titles and countries is ever asked of a source", async () => {
  const { regularSeeker } = await import("../lib/relevance/seeker");
  const { NO_PREFS } = await import("../lib/relevance/prefs");
  const { DEFAULT_PREFERENCES } = await import("../lib/profile");
  const { NO_WISHES } = await import("../lib/wishes");
  const person = regularSeeker({
    profile: { headline: "Priya Example, priya@example.test, +91 98765 43210", location: "12 Example Road, Pune 411001, India", analysis: null, preferences: { ...DEFAULT_PREFERENCES, wishes: { ...NO_WISHES, titles: ["Backend developer", "write to priya@example.test", "https://example.test/priya", "call 9876543210"] } } } as never,
    prefs: NO_PREFS,
  });
  const a = asking.askOf([person]);
  assert.deepEqual(a.homes, ["IN"]);
  assert.equal(a.roles[0], "backend developer");
  assert.doesNotMatch(JSON.stringify(a), /priya|example|9876|411001|\broad\b|pune/i);
  assert.ok(a.roles.every((r) => r.length <= 40));
});

test("a pass keeps what may be somebody's, asks no source that only has work nobody wants, and says how much there was", async () => {
  const contractor = await space("Contracts", "contractor", { titles: ["Backend developer", "React developer"], places: ["India"] });
  let asked = sources({ jobicy: FEED, opentrain: [listing({ source: "opentrain", externalId: "9", title: "Data annotator" })] });
  const lines: string[] = [];
  const r = await passes.freelancePass({ log: (l) => void lines.push(l), patienceMs: 1 });
  assert.equal(r.status, "done", lines.join("\n"));
  assert.deepEqual(await pooled(), ["Backend developer, contract", "Frontend developer, 3 months"], "the writing job is nobody's here, and the US-only one is closed to everybody here");
  assert.deepEqual(kept(contractor), ["Backend developer, contract", "Frontend developer, 3 months"]);
  assert.ok(!asked.includes("opentrain") && !asked.includes("aitrainer") && asked.includes("jobicy"));
  assert.ok(lines.some((l) => /Jobicy: 4 listings, 2 that may be for somebody here/.test(l)), lines.join("\n"));
  assert.ok(lines.every((l) => !/backend|react|pune|india/i.test(l)), "the public log has counts only");
  const { sourceStates } = await import("../lib/health");
  assert.equal(accounts.appSetting("freelance_unneeded", ""), JSON.stringify(["opentrain", "aitrainer"]));

  // somebody in the USA joins: what's open to them is kept from now on
  const other = await space("Second", "combined", { titles: ["React developer"], places: ["United States"] });
  dueAgain();
  asked = sources({ jobicy: FEED });
  await passes.freelancePass({ patienceMs: 1 });
  assert.ok((await pooled()).includes("React developer, contract"));
  assert.ok(kept(other).includes("React developer, contract"), "and it's kept for the one it's open to");
  assert.ok(sourceStates("freelance").get("jobicy"));

  // somebody wants AI-training work: those two sources are read again
  const { getWorkPrefs, saveWorkPrefs } = await import("../lib/freelance/store");
  runAs(spaces.tenantIn(owner, other), () => saveWorkPrefs({ ...getWorkPrefs(), also: ["ai_training"] }));
  dueAgain();
  asked = sources({});
  await passes.freelancePass({ patienceMs: 1 });
  assert.ok(asked.includes("opentrain") && asked.includes("aitrainer"));
  assert.equal(accounts.appSetting("freelance_unneeded", ""), "[]");
});

// 25 Dec 2026: until then somebody who hadn't said was sent everybody's work
test("somebody who hasn't said what they look for is sent software work; one whose database is away loses nothing", async () => {
  const people = await everybody.workSeekers();
  assert.ok(people.length >= 2 && people.every((p) => p !== null));
  const quiet = await space("New one", "freelance", {});
  dueAgain();
  sources({ jobicy: [...FEED, listing({ externalId: "5", title: "Illustrator for a children's book", text: "Watercolour pictures.", location: "Worldwide" })] });
  await passes.freelancePass({ patienceMs: 1 });
  assert.ok(!(await pooled()).some((t) => /Illustrator/.test(t)), "nobody here chose that work");
  assert.ok(!kept(quiet).some((t) => /Illustrator|Assessment/.test(t)));
  spaces.archiveWorkspace(owner.id, quiet.id);
  dueAgain();
  sources({});
  await passes.freelancePass({ patienceMs: 1 }); // everybody that's left answers once

  const [first] = spaces.allFreelanceWorkspaces();
  const url = first.db_url;
  accounts.homeDb().prepare("UPDATE workspaces SET db_url = ? WHERE id = ?").run(`file:${dir}/nowhere/at-all.db`, first.id);
  spaces.forgetWorkspaces(owner.id);
  try {
    assert.ok((await everybody.workSeekers()).some((p) => p === null));
    const lines: string[] = [];
    const reads = async (...found: ReturnType<typeof listing>[]) => {
      dueAgain();
      sources({ jobicy: found });
      lines.length = 0;
      await passes.freelancePass({ log: (l) => void lines.push(l), patienceMs: 1 });
      return (await pooled()).join(" | ");
    };
    // it goes by what was looked for when everybody last answered: its kind of work waits for it, the rest isn't sent to anybody
    const translator = listing({ externalId: "6", title: "Translator, German to English", text: "Translate a book.", location: "Worldwide" });
    const pool = await reads(translator, listing({ externalId: "7", title: "React developer while you were away", text: "Build it with React.", location: "India" }));
    assert.match(pool, /while you were away/, lines.join("\n"));
    assert.doesNotMatch(pool, /Translator/);
    // one nobody ever heard from may want anything
    accounts.setAppSettings([["freelance_sought", ""]]);
    assert.match(await reads(translator), /Translator/, lines.join("\n"));
  } finally {
    accounts.homeDb().prepare("UPDATE workspaces SET db_url = ? WHERE id = ?").run(url, first.id);
    spaces.forgetWorkspaces(owner.id);
  }
});

test("contract roles belong to the Contractor workspace once there is one", async () => {
  const { whoLooks } = await import("../lib/relevance/regular");
  const alone = await madeUpPerson("alone@example.test");
  assert.equal(runAs(accounts.tenantOf(owner), () => whoLooks().contractsApart), true);
  assert.equal(runAs(accounts.tenantOf(alone), () => whoLooks().contractsApart), false, "somebody else's workspace changes nothing");
  const w = await spaces.createFreelanceWorkspace(alone.id, { name: "Projects", mode: "freelance" });
  assert.equal(runAs(accounts.tenantOf(alone), () => whoLooks().contractsApart), false, "projects aren't contracts");
  spaces.setWorkspaceMode(alone.id, w.id, "contractor");
  assert.equal(runAs(accounts.tenantOf(alone), () => whoLooks().contractsApart), true);
  spaces.archiveWorkspace(alone.id, w.id);
  assert.equal(runAs(accounts.tenantOf(alone), () => whoLooks().contractsApart), false);
});

test("lists filter by what the listing says: open to your countries, work mode, visa help", async () => {
  const { listJobs } = await import("../lib/jobs");
  const { matches } = await import("../lib/queries");
  const { rescoreAll } = await import("../lib/score");
  const { upsertCompany, upsertJob } = await import("../lib/ingest/store");
  const regular = await import("../lib/relevance/regular");
  const person = accounts.tenantOf(await madeUpPerson("filters@example.test"));
  runAs(person, () => {
    regular.savePrefs({ ...regular.getPrefs(), home: "Germany", relocate: "sponsored" });
    let n = 0;
    const job = (title: string, o: Partial<JobInput>) => upsertJob({ source: "greenhouse", source_id: String(++n), company_id: upsertCompany({ name: `Co ${n}`, website: `https://co${n}.example.test` } as Parameters<typeof upsertCompany>[0]), title, posted_at: iso(Date.now() - HOUR), url: `https://example.test/${n}`, ...o, text: (o.text ?? "With a small team.") + DEV_WORK });
    job("World", { location: "Remote, worldwide", remote: "Remote (worldwide)" });
    job("Berlin office", { location: "Berlin, Germany" });
    job("Germany remote", { location: "Remote, Germany", remote: "Remote (Germany)" });
    job("India remote", { location: "Remote, India", remote: "Remote (India)" });
    job("Tokyo with visa", { location: "Tokyo, Japan", text: "On site in Tokyo. We will sponsor your visa. Write code in TypeScript." });
    job("Tokyo without", { location: "Tokyo, Japan", text: "On site in Tokyo. We do not offer visa sponsorship. Write code in TypeScript." });
    job("Hybrid in Munich", { location: "Munich, Germany (Hybrid)" });
    job("YC with visa", { source: "yc", location: "San Francisco, CA, US", visa: "Will sponsor" });
    job("YC citizens", { source: "yc", location: "San Francisco, CA, US", visa: "US citizen/visa only" });
    rescoreAll();
    const every = { tab: "all" as const, q: "", where: "", mode: "", exp: null, days: null, added: null, min: 0, source: "", sort: "new" as const, page: 1, home: ["DE"] };
    const seen = (o: object) => [...listJobs({ ...every, ...o }).rows, ...listJobs({ ...every, ...o, only: "out" }).rows].map((r) => r.title!).sort();
    assert.deepEqual(seen({ where: "remote" }), ["Germany remote", "World"]);
    assert.deepEqual(seen({ where: "home" }), ["Berlin office", "Hybrid in Munich"]);
    assert.deepEqual(seen({ where: "abroad" }), ["Tokyo with visa", "Tokyo without", "YC citizens", "YC with visa"]);
    assert.deepEqual(seen({ mode: "hybrid" }), ["Hybrid in Munich"]);
    assert.deepEqual(seen({ mode: "remote" }), ["Germany remote", "India remote", "World"]);
    assert.deepEqual(listJobs({ ...every, only: "visa" }).rows.map((r) => r.title).sort(), ["Tokyo with visa", "YC with visa"]);
    assert.deepEqual(matches("home", 40).map((m) => m.job?.title).sort(), ["Berlin office", "Hybrid in Munich"]);
    assert.deepEqual(matches("remote", 40).map((m) => m.job?.title).sort(), ["Germany remote", "World"]);
    assert.deepEqual(matches("visa", 40).map((m) => m.job?.title).sort(), ["Tokyo with visa", "YC with visa"]);
    // nobody's country known: only what's open to anybody
    assert.deepEqual(listJobs({ ...every, home: [], where: "remote" }).rows.map((r) => r.title), ["World"]);
  });
});

test("whole searches: title, kind of work, place and who hires; yours first, and nothing about you in one", async () => {
  const { ownSearches, searchTurns, worldSearches } = await import("../lib/relevance/searches");
  const base = { roles: ["Backend developer", "React developer"], home: ["IN"], hq: ["US"], own: [] as string[] };
  const jobs = worldSearches({ ...base, kind: "jobs" });
  assert.deepEqual(jobs.slice(0, 4), ["worldwide remote Backend developer", "worldwide remote React developer", "Backend developer remote India", "React developer remote India"]);
  assert.ok(jobs.includes("US company hiring Backend developer in India") && jobs.includes("Backend developer remote APAC") && jobs.includes("Backend developer employer of record"));
  const contracts = worldSearches({ ...base, kind: "contractor" });
  assert.ok(contracts.includes("US company hiring India-based contractors Backend developer") && contracts.includes("remote B2B React developer"));
  const projects = worldSearches({ ...base, kind: "freelance", projects: ["mvp"], hq: [] });
  assert.equal(projects[0], "looking for MVP development partner worldwide");
  assert.ok(projects.includes("international startup looking for MVP development agency") && projects.includes("outsourcing MVP development"));
  assert.ok(projects.some((x) => /^international client looking for freelance React developer$/.test(x)));
  // another profession and another country, with nothing of the first left in it
  const nurse = worldSearches({ kind: "jobs", roles: ["Nurse"], home: ["PH"], hq: ["GB"], own: ["hospital sponsoring nurses UK"] });
  assert.equal(nurse[0], "hospital sponsoring nurses UK");
  assert.ok(nurse.includes("UK company hiring Nurse in Philippines") && !nurse.some((x) => /india|software|developer/i.test(x)));
  // nowhere said: no country is made up
  assert.deepEqual(worldSearches({ kind: "jobs", roles: ["Nurse"], home: [], hq: [], own: [] }), ["worldwide remote Nurse", "Nurse employer of record"]);

  assert.deepEqual(ownSearches(["react work worldwide", "mail me at a@example.test", "https://example.test", "call 9876543210", "node  &  <b>go</b>"]), {
    searches: ["react work worldwide", "node & b go /b"],
    left: ["mail me at a@example.test", "https://example.test", "call 9876543210"],
  });
  assert.deepEqual(searchTurns({ ...base, kind: "contractor", own: ["golang contract EU"], phrases: ["B2B"] }, 12), [
    "golang contract EU", "Backend developer", "React developer", "worldwide remote Backend developer B2B", "worldwide remote React developer B2B", "Backend developer B2B", "React developer B2B",
  ]);
});

test("search words are saved with the preferences, and used for the links and Google for Jobs", async () => {
  const { NO_PREFS, prefsFromForm, prefsOf } = await import("../lib/relevance/prefs");
  const form = new FormData();
  form.set("searchWords", "B2B\nretainer\n");
  form.set("ownSearches", "react retainer worldwide\nwrite to me@example.test");
  const r = prefsFromForm(form, NO_PREFS);
  assert.ok("prefs" in r);
  assert.deepEqual([r.prefs.phrases, r.prefs.searches], [["B2B", "retainer"], ["react retainer worldwide"]]);
  assert.match(r.notes.join(" "), /searches hold nothing about you/);
  assert.deepEqual(prefsOf(JSON.parse(JSON.stringify(r.prefs))), r.prefs, "read back as saved");
  assert.deepEqual(prefsOf({}).phrases, []);

  const { allLinks, jobSiteLinks, wholeSearch } = await import("../lib/search-links");
  const { phrasesOf } = await import("../lib/relevance/searches");
  const words = phrasesOf("contractor", r.prefs.phrases);
  assert.match(decodeURIComponent(allLinks(["React developer"], [], { mode: "contractor", phrases: words, place: "", remoteOnly: true })[0].links[0].url), /"React developer" AND \("B2B" OR "retainer"\)/);
  assert.match(decodeURIComponent(jobSiteLinks("Nurse", "GB", false, ["night shift nurse wanted"]).links.at(-1)!.url), /night shift nurse wanted/);
  assert.ok(wholeSearch("react retainer worldwide", true).links.every((l) => /^https:\/\/www\.(linkedin|google)\.com\//.test(l.url)));

  const js = await import("../lib/freelance/jsearch");
  const { saveWorkPrefs } = await import("../lib/freelance/store");
  const w = spaces.allFreelanceWorkspaces().find((x) => x.name === "Contracts")!;
  runAs(spaces.tenantIn(owner, w), () => {
    saveWorkPrefs(r.prefs);
    assert.deepEqual(js.jsearchSettings().turns.slice(0, 4), ["react retainer worldwide", "Backend developer", "React developer", "worldwide remote Backend developer B2B"]);
    saveWorkPrefs(NO_PREFS);
  });
});

test("We Work Remotely is read by the categories people here look for; long country lists come whole", async () => {
  const f = await import("../lib/freelance/fetch");
  const more = await import("../lib/freelance/more-sources");
  const real = globalThis.fetch;
  const calls: string[] = [];
  const item = (title: string, link: string) => `<item><title>Co: ${title}</title><region>Anywhere in the World</region><type>Contract</type><link>${link}</link><pubDate>${new Date().toUTCString()}</pubDate><description>Made up.</description></item>`;
  globalThis.fetch = (async (u: string | URL) => {
    calls.push(new URL(String(u)).pathname);
    return new Response(`<rss>${item("Backend contractor", "https://wwr.example.test/1")}${item(`Another ${calls.length}`, `https://wwr.example.test/x${calls.length}`)}</rss>`, { status: 200 });
  }) as typeof fetch;
  try {
    const engineer = { ...asking.USUAL, unsaid: false };
    const found = await asking.collectingFor(engineer, () => f.fromWeWorkRemotely());
    assert.ok(calls.length >= 3 && calls.every((c) => /programming/.test(c)), calls.join());
    assert.equal(found.filter((x) => x.externalId === "https://wwr.example.test/1").length, 1, "the same listing in two feeds once");
    calls.length = 0;
    await asking.collectingFor({ ...engineer, unsaid: true }, () => f.fromWeWorkRemotely());
    assert.equal(calls[0], "/remote-jobs.rss", "somebody hasn't said: everything");
  } finally {
    globalThis.fetch = real;
  }
  const codes = ["AR", "BR", "CA", "DE", "FR", "IN", "KE", "PL"];
  const [o] = more.parseOpenTrain({ jobs: [{ id: "a1", title: "Python reviewer", url: "https://example.test/a1", status: "OPEN", employmentTypes: ["CONTRACTOR"], countries: codes, descriptionText: "Review code." }] });
  assert.equal(o.location, "Remote · 8 countries");
  const { openOf } = await import("../lib/relevance/open");
  assert.deepEqual([...openOf(o).only].sort(), codes);
});
