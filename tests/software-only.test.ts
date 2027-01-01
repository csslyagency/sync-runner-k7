import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Tenant } from "../lib/tenant";
import type { WorkspaceMode } from "../lib/workspace-types";
import { HOUR, iso, listing, madeUpPerson, standInForNext, throwawayAccounts } from "./helpers";

/**
 * All three workspaces look for software work until somebody chooses something else, and what isn't, or can't be
 * told, gets onto no list, count, email or application, whatever its source, age or sorting (25 Dec 2026).
 */

throwawayAccounts();
standInForNext();

const OTHER_WORK: [title: string, text: string][] = [
  ["Autodesk Fusion CAM Expert", "Program toolpaths for CNC machining in Fusion 360. Software experience, Python scripts and API knowledge are a plus."],
  ["Hospitality Consultant", "Advise hotels on guest experience. You use our web app."],
  ["Online School Tutor", "Teach students online, plan lessons, use our platform."],
  ["Insurance Sales Representative", "Sell policies, meet your quota, prospecting."],
  ["Cold Email Lead / B2B Outbound Sales", "Own outbound with our AI tools, the HubSpot API and automations."],
  ["Social Studies Assessment Item Writer/Editor (CONTRACT)", "Write test items and passages for schools. Remote contract."],
  ["AI-Powered Sales Representative", "Close deals with the help of AI."],
  ["Mechanical Design Engineer", "SolidWorks, tolerances and prototypes."],
  ["Design Engineer – CATIA V5", "Automotive parts in CATIA V5, GD&T and sheet metal."],
  ["Design Engineer", "Tooling, fixtures and 2D drawings for plastics."],
  ["Technical Content Writer", "Write articles about Python, Kubernetes, React, REST APIs and CI/CD for developers."],
  ["Lead Generation Specialist", "Build lists of leads. Python is welcome."],
  ["Data Entry Clerk", "Type numbers into our database."],
  ["Virtual Assistant", "Calendars and email."],
  ["Technical Recruiter", "Hire engineers who know React, Python and Node.js."],
  ["Customer Support Engineer", "Answer support tickets about our API."],
  ["Civil Engineer", "Site inspections."],
  ["AI Trainer - Coding", "Rate AI responses to coding questions and write prompts."],
  ["React course video editor", "Cut our lessons."],
  ["Prompt Writer", "Write prompts and rubrics to train AI models."],
  ["Management Consultant", "Strategy for software companies."],
  ["Accountant for a software company", "Month-end close."],
  ["Engineering Manager, Data Platform", "Lead a team of engineers."],
  ["Associate Astrodynamics Engineer", "Mission sequencing, some Python."],
  ["Vice President, Supply Chain Engineering", "Plants and suppliers."],
];
const UNCLEAR: [string, string][] = [
  ["AI Specialist", "Join our growing team."],
  ["Engineer", "We are hiring."],
  ["Contractor needed", "Remote contract, flexible hours, good pay."],
  ["AI Consultant", "Help our clients understand AI."],
  ["Design Engineer", "Join our growing company."],
  ["Technical Expert", "Bring your experience."],
];
const SOFTWARE: [string, string][] = [
  ["Full Stack Engineer", ""],
  ["AI Software Engineer", ""],
  ["Python Developer for restaurant management software", "Our restaurants need it."],
  ["Freelance React website development project", "For our hotel."],
  ["Software Engineer, Insurance Claims", "Insurance, brokers and claims."],
  ["Backend Developer (Education)", "Teachers and students use what you build."],
  ["Senior Software Engineer at a bank", "Loans and accounting."],
  ["Wix to Next.js migration", "Move our site."],
  ["LLM Engineer", ""],
  ["Machine Learning Engineer", ""],
  ["React Native Developer", ""],
  ["iOS Engineer", ""],
  ["DevOps Engineer", ""],
  ["Data Engineer", ""],
  ["Platform Engineer", ""],
  ["Software Architect", ""],
  ["Build an MVP for my booking app", ""],
  ["Next.js site", "Send your work."],
  ["Laravel bug fixes", "A few hours a week."],
  ["Booking app", "We need one for our salon."],
];
const ALL = [...OTHER_WORK, ...UNCLEAR, ...SOFTWARE];
const software = SOFTWARE.map(([t]) => t).sort();
/** This account has a Contractor workspace, so a freelance project belongs there and not among its jobs. */
const regular = software.filter((t) => !/^Freelance/.test(t));

let runAs: typeof import("../lib/tenant").runAs;
let db: typeof import("../lib/db").db;
let store: typeof import("../lib/freelance/store");
let jobs: typeof import("../lib/jobs");
let score: typeof import("../lib/score");
let fresh: typeof import("../lib/freshness");
let me: Tenant;
const spaces = {} as Record<"contractor" | "freelance", Tenant>;

before(async () => {
  const { tenantOf } = await import("../lib/accounts");
  const ws = await import("../lib/workspaces");
  const u = await madeUpPerson("software@example.test");
  me = tenantOf(u);
  for (const mode of ["contractor", "freelance"] as const) spaces[mode] = ws.tenantIn(u, await ws.createFreelanceWorkspace(u.id, { name: mode, mode: mode as WorkspaceMode }));
  ({ runAs } = await import("../lib/tenant"));
  ({ db } = await import("../lib/db"));
  store = await import("../lib/freelance/store");
  jobs = await import("../lib/jobs");
  score = await import("../lib/score");
  fresh = await import("../lib/freshness");
});

const any = { view: "open", cls: "", source: "", age: "all", page: 1 } as const;
const LIST = { tab: "all", q: "", where: "", mode: "", exp: null, days: null, added: null, min: 0, source: "", sort: "new", page: 1 } as const;
const idOf = (title: string) => (db().prepare("SELECT id FROM jobs WHERE title = ?").get(title) as { id: number }).id;
/** Listings as the version before this one left them: every one of them for you. */
const asBefore = {
  jobs: () => db().exec("UPDATE jobs SET verdict = 'fit', verdict_code = NULL, verdict_why = '[]', rule_score = 90, reading_v = 1; DELETE FROM settings WHERE \"key\" = 'jobs_read_by'"),
  work: () => db().exec("UPDATE opportunities SET can = 'yes', why_code = NULL, score = 90; UPDATE settings SET value = '3' WHERE \"key\" = 'match_rules'"),
};
/** Another server, which remembers nothing. */
const forget = async () => {
  const { tenantBag } = await import("../lib/tenant");
  tenantBag<Record<string, unknown>>().__flReadBy = undefined;
  const { invalidateSettings } = await import("../lib/settings");
  invalidateSettings();
  jobs.clearJobCounts();
};

test("client work: only software work is shown, from any source, in any order, on any page, and in the counts", () => {
  for (const mode of ["contractor", "freelance"] as const)
    runAs(spaces[mode], () => {
      // the same from two sources: a fallback is no way around
      store.takeFound(ALL.map(([title, text], i) => listing({ source: i % 2 ? "himalayas" : "remoteok", externalId: `${i}`, title, text, client: `Client ${i}`, employment: mode === "contractor" ? "Contract" : "Freelance", location: "Worldwide", postedAt: iso(Date.now() - (i + 1) * 60_000) })));
      for (const sort of ["new", "fit"] as const) {
        const shown = [1, 2].flatMap((page) => store.listOpportunities({ ...any, sort, page }).rows.map((o) => o.title));
        assert.deepEqual(shown.sort(), software, `${mode}, ${sort}`);
      }
      assert.equal(store.listOpportunities(any).total, SOFTWARE.length, "counted after the filter, so pages are full");
      const n = store.opportunityCounts();
      assert.deepEqual([n.open, n.fresh, n.notOpen, store.toLookAt().count], [SOFTWARE.length, SOFTWARE.length, OTHER_WORK.length + UNCLEAR.length, SOFTWARE.length]);
      assert.equal(store.listOpportunities({ ...any, q: "sales" }).total, 0, "nor by searching");
      // held back, with the reason, where whoever wants to can look
      const why = (title: string) => store.listOpportunities({ ...any, can: "no", q: title }).rows[0];
      assert.equal(why("Autodesk Fusion").whyCode, "profession");
      assert.deepEqual(store.listOpportunities({ ...any, can: "no", why: "unclear" }).rows.map((o) => o.title).sort(), UNCLEAR.map(([t]) => t).sort());
    });
});

test("regular jobs: the same in Latest, best match, search, sources, High fit and what may be written or sent", async () => {
  const { bestJob } = await import("../lib/drafts");
  const { applyToday } = await import("../lib/apply-list");
  runAs(me, () => {
    const c = db();
    const at = iso(Date.now() - HOUR);
    ALL.forEach(([title, text], i) => {
      const co = Number(c.prepare("INSERT INTO companies (key, name, status, created_at, updated_at) VALUES (?, ?, 'new', ?, ?)").run(`c${i}`, `Company ${i}`, at, at).lastInsertRowid);
      c.prepare("INSERT INTO jobs (source, source_id, company_id, title, location, remote, text, apply_url, posted_at, created_at) VALUES (?, ?, ?, ?, 'Worldwide', 'Remote', ?, ?, ?, ?)").run(i % 2 ? "himalayas" : "ashby", `s${i}`, co, title, `Work from anywhere in the world. ${text}`, `https://example.test/apply/${i}`, at, at);
    });
    const done = score.rescoreAll();
    assert.deepEqual([done.for.out, done.for.fit + done.for.review], [ALL.length - regular.length, regular.length]);
    for (const sort of ["new", "match"] as const) assert.deepEqual([1, 2].flatMap((page) => jobs.listJobs({ ...LIST, sort, page } as never).rows.map((r) => r.title)).sort(), regular, sort);
    assert.deepEqual([jobs.jobTabCounts().all, jobs.leftOutCount(), jobs.listJobs({ ...LIST } as never).total], [regular.length, ALL.length - regular.length, regular.length]);
    assert.equal(jobs.listJobs({ ...LIST, q: "tutor" } as never).total, 0);
    for (const [title] of [...OTHER_WORK, ...UNCLEAR]) {
      const row = c.prepare("SELECT * FROM jobs WHERE title = ?").get(title) as never;
      assert.ok(!fresh.mayAct(row) && bestJob([row]) === null, title);
    }
    const today = applyToday().items.map((r) => r.title);
    assert.ok(today.length > 0 && today.every((t) => regular.includes(t)), `the extension's list for today: ${today.join()}`);
  });
});

test("listings an older version let through are shown and counted nowhere until they're sorted again; saved and applied ones stay", async () => {
  await runAs(me, async () => {
    const c = db();
    const mark = (title: string, status: string) => c.prepare("INSERT INTO job_marks (job_id, status, applied_at, updated_at) VALUES (?, ?, ?, ?)").run(idOf(title), status, iso(Date.now()), iso(Date.now()));
    mark("Hospitality Consultant", "saved");
    mark("Online School Tutor", "applied");
    asBefore.jobs();
    await forget();
    assert.equal(fresh.comparedNow(), false);
    assert.deepEqual([jobs.listJobs({ ...LIST } as never).total, jobs.jobTabCounts().all, jobs.sortedJobs().waiting, jobs.sortedJobs().fit], [0, 0, ALL.length, 0]);
    assert.equal(fresh.mayAct({ verdict: "fit" }), false, "and nothing is done with them by itself");
    const tab = (t: string) => jobs.listJobs({ ...LIST, tab: t } as never).rows.map((r) => r.title);
    assert.deepEqual([tab("saved"), tab("applied")], [["Hospitality Consultant"], ["Online School Tutor"]]);
    // the next refresh reads and compares them
    score.rescoreAll();
    await forget();
    assert.equal(fresh.comparedNow(), true);
    assert.equal(jobs.listJobs({ ...LIST } as never).total, regular.length);
    assert.deepEqual([tab("saved"), tab("applied")], [["Hospitality Consultant"], ["Online School Tutor"]], "yours stay yours");
    assert.equal((c.prepare("SELECT COUNT(*) AS n FROM jobs").get() as { n: number }).n, ALL.length, "nothing is deleted");
  });
  runAs(spaces.contractor, () => {
    const saved = (db().prepare("SELECT id FROM opportunities WHERE title = 'Hospitality Consultant'").get() as { id: number }).id;
    store.setOpportunityStatus(saved, "saved");
    asBefore.work();
  });
  await runAs(spaces.contractor, forget);
  runAs(spaces.contractor, () => {
    const n = store.opportunityCounts();
    assert.deepEqual([store.listOpportunities(any).total, n.open, n.notOpen, n.saved, store.toLookAt().count, store.sortedWork().fit], [0, 0, 0, 1, 0, 0]);
    store.byPresentRules();
    assert.deepEqual([store.listOpportunities(any).total, store.listOpportunities({ ...any, view: "saved" }).total], [SOFTWARE.length, 1]);
  });
});

test("an email that waits to go about such a job doesn't go: it waits until the job is sorted again, then comes back with the reason", async () => {
  await runAs(me, async () => {
    const c = db();
    const at = iso(Date.now());
    const draft = (title: string) => Number(c.prepare("INSERT INTO drafts (company_id, job_id, to_email, to_name, subject, body, kind, status, approved_by, created_at, updated_at) SELECT company_id, id, 'x@example.test', 'X', 'Hi', 'Hello', 'first', 'approved', 'auto', ?, ? FROM jobs WHERE title = ?").run(at, at, title).lastInsertRowid);
    const { getPrefs, savePrefs } = await import("../lib/relevance/regular");
    savePrefs({ ...getPrefs(), unsaidYears: true }); // these posts don't say how many years they need, and this person allowed that
    const [bad, good] = [draft("Insurance Sales Representative"), draft("Full Stack Engineer")];
    const statuses = () => [bad, good].map((id) => (c.prepare("SELECT status FROM drafts WHERE id = ?").get(id) as { status: string }).status);
    asBefore.jobs();
    await forget();
    fresh.holdStaleEmails();
    assert.deepEqual(statuses(), ["approved", "approved"], "not given back on an old answer");
    assert.equal((c.prepare(`SELECT COUNT(*) AS n FROM drafts d WHERE d.status = 'approved' AND ${fresh.comparedSql()}`).get() as { n: number }).n, 0, "and neither may go");
    score.rescoreAll();
    await forget();
    fresh.holdStaleEmails();
    assert.deepEqual(statuses(), ["draft", "approved"]);
    assert.match((c.prepare("SELECT error FROM drafts WHERE id = ?").get(bad) as { error: string }).error, /isn't for you/);
  });
});

test("a planned proposal for such a listing comes back before anything is sent", async () => {
  const { sendDue } = await import("../lib/freelance/outbox");
  await runAs(spaces.freelance, async () => {
    const c = db();
    const at = iso(Date.now());
    const o = (c.prepare("SELECT id FROM opportunities WHERE title = 'Lead Generation Specialist'").get() as { id: number }).id;
    const p = Number(c.prepare("INSERT INTO proposals (opportunity_id, channel, to_email, subject, body, status, created_at, updated_at) VALUES (?, 'email', 'x@example.test', 'Hello', 'Made up.', 'draft', ?, ?)").run(o, at, at).lastInsertRowid);
    c.prepare("INSERT INTO proposal_sends (proposal_id, opportunity_id, channel, state, to_email, subject, body, due_at, created_at, updated_at) VALUES (?, ?, 'email', 'scheduled', 'x@example.test', 'Hello', 'Made up.', ?, ?, ?)").run(p, o, iso(Date.now() - HOUR), at, at);
    asBefore.work();
    await forget();
    const r = await sendDue();
    assert.deepEqual([r.sent, r.back], [0, 1]);
    assert.notEqual((c.prepare("SELECT state FROM proposal_sends WHERE proposal_id = ?").get(p) as { state: string }).state, "scheduled");
  });
});

test("whoever chooses another profession, or leaves something out, is asked for exactly that, and only in that workspace", async () => {
  runAs(spaces.freelance, () => {
    store.saveWorkPrefs({ ...store.getWorkPrefs(), field: "sales" });
    store.rescoreOpportunities();
    const shown = store.listOpportunities(any).rows.map((o) => o.title);
    assert.ok(shown.includes("AI-Powered Sales Representative") && !shown.includes("Full Stack Engineer"), shown.join());
  });
  runAs(spaces.contractor, () => assert.equal(store.listOpportunities(any).total, SOFTWARE.length));
  runAs(spaces.contractor, () => {
    store.saveWorkPrefs({ ...store.getWorkPrefs(), leaveWords: ["bank"] });
    store.rescoreOpportunities();
    assert.equal(store.listOpportunities(any).total, SOFTWARE.length - 1);
  });
});

test("machines, purchasing and what's sold before a sale aren't software work, whatever the company says of itself", async () => {
  const { workOf } = await import("../lib/relevance/fields");
  const { levelOf } = await import("../lib/relevance/read").then((m) => ({ levelOf: (title: string) => m.readPost({ title, text: "", location: "" }).level }));
  const US = "We build a software platform with AI, Python and the cloud for warehouses. ";
  const other: [string, string][] = [
    ["Functional Safety & Product Compliance Engineer", `${US}Own safety engineering of our robots: hazard analysis, ISO 13849, CE marking and test laboratories.`],
    ["Sr Engineer- Procurement (R&D)", `${US}Buy mechanical and electrical parts, negotiate with suppliers.`],
    ["Systems Engineering", `${US}Own the integration of a robotic subsystem: motion, sensors, motors, commissioning and FMEA with the manufacturing team.`],
    ["Solutions Engineer", `${US}Produce AutoCAD layouts of robots, conveyors and stations, run site surveys, answer RFPs with Sales.`],
    ["Robot Safety Engineer", ""], ["Purchasing Engineer", ""], ["Warehouse Systems Engineer", ""], ["Pre-Sales Engineer", ""], ["Autodesk CAM Programmer", ""], ["Insurance Sales Developer", ""], ["School Computer Tutor", ""], ["Content Developer", ""],
  ];
  const soft = (title: string, text = "") => workOf({ title, text }).roles.some((r) => r.field === "software");
  for (const [title, text] of other) assert.ok(!soft(title, text), title);
  const ours: [string, string][] = [
    ["Software Engineer, Warehouse Robotics", "Write Python services for our robots, review code, ship features."], ["Software Engineer, Insurance", ""], ["Data Warehouse Engineer", ""], ["AI Safety Engineer", ""], ["Trust and Safety Software Engineer", ""],
    ["Systems Engineer", "You'll write code in Go for our robots' backend, build APIs and review pull requests. Motors, sensors and robots are around you."], ["Solution Architect - Banking", ""], ["Ingénieur logiciel", ""], ["Analytics Engineer - Marketing", ""],
  ];
  for (const [title, text] of ours) assert.ok(soft(title, text), title);
  for (const t of ["Stage - Software Engineer (H/F)", "Stage en développement web", "Stagiaire développeur", "Alternance - Développeur web"]) assert.equal(levelOf(t), "intern", t);
  for (const t of ["Stage Manager", "Software Engineer, early-stage startup", "Multi-stage pipeline engineer"]) assert.notEqual(levelOf(t), "intern", t);
});
