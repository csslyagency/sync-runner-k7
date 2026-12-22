import assert from "node:assert/strict";
import { before, test } from "node:test";
import { inBands, postedByThen, tidyPosted } from "../lib/bands";
import type { Tenant } from "../lib/tenant";
import type { JobRow, JobWishes, Preferences } from "../lib/types";
import { firstWishes, modeSaid, NO_WISHES, sayWishes, typesSaid, wished, wishesFromForm } from "../lib/wishes";
import { DAY, HOUR, iso, madeUpPerson, standInForNext, throwawayAccounts } from "./helpers";

throwawayAccounts();
standInForNext();
let me: Tenant;
let runAs: typeof import("../lib/tenant").runAs;
let db: typeof import("../lib/db").db;
let score: typeof import("../lib/score");
let jobs: typeof import("../lib/jobs");
let profile: typeof import("../lib/profile");
let actions: typeof import("../lib/actions-impl");

before(async () => {
  const { tenantOf } = await import("../lib/accounts");
  me = tenantOf(await madeUpPerson("wishes@example.test"));
  ({ runAs } = await import("../lib/tenant"));
  ({ db } = await import("../lib/db"));
  score = await import("../lib/score");
  jobs = await import("../lib/jobs");
  profile = await import("../lib/profile");
  actions = await import("../lib/actions-impl");
});

const PREFS: Preferences = { roles: [], skills: ["React", "Node.js"], locations: [], remote_ok: true, relocate_ok: true, avoid: [], max_years_required: 4 };
const job = (o: Partial<JobRow> = {}): JobRow =>
  ({
    id: 1, source: "ashby", source_id: "1", company_id: 1, title: "React developer", location: "Bengaluru, India", remote: null, visa: null, salary: null, experience: null, url: null, apply_url: null,
    text: "Build our web app with React.", posted_at: iso(Date.now() - 2 * HOUR), contact_emails: null, poster: null, created_at: iso(Date.now()), rule_score: null, rule_reasons: null, closed_at: null, ...o,
  }) as JobRow;
const judge = (o: Partial<JobRow>, w: Partial<JobWishes>, prefs: Partial<Preferences> = {}) => score.scoreJob(job(o), { ...PREFS, ...prefs }, { companyName: "Acme", wished: wished(w) });
const points = (o: Partial<JobRow>, w: Partial<JobWishes>, prefs?: Partial<Preferences>) => judge(o, w, prefs).score;

test("nothing set: matching is what it was", () => {
  assert.equal(wished(undefined), null);
  assert.equal(wished(NO_WISHES), null);
  assert.deepEqual(judge({}, {}), score.scoreJob(job(), PREFS, { companyName: "Acme" }));
});

test("the roles you name come first, whatever the profession", () => {
  const named = judge({ title: "Product designer" }, { titles: ["Product designer"] });
  assert.ok(named.reasons.includes("+ What you look for: Product designer"));
  assert.ok(!named.reasons.some((r) => r.includes("Not an engineering role")));
  assert.ok(named.score > points({ title: "Product designer" }, {}) + 40);
  const other = judge({ title: "React developer" }, { titles: ["Product designer"] });
  assert.ok(other.reasons.includes("− None of the roles you look for"));
  assert.ok(points({}, { presets: ["react"] }) > points({}, {}));
  assert.ok(points({ title: "Senior React developer" }, { presets: ["react"] }, { max_years_required: 8 }) > points({ title: "Senior React developer" }, { presets: ["react"] }));
});

test("a word you leave out rules a role out, by its title or its company, and only as a word", () => {
  assert.deepEqual(judge({ title: "React developer intern" }, { exclude: ["Intern"] }), { score: -1, reasons: ["− You leave out “Intern”"] });
  assert.equal(judge({}, { exclude: ["acme"] }).score, -1);
  assert.ok(points({ title: "Internal tools developer" }, { exclude: ["intern"] }) > 0);
  assert.ok(points({ text: "You'll mentor an intern." }, { exclude: ["intern"] }) > 0, "a word in the text rules nothing out");
});

test("employment, as the post says it: unknown costs nothing", () => {
  assert.deepEqual([...typesSaid("React developer (contract)", "")], ["contract"]);
  assert.deepEqual([...typesSaid("Engineer", "Acme | Engineer | Remote | Full-time or contract")].sort(), ["contract", "full_time"]);
  assert.deepEqual([...typesSaid("Engineer", `${"x ".repeat(200)}Employment type: Part-time\n`)], ["part_time"]);
  assert.equal(typesSaid("Contracts manager", "You'll manage contracts.").size, 0);
  const full: Partial<JobWishes> = { types: ["full_time"] };
  assert.equal(points({ title: "React developer (contract)" }, full), points({ title: "React developer (contract)" }, { modes: ["onsite"] }) - 25);
  assert.equal(points({}, full), points({}, { modes: ["onsite"] }));
});

test("remote, hybrid or on-site", () => {
  assert.equal(modeSaid({ remote: null, location: "Hybrid - Pune", title: "" }), "hybrid");
  assert.equal(modeSaid({ remote: "Remote (India)", location: null, title: "" }), "remote");
  assert.equal(modeSaid({ remote: null, location: null, title: "" }), null);
  assert.equal(points({}, { modes: ["remote"] }), points({}, { modes: ["onsite"] }) - 20);
});

test("pay is compared in its own currency only", () => {
  const w: Partial<JobWishes> = { least: 2_000_000, leastPer: "year", currency: "INR" };
  assert.ok(judge({ salary: "₹25 - 30 LPA" }, w).reasons.includes("+ Pays INR 2,000,000 a year or more"));
  assert.ok(judge({ salary: "₹10 - 12 LPA" }, w).reasons.includes("− Pays less than INR 2,000,000 a year"));
  assert.ok(!judge({ salary: "$40k - $50k" }, w).reasons.some((r) => /Pays/.test(r)));
  assert.ok(!judge({}, w).reasons.some((r) => /Pays/.test(r)));
  // a dollar is the job's own country's
  assert.ok(!judge({ salary: "$120k", location: "Toronto, Canada" }, { least: 100_000, currency: "USD" }).reasons.some((r) => /Pays/.test(r)));
});

test("where you can take a job decides, not India", () => {
  const de: Partial<JobWishes> = { places: ["Germany"] };
  assert.ok(judge({ location: "Berlin, Germany" }, de).reasons.includes("+ In a country you look in"));
  assert.ok(points({ location: "Berlin, Germany" }, de) > points({ location: "Bengaluru, India" }, de));
  assert.ok(judge({ location: null, remote: "Remote (US)" }, de).reasons.includes("− Remote, but not open to where you are"));
  assert.ok(judge({ location: null, remote: "Remote (worldwide)" }, de).reasons.includes("+ Remote worldwide"));
  assert.ok(judge({ location: null, remote: "Remote" }, de).reasons.includes("+ Remote (region not stated)"));
  assert.ok(judge({ location: "Austin, TX", visa: "Visa sponsorship" }, de).reasons.includes("+ Onsite with visa / relocation"));
});

const form = (o: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x);
  return f;
};

test("the form: what it takes, what it refuses, what it can't compare", () => {
  const r = wishesFromForm(form({ preset: ["react", "made-up", "chatbot"], titles: "Solutions engineer\nSolutions engineer, Android developer", least: "20,00,000", currency: "inr", places: "India, Narnia", type: ["full_time", "x"], mode: "remote" }));
  assert.ok(!("error" in r));
  assert.deepEqual({ ...r.wishes }, { presets: ["react"], titles: ["Solutions engineer", "Android developer"], exclude: [], types: ["full_time"], modes: ["remote"], places: ["India", "Narnia"], least: 2_000_000, leastPer: "year", currency: "INR" });
  assert.match(r.notes[0], /"Narnia"/);
  assert.equal(sayWishes(r.wishes), "Solutions engineer, Android developer, React developer · Remote · Full-time · India · INR 2,000,000 a year or more");
  assert.ok("error" in wishesFromForm(form({ least: "a lot" })));
  assert.ok("error" in wishesFromForm(form({ least: "50000" })), "an amount needs its currency");
});

test("the form starts with what the profile says, never with someone's defaults", () => {
  const d = { roles: ["full stack"], locations: ["India", "Remote"] };
  const p = (preferences: Partial<Preferences>, location = "Pune, India") => ({ location, preferences: { ...PREFS, ...d, ...preferences } });
  assert.deepEqual(firstWishes(p({}), d), { ...NO_WISHES, places: ["India"] });
  assert.deepEqual(firstWishes(p({ roles: ["Android developer"], locations: ["Germany"] }), d).titles, ["Android developer"]);
});

test("when it was posted: a change isn't a posting, and nothing is from the future", () => {
  const at = Date.parse("2026-12-23T12:00:00Z");
  assert.equal(postedByThen("2026-12-23T08:00:00Z", at), null, "edited this morning says nothing");
  assert.equal(postedByThen("2026-12-01T08:00:00Z", at), "2026-12-01T08:00:00.000Z");
  assert.equal(postedByThen(null, at), null);
  assert.equal(tidyPosted("2026-12-23T15:00:00Z", at), "2026-12-23T12:00:00.000Z");
  assert.equal(tidyPosted("2027-03-01", at), null);
});

const LIST = { tab: "all", q: "", where: "", mode: "", exp: null, days: null, added: null, min: 0, source: "", sort: "new", page: 1 } as const;

test("the list: by when it was posted, unknown times last, a role you leave out nowhere", () =>
  runAs(me, async () => {
    const at = Date.now();
    const c = db();
    const company = (name: string) => Number(c.prepare("INSERT INTO companies (key, name, status, created_at, updated_at) VALUES (?, ?, 'new', ?, ?)").run(name.toLowerCase(), name, iso(at), iso(at)).lastInsertRowid);
    const add = (co: number, id: string, title: string, posted: number | null, found: number, source = "ashby") =>
      Number(c.prepare("INSERT INTO jobs (source, source_id, company_id, title, location, text, posted_at, created_at) VALUES (?, ?, ?, ?, 'Pune, India', 'React.', ?, ?)").run(source, id, co, title, posted === null ? null : iso(posted), iso(found)).lastInsertRowid);
    const [a, b] = [company("Alpha"), company("Beta")];
    const two = add(a, "two", "React developer", at - 2 * DAY, at);
    const hour = add(b, "hour", "Designer", at - HOUR, at - HOUR, "hn");
    const unknown = add(a, "unknown", "Node.js developer", null, at);
    const intern = add(b, "intern", "React intern", at - HOUR / 2, at);
    // the same role on two boards: the copy that says when it was posted, though the other was found later
    const dated = add(b, "dated", "Backend developer", at - 3 * DAY, at - 3 * DAY);
    add(b, "undated", "Backend developer", null, at, "wwr");

    const ids = (o: object = {}) => jobs.listJobs({ ...LIST, ...o } as never).rows.map((r) => r.id);
    score.rescoreAll();
    assert.deepEqual(ids(), [intern, hour, two, dated, unknown]);
    assert.deepEqual(ids({ days: 1 }), [intern, hour], "“posted in the last day” counts only roles that say so");
    assert.deepEqual(
      inBands(jobs.listJobs({ ...LIST } as never).rows, (r) => r.posted_at).map((g) => g.title),
      ["In the last hour", "1 to 6 hours ago", "2 to 3 days ago", "Older than 3 days", "Posting time unknown"],
    );

    assert.match(await actions.saveWishesAction(null, form({ titles: "React developer", exclude: "intern" })), /^Saved/);
    jobs.clearJobCounts();
    assert.deepEqual(ids(), [hour, two, dated, unknown], "left out");
    assert.deepEqual(ids({ only: "out" }), [intern]);
    assert.deepEqual(ids({ only: "wanted" }), [two]);
    assert.equal(jobs.leftOutCount(), 1);
    assert.equal(jobs.jobTabCounts().all, 4);
    assert.equal(ids({ sort: "match" })[0], two, "best match first is still there");
  }));

test("nothing is written about a role you leave out, and one that waits to go is held back", () =>
  runAs(me, async () => {
    const c = db();
    const { bestJob, nextCompaniesToDraft } = await import("../lib/drafts");
    const { holdStaleEmails } = await import("../lib/freshness");
    const at = iso(Date.now());
    const co = Number(c.prepare("INSERT INTO companies (key, name, status, ai_score, created_at, updated_at) VALUES ('gamma', 'Gamma', 'new', 90, ?, ?)").run(at, at).lastInsertRowid);
    c.prepare("INSERT INTO people (company_id, full_name, email, email_status, is_founder) VALUES (?, 'Test Founder', 'founder@example.test', 'site', 1)").run(co);
    const id = Number(c.prepare("INSERT INTO jobs (source, source_id, company_id, title, location, text, posted_at, created_at) VALUES ('ashby', 'g1', ?, 'React engineer', 'Pune, India', 'React.', ?, ?)").run(co, at, at).lastInsertRowid);
    score.rescoreAll();
    assert.ok(nextCompaniesToDraft(10).includes(co));
    c.prepare("INSERT INTO drafts (company_id, job_id, to_email, to_name, subject, body, kind, status, created_at, updated_at) VALUES (?, ?, 'founder@example.test', 'Test Founder', 'Hi', 'Hello', 'first', 'approved', ?, ?)").run(co, id, at, at);
    await actions.saveWishesAction(null, form({ exclude: "intern, engineer" }));
    const row = c.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as JobRow;
    assert.equal(row.rule_score, -1);
    assert.equal(bestJob([row]), null);
    assert.equal(holdStaleEmails(), 1);
    const d = c.prepare("SELECT status, error FROM drafts WHERE job_id = ?").get(id) as { status: string; error: string };
    assert.equal(d.status, "draft");
    assert.match(d.error, /a word you leave out/);
    c.prepare("DELETE FROM drafts WHERE job_id = ?").run(id);
    assert.ok(!nextCompaniesToDraft(10).includes(co), "the company's only role is left out");
  }));

test("saving the profile keeps what you look for, and the other way round", () =>
  runAs(me, async () => {
    await actions.saveWishesAction(null, form({ titles: "Android developer", places: "India" }));
    const p = profile.getProfile();
    await actions.saveProfileAction(form({ name: "Test Person", email: "wishes@example.test", skills: "Kotlin, Java", max_years: "6", avoid: "php", remote_ok: "on" }));
    const q = profile.getProfile();
    assert.deepEqual(q.preferences.wishes, p.preferences.wishes);
    assert.deepEqual(q.preferences.skills, ["Kotlin", "Java"]);
    assert.deepEqual(q.preferences.roles, p.preferences.roles, "role words stay as they were");
    const { searchTitles } = await import("../lib/ingest/apis");
    assert.deepEqual(searchTitles(q.preferences), ["Android developer"]);
    assert.deepEqual(searchTitles({ roles: ["full stack"] }), ["full stack"]);
  }));
