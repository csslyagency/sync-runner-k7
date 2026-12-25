import assert from "node:assert/strict";
import { before, test } from "node:test";
import { inBands, postedByThen, tidyPosted } from "../lib/bands";
import type { Tenant } from "../lib/tenant";
import type { JobRow, JobWishes, Preferences } from "../lib/types";
import { firstWishes, modeSaid, NO_WISHES, sayWishes, typesSaid, wished, wishesFromForm } from "../lib/wishes";
import { NO_PREFS } from "../lib/relevance/prefs";
import { judgeJob, keptScore, readJob, reasonLines } from "../lib/relevance/regular";
import { regularSeeker } from "../lib/relevance/seeker";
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
/** Somebody in India with these skills, and what they said they look for. */
const judged = (o: Partial<JobRow>, w: Partial<JobWishes>, prefs: Partial<Preferences> = {}) => {
  const me = regularSeeker({ profile: { headline: "", location: "Pune, India", analysis: null, preferences: { ...PREFS, ...prefs, wishes: { ...NO_WISHES, ...w } } } as never, prefs: NO_PREFS });
  const row = job(o);
  return judgeJob(row, readJob(row), me, { companyName: "Acme" });
};
const judge = (o: Partial<JobRow>, w: Partial<JobWishes>, prefs?: Partial<Preferences>) => {
  const d = judged(o, w, prefs);
  return { score: keptScore(d), reasons: reasonLines(d), verdict: d.verdict, why: d.why };
};
const points = (o: Partial<JobRow>, w: Partial<JobWishes>, prefs?: Partial<Preferences>) => judge(o, w, prefs).score;

// 24 Dec 2026: what used to add or take points decides first whether a role is for you at all
// (lib/relevance/judge.ts), so where these tests compared points for that, they now ask for the decision.

// 25 Dec 2026: until then nothing was ruled out for somebody who hadn't said what they do
test("nothing set: the profile speaks, and without one it's software work", () => {
  assert.equal(wished(undefined), null);
  assert.equal(wished(NO_WISHES), null);
  assert.equal(judge({}, {}).verdict, "fit", "React and Node.js in the profile, a React job in India");
  assert.equal(judge({}, {}, { skills: [] }).verdict, "fit");
  assert.equal(judge({ title: "Product designer", text: "" }, {}, { skills: [] }).verdict, "out");
});

test("the roles you name come first, whatever the profession", () => {
  const named = judge({ title: "Product designer" }, { titles: ["Product designer"] });
  assert.ok(named.reasons.includes("+ What you look for: Product designer"));
  assert.equal(named.verdict, "fit");
  const other = judge({ title: "React developer" }, { titles: ["Product designer"] });
  assert.equal(other.verdict, "out");
  assert.match(other.reasons[0], /^− It's frontend work .* and you look for design\./);
  assert.ok(points({}, { presets: ["react"] }) > points({ title: "Java developer" }, { presets: ["react"] }));
  assert.ok(points({ title: "Senior React developer" }, { presets: ["react"] }, { max_years_required: 8 }) > points({ title: "Senior React developer" }, { presets: ["react"] }));
});

test("a word you leave out rules a role out, by its title or its company, and only as a word", () => {
  const out = judge({ title: "React developer intern" }, { exclude: ["Intern"] });
  assert.deepEqual([out.score, out.reasons], [-1, ["− It has “Intern”, which you leave out."]]);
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
  assert.deepEqual([judge({ title: "React developer (contract)" }, full).verdict, judge({ title: "React developer (contract)" }, { types: ["contract"] }).verdict], ["out", "fit"]);
  assert.equal(points({}, full), points({}, {}));
});

test("remote, hybrid or on-site", () => {
  assert.equal(modeSaid({ remote: null, location: "Hybrid - Pune", title: "" }), "hybrid");
  assert.equal(modeSaid({ remote: "Remote (India)", location: null, title: "" }), "remote");
  assert.equal(modeSaid({ remote: null, location: null, title: "" }), null);
  const pune = { location: "Pune, India (On-site)" };
  assert.deepEqual([judge(pune, { modes: ["remote"] }).verdict, judge(pune, { modes: ["onsite"] }).verdict], ["out", "fit"]);
  assert.equal(judge({}, { modes: ["remote"] }).verdict, "fit", "a place alone doesn't say it's at an office");
});

test("pay is compared in its own currency only", () => {
  const w: Partial<JobWishes> = { least: 2_000_000, leastPer: "year", currency: "INR" };
  const pay = (o: Partial<JobRow>, x = w) => judged(o, x).parts.find((p) => p.id === "pay");
  assert.equal(judge({ salary: "₹25 - 30 LPA" }, w).verdict, "fit");
  const less = judge({ salary: "₹10 - 12 LPA" }, w);
  assert.deepEqual([less.verdict, less.why], ["out", ["It pays less than INR 2,000,000 a year, the least you'd take."]]);
  assert.equal(judge({ salary: "$40k - $50k" }, w).verdict, "fit", "dollars aren't turned into rupees");
  assert.equal(judge({}, w).verdict, "fit");
  assert.equal(pay({}), undefined, "it weighs nothing until you say so");
  // a dollar is the job's own country's
  assert.equal(judge({ salary: "$90k", location: "Toronto, Canada" }, { least: 100_000, currency: "USD", places: ["Canada"] }).verdict, "fit");
});

test("where you can take a job decides, not India", () => {
  const de: Partial<JobWishes> = { places: ["Germany"] };
  const say = (o: Partial<JobRow>, prefs?: Partial<Preferences>) => judge(o, de, prefs);
  assert.ok(say({ location: "Berlin, Germany" }).reasons.includes("+ Open to people in Germany"));
  assert.match(say({ location: "Bengaluru, India (On-site)" }).reasons.join(), /./);
  assert.equal(say({ location: "Bengaluru, India (On-site)" }).verdict, "fit", "the profile says Pune: that's where this person lives");
  assert.equal(say({ location: "Lyon, France (On-site)" }).verdict, "out");
  assert.match(say({ location: null, remote: "Remote (US)" }).reasons[0], /^− Only open to people in US/);
  assert.ok(say({ location: "Remote (worldwide)", remote: "Remote (worldwide)" }).reasons.some((r) => r.startsWith("+ Open to people anywhere")));
  const unsaid = say({ location: "Remote", remote: "Remote" });
  assert.equal(unsaid.verdict, "review");
  assert.match(unsaid.reasons.at(-1)!, /^~ Check first: Remote, and the post doesn't say where you may be/);
  assert.equal(say({ location: "Austin, TX (On-site)", text: "Visa sponsorship available." }).verdict, "fit", "you'd move with help with the visa");
  assert.equal(say({ location: "Austin, TX (On-site)", text: "Visa sponsorship available." }, { relocate_ok: false }).verdict, "out");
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
    const hour = add(b, "hour", "Android developer", at - HOUR, at - HOUR, "hn");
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

    assert.deepEqual([jobs.leftOutCount(), jobs.jobTabCounts().all, jobs.sortedJobs().out], [0, 5, 0], "counted once before anything is left out");
    // no emptying of kept counts here: the page must say the new ones by itself, right after saving
    assert.match(await actions.saveWishesAction(null, form({ titles: "React developer, Backend developer", exclude: "intern", places: "India" })), /^Saved/);
    // the Android job is another corner of the field now that this person names the ones they look for
    assert.deepEqual(ids(), [two, dated, unknown], "left out");
    assert.deepEqual(ids({ only: "out" }), [intern, hour]);
    assert.deepEqual(ids({ only: "wanted" }), [two, dated]);
    assert.equal(jobs.leftOutCount(), 2);
    assert.equal(jobs.sortedJobs().out, 2);
    assert.equal(jobs.jobTabCounts().all, 3);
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
    assert.match(d.error, /isn't for you by your preferences \(It has “engineer”, which you leave out\)/);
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
    // what the job sources are asked for comes from the same titles
    const { askOf } = await import("../lib/relevance/asking");
    const { whoLooks } = await import("../lib/relevance/regular");
    const ask = askOf([whoLooks()]);
    assert.deepEqual([ask.roles[0], ask.fields, ask.homes], ["android developer", ["software"], ["IN"]]);
  }));
