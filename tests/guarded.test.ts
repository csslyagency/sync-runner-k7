import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import type { Tenant } from "../lib/tenant";
import type { JobRow } from "../lib/types";
import { packReading } from "../lib/relevance/read";
import { NO_WISHES } from "../lib/wishes";
import { DAY, HOUR, iso, madeUpPerson, standInForNext, throwawayAccounts } from "./helpers";

/** What ColdDoor does by itself with a job, whichever way it got in: only with one that's for the person. */

throwawayAccounts();
standInForNext();
let me: Tenant;
let runAs: typeof import("../lib/tenant").runAs;
let db: typeof import("../lib/db").db;
let score: typeof import("../lib/score");
let settings: typeof import("../lib/settings");
let apply: typeof import("../lib/apply-list");
let alerts: typeof import("../lib/alerts");
let regular: typeof import("../lib/relevance/regular");

before(async () => {
  const { tenantOf } = await import("../lib/accounts");
  me = tenantOf(await madeUpPerson("guarded@example.test"));
  ({ runAs } = await import("../lib/tenant"));
  ({ db } = await import("../lib/db"));
  score = await import("../lib/score");
  settings = await import("../lib/settings");
  apply = await import("../lib/apply-list");
  alerts = await import("../lib/alerts");
  regular = await import("../lib/relevance/regular");
  const { getProfile, saveProfile } = await import("../lib/profile");
  const { NO_WISHES } = await import("../lib/wishes");
  runAs(me, () => {
    const p = getProfile();
    saveProfile({ ...p, name: "Test Person", location: "Pune, India", preferences: { ...p.preferences, skills: ["React", "Node.js", "Python"], locations: [], roles: [], relocate_ok: false, wishes: { ...NO_WISHES, titles: ["Software engineer", "Full stack developer"], places: ["India"] } } });
  });
});
beforeEach(() => runAs(me, () => { for (const t of ["job_marks", "job_alerts", "jobs", "companies", "inbox_jobs"]) db().exec(`DELETE FROM ${t}`); settings.deleteSetting("apply_list"); }));

let n = 0;
const WORLD = "Work from anywhere in the world. You'll write code in React, Node.js and Python, review pull requests and design REST APIs.";
/** A job as a source brings it: nobody has compared it yet. */
function arrives(o: Partial<JobRow> & { company?: string } = {}): number {
  const c = db();
  const at = iso(Date.now() - HOUR);
  const co = Number(c.prepare(`INSERT INTO companies ("key", name, created_at, updated_at) VALUES (?, ?, ?, ?)`).run(`g-${++n}`, o.company ?? `Company ${n}`, at, at).lastInsertRowid);
  return Number(
    c.prepare("INSERT INTO jobs (company_id, source, source_id, title, location, remote, text, url, posted_at, created_at, board) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(co, o.source ?? "greenhouse", `g-${n}`, o.title ?? "Software Engineer", o.location ?? "Worldwide", o.remote ?? null, o.text ?? WORLD, `https://example.test/jobs/${n}`, o.posted_at ?? at, at, o.board ?? null).lastInsertRowid,
  );
}
const MIX = () => ({
  fit: arrives(),
  writer: arrives({ title: "Social Studies Assessment Item Writer/Editor (CONTRACT)", text: "Write and edit assessment items. Remote, worldwide." }),
  shut: arrives({ title: "Senior Software Engineer", location: "Remote (US)", text: "US residents only. React, Node.js and Python code." }),
  unsaid: arrives({ title: "Full Stack Developer", location: "Remote", text: "Fully remote. React and Node.js." }),
});
const verdict = (id: number) => (db().prepare("SELECT verdict FROM jobs WHERE id = ?").get(id) as { verdict: string | null }).verdict;

test("compared once, each job knows whether it's for you, and lists, counts and the best score follow", () =>
  runAs(me, () => {
    const j = MIX();
    assert.deepEqual(Object.values(j).map(verdict), [null, null, null, null]);
    score.rescoreAll();
    assert.deepEqual(Object.values(j).map(verdict), ["fit", "out", "out", "review"]);
    const best = db().prepare("SELECT c.best_score AS b, j.verdict FROM companies c JOIN jobs j ON j.company_id = c.id ORDER BY j.id").all() as { b: number | null; verdict: string }[];
    assert.deepEqual(best.map((r) => r.b === null), [false, true, true, false], "a company with nothing for you has no best");
    // a second time writes nothing: the same listing, the same answer
    assert.equal(score.rescoreAll().jobs, 0);
  }));

test("a listing that changed is read again; the same listing isn't", async () => {
  const { upsertJob } = await import("../lib/ingest/store");
  runAs(me, () => {
    const id = arrives({ source: "lever" as JobRow["source"] });
    score.rescoreAll();
    assert.equal(verdict(id), "fit");
    const row = db().prepare("SELECT * FROM jobs WHERE id = ?").get(id) as JobRow;
    const again = { source: row.source, source_id: row.source_id, company_id: row.company_id, title: row.title!, location: row.location, text: row.text, url: row.url } as Parameters<typeof upsertJob>[0];
    upsertJob(again);
    assert.equal((db().prepare("SELECT reading_v FROM jobs WHERE id = ?").get(id) as JobRow).reading_v !== null, true, "nothing changed");
    upsertJob({ ...again, text: `${row.text} Candidates must reside in the United States.` });
    assert.equal((db().prepare("SELECT reading_v FROM jobs WHERE id = ?").get(id) as JobRow).reading_v, null);
    score.rescoreAll();
    assert.equal(verdict(id), "out", "it now says US only");
  });
});

test("today's apply list has what's for you and what you saved, nothing else", () =>
  runAs(me, () => {
    const j = MIX();
    score.rescoreAll();
    assert.deepEqual(apply.applyToday().items.map((i) => i.id), [j.fit]);
    db().prepare("INSERT INTO job_marks (job_id, status, updated_at) VALUES (?, 'saved', ?)").run(j.unsaid, iso(Date.now()));
    settings.deleteSetting("apply_list");
    assert.deepEqual(apply.applyToday().items.map((i) => i.id).sort(), [j.fit, j.unsaid].sort());
    // it turned out to be US only after it was put on the list
    db().prepare("UPDATE jobs SET text = 'US residents only. React code.', location = 'Remote (US)', reading_v = NULL WHERE id = ?").run(j.fit);
    score.rescoreAll();
    assert.deepEqual(apply.applyToday().items.map((i) => i.id), [j.unsaid]);
  }));

test("Telegram: only roles that are for you; one to check only from a company you watch, and it says what to check", async () => {
  const sent: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (_u: string, o: RequestInit) => {
    sent.push(JSON.parse(String(o.body)).text);
    return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const { setSecret } = await import("../lib/secrets");
    await runAs(me, async () => {
      setSecret("telegram_bot_token", `123456:${"a".repeat(35)}`);
      settings.putSetting("telegram_chat_id", "42");
      settings.putSetting("job_alerts", JSON.stringify({ ...alerts.DEFAULT_ALERTS, on: true, everywhere: true, since: iso(Date.now() - DAY), skipSenior: false, minYears: 0, maxYears: 40 }));
      db().prepare("INSERT OR IGNORE INTO watched_boards (provider, slug, name, added_at) VALUES ('greenhouse', 'watched', 'Watched', ?)").run(iso(Date.now()));
      const j = MIX();
      const watched = arrives({ title: "Backend Engineer", location: "Remote", text: "Fully remote. Node.js and Python.", board: "greenhouse:watched", company: "Watched" });
      // before anything was compared: nothing goes
      await alerts.runJobAlerts();
      assert.equal(sent.length, 0);
      score.rescoreAll();
      await alerts.runJobAlerts();
      assert.equal(sent.length, 2, sent.join("\n---\n"));
      assert.ok(sent.some((t) => t.includes(`/jobs/${j.fit}`)) && sent.some((t) => t.includes(`/jobs/${watched}`)));
      assert.match(sent.find((t) => t.includes(`/jobs/${watched}`))!, /Check first: Remote, and the post doesn't say where you may be/);
      assert.equal((await alerts.runJobAlerts()).sent, 0, "each once");
    });
  } finally {
    globalThis.fetch = real;
  }
});

test("a town elsewhere beside “remote” is one to ask about, not to be called for", () => {
  const at = (location: string) => {
    const r = regular.readJob({ title: "Software Engineer", location, remote: "Remote", text: "", experience: null });
    return { verdict: "review" as const, reading: packReading(r) };
  };
  assert.deepEqual(["Remote - Toronto", "Remote - CA; Remote - Chicago", "Remote"].map((l) => alerts.worthTelling(at(l), true)), [false, false, true]);
  assert.equal(alerts.worthTelling(at("Remote"), false), false, "one to check only from a company you watch");
  assert.equal(alerts.worthTelling({ verdict: "fit", reading: null }, false), true);
  assert.equal(alerts.worthTelling({ verdict: "out", reading: null }, true), false);
});

test("the switch for listings that don't say who may apply covers those, never one that names another place", () => {
  const who = (unsure: boolean) =>
    regular.seekerFrom({ headline: "", location: "Pune, India", analysis_json: null, preferences_json: JSON.stringify({ wishes: { ...NO_WISHES, titles: ["Software engineer"], places: ["India"] } }) }, JSON.stringify({ unsure }));
  const verdict = (location: string, unsure: boolean) => {
    const j = { source: "greenhouse", title: "Software Engineer", location, remote: "Remote", text: "Build our product.", experience: null, salary: null, posted_at: iso(Date.now()), contact_emails: null, apply_url: "https://example.test/a", url: null } as unknown as JobRow;
    return regular.judgeJob(j, regular.readJob(j), who(unsure)).verdict;
  };
  assert.deepEqual(
    ["Remote", "Remote - Toronto", "Remote - US", "Remote, worldwide"].map((l) => [l, verdict(l, false), verdict(l, true)]),
    [["Remote", "review", "fit"], ["Remote - Toronto", "review", "review"], ["Remote - US", "out", "out"], ["Remote, worldwide", "fit", "fit"]],
  );
});

test("a company that just raised money: written to unless every role it lists isn't for you", () =>
  runAs(me, async () => {
    const { nextCompaniesToDraft } = await import("../lib/drafts");
    const c = db();
    const at = iso(Date.now());
    const company = (name: string, roles: ["fit" | "review" | "out", number][]) => {
      const id = Number(c.prepare("INSERT INTO companies (key, name, status, funded_at, created_at, updated_at) VALUES (?, ?, 'new', ?, ?, ?)").run(`raised-${name}`, name, iso(Date.now() - 5 * DAY), at, at).lastInsertRowid);
      c.prepare("INSERT INTO people (company_id, full_name, email, email_status, is_founder) VALUES (?, 'Test Founder', ?, 'site', 1)").run(id, `${name}@example.test`);
      roles.forEach(([verdict, days], i) => c.prepare("INSERT INTO jobs (source, source_id, company_id, title, verdict, rule_score, posted_at, created_at) VALUES ('hn', ?, ?, 'Role', ?, 40, ?, ?)").run(`${name}-${i}`, id, verdict, iso(Date.now() - days * DAY), at));
      return id;
    };
    const silent = company("silent", []);
    const oldFit = company("old-fit", [["fit", 60], ["out", 2]]);
    const notYours = company("not-yours", [["out", 2], ["out", 40]]);
    const unsure = company("unsure", [["review", 2]]);
    const next = new Set(nextCompaniesToDraft(50));
    assert.deepEqual([silent, oldFit, notYours, unsure].map((id) => next.has(id)), [true, true, false, false]);
  }));

test("jobs from LinkedIn's alert emails are compared too, by the little an alert says", async () => {
  const { inboxJobs, saveAlertJobs } = await import("../lib/linkedin-alerts");
  runAs(me, () => {
    const job = (extId: string, title: string, location: string) => ({ extId, title, company: "Acme", location, url: `https://www.linkedin.com/jobs/view/${extId}/` });
    saveAlertJobs([job("1", "Software Engineer", "Pune, Maharashtra, India (Hybrid)"), job("2", "Content Writer", "India (Remote)"), job("3", "Full Stack Developer", "Austin, TX (On-site)"), job("4", "Software Engineer", "Remote")], iso(Date.now()));
    const by = new Map(inboxJobs().map((j) => [j.title + j.location, j]));
    const at = (k: string) => [...by.entries()].find(([x]) => x.startsWith(k))![1];
    assert.equal(at("Software EngineerPune").out, null);
    assert.match(at("Content Writer").out!, /writing and editing/);
    assert.match(at("Full Stack Developer").out!, /On site in/);
    assert.match(at("Software EngineerRemote").check!, /doesn't say where you may be/);
  });
});

test("preferences belong to one account, and changing them changes the answer for what's already there, only here", async () => {
  const { tenantOf } = await import("../lib/accounts");
  const other = tenantOf(await madeUpPerson("guarded-two@example.test"));
  const ids = runAs(me, () => MIX());
  runAs(me, () => score.rescoreAll());
  runAs(other, () => {
    assert.deepEqual(regular.getPrefs(), (regular.savePrefs({ ...regular.getPrefs(), mode: "broad" }), { ...regular.getPrefs(), mode: "strict" }));
    assert.equal(regular.getPrefs().mode, "broad");
  });
  runAs(me, () => {
    assert.equal(regular.getPrefs().mode, "strict");
    regular.savePrefs({ ...regular.getPrefs(), also: ["writing"], home: "United States" });
    score.rescoreAll();
    assert.deepEqual([verdict(ids.shut), verdict(ids.writer)], ["fit", "review"], "they said they live there, and that writing is fine; it's contract work, so it's theirs to decide on");
    regular.savePrefs({ ...regular.getPrefs(), also: [], home: "" });
  });
});

test("the day's list: a site that wants you there in person is marked, at most a quarter of the list, and never in the automatic run", () =>
  runAs(me, () => {
    const at = (id: number, url: string) => (db().prepare("UPDATE jobs SET url = ?, apply_url = ? WHERE id = ?").run(url, url, id), id);
    const open = Array.from({ length: 6 }, (_, i) => at(arrives(), `https://boards.greenhouse.io/madeup${i}/jobs/${1000 + i}`));
    const press = at(arrives(), "https://ats.rippling.com/made-up/jobs/1");
    // the newest, so each would come first
    const hand = Array.from({ length: 6 }, (_, i) => at(arrives(), `https://himalayas.app/companies/made-up-${i}/jobs/engineer`));
    score.rescoreAll();
    apply.setApplyPerDay(8);
    settings.deleteSetting("apply_list");
    const items = apply.applyToday().items;
    assert.equal(items.length, 8);
    const by = (k: string) => items.filter((i) => i.fills === k).map((i) => i.id);
    assert.equal(by("no").length, 2, "two of eight, though six are as good");
    assert.ok(by("no").every((id) => hand.includes(id)) && items.filter((i) => i.fills === "no").every((i) => /signed in there/.test(i.yourself ?? "")));
    assert.ok(by("list").every((id) => open.includes(id)) && by("press").every((id) => id === press));
    const next = apply.nextOnApplyList([]);
    assert.ok(next && next.fills !== "no", "the extension's Next job is one it can fill");
    // with nothing else left, the list is filled up with them
    assert.equal(apply.addToApplyToday(20), 5);
    assert.equal(apply.applyToday().items.length, 13);
    apply.setApplyPerDay(10);
  }));

test("a day's list asked for before the jobs are compared stays open, and fills once they are", () =>
  runAs(me, () => {
    arrives();
    arrives();
    settings.putSetting("compare_due", `${new Date().toISOString()} x`);
    settings.deleteSetting("apply_list");
    assert.equal(apply.applyToday().items.length, 0);
    assert.equal(settings.setting("apply_list"), null, "nothing is settled for the day");
    settings.deleteSetting("compare_due");
    score.rescoreAll();
    // also one that an earlier version had settled as empty
    settings.putSetting("apply_list", JSON.stringify({ day: apply.applyToday().day, ids: [] }));
    assert.equal(apply.applyToday().items.length, 2);
  }));
