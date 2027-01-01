import assert from "node:assert/strict";
import path from "node:path";
import { before, mock, test } from "node:test";
import type { RefreshOptions } from "../lib/refresh";
import type { Tenant } from "../lib/tenant";
import { DAY, HOUR, iso, throwawayAccounts } from "./helpers";

// The scheduled refresh over three made-up accounts, with made-up jobs instead of real sources.
const dir = throwawayAccounts();
process.env.FOUNDERLINE_CATALOG_WORK = path.join(dir, "work", "catalog-work.db");
const accounts = import("../lib/accounts");
const refresh = import("../lib/refresh");
const store = import("../lib/ingest/store");
const tenant = import("../lib/tenant");
const dbm = import("../lib/db");

const urls = ["a", "b", "c"].map((n) => `file:${dir}/${n}.db`);
const lines: string[] = [];
type Collect = NonNullable<RefreshOptions["collect"]>;

/** A made-up source that finds these jobs. */
const finds = (...ids: string[]): Collect => async (_log, sources, { onSource } = {}) => {
  const { upsertCompany, upsertJob } = await store;
  for (const id of ids) {
    const company_id = upsertCompany({ name: `Company ${id}`, website: `https://${id}.example.test`, domain: `${id}.example.test` });
    upsertJob({ source: "ashby", source_id: id, company_id, title: `Software engineer ${id}`, location: "Remote", remote: "Remote", visa: null, salary: null, experience: null, url: `https://${id}.example.test/job`, apply_url: null, text: "Build things with TypeScript.", posted_at: iso(Date.now() - HOUR), contact_emails: [], poster: null, board: `ashby:${id}` } as never);
  }
  onSource?.({ source: sources![0], startedAt: Date.now(), ms: 1, count: ids.length });
  return `Made-up: ${ids.length} jobs`;
};
/** A made-up source that doesn't list these any more. */
const closes = (...ids: string[]): Collect => async (_log, sources, { onSource } = {}) => {
  const { db } = await dbm;
  for (const id of ids) db().prepare("UPDATE jobs SET closed_at = ? WHERE source_id = ?").run(iso(Date.now()), id);
  onSource?.({ source: sources![0], startedAt: Date.now(), ms: 1, count: 1 });
  return `Made-up: ${ids.length} closed`;
};
const run = async (o: RefreshOptions) => {
  lines.length = 0;
  const { refreshAll } = await refresh;
  return refreshAll({ log: (l) => void lines.push(l), lookUp: { sites: async () => [], emails: async () => 0 }, sources: ["boards"], ...o });
};
const jobsOf = async (i: number): Promise<string[]> => {
  const { listUsers, tenantOf } = await accounts;
  const { runAs } = await tenant;
  const { db } = await dbm;
  const u = { ...listUsers()[i], db_url: urls[i] };
  return runAs(tenantOf(u), () => (db().prepare("SELECT source_id FROM jobs WHERE closed_at IS NULL ORDER BY source_id").all() as { source_id: string }[]).map((r) => r.source_id));
};
const home = async (sql: string, ...args: unknown[]) => (await accounts).homeDb().prepare(sql).run(...(args as never[]));

/** What the catalogue has on record about today's full refresh. */
const fullToday = async (...was: string[]) => {
  const { runAs } = await tenant;
  const { db } = await dbm;
  runAs({ userId: 0, email: "c", name: "c", role: "admin", dbUrl: process.env.FOUNDERLINE_CATALOG_DB_URL!, secretMaterial: "c" }, () => {
    db().exec("DELETE FROM runs WHERE kind = 'full' OR message LIKE 'full%'");
    for (const s of was) db().prepare("INSERT INTO runs (kind, status, message, started_at) VALUES ('full', ?, 'Full refresh', ?)").run(s, iso(Date.now()));
  });
};

/** What's then done to the catalogue by hand was done by a run of an earlier version: that leaves its line among the runs, and knows nothing of a kept copy. */
const byAnEarlierVersion = async () => {
  const { runAs } = await tenant;
  const { db } = await dbm;
  runAs({ userId: 0, email: "c", name: "c", role: "admin", dbUrl: process.env.FOUNDERLINE_CATALOG_DB_URL!, secretMaterial: "c" }, () =>
    db().prepare("INSERT INTO runs (kind, status, message, started_at) VALUES ('ingest', 'done', 'an earlier version', ?)").run(iso(Date.now() - 3 * HOUR)));
};

before(async () => {
  for (const [i, url] of urls.entries())
    await home("INSERT INTO users (email, name, role, password_hash, db_name, db_url, created_at) VALUES (?, ?, ?, 'none$google', ?, ?, ?)", `p${i}@example.test`, `Person ${i}`, i ? "member" : "admin", `fl-u-test${i}`, url, iso(Date.now()));
  // the databases exist already, as they do for real accounts
  const { listUsers, tenantOf } = await accounts;
  const { runAs } = await tenant;
  const { db } = await dbm;
  for (const u of listUsers()) runAs(tenantOf(u), () => db());
  runAs({ userId: 0, email: "c", name: "c", role: "admin", dbUrl: process.env.FOUNDERLINE_CATALOG_DB_URL!, secretMaterial: "c" }, () => db());
});

test("every account gets what the run found", async () => {
  const r = await run({ collect: finds("j1", "j2") });
  assert.deepEqual([r.status, r.accounts, r.jobs], ["done", { total: 3, updated: 3, failed: 0 }, 2]);
  for (const i of [0, 1, 2]) assert.deepEqual(await jobsOf(i), ["j1", "j2"]);
});

test("an account whose database is away misses nothing: it catches up from its checkpoint", async () => {
  await home("UPDATE users SET db_url = 'http://127.0.0.1:9/gone' WHERE id = 2");
  const r = await run({ collect: finds("j3") });
  assert.deepEqual([r.status, r.accounts], ["partial", { total: 3, updated: 2, failed: 1 }]);
  assert.deepEqual(await jobsOf(0), ["j1", "j2", "j3"]);
  assert.deepEqual(await jobsOf(1), ["j1", "j2"]);
  assert.ok(lines.some((l) => l === "Account #2: failed (connection); it catches up next time"), lines.join("\n"));
  await home("UPDATE users SET db_url = ? WHERE id = 2", urls[1]);
  await home("UPDATE account_feeds SET filled_at = ?", iso(Date.now())); // so it isn't the daily look that mends it
  const next = await run({ collect: finds() });
  assert.equal(next.accounts.updated, 3);
  assert.deepEqual(await jobsOf(1), ["j1", "j2", "j3"]);
  assert.ok(lines.some((l) => /Account #2: 1 job .*1 earlier run caught up/.test(l)), lines.join("\n"));
});

test("an account that was away when a job closed learns of it once it's back", async () => {
  const { runAs } = await tenant;
  const { db } = await dbm;
  await run({ collect: finds("k1", "k2") });
  await home("UPDATE users SET db_url = 'http://127.0.0.1:9/gone' WHERE id = 2");
  await run({ collect: closes("k1"), patienceMs: 1 });
  await home("UPDATE users SET db_url = ? WHERE id = 2", urls[1]);
  await home("UPDATE account_feeds SET filled_at = ?", iso(Date.now())); // so it isn't the daily look that mends it
  assert.deepEqual([(await jobsOf(0)).includes("k1"), (await jobsOf(1)).includes("k1")], [false, true]);
  await run({ collect: finds() });
  assert.ok(!(await jobsOf(1)).includes("k1") && (await jobsOf(1)).includes("k2"), "caught up from its checkpoint");
  // …and the daily look mends one that slipped through
  const { listUsers, tenantOf } = await accounts;
  runAs(tenantOf(listUsers()[1]), () => db().exec("UPDATE jobs SET closed_at = NULL WHERE source_id = 'k1'"));
  await home("UPDATE account_feeds SET filled_at = ?", iso(Date.now() - 2 * DAY));
  await run({ collect: finds() });
  assert.ok(!(await jobsOf(1)).includes("k1"), lines.join("\n"));
});

test("a quick run that leaves the accounts for later loses nothing either", async () => {
  process.env.FOUNDERLINE_READ_BUDGET = "0"; // this month's reads are used up
  process.env.FOUNDERLINE_SKIP_IF_RECENT_MIN = "0";
  await fullToday("done");
  try {
    const quick = await run({ fast: true, sources: [], collect: finds("j4") });
    assert.equal(quick.accounts.updated, 0);
    assert.match(quick.message, /accounts at the next 3-hourly pass \(to save database reads\)/);
    assert.ok(!(await jobsOf(0)).includes("j4"));
    await run({ collect: finds() });
    for (const i of [0, 1, 2]) assert.ok((await jobsOf(i)).includes("j4"), `account ${i}`);
  } finally {
    delete process.env.FOUNDERLINE_READ_BUDGET;
    delete process.env.FOUNDERLINE_SKIP_IF_RECENT_MIN;
  }
});

test("an account nobody opens, that does nothing by itself, is brought up to date every six hours, and loses nothing", async () => {
  process.env.FOUNDERLINE_SKIP_IF_RECENT_MIN = "0";
  const { runAs } = await tenant;
  const { db } = await dbm;
  const { listUsers, tenantOf, setAppSetting } = await accounts;
  const [, two, three] = listUsers();
  const says = (u: typeof two, message: string) => runAs(tenantOf(u), () => db().prepare("INSERT INTO runs (kind, status, message, started_at) VALUES ('autopilot', 'done', ?, ?)").run(message, iso(Date.now())));
  try {
    await run({ collect: finds("q0") });
    // both away for five days: one's autopilot has nothing to write with, the other's works
    for (const u of [two, three]) setAppSetting(`seen:${u.id}`, iso(Date.now() - 5 * DAY));
    says(two, "Gemini isn't connected, so no emails were written");
    says(three, "3 drafts written");
    const r = await run({ collect: finds("q1") });
    assert.deepEqual([r.status, r.accounts], ["done", { total: 2, updated: 2, failed: 0 }], lines.join("\n"));
    assert.deepEqual(await Promise.all([0, 1, 2].map(async (i) => (await jobsOf(i)).includes("q1"))), [true, false, true]);
    // Telegram alerts of theirs don't wait
    runAs(tenantOf(two), () => db().prepare("INSERT INTO settings (\"key\", value) VALUES ('telegram_chat_id', '5')").run());
    await run({ collect: finds("q2") });
    assert.ok((await jobsOf(1)).includes("q1") && (await jobsOf(1)).includes("q2"), "and what it missed came along");
    runAs(tenantOf(two), () => db().exec("DELETE FROM settings WHERE \"key\" = 'telegram_chat_id'"));
    // six hours on it has its turn; and right away once somebody opens it
    await run({ collect: finds("q3") });
    assert.ok(!(await jobsOf(1)).includes("q3"));
    await home("UPDATE account_feeds SET checked_at = ? WHERE user_id = ?", iso(Date.now() - 6 * HOUR), two.id);
    await run({ collect: finds() });
    assert.ok((await jobsOf(1)).includes("q3"));
    setAppSetting(`seen:${two.id}`, iso(Date.now()));
    await run({ collect: finds("q4") });
    assert.ok((await jobsOf(1)).includes("q4"));
  } finally {
    delete process.env.FOUNDERLINE_SKIP_IF_RECENT_MIN;
  }
});

test("the day's full refresh keeps its time: the first run that comes by does it, and GitHub's late one has nothing left to do", async () => {
  process.env.FOUNDERLINE_SKIP_IF_RECENT_MIN = "0";
  const asked: string[][] = [];
  const watch: Collect = async (log, sources, o) => (asked.push([...sources!]), finds("day")(log, sources, o));
  const isFull = () => asked.at(-1)!.includes("ats");
  try {
    await fullToday();
    assert.match((await run({ fast: true, sources: [], collect: watch })).message, /^full/);
    assert.ok(isFull() && lines.some((l) => /Today's full refresh is due/.test(l)));
    assert.match((await run({ fast: true, sources: [], collect: watch })).message, /^fast/);
    assert.ok(!isFull(), "once a day");
    process.env.GITHUB_EVENT_NAME = "schedule";
    assert.match((await run({ sources: [], collect: watch })).message, /^fast/, "the late one is a quick look");
    // one that failed is tried again, three times at most
    delete process.env.GITHUB_EVENT_NAME;
    await fullToday("failed", "failed");
    await run({ fast: true, sources: [], collect: watch });
    assert.ok(isFull());
    await fullToday("failed", "failed", "failed");
    await run({ fast: true, sources: [], collect: watch });
    assert.ok(!isFull());
  } finally {
    delete process.env.GITHUB_EVENT_NAME;
    delete process.env.FOUNDERLINE_SKIP_IF_RECENT_MIN;
  }
});

test("a killed run doesn't block the next one, and two never overlap", async () => {
  const { takeLease } = await import("../lib/scheduler");
  const held = takeLease("jobs-refresh", HOUR)!;
  assert.equal((await run({ collect: finds("never") })).status, "skipped");
  await home("UPDATE leases SET expires_at = ? WHERE name = 'jobs-refresh'", iso(Date.now() - 1)); // its worker was killed
  assert.equal((await run({ collect: finds("j5") })).status, "done");
  assert.ok((await jobsOf(2)).includes("j5"));
  held.release();
});

test("once a day an account gets the open jobs it hasn't got; the rest of it stays as it is", async () => {
  const { runAs } = await tenant;
  const { db } = await dbm;
  const { listUsers, tenantOf } = await accounts;
  const me = tenantOf(listUsers()[0]);
  runAs(me, () => {
    db().exec("DELETE FROM jobs WHERE source_id = 'j2'");
    db().exec(`UPDATE companies SET status = 'shortlisted', website = 'https://mine.example.test' WHERE name = 'Company j1'`);
  });
  await home("UPDATE account_feeds SET filled_at = ?", iso(Date.now() - 2 * DAY));
  await run({ collect: finds() });
  assert.ok((await jobsOf(0)).includes("j2"));
  assert.ok(lines.some((l) => /Account #1: .*1 missing jobs filled in/.test(l)), lines.join("\n"));
  const mine = runAs(me, () => db().prepare("SELECT status, website FROM companies WHERE name = 'Company j1'").get()) as { status: string; website: string };
  assert.deepEqual([mine.status, mine.website], ["shortlisted", "https://mine.example.test"]);
});

test("one source's trouble doesn't stop the others", async () => {
  const { refreshStartups } = await import("../lib/ingest");
  const { sourceHealth, recentRuns } = await import("../lib/scheduler");
  // the guard blocks the real site, so Hacker News can't be read here; the job APIs have no keys and answer at once
  const r = await run({ sources: ["funding", "apis"], collect: refreshStartups });
  assert.equal(r.accounts.updated, 3);
  assert.ok(sourceHealth("jobs").has("apis"));
  const failing: Collect = async (log, sources, o) => refreshStartups(log, sources, o);
  await assert.rejects(run({ sources: ["hn"], collect: failing }), /No source could be read/);
  assert.equal(sourceHealth("jobs").get("hn")?.failures, 1, "noted, so the Health page shows it and it rests");
  const last = recentRuns("jobs")[0];
  assert.deepEqual([last.status, last.finished_at !== null], ["failed", true]);
});

test("what a listing says of itself is read once, in the catalogue; new rules send only what's worked out from it", async () => {
  await run({ collect: finds("r1") });
  const { listUsers, tenantOf } = await accounts;
  const { runAs } = await tenant;
  const { db } = await dbm;
  const { READING } = await import("../lib/relevance/read");
  const person = tenantOf({ ...listUsers()[0], db_url: urls[0] });
  const catalogue = { userId: 0, email: "c", name: "c", role: "admin" as const, dbUrl: process.env.FOUNDERLINE_CATALOG_DB_URL!, secretMaterial: "c" };
  const row = (sql = "SELECT reading, reading_v, verdict, text FROM jobs WHERE source_id = 'r1'") => db().prepare(sql).get() as { reading: string; reading_v: number; verdict: string | null; text: string };
  const there = runAs(catalogue, () => row());
  assert.equal(there.reading_v, READING);
  assert.equal(there.verdict, null, "the catalogue is nobody's: it compares nothing");
  const mine = runAs(person, () => row());
  assert.deepEqual([mine.reading, mine.reading_v], [there.reading, READING]);
  assert.ok(mine.verdict, "compared for its owner");
  // a new version of the rules: every listing is read again, and only that travels
  await byAnEarlierVersion();
  for (const t of [catalogue, person]) runAs(t, () => db().prepare("UPDATE jobs SET reading = NULL, reading_v = 0, verdict = NULL").run());
  await run({ collect: finds("r1") });
  assert.match(lines.join("\n"), /Read what \d+ new or changed listings say of themselves/);
  assert.match(lines.join("\n"), /\d+ rows only compared again/);
  const again = runAs(person, () => row());
  assert.deepEqual([again.reading, again.reading_v, Boolean(again.verdict), again.text], [there.reading, READING, true, there.text]);
});

// ---------------------------------------------------------------- the first run after a release, and a way back

const CATALOGUE = () => ({ userId: 0, email: "c", name: "c", role: "admin" as const, dbUrl: process.env.FOUNDERLINE_CATALOG_DB_URL!, secretMaterial: "c" });
const personOf = async (i: number) => {
  const { listUsers, tenantOf } = await accounts;
  return tenantOf({ ...listUsers()[i], db_url: urls[i] });
};
/** The job as it's kept in one database. */
const kept = async (t: Tenant, id: string) => {
  const { db } = await dbm;
  return (await tenant).runAs(t, () => db().prepare("SELECT title, text, reading, reading_v, verdict, verdict_code FROM jobs WHERE source_id = ?").get(id)) as { title: string; text: string; reading: string | null; reading_v: number | null; verdict: string | null; verdict_code: string | null };
};

/** Something that happens while everybody's copy is with the refresh, right before they go back. */
const beforeItGoesBack = (then: () => void) => (line: string) => {
  lines.push(line);
  if (/^Emails: looked up/.test(line)) then();
};

test("a catalogue and an account nobody opened since the release are brought up to date before anything is read from them", async () => {
  const { runAs } = await tenant;
  const { db, forgetConnection } = await dbm;
  const [catalogue, third] = [CATALOGUE(), await personOf(2)];
  await byAnEarlierVersion();
  for (const t of [catalogue, third]) {
    // as the version before this one left it
    runAs(t, () => {
      db().exec("DROP INDEX idx_jobs_verdict; DROP INDEX idx_jobs_same_kind; DROP INDEX idx_jobs_newest; DROP INDEX idx_jobs_counted; DROP TABLE watched_companies;");
      for (const c of ["reading", "reading_v", "reading_of", "verdict", "verdict_why", "verdict_code", "fit_parts", "ai_reading", "access", "from_country"]) db().exec(`ALTER TABLE jobs DROP COLUMN ${c}`);
      db().exec(`UPDATE settings SET value = '20' WHERE "key" = 'schema_version'`);
    });
    forgetConnection(t);
    (globalThis as unknown as { __flSchemaOk: Set<string> }).__flSchemaOk.delete(t.dbUrl); // a new process has checked nothing yet
  }
  const r = await run({ collect: finds("u1") });
  assert.deepEqual([r.status, r.accounts.updated], ["done", 3], lines.join("\n"));
  for (const t of [catalogue, third]) assert.ok((await kept(t, "u1")).reading, t.name);
  assert.ok((await kept(third, "u1")).verdict, "compared for its owner");
  const old = await kept(third, "j1");
  assert.ok(old.reading && old.verdict && old.text === (await kept(catalogue, "j1")).text, "and so are the jobs from before, with nothing of theirs lost");
});

test("a listing changed by a version that knows nothing of readings is read again", async () => {
  const { runAs } = await tenant;
  const { db } = await dbm;
  const before = await kept(CATALOGUE(), "u1");
  await byAnEarlierVersion();
  runAs(CATALOGUE(), () => db().prepare("UPDATE jobs SET text = 'You must live in Canada. TypeScript code.' WHERE source_id = 'u1'").run()); // it leaves the reading as it was
  await run({ collect: finds() });
  const after = await kept(CATALOGUE(), "u1");
  assert.notEqual(after.reading, before.reading);
  assert.match(after.reading!, /CA/);
  assert.equal((await kept(await personOf(0), "u1")).reading, after.reading, "for everybody");
});

test("preferences changed while the refresh is at work are the ones its jobs are compared by", async () => {
  const { runAs } = await tenant;
  const { db } = await dbm;
  const { getPrefs, savePrefs } = await import("../lib/relevance/regular");
  const me = await personOf(0);
  const leaveOut = (...leaveWords: string[]) => runAs(me, () => savePrefs({ ...getPrefs(), leaveWords }));
  leaveOut("sales");
  await run({ collect: finds("p0") });
  assert.notEqual((await kept(me, "p0")).verdict, "out");
  // while their copy is with the refresh, before it goes back
  await run({ collect: finds("p1"), log: beforeItGoesBack(() => leaveOut("engineer")) });
  assert.deepEqual([(await kept(me, "p1")).verdict, (await kept(me, "p0")).verdict], ["out", "out"], "engineers' jobs are left out now, the new one too");
  // …and while it's going back: the new job's arrival changes them
  leaveOut("sales");
  runAs(me, () => {
    const changed = JSON.stringify({ ...getPrefs(), leaveWords: ["engineer"] }).replace(/'/g, "''");
    db().exec(`CREATE TRIGGER meanwhile AFTER INSERT ON jobs BEGIN UPDATE settings SET value = '${changed}' WHERE "key" = 'opportunity_prefs'; END`);
  });
  await run({ collect: finds("p2") });
  runAs(me, () => db().exec("DROP TRIGGER meanwhile"));
  assert.deepEqual(runAs(me, () => getPrefs().leaveWords), ["engineer"]);
  assert.equal((await kept(me, "p2")).verdict, "out");
  leaveOut();
});

test("a listing that changed there meanwhile keeps its own words and waits to be read; the others get what was worked out", async () => {
  const { runAs } = await tenant;
  const { db } = await dbm;
  const me = await personOf(1);
  runAs(me, () => db().prepare("UPDATE jobs SET rule_reasons = NULL WHERE source_id IN ('j1', 'j3')").run()); // so both have something to be sent
  const now = "Only for residents of Canada. TypeScript code, written with care.";
  const change = () => runAs(me, () => void db().prepare("UPDATE jobs SET text = ?, reading_v = NULL, verdict = NULL WHERE source_id = 'j1'").run(now)); // as "Check now" leaves it
  await run({ collect: finds(), log: beforeItGoesBack(change) });
  const [j1, j3] = [await kept(me, "j1"), await kept(me, "j3")];
  assert.deepEqual([j1.text, j1.reading_v, j1.verdict], [now, null, null]);
  assert.ok(j3.reading_v && j3.verdict);
});

test("thousands of jobs travel in requests of a modest size, and every one arrives once", async () => {
  const { runAs } = await tenant;
  const { db } = await dbm;
  const { pullToWorkCopy, pushFromWorkCopy } = await import("../lib/sync");
  const { createClient } = await import("@libsql/client");
  const me = await personOf(1);
  const text = "TypeScript code, written with care. ".repeat(20);
  runAs(me, () => {
    const c = db();
    const company = (c.prepare("SELECT id FROM companies LIMIT 1").get() as { id: number }).id;
    const add = c.prepare("INSERT INTO jobs (source, source_id, company_id, title, text, created_at) VALUES ('ashby', ?, ?, 'Engineer', ?, ?)");
    c.transaction(() => { for (let i = 0; i < 2600; i++) add.run(`many-${i}`, company, text, iso(Date.now())); })();
    c.exec("DELETE FROM jobs WHERE source_id LIKE 'many-%7'"); // numbers with gaps between them
  });
  const count = () => runAs(me, () => (db().prepare("SELECT COUNT(*) AS n FROM jobs").get() as { n: number }).n);
  const n = count();
  const real = createClient({ url: urls[1] });
  const asked: number[] = [];
  const sent: number[] = [];
  const client = {
    execute: async (s: Parameters<typeof real.execute>[0]) => { const r = await real.execute(s); if (/FROM jobs WHERE rowid/.test(JSON.stringify(s))) asked.push(r.rows.length); return r; },
    batch: async (s: Parameters<typeof real.batch>[0], mode: "write") => { sent.push(JSON.stringify(s).length); return real.batch(s, mode); },
  } as unknown as typeof real;
  const local: Tenant = { ...me, localPath: path.join(dir, "work", "many.db") };
  const work = runAs(local, () => db());
  await pullToWorkCopy(client, work, () => {}, ["settings", "profile", "companies", "people", "jobs"]);
  assert.deepEqual([asked.reduce((a, b) => a + b, 0), Math.max(...asked)], [n, 1000]);
  assert.equal((work.prepare("SELECT COUNT(*) AS n FROM jobs").get() as { n: number }).n, n);
  // everything about them is worked out anew, about 4 KB each: the whole of it is far more than one request
  work.prepare("UPDATE jobs SET rule_reasons = ?").run(JSON.stringify(["x".repeat(4000)]));
  await pushFromWorkCopy(client, work, iso(Date.now()), () => {});
  assert.ok(sent.length >= 8 && Math.max(...sent) < 1_300_000, `${sent.length} requests, the largest ${Math.max(...sent)}`);
  assert.equal(runAs(me, () => (db().prepare("SELECT COUNT(*) AS n FROM jobs WHERE source_id LIKE 'many-%' AND length(rule_reasons) > 4000").get() as { n: number }).n), 2340);
  assert.equal(count(), n);
  real.close();
  runAs(me, () => db().exec("DELETE FROM jobs WHERE source_id LIKE 'many-%'"));
});

test("jobs that closed before anybody read them are read once, for the company directory, and hold up no run after that", async () => {
  const { runAs } = await tenant;
  const { db } = await dbm;
  const { readJobs } = await import("../lib/relevance/regular");
  const [me, day] = [await personOf(0), iso(Date.now() - 3 * DAY)];
  // as the version before readings left them
  await byAnEarlierVersion();
  for (const t of [CATALOGUE(), ...(await Promise.all([0, 1, 2].map(personOf)))])
    runAs(t, () => db().prepare("UPDATE jobs SET closed_at = ?, reading = NULL, reading_v = NULL, reading_of = NULL, verdict = NULL WHERE source_id IN ('j3', 'j4')").run(day));
  // comparing everything again on the website opens none of them: nobody is shown a closed job as a match
  assert.deepEqual([runAs(me, () => readJobs()), (await kept(me, "j3")).reading], [0, null]);
  const first = await run({ collect: finds() });
  assert.equal(first.jobs, 2, lines.join("\n"));
  assert.ok((await kept(CATALOGUE(), "j3")).reading, "kept with it, there");
  assert.deepEqual((await jobsOf(0)).filter((id) => id === "j3" || id === "j4"), [], "and it's still closed");
  const next = await run({ collect: finds() });
  assert.equal(next.jobs, 0, lines.join("\n"));
  assert.ok(!lines.some((l) => /^Read what/.test(l)), lines.join("\n"));
  // one that opens again is somebody's match again
  await run({ collect: finds("j3") });
  assert.deepEqual([(await jobsOf(0)).includes("j3"), Boolean((await kept(me, "j3")).verdict)], [true, true]);
});

test("what nobody has read yet is read in a few requests with no transaction held open, and words that change meanwhile are read again", async () => {
  const { runAs } = await tenant;
  const { db } = await dbm;
  const { readJobs } = await import("../lib/relevance/regular");
  runAs(await personOf(2), () => {
    const c = db();
    readJobs();
    const company = (c.prepare("SELECT id FROM companies LIMIT 1").get() as { id: number }).id;
    const add = c.prepare("INSERT INTO jobs (source, source_id, company_id, title, text, created_at) VALUES ('ashby', ?, ?, 'Engineer', 'TypeScript code, from anywhere in the world.', ?)");
    c.transaction(() => { for (let i = 0; i < 700; i++) add.run(`few-${i}`, company, iso(Date.now())); })();
    let writes = 0;
    const watched = new Set<object>(); // the same statement comes back when it's prepared again
    const prepare = c.prepare.bind(c);
    const spies = [
      mock.method(c, "transaction", (() => assert.fail("Turso gives a transaction five seconds")) as never),
      mock.method(c, "prepare", ((sql: string) => {
        const st = prepare(sql) as unknown as { run: (...a: unknown[]) => unknown };
        if (!/^UPDATE jobs SET reading/.test(sql) || watched.has(st)) return st;
        watched.add(st);
        const run = st.run.bind(st);
        st.run = (...a) => {
          if (!writes++) prepare("UPDATE jobs SET text = 'You must live in Canada. TypeScript code.' WHERE source_id = 'few-3'").run(); // "Check now", at that very moment
          return run(...a);
        };
        return st;
      }) as never),
    ];
    try {
      assert.deepEqual([readJobs(300), writes], [300, 2], "as many as a click can wait for");
      assert.deepEqual([readJobs(), writes], [401, 4], "the others, and the one that changed");
    } finally {
      for (const s of spies) s.mock.restore();
    }
    assert.match((c.prepare("SELECT reading FROM jobs WHERE source_id = 'few-3'").get() as { reading: string }).reading, /CA/);
    assert.equal(readJobs(), 0);
    c.exec("DELETE FROM jobs WHERE source_id LIKE 'few-%'");
  });
});

test("the public log names no company and no address", () => {
  assert.ok(!lines.some((l) => /Company j\d|example\.test|@/.test(l)), lines.join("\n"));
});

test("the company directory fills from the same run, the boards of watched companies are read every time, and it says so in counts only", async () => {
  const { runAs } = await tenant;
  const { listUsers, tenantOf } = await accounts;
  const watch = await import("../lib/companies/watch");
  const { findCompanies, NO_FILTER } = await import("../lib/companies/book");
  const { upsertCompany, upsertJob } = await store;
  const abroad: Collect = async () => {
    const company_id = upsertCompany({ name: "Wide", website: "https://wide.example.test", domain: "wide.example.test", country: "United States" });
    upsertJob({ source: "ashby", source_id: "w1", company_id, title: "Software Engineer", location: "Worldwide", url: "https://wide.example.test/job", text: "Work from anywhere in the world. TypeScript code.", posted_at: iso(Date.now() - HOUR), board: "ashby:wide" });
    return "Made-up: 1 job";
  };
  await run({ collect: abroad });
  const [c] = findCompanies({ ...NO_FILTER, takes: "", q: "wide" }, [], null).rows;
  assert.deepEqual([c.name, c.hq, c.takes, c.board], ["Wide", "US", ["*"], "ashby:wide"]);
  assert.ok(lines.some((l) => /^Company directory: \d+ new, \d+ changed/.test(l)), lines.join("\n"));
  assert.ok(!lines.some((l) => /Wide/.test(l)), "never a company's name in the public log");

  runAs(tenantOf({ ...listUsers()[0], db_url: urls[0] }), () => watch.watchCompany("wide.example.test"));
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: string | URL) => (asked.push(String(u)), new Response("{}", { status: 404 }))) as typeof fetch;
  try {
    await run({ collect: finds() });
  } finally {
    globalThis.fetch = real;
  }
  assert.ok(asked.some((u) => /ashby/.test(u) && /wide/.test(u)), asked.join());
  assert.ok(lines.some((l) => /^Watched companies: 1 boards read/.test(l)), lines.join("\n"));
});

/** Every row of the catalogue and of the copy the last run left, side by side; "last seen" stamps and the run's own notes aside. */
const bothCopies = async () => {
  const Database = (await import("libsql")).default;
  const read = (file: string) => {
    const d = new Database(file, { readonly: true });
    const out = Object.fromEntries(
      ["companies", "people", "jobs", "source_checks"].map((t) => [t, (d.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all() as Record<string, unknown>[]).map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !["last_seen_at", "updated_at", "_metadata"].includes(k)).sort()))]),
    );
    d.close();
    return out;
  };
  return { there: read(process.env.FOUNDERLINE_CATALOG_DB_URL!.replace(/^file:/, "")), here: read(process.env.FOUNDERLINE_CATALOG_WORK!) };
};
const catalogToken = async (set?: string) => {
  const Database = (await import("libsql")).default;
  const d = new Database(process.env.FOUNDERLINE_CATALOG_DB_URL!.replace(/^file:/, ""));
  if (set !== undefined) d.prepare(`INSERT OR REPLACE INTO settings ("key", value) VALUES ('work_copy', ?)`).run(set);
  const v = (d.prepare(`SELECT value FROM settings WHERE "key" = 'work_copy'`).get() as { value: string } | undefined)?.value ?? null;
  d.close();
  return v;
};
const copied = () => Number(/Pulled (\d+) rows/.exec(lines.find((l) => l.startsWith("Pulled ")) ?? "")?.[1]);
const again = () => !lines.some((l) => /not copied again/.test(l));

test("the catalogue is copied once, and the next runs go on from that copy, as long as it's the same row for row", async () => {
  await fullToday("done");
  await catalogToken("");
  process.env.FOUNDERLINE_SKIP_IF_RECENT_MIN = "0";
  await run({ collect: finds("keep1", "keep2"), fast: true });
  assert.ok(again(), "the first run copies everything");
  const whole = copied();
  assert.deepEqual((await bothCopies()).here, (await bothCopies()).there);
  const token = await catalogToken();
  assert.ok(token);
  try {
    const r = await run({ collect: finds("keep3"), fast: true });
    assert.equal(r.jobs, 1, "only what's new, though nothing was copied again");
    assert.ok(!again() && copied() < whole / 2, `${copied()} of ${whole}`);
    for (const i of [0, 1, 2]) assert.ok((await jobsOf(i)).includes("keep3"));
    assert.notEqual(await catalogToken(), token, "a new one with every run that sends something");
    // a company that's merged into another stays in the catalogue, hidden: the copy has it too, and its key isn't free
    const merges: Collect = async (log, sources, o) => {
      const { db } = await dbm;
      const at = iso(Date.now());
      const twin = Number(db().prepare(`INSERT INTO companies ("key", name, domain, website, created_at, updated_at) VALUES ('keep1 twin', 'Company keep1', 'keep1.example.test', 'https://keep1.example.test', ?, ?)`).run(at, at).lastInsertRowid);
      db().prepare("UPDATE companies SET best_score = 50 WHERE id = ?").run(twin);
      return finds("keep4")(log, sources, o);
    };
    await run({ collect: merges, fast: true });
    const gone: Collect = async (log, sources, o) => {
      const { db } = await dbm;
      db().prepare(`DELETE FROM companies WHERE "key" = 'keep1 twin'`).run();
      return finds("keep5")(log, sources, o);
    };
    await run({ collect: gone, fast: true });
    const both = await bothCopies();
    assert.ok(both.there.companies.some((c) => c.key === "keep1 twin" && c.best_score === null), "hidden, not deleted");
    assert.deepEqual(both.here, both.there);
    await run({ collect: closes("keep2"), fast: true });
    assert.ok(!again());
    assert.deepEqual((await bothCopies()).here, (await bothCopies()).there);

    // somebody else's run sent something meanwhile, or this one's was cut off: everything is copied again
    await catalogToken("another-run");
    await run({ collect: finds("keep6"), fast: true });
    assert.ok(again() && copied() > whole / 2);
    await run({ collect: finds(), fast: true });
    assert.ok(!again());
    await byAnEarlierVersion();
    await run({ collect: finds(), fast: true });
    assert.ok(again(), "after a step back and forward again");
    await assert.rejects(run({ collect: async () => { throw new Error("cut off"); }, fast: true }));
    await run({ collect: finds("keep7"), fast: true });
    assert.deepEqual((await bothCopies()).here, (await bothCopies()).there);
    // and the daily full run always copies everything
    await fullToday();
    await run({ collect: finds("keep8"), sources: undefined });
    assert.ok(again());
  } finally {
    delete process.env.FOUNDERLINE_SKIP_IF_RECENT_MIN;
  }
});

test("the kept copy is sealed: nothing of it can be read, and one that was changed or cut isn't used", async () => {
  const k = await import("../lib/kept-copy");
  const words = Buffer.from("Company keep1 · jobs@example.test ".repeat(500));
  const sealed = k.seal(words, "a secret");
  assert.ok(!sealed.includes("example.test") && !sealed.includes("keep1") && sealed.length < words.length);
  assert.deepEqual(k.unseal(sealed, "a secret"), words);
  assert.equal(k.unseal(sealed, "another"), null);
  const bent = Buffer.from(sealed);
  bent[60] ^= 1;
  assert.equal(k.unseal(bent, "a secret"), null);
  assert.equal(k.unseal(sealed.subarray(0, 50), "a secret"), null);
  // from one runner to the next, by way of a file
  const fs = await import("node:fs");
  const was = { ...process.env };
  process.env.FOUNDERLINE_KEEP_COPY = path.join(dir, "kept", "copy.bin");
  process.env.FOUNDERLINE_GROUP_TOKEN = "made-up";
  try {
    const here = fs.readFileSync(process.env.FOUNDERLINE_CATALOG_WORK!);
    assert.ok(k.keepForNext());
    for (const end of ["", "-wal", "-shm"]) fs.rmSync(`${process.env.FOUNDERLINE_CATALOG_WORK}${end}`, { force: true });
    assert.ok(k.openKept());
    assert.deepEqual(fs.readFileSync(process.env.FOUNDERLINE_CATALOG_WORK!), here);
  } finally {
    process.env = was;
  }
});
