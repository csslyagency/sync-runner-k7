import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Tenant } from "../lib/tenant";
import { DAY, iso, throwawayAccounts } from "./helpers";

/** The one skill a listing says you must have; and of one role put up in several places, the copy that's for you. */
const dir = throwawayAccounts();
const me: Tenant = { userId: 5, email: "a@example.test", name: "A", role: "member", dbUrl: `file:${dir}/a.db`, secretMaterial: "a" };
type M = typeof import("../lib/relevance/must") & typeof import("../lib/relevance/regular") & typeof import("../lib/tenant") & typeof import("../lib/db") & typeof import("../lib/ingest/store") & typeof import("../lib/score") & typeof import("../lib/jobs");
let m: M;
before(async () => {
  m = Object.assign({}, ...(await Promise.all([import("../lib/relevance/must"), import("../lib/relevance/regular"), import("../lib/tenant"), import("../lib/db"), import("../lib/ingest/store"), import("../lib/score"), import("../lib/jobs")]))) as M;
});
const post = (must: string) => `Project Role : Custom Software Engineer Project Role Description : Develop custom software solutions. Must have skills : ${must} Good to have skills : NA Minimum 2 year(s) of experience is required. You build web apps in code.`;

test("the must-have line is read in its own form only", () => {
  assert.equal(m.mustHave(post("Node.js")), "Node.js");
  assert.equal(m.mustHave(post("Python (Programming Language)")), "Python");
  assert.equal(m.mustHave("Must have skills: React.js\nMinimum 3 years"), "React.js");
  for (const none of [post("NA"), "You must have skills in teamwork and a love of food.", "Must have skills: 5+ years of building large systems for many people, with a great deal of care for detail, testing and everything else that we do here. Minimum 3", ""]) assert.equal(m.mustHave(none), "", none.slice(0, 60));
  assert.equal(m.titled("Custom Software Engineer", post("Node.js")), "Custom Software Engineer (Node.js)");
  assert.equal(m.titled("Node.js Developer", post("Node.js")), "Node.js Developer");
  assert.equal(m.titled("Engineer", "Build things."), "Engineer");
});

test("somebody without it isn't shown the job as theirs; general words and an empty profile hold nobody back", () => {
  const who = (headline: string, skills: string[]) => m.seekerFrom({ headline, location: "Pune, India", analysis_json: JSON.stringify({ skills }), preferences_json: JSON.stringify({ roles: ["Full Stack Developer"] }) }, {});
  const full = who("Full Stack Developer", ["React", "Next.js", "Node.js", "TypeScript"]);
  const says = (must: string, me = full) => {
    const j = { title: "Custom Software Engineer", text: post(must), location: "Pune, India", remote: null, source: "workday", posted_at: iso(Date.now() - DAY), salary: null, experience: null } as never;
    const v = m.judgeJob(j, m.readJob(j), me, { companyName: "Giant" });
    return [v.verdict, v.code, v.why[0] ?? ""];
  };
  for (const mine of ["Node.js", "React.js", "JavaScript", "Full Stack Development", "Web Application Development", "Java, Node.js"]) assert.deepEqual(says(mine).slice(0, 2), ["fit", null], mine);
  for (const not of ["Siemens Teamcenter", "Automotive ECU Software", "SAP ABAP", "Java Full Stack Development", "Service Desk Management"]) assert.equal(says(not)[0], "out", not);
  assert.match(says("Siemens Teamcenter")[2] as string, /you must have “Siemens Teamcenter”, which your profile doesn't name/);
  assert.equal(m.lacksMust("Siemens Teamcenter", new Set(), []), false);
  assert.equal(m.lacksMust("Siemens Teamcenter", new Set(), ["teamcenter"]), false, "a skill typed in by hand counts");
});

test("one role in several places: the copy that's for you shows, not a newer one that isn't", () =>
  m.runAs(me, () => {
    const at = Date.now();
    const company_id = m.upsertCompany({ name: "Acme", domain: "acme.example.test", website: "https://acme.example.test" });
    const add = (id: string, title: string, location: string, days: number) => m.upsertJob({ source: "ashby", source_id: id, company_id, title, location, text: "You write React and Node.js code and build APIs with the team. 2+ years of experience.", url: `https://x.example.test/${id}`, posted_at: iso(at - days * DAY), board: "ashby:acme" });
    m.db().prepare("INSERT INTO profile (id, headline, location, updated_at) VALUES (1, 'Full Stack Developer', 'Pune, India', ?) ON CONFLICT(id) DO UPDATE SET headline = excluded.headline, location = excluded.location").run(iso(at));
    const pune = add("pune", "Software Engineer", "Pune, India", 4);
    const austin = add("austin", "Software Engineer", "Austin, TX, United States (on-site)", 1);
    const older = add("older", "Backend Engineer", "Pune, India", 6);
    const newer = add("newer", "Backend Engineer", "Bengaluru, India", 2);
    m.rescoreAll();
    const list = (only = "") => m.listJobs({ tab: "all", q: "", where: "", mode: "", exp: null, days: null, added: null, min: 0, source: "", sort: "new", page: 1, only } as never).rows.map((r) => r.id);
    const verdict = (id: number) => (m.db().prepare("SELECT verdict FROM jobs WHERE id = ?").get(id) as { verdict: string }).verdict;
    assert.deepEqual([verdict(pune), verdict(austin)], ["fit", "out"]);
    assert.deepEqual(list(), [newer, pune], "before, the one in Austin hid the one in Pune");
    assert.ok(!list().includes(older), "two that are both for you: still once, the newer");
    assert.equal(m.jobTabCounts().all, 2, "the number beside the list is the list's");
    // once you've applied to either copy none of them comes back
    m.db().prepare("INSERT INTO job_marks (job_id, status, updated_at) VALUES (?, 'applied', ?)").run(austin, iso(at));
    assert.deepEqual(list(), [newer]);
  }));

test("the list says how many it hides for their age alone", () =>
  m.runAs({ ...me, userId: 6, dbUrl: `file:${dir}/b.db` }, async () => {
    const { saveSettings } = await import("../lib/settings");
    const at = Date.now();
    const company_id = m.upsertCompany({ name: "Acme", domain: "acme.example.test", website: "https://acme.example.test" });
    const add = (id: string, title: string, days: number, location = "Pune, India") => m.upsertJob({ source: "ashby", source_id: id, company_id, title, location, text: "You write React and Node.js code and build APIs with the team. 2+ years of experience.", url: `https://x.example.test/${id}`, posted_at: iso(at - days * DAY), board: "ashby:acme" });
    m.db().prepare("INSERT INTO profile (id, headline, location, updated_at) VALUES (1, 'Full Stack Developer', 'Pune, India', ?) ON CONFLICT(id) DO UPDATE SET headline = excluded.headline, location = excluded.location").run(iso(at));
    add("new", "Software Engineer", 2);
    add("new-old", "Software Engineer", 20); // its newer copy is on the list
    add("old-1", "Backend Engineer", 12);
    add("old-2", "Backend Engineer", 15); // one role, not two
    add("old-3", "Frontend Engineer", 9);
    add("old-abroad", "Platform Engineer", 9, "Austin, TX, United States (on-site)");
    const gone = add("old-applied", "React Engineer", 9);
    m.db().prepare("INSERT INTO job_marks (job_id, status, updated_at) VALUES (?, 'applied', ?)").run(gone, iso(at));
    m.rescoreAll();
    const shown = () => m.listJobs({ tab: "all", q: "", where: "", mode: "", exp: null, days: null, added: null, min: 0, source: "", sort: "new", page: 1 } as never).total;
    assert.deepEqual([shown(), m.olderCount()], [1, 2]);
    saveSettings({ job_max_age_days: 30 });
    m.clearJobCounts();
    assert.deepEqual([shown(), m.olderCount()], [3, 0], "the limit raised, they're on the list");
    saveSettings({ job_max_age_days: 0 });
    m.clearJobCounts();
    assert.equal(m.olderCount(), 0);
  }));
