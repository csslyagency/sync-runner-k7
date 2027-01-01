import { createClient, type Client, type InStatement, type Row as Answer } from "@libsql/client";
import fs from "node:fs";
import path from "node:path";
import { homeDb, listUsers, tenantOf, type UserRow, noteHomes } from "./accounts";
import { boardKey, readWatched, recordBoardChecks, runJobAlerts, type WatchedBoard } from "./alerts";
import { enrichCompanies, enrichmentCandidates } from "./contacts";
import { connectionLost, db, SCHEMA_VERSION } from "./db";
import { domainCandidates, findDomains } from "./domains";
import { refreshStartups, type SourceOutcome } from "./ingest";
import { ALL_SOURCES, BOARDS, BOARD_IDS, SOURCE_EVERY, SOURCE_NAMES, ycPagesAllowed, type BoardId, type Source } from "./ingest/names";
import { mergeDuplicateCompanies } from "./ingest/store";
import { replayCatalog } from "./replay";
import { askOf, collectingFor, forJobSearch } from "./relevance/asking";
import { boardsWatchedByWorkspaces, workSeekers } from "./relevance/everybody";
import { ASKED, PREFS_KEY, readJobs, seekerFrom, whoLooks } from "./relevance/regular";
import { learnJobs } from "./relevance/results";
import type { Seeker } from "./relevance/seeker";
import { allFreelanceWorkspaces } from "./workspaces";
import { pool, sleep } from "./runner";
import { ATS_SOURCE_LIST } from "./sources";
import { beginRun, dueNow, endRun, faultCode, LeaseLost, recordReads, sourceHealth, steady, takeLease, type Lease } from "./scheduler";
import { rescoreAll } from "./score";
import { getSecret } from "./secrets";
import { invalidateSettings, setting } from "./settings";
import { COMPARE_DUE } from "./freshness";
import { changedRows, fingerprints, forgetKept, KEPT_TOKEN, keepCopy, keptCopy, pullToWorkCopy, pushFromWorkCopy, setAside } from "./sync";
import { workFile } from "./kept-copy";
import { runAs, type Tenant } from "./tenant";
import { noteCompanies } from "./companies/build";
import { gatherNews } from "./companies/watch";
import { awayFor, planNow, sayPlan } from "./db-usage";

/**
 * The scheduled refresh of the job search (scripts/refresh-all.ts, on GitHub's servers):
 *
 * 1. Jobs are found once, into the shared job catalogue (a local working copy of it). A source that
 *    fails is noted and rests; the others go on. What each new listing says of itself (its profession,
 *    who may take it) is read there too, so no account has to read its text again.
 * 2. Each person's database is pulled; what changed in the catalogue *since their own checkpoint* is
 *    copied in (matched by what each row is, never by row numbers) and their matches are scored.
 * 3. Contact emails are looked up once, in the catalogue, for everyone's best matches together (so
 *    two people interested in one startup don't both fetch its website). The catalogue is pushed.
 * 4. Each person gets those emails, is scored again and pushed; their checkpoint moves and their job
 *    alerts go out. Three people at a time.
 *
 * Writing and sending emails is a step of its own afterwards (lib/autopilot-all.ts), so a slow or
 * failing one never holds up finding jobs, nor the other way round.
 *
 * Every run writes down which rows it changed (`catalog_changes`, one row per run) before it pushes
 * them. So a person whose database didn't answer, or a quick run that left the accounts for later,
 * loses nothing: they take it from there next time. Until December 2026 only the current run's
 * changes were copied, and whoever missed a run missed its jobs for good. Once a day each account is
 * also compared with the catalogue and gets the open jobs it hasn't got.
 *
 * One refresh at a time (a lease that runs out by itself when a run is killed). The log is public:
 * counts and short codes, never anyone's companies or addresses.
 */

export interface RefreshOptions {
  /** quick run: new posts only; accounts when new jobs came in or the hourly pass is due */
  fast?: boolean;
  /** just these sources */
  sources?: Source[];
  /** companies looked up for contact addresses, per person */
  emails?: number;
  log?: (line: string) => void;
  /** tests bring their own jobs and look nothing up */
  collect?: typeof refreshStartups;
  lookUp?: { sites: typeof findDomains; emails: typeof enrichCompanies };
  /** how long to wait before the second try at a database that didn't answer */
  patienceMs?: number;
}
export interface RefreshResult {
  status: "done" | "partial" | "failed" | "skipped";
  message: string;
  accounts: { total: number; updated: number; failed: number };
  jobs: number;
}

type Row = Record<string, unknown>;
type Ids = { companies: number[]; jobs: number[]; people: number[] };

const PERSONAL_TABLES = ["settings", "profile", "companies", "people", "jobs"]; // what scoring needs
const DAY = 86_400_000;
const HOUR = 3_600_000;
const LEASE = "jobs-refresh";
const CHANGES_KEPT = 8 * DAY;
const QUIET_EVERY = 6 * HOUR - 10 * 60_000;

const CHANGES = `CREATE TABLE IF NOT EXISTS catalog_changes (
  seq INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  companies TEXT NOT NULL,
  jobs TEXT NOT NULL,
  people TEXT NOT NULL
)`;

// ---------------------------------------------------------------- each account's checkpoint

interface Feed {
  user_id: number;
  cursor: number;
  checked_at: string | null;
  filled_at: string | null;
  failures: number;
}
const feeds = (): Map<number, Feed> => new Map((homeDb().prepare('SELECT user_id, "cursor", checked_at, filled_at, failures FROM account_feeds').all() as Feed[]).map((r) => [r.user_id, r]));

function saveFeed(id: number, f: { cursor: number; filled: boolean; jobs: number }): void {
  const t = new Date().toISOString();
  homeDb()
    .prepare(
      `INSERT INTO account_feeds (user_id, "cursor", checked_at, filled_at, last_jobs, new_jobs_at, last_error, failures) VALUES (?, ?, ?, ?, ?, ?, NULL, 0)
       ON CONFLICT (user_id) DO UPDATE SET "cursor" = excluded."cursor", checked_at = excluded.checked_at, filled_at = COALESCE(excluded.filled_at, account_feeds.filled_at),
         last_jobs = excluded.last_jobs, new_jobs_at = COALESCE(excluded.new_jobs_at, account_feeds.new_jobs_at), last_error = NULL, failures = 0`,
    )
    .run(id, f.cursor, t, f.filled ? t : null, f.jobs, f.jobs ? t : null);
}
function noteFailure(id: number, err: unknown): void {
  homeDb()
    .prepare(
      `INSERT INTO account_feeds (user_id, checked_at, last_error, failures) VALUES (?, ?, ?, 1)
       ON CONFLICT (user_id) DO UPDATE SET checked_at = excluded.checked_at, last_error = excluded.last_error, failures = account_feeds.failures + 1`,
    )
    .run(id, new Date().toISOString(), `${faultCode(err)}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300));
}

// ---------------------------------------------------------------- what an account is still missing

type Conn = ReturnType<typeof db>;
/** The keys of these jobs come from someone's own account with the service, and go with it. */
const OWN_KEY = new Set(["adzuna", "jooble", "jsearch"]);

/**
 * Open jobs of the catalogue this account hasn't got, and ones it still shows that are gone there.
 * Nothing it has is overwritten here: only what changed since its checkpoint is (replayCatalog).
 */
export function missingJobs(master: Conn, mine: Conn): number[] {
  const all = "SELECT id, source, source_id, closed_at FROM jobs";
  type J = { id: number; source: string; source_id: string; closed_at: string | null };
  const have = new Map((mine.prepare(all).all() as J[]).map((j) => [`${j.source}\u0001${j.source_id}`, j.closed_at]));
  return (master.prepare(all).all() as J[])
    .filter((j) => {
      if (OWN_KEY.has(j.source)) return false;
      const closed = have.get(`${j.source}\u0001${j.source_id}`);
      return j.closed_at === null ? closed === undefined : closed === null;
    })
    .map((j) => j.id);
}

const byIds = (conn: Conn, table: "companies" | "jobs" | "people", ids: Iterable<number>): Row[] =>
  conn.prepare(`SELECT * FROM ${table} WHERE id IN (SELECT value FROM json_each(?))`).all(JSON.stringify([...ids])) as Row[];

// ---------------------------------------------------------------- how soon a new opening is seen

/**
 * From its posting to ColdDoor seeing it, in tenths of an hour: for openings on companies' own boards that came in the
 * last week and say their time, not only their day. Boards seen for the first time bring old openings, so those posted
 * more than two weeks before don't count. Worked out on the run's own copy, which costs the database nothing.
 */
export function seenAfter(conn: { prepare(sql: string): { all(...a: unknown[]): unknown[] } }): { lagJobs: number; lagHalf: number; lagMost: number } | Record<string, never> {
  const rows = conn
    .prepare(
      `SELECT (julianday(created_at) - julianday(posted_at)) * 240 AS lag FROM jobs
       WHERE source IN (${ATS_SOURCE_LIST.map((s) => `'${s}'`).join(", ")}) AND COALESCE(board, '') NOT LIKE 'stapply:%' AND julianday(created_at) > julianday('now', '-7 days')
         AND posted_at LIKE '%T%' AND posted_at NOT LIKE '%T00:00:00%' AND julianday(created_at) - julianday(posted_at) BETWEEN 0 AND 14 ORDER BY lag`,
    )
    .all() as { lag: number }[];
  if (rows.length < 10) return {};
  const at = (share: number) => Math.round(rows[Math.min(rows.length - 1, Math.floor(rows.length * share))].lag);
  return { lagJobs: rows.length, lagHalf: at(0.5), lagMost: at(0.95) };
}

// ---------------------------------------------------------------- the daily full run

/** When the day of full refreshes began: 00:37 UTC, today or yesterday. */
export const fullDay = (at: number): string => {
  const shift = 37 * 60_000;
  return new Date(Math.floor((at - shift) / (24 * HOUR)) * 24 * HOUR + shift).toISOString();
};
/** None done yet today, and it hasn't been tried in vain three times. */
export const fullIsDue = (today: string[]): boolean => !today.includes("done") && today.length < 3;

// ---------------------------------------------------------------- the refresh

export async function refreshAll({ fast = false, sources: picked = [], emails: perPerson = 60, log = () => {}, collect = refreshStartups, lookUp = { sites: findDomains, emails: enrichCompanies }, patienceMs = 5_000 }: RefreshOptions = {}): Promise<RefreshResult> {
  const GROUP = process.env.FOUNDERLINE_GROUP_TOKEN?.trim();
  const CATALOG_URL = process.env.FOUNDERLINE_CATALOG_DB_URL?.trim();
  if (!GROUP || !CATALOG_URL || !process.env.FOUNDERLINE_HOME_DB_URL) throw new Error("FOUNDERLINE_GROUP_TOKEN, FOUNDERLINE_CATALOG_DB_URL and FOUNDERLINE_HOME_DB_URL are needed");
  const begun = Date.now();
  const none: RefreshResult = { status: "skipped", message: "", accounts: { total: 0, updated: 0, failed: 0 }, jobs: 0 };
  const catalog = createClient({ url: CATALOG_URL, authToken: GROUP });
  const ask = (sql: string, args: (string | number | null)[] = []) => steady(() => catalog.execute({ sql, args }));

  // Two triggers can fire close together (the outside trigger and GitHub's own schedule): a quick
  // refresh right after another one, or a full one soon after another full one, has nothing new to
  // do, so it stops at once.
  let full = !fast && !picked.length;
  // The daily full run keeps its time (00:37 UTC, 06:07 in India) even though GitHub's own clock starts it six hours
  // late: the first run after that minute does it, whoever started it, and the late one then has nothing left to do.
  const dayBegan = fullDay(begun);
  const fullsToday = ((await ask("SELECT status FROM runs WHERE started_at >= ? AND (kind = 'full' OR (kind = 'ingest' AND status = 'done' AND message LIKE 'full%'))", [dayBegan])).rows as unknown as { status: string }[]).map((r) => String(r.status));
  if (full && process.env.GITHUB_EVENT_NAME === "schedule" && fullsToday.includes("done")) {
    log("The full refresh of today is done already.");
    full = false;
    fast = true;
  } else if (fast && !picked.length && fullIsDue(fullsToday)) {
    log("Today's full refresh is due: this run does it.");
    full = true;
    fast = false;
    perPerson = Math.max(perPerson, 80);
  }
  // how often the owner wants new jobs checked (Settings), 20 minutes unless set
  const owner0 = listUsers().find((u) => u.status === "active" && u.role === "admin");
  const fetchMinutes = Math.max(10, Math.min(120, Number(owner0 ? runAs(tenantOf(owner0), () => setting("fetch_minutes")) : null) || 20));
  const skipMin = Number(process.env.FOUNDERLINE_SKIP_IF_RECENT_MIN || (fast ? Math.max(5, fetchMinutes - 5) : 0));
  if (skipMin > 0) {
    // counted from when the last one started: one that took 12 minutes mustn't push the next 20-minute run out
    const recent = await ask(
      `SELECT started_at FROM runs WHERE kind = 'ingest' AND status = 'done' AND julianday(started_at) > julianday('now', ?)${full ? " AND message LIKE 'full%'" : ""} ORDER BY id DESC LIMIT 1`,
      [`-${full ? Math.max(skipMin, 180) : skipMin} minutes`],
    );
    if (recent.rows.length) {
      log(`Skipped: a ${full ? "full " : ""}refresh started at ${recent.rows[0][0]}, a short while ago.`);
      return none;
    }
  }
  // the plan's reads are all but gone (or the owner stopped them): what's left is for the pages and the planned emails
  if (planNow().level === "stop") {
    log("Skipped: database reads in the background are stopped (Admin says why, and until when).");
    return none;
  }
  const lease: Lease | null = takeLease(LEASE, 10 * 60_000);
  if (!lease) {
    log("Skipped: another refresh is at work right now.");
    return none;
  }

  const health = beginRun("jobs", begun);
  const counts: Record<string, number> = { every: fetchMinutes, sources: 0, failedSources: 0, companies: 0, jobs: 0, people: 0, accounts: 0, failedAccounts: 0, emails: 0 };
  let status: RefreshResult["status"] = "done";
  let message = "";
  let code: string | null = null;
  let users: UserRow[] = [];
  let ok = 0;
  const failed = new Set<number>();
  let pulled = 0;
  const month = new Date().toISOString().slice(0, 7);
  const readKey = `rows_read:${month}`;
  let readSoFar = 0;
  const millions = (n: number) => `${(n / 1e6).toFixed(1)}M`;
  let runId = 0;
  let fullId = 0;
  const outcomes: SourceOutcome[] = [];
  let noted = false;
  const known = sourceHealth("jobs");
  const noteReads = (which: SourceOutcome[]) =>
    recordReads("jobs", which.map((o) => ({ ...o, everyMinutes: o.source in BOARDS ? BOARDS[o.source as BoardId].everyMinutes : SOURCE_EVERY[o.source as Source] })), known);
  try {
    // this one has the lease, so whatever still says "running" was cut off
    await ask("UPDATE runs SET status = 'failed', message = 'Interrupted', finished_at = ? WHERE kind = 'ingest' AND status = 'running'", [new Date().toISOString()]);
    await ask(CHANGES);
    // the hourly pass: every account updated, the board directory and funding news read
    const lastAccounts = await ask("SELECT started_at FROM runs WHERE kind = 'accounts' AND status = 'done' ORDER BY id DESC LIMIT 1");
    // rows read this month: by Turso's own count when the website has asked it, else from this script's copies
    readSoFar = Number((await ask(`SELECT value FROM settings WHERE "key" = ?`, [readKey])).rows[0]?.[0] ?? 0);
    const plan = planNow(readSoFar);
    const readsOk = plan.level === "fine";
    // counted from when the last one began: from its end, an hourly run found it "not due" every second time
    const wait = plan.every ? plan.every * HOUR - 5 * 60_000 : 50 * 60_000;
    if (full && plan.level === "last") {
      log("The month's database reads are nearly used up: today's full refresh is left out.");
      full = false;
      fast = true;
    }
    if (full) fullId = Number((await ask("INSERT INTO runs (kind, status, message, started_at) VALUES ('full', 'running', 'Full refresh', ?) RETURNING id", [new Date(begun).toISOString()])).rows[0]?.[0] ?? 0);
    // the daily full run keeps its turn unless the month is nearly used up
    const accountsDue = (!fast && plan.level !== "last") || !lastAccounts.rows.length || Date.now() - Date.parse(String(lastAccounts.rows[0][0])) > wait;
    runId = Number((await catalog.execute({ sql: "INSERT INTO runs (kind, status, message, started_at) VALUES ('ingest', 'running', 'Refreshing every account', ?) RETURNING id", args: [new Date().toISOString()] })).rows[0][0]);

    // a source that keeps failing rests between tries; the daily full refresh tries every one
    const resting = (s: Source) => fast && (known.get(s)?.failures ?? 0) > 0 && Date.parse(known.get(s)?.next_due_at ?? "") > Date.now();
    const wanted: Source[] = picked.length ? picked : fast ? (accountsDue ? ["hn", "boards", "apis", "funding", "directory", "openlist"] : ["hn", "boards", "apis"]) : ALL_SOURCES.filter((s) => s !== "yc" || ycPagesAllowed());
    // the remote boards and job APIs, one by one: each has its own interval; the daily full run also tries the
    // ones that failed, and reads the long lists all the way down
    const boards = dueNow(BOARD_IDS, known, { failing: full });
    if (full && !boards.includes("himalayas")) boards.push("himalayas");
    const noneDue = (s: Source) => (s === "boards" || s === "apis") && !boards.some((b) => BOARDS[b].of === s);
    const sources = wanted.filter((s) => !resting(s) && !noneDue(s));
    for (const s of wanted) if (resting(s)) log(`${SOURCE_NAMES[s]}: resting after ${known.get(s)!.failures} failed reads`);

    // ------------------------------------------------------------ 1. jobs, once, into the catalogue
    const work = workFile();
    fs.mkdirSync(path.dirname(work), { recursive: true });
    const catalogTenant: Tenant = { userId: 0, email: "catalog", name: "Job catalogue", role: "admin", dbUrl: CATALOG_URL, secretMaterial: "catalog", localPath: work };
    const master = runAs(catalogTenant, () => db());
    // the last run's copy, when the catalogue says it's still the same (lib/kept-copy.ts): only the small tables are read again. The full run copies everything.
    const kept = full ? null : keptCopy(master, SCHEMA_VERSION);
    const says = kept ? (await ask(`SELECT (SELECT value FROM settings WHERE "key" = ?), (SELECT MAX(id) FROM runs WHERE kind = 'ingest' AND id < ?)`, [KEPT_TOKEN, runId])).rows[0] : null;
    const same = kept && says && String(says[0] ?? "") === kept.token && Number(says[1]) === kept.run;
    const copiedAt = same ? kept.at : new Date().toISOString();
    if (!same) forgetKept(master);
    pulled += await steady(() => pullToWorkCopy(catalog, master, log, same ? ["settings", "profile"] : undefined, () => runAs({ ...catalogTenant, localPath: undefined }, () => void db())));
    setAside(master);
    if (same) log("The catalogue hasn't changed since the last run's copy of it: not copied again");
    users = listUsers().filter((u) => u.status === "active");
    const lent = lendKeys(users.find((u) => u.role === "admin"));
    // Job alerts: everyone's watched companies (one read per board, quick runs too), into the catalogue
    const watchedBoards = new Map<string, WatchedBoard>();
    // …and what everybody looks for and from where (lib/relevance/asking.ts): only that is asked of a source, and none of it is logged
    const people: Seeker[] = [];
    const addBoard = (board: string, name: string) => {
      const [provider, ...rest] = board.split(":");
      if (rest.length && !watchedBoards.has(board)) watchedBoards.set(board, { provider, slug: rest.join(":"), name } as WatchedBoard);
    };
    // three small questions to each account, several accounts side by side; one that doesn't answer isn't asked the rest
    const answers = await pool(users, 6, async (u) => {
      const theirs = createClient({ url: u.db_url, authToken: GROUP });
      let away = false;
      const ask = async (q: InStatement): Promise<Answer[]> => {
        if (away) return [];
        try {
          return (await theirs.execute(q)).rows;
        } catch (err) {
          away = connectionLost(err);
          return []; // or their database hasn't got that table yet
        }
      };
      return {
        boards: await ask("SELECT * FROM watched_boards"),
        // the companies they picked in the directory (lib/companies/watch.ts), read as often
        picked: await ask("SELECT board, name FROM watched_companies WHERE board IS NOT NULL"),
        // nobody has opened it for days, and nothing in it writes, sends or alerts by itself: it can wait some hours
        idle: awayFor(u.id) ? (await ask(`SELECT (SELECT value FROM settings WHERE "key" = 'telegram_chat_id') AS tg, (SELECT message FROM runs WHERE kind = 'autopilot' AND status = 'done' ORDER BY id DESC LIMIT 1) AS said`))[0] : undefined,
        profile: (await ask({ sql: `SELECT headline, location, analysis_json, preferences_json, (SELECT value FROM settings WHERE "key" = ?) AS prefs FROM profile WHERE id = 1`, args: [PREFS_KEY] }))[0],
      };
    });
    const atRest = new Set(users.filter((_u, i) => { const r = answers[i].idle; return r && !r[0] && /isn't connected|^Paused/.test(String(r[1] ?? "isn't connected")); }).map((u) => u.id));
    const homes: [number, string[]][] = [];
    for (const [i, t] of answers.entries()) {
      for (const r of t.boards) watchedBoards.set(boardKey(r as unknown as WatchedBoard), r as unknown as WatchedBoard);
      for (const r of t.picked) addBoard(String(r[0]), String(r[1]));
      const p = t.profile;
      if (!p) continue;
      const who = seekerFrom({ headline: p[0], location: p[1], analysis_json: p[2], preferences_json: p[3] }, p[4]);
      people.push(who);
      homes.push([users[i].id, who.where.home]);
    }
    if (homes.length) noteHomes(homes); // their client work goes by it until a workspace names a country itself
    // …and in the workspaces of client work: contract roles on companies' boards reach them from this same catalogue
    if (allFreelanceWorkspaces().length) {
      for (const p of await workSeekers()) if (p) people.push(p);
      for (const b of await boardsWatchedByWorkspaces()) addBoard(b.board, b.name);
    }
    const sought = forJobSearch(askOf(people));
    const since = new Date().toISOString();
    const seq = Date.now(); // this run's place in the list of changes
    let summary: string;
    try {
      summary = await collectingFor(sought, () => runAs(catalogTenant, () => collect(log, sources, { catalog: true, onSource: (r) => void outcomes.push(r), boards, deep: full, lastRead: (id) => Date.parse(known.get(id)?.last_success_at ?? "") || null })));
    } finally {
      for (const env of lent) delete process.env[env];
    }
    // each board counts for itself, so "the remote boards" as a whole only does when it failed as a whole
    const told = outcomes.filter((o) => o.count === null || (o.source !== "boards" && o.source !== "apis"));
    counts.sources = told.filter((o) => o.count !== null).length;
    counts.failedSources = told.length - counts.sources;
    const watchResults = watchedBoards.size
      ? await collectingFor(sought, () => runAs(catalogTenant, () => readWatched([...watchedBoards.values()])))
      : new Map<string, { status: number; total: number; kept: number }>();
    if (watchedBoards.size) log(`Watched companies: ${watchedBoards.size} boards read, ${[...watchResults.values()].filter((r) => r.status !== 200).length} didn't answer`);
    // what each new or changed listing says of itself, read once here for every account (lib/relevance/read.ts)
    const readNow = runAs(catalogTenant, () => readJobs(Infinity, { closed: true }));
    if (readNow) log(`Read what ${readNow} new or changed listing${readNow === 1 ? " says of itself" : "s say of themselves"}`);
    const found1 = { companies: changedRows(master, "companies"), jobs: changedRows(master, "jobs"), people: changedRows(master, "people") };
    const after1 = { companies: fingerprints(master, "companies"), people: fingerprints(master, "people") };
    const companiesOf = () => new Map((master.prepare("SELECT * FROM companies").all() as Row[]).map((r) => [Number(r.id), r]));
    counts.companies = found1.companies.length;
    counts.jobs = found1.jobs.length;
    Object.assign(counts, seenAfter(master));
    counts.people = found1.people.length;
    log(`Catalogue: ${summary}`);
    log(`Changed this run: ${found1.companies.length} companies, ${found1.jobs.length} jobs, ${found1.people.length} contacts`);
    lease.check();

    /** Notes what this run changed, then sends it to the catalogue: in that order, so nothing sent goes unnoted. */
    const publish = async (found2: Ids | null) => {
      const ids = (rows: Row[]) => rows.map((r) => Number(r.id));
      const c = [...new Set([...ids(found1.companies), ...(found2?.companies ?? [])])];
      const p = [...new Set([...ids(found1.people), ...(found2?.people ?? [])])];
      if (c.length || p.length || found1.jobs.length)
        await ask("INSERT OR REPLACE INTO catalog_changes (seq, at, companies, jobs, people) VALUES (?, ?, ?, ?, ?)", [seq, since, JSON.stringify(c), JSON.stringify(ids(found1.jobs)), JSON.stringify(p)]);
      await ask(`DELETE FROM settings WHERE "key" = ?`, [KEPT_TOKEN]); // until everything has arrived, no copy is the same as the catalogue
      forgetKept(master);
      await steady(() => pushFromWorkCopy(catalog, master, since, log)); // the same rows twice are the same rows
      const token = crypto.randomUUID();
      if (keepCopy(master, { token, at: copiedAt, schema: SCHEMA_VERSION, run: runId })) await ask(`INSERT OR REPLACE INTO settings ("key", value) VALUES (?, ?)`, [KEPT_TOKEN, token]);
      await ask("DELETE FROM catalog_changes WHERE seq < ?", [Date.now() - CHANGES_KEPT]);
      noteReads(outcomes); // only now: a source counts as read once its jobs are kept
      noted = true;
      // what the changed listings say about how their companies hire (lib/companies): a help, never a reason for the jobs to wait
      try {
        const r = noteCompanies(master, [...new Set([...found1.jobs.map((j) => Number(j.company_id)), ...c])]);
        if (r.added || r.changed) log(`Company directory: ${r.added} new, ${r.changed} changed${r.news ? `, ${r.news} changes worth telling` : ""}`);
      } catch (err) {
        log(`Company directory: not updated this time (${faultCode(err)})`);
      }
    };

    const doAccounts = accountsDue || (found1.jobs.length > 0 && readsOk);
    if (!doAccounts) {
      await publish(null);
      message = `fast · ${summary.split(" · ").slice(0, 2).join(" · ")} · accounts at the next ${plan.every ? `${plan.every}-hourly` : "hourly"} pass${readsOk ? "" : " (to save database reads)"}`;
      if (counts.failedSources) status = "partial";
      return { status, message, accounts: { total: users.length, updated: 0, failed: 0 }, jobs: counts.jobs };
    }

    // ------------------------------------------------------------ 2. each person: their copy, scored
    type Work = { u: UserRow; label: string; remote: Tenant; local: Tenant; client: Client; filled: boolean; jobs: number; wanted: { key: string; score: number }[]; noSite: { key: string; score: number }[] };
    const works: Work[] = [];
    let masterCompanies = companiesOf();
    const checkpoints = feeds();
    const from = (u: UserRow) => checkpoints.get(u.id)?.cursor ?? 0;
    // an account nobody uses just now is brought up to date every six hours, not every hour: what it missed waits for it
    const here = users.filter((u) => !(atRest.has(u.id) && Date.now() - Date.parse(checkpoints.get(u.id)?.checked_at ?? "") < QUIET_EVERY));
    if (here.length < users.length) log(`Accounts: ${users.length - here.length} not opened for days wait${users.length - here.length === 1 ? "s" : ""} for ${users.length - here.length === 1 ? "its" : "their"} next turn (every 6 hours)`);
    // what earlier runs changed and somebody hasn't been given yet
    const earlier = (await ask("SELECT seq, companies, jobs, people FROM catalog_changes WHERE seq > ? ORDER BY seq", [Math.min(...here.map(from), seq)])).rows.map((r) => ({
      seq: Number(r[0]),
      companies: JSON.parse(String(r[1])) as number[],
      jobs: JSON.parse(String(r[2])) as number[],
      people: JSON.parse(String(r[3])) as number[],
    }));
    // whoever has waited longest goes first
    const inTurn = [...here].sort((a, b) => (checkpoints.get(a.id)?.checked_at ?? "").localeCompare(checkpoints.get(b.id)?.checked_at ?? ""));
    const away: UserRow[] = [];
    const bring = async (u: UserRow, second: boolean): Promise<void> => {
      const label = `Account #${u.id}`;
      try {
        const remote = tenantOf(u);
        const local: Tenant = { ...remote, localPath: path.join(path.dirname(work), `work-${u.db_name}.db`) };
        const client = createClient({ url: u.db_url, authToken: GROUP });
        const conn = runAs(local, () => db());
        pulled += await steady(() => pullToWorkCopy(client, conn, () => {}, PERSONAL_TABLES, () => runAs(remote, () => void db())));
        const behind = earlier.filter((c) => c.seq > from(u));
        const since24h = Date.parse(checkpoints.get(u.id)?.filled_at ?? "");
        const fill = !(Date.now() - since24h < DAY + (u.id % 12) * 0.25 * HOUR); // once a day, not everyone in the same run
        const { wanted, noSite, jobs } = runAs(local, () => {
          const ids = { companies: new Set(behind.flatMap((c) => c.companies)), jobs: new Set(behind.flatMap((c) => c.jobs)), people: new Set(behind.flatMap((c) => c.people)) };
          const missing = fill ? missingJobs(master, conn) : [];
          for (const id of missing) ids.jobs.add(id);
          for (const [k, rows] of Object.entries(found1) as [keyof Ids, Row[]][]) for (const r of rows) ids[k].add(Number(r.id));
          const copied = db().transaction(() => replayCatalog({ companies: byIds(master, "companies", ids.companies), jobs: byIds(master, "jobs", ids.jobs), people: byIds(master, "people", ids.people) }, masterCompanies))();
          mergeDuplicateCompanies();
          rescoreAll();
          const late = [behind.length ? `${behind.length} earlier run${behind.length === 1 ? "" : "s"} caught up` : "", missing.length ? `${missing.length} missing jobs filled in` : ""].filter(Boolean).join(", ");
          log(`${label}: ${copied.jobs} job and ${copied.companies} company changes copied${late ? ` (${late})` : ""}, matches scored`);
          return {
            jobs: copied.jobs,
            wanted: enrichmentCandidates(perPerson).map((c) => ({ key: c.key, score: Number(c.ai_score ?? c.best_score ?? 0) })),
            // good matches ColdDoor knows no website for: their founders can't be looked up until it does
            noSite: domainCandidates(120),
          };
        });
        works.push({ u, label, remote, local, client, wanted, noSite, jobs, filled: fill });
      } catch (err) {
        if (!second && faultCode(err) === "connection") {
          away.push(u);
          log(`${label}: no connection; once more after the others`);
          return;
        }
        failed.add(u.id);
        noteFailure(u.id, err);
        log(`${label}: failed (${faultCode(err)}); it catches up next time`);
      }
    };
    await pool(inTurn, 3, (u) => bring(u, false));
    // a database that was away for some seconds is mostly back by now
    if (away.length) await sleep(patienceMs);
    for (const u of away) await bring(u, true);
    lease.check();

    // ------------------------------------------------------------ 3. emails, once, for everyone's best matches
    const best = new Map<string, number>();
    for (const w of works) for (const c of w.wanted) best.set(c.key, Math.max(best.get(c.key) ?? 0, c.score));
    const keys = [...best.entries()].sort((a, b) => b[1] - a[1]).slice(0, Math.max(perPerson, 250)).map(([k]) => k);
    // ids for these keys, in the same order (best match first)
    const idsOf = (list: string[]) => {
      if (!list.length) return [];
      const rows = master.prepare(`SELECT id, "key" FROM companies WHERE "key" IN (${list.map(() => "?").join(",")})`).all(...list) as { id: number; key: string }[];
      const byKey = new Map(rows.map((r) => [r.key, r.id]));
      return list.map((k) => byKey.get(k)).filter((id): id is number => id !== undefined);
    };
    const ids = idsOf(keys);
    // websites first, for the best matches that have none (40 a run; each is tried once a fortnight),
    // so their founders can be looked up in this same run
    const noSite = new Map<string, number>();
    for (const w of works) for (const c of w.noSite) noSite.set(c.key, Math.max(noSite.get(c.key) ?? 0, c.score));
    const siteKeys = [...noSite.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
    if (siteKeys.length) {
      try {
        const sited = await runAs(catalogTenant, () => lookUp.sites(log, idsOf(siteKeys.slice(0, 200)), { max: 40 }));
        for (const id of sited) if (!ids.includes(id)) ids.push(id);
      } catch (err) {
        log(`Websites: failed (${faultCode(err)})`);
      }
    }
    counts.emails = ids.length ? await runAs(catalogTenant, () => lookUp.emails(log, ids)) : 0;
    const found2 = { companies: changedRows(master, "companies", after1.companies), jobs: [] as Row[], people: changedRows(master, "people", after1.people) };
    masterCompanies = companiesOf();
    lease.check();
    await publish({ companies: found2.companies.map((r) => Number(r.id)), jobs: [], people: found2.people.map((r) => Number(r.id)) });
    log(`Emails: looked up ${ids.length} companies for ${works.length} accounts, ${counts.emails} found or guessed`);

    // ------------------------------------------------------------ 4. each person: emails in, pushed, autopilot
    const lost: Work[] = [];
    const inHistory = new Set<number>();
    const handOver = async (w: Work, second: boolean): Promise<void> => {
      try {
        const conn = runAs(w.local, () => db());
        const askedHere = () => (conn.prepare(ASKED).get() as { asked: string } | undefined)?.asked;
        const askedThere = () => steady(async () => (await w.client.execute(ASKED)).rows[0]?.[0]);
        // they may have changed what they look for since it was brought here: what goes back is compared by that
        if ((await askedThere()) !== askedHere()) pulled += await steady(() => pullToWorkCopy(w.client, conn, () => {}, ["settings", "profile"]));
        runAs(w.local, () => {
          invalidateSettings(); // read again, not remembered from a moment ago
          db().transaction(() => replayCatalog(found2, masterCompanies))();
          rescoreAll();
        });
        await steady(() => pushFromWorkCopy(w.client, conn, since, () => {}));
        // …or while it went back: then it's all compared once more, over there
        if ((await askedThere()) !== askedHere()) await steady(() => runAs(w.remote, () => (invalidateSettings(), void rescoreAll())));
        saveFeed(w.u.id, { cursor: seq, filled: w.filled, jobs: w.jobs });
        await steady(() => w.client.execute(`DELETE FROM settings WHERE "key" IN ('stats_cache', 'list_counts')`));
        // a save whose comparing was cut off: it's done with this one
        const due = runAs(w.local, () => setting(COMPARE_DUE));
        if (due) await steady(() => w.client.execute({ sql: `DELETE FROM settings WHERE "key" = ? AND value = ?`, args: [COMPARE_DUE, due] }));
        // the refresh shows up in this person's own history (Dashboard, Matches, Settings)
        if (!inHistory.has(w.u.id))
          await w.client.execute({
            sql: "INSERT INTO runs (kind, status, message, started_at, finished_at) VALUES ('ingest', 'done', ?, ?, ?)",
            args: [`${summary.split(" · ").slice(0, 4).join(" · ")} · ${counts.emails} contact emails found for everyone`, since, new Date().toISOString()],
          });
        inHistory.add(w.u.id);
        await w.client.execute("DELETE FROM runs WHERE kind = 'ingest' AND id NOT IN (SELECT id FROM runs WHERE kind = 'ingest' ORDER BY id DESC LIMIT 20)");
        ok++;
      } catch (err) {
        if (err instanceof LeaseLost) throw err;
        if (!second && faultCode(err) === "connection") {
          lost.push(w);
          log(`${w.label}: no connection; once more after the others`);
          return; // everything above is safe to do twice
        }
        failed.add(w.u.id);
        noteFailure(w.u.id, err);
        log(`${w.label}: failed (${faultCode(err)}); it catches up next time`);
        return;
      }
      // what's new at the companies they watch, then job alerts on Telegram (after the jobs above are in this person's database)
      try {
        runAs(w.remote, () => {
          gatherNews(whoLooks().where.home);
          learnJobs(); // from what they sent and what came back, twice a day; the next comparing uses it
        });
      } catch (err) {
        log(`${w.label} company news and results: failed (${faultCode(err)})`);
      }
      try {
        const alerts = await runAs(w.remote, async () => {
          recordBoardChecks(watchResults);
          return runJobAlerts();
        });
        if (alerts.sent || alerts.note)
          log(`${w.label} alerts: ${alerts.sent} sent${alerts.waiting > 0 ? `, ${alerts.waiting} waiting` : ""}${alerts.sent || alerts.waiting ? "" : " (Telegram didn't take them)"}`);
      } catch (err) {
        log(`${w.label} alerts: failed (${faultCode(err)})`);
      }
    };
    await pool(works, 3, (w) => handOver(w, false));
    if (lost.length) await sleep(patienceMs);
    for (const w of lost) await handOver(w, true);
    message = `${full ? "full" : fast ? "fast" : "quick"} · ${summary.split(" · ").slice(0, 3).join(" · ")} · ${counts.emails} emails · ${ok} of ${here.length} accounts updated`;
    status = failed.size && !ok ? "failed" : failed.size || counts.failedSources ? "partial" : "done";
    if (ok) {
      await ask("INSERT INTO runs (kind, status, message, started_at, finished_at) VALUES ('accounts', 'done', ?, ?, ?)", [`${ok} of ${here.length} accounts updated`, since, new Date().toISOString()]);
      await ask("DELETE FROM runs WHERE kind = 'accounts' AND id NOT IN (SELECT id FROM runs WHERE kind = 'accounts' ORDER BY id DESC LIMIT 50)");
    }
    return { status, message, accounts: { total: here.length, updated: ok, failed: failed.size }, jobs: counts.jobs };
  } catch (err) {
    status = "failed";
    code = err instanceof LeaseLost ? "lease_lost" : faultCode(err);
    message = err instanceof Error ? err.message : String(err);
    throw err;
  } finally {
    counts.accounts = ok;
    counts.failedAccounts = failed.size;
    counts.rowsRead = pulled;
    counts.ms = Date.now() - begun;
    // the notes are a record, not a reason to hide what happened to the run itself
    const quietly = async (what: () => unknown) => {
      try {
        await what();
      } catch {
        // the next run marks this one as interrupted
      }
    };
    if (!noted) await quietly(() => noteReads(outcomes.filter((o) => o.count === null)));
    if (fullId) await quietly(() => ask("UPDATE runs SET status = ?, finished_at = ? WHERE id = ?", [status === "failed" ? "failed" : "done", new Date().toISOString(), fullId]));
    if (fullId) await quietly(() => ask("DELETE FROM runs WHERE kind = 'full' AND id NOT IN (SELECT id FROM runs WHERE kind = 'full' ORDER BY id DESC LIMIT 20)"));
    if (runId) await quietly(() => ask("UPDATE runs SET status = ?, message = ?, finished_at = ? WHERE id = ?", [status === "failed" ? "failed" : "done", message.slice(0, 500), new Date().toISOString(), runId]));
    // rows this run read, for the month's budget
    await quietly(() => ask(`INSERT INTO settings ("key", value) VALUES (?, ?) ON CONFLICT("key") DO UPDATE SET value = CAST(CAST(value AS INTEGER) + CAST(excluded.value AS INTEGER) AS TEXT)`, [readKey, String(pulled)]));
    await quietly(() => endRun(health, status === "skipped" ? "skipped" : status, counts, code));
    await quietly(() => lease.release());
    log(`Copied ${millions(pulled)} rows this run, ${millions(readSoFar + pulled)} this month`);
    await quietly(() => log(sayPlan(planNow(readSoFar + pulled))));
  }
}

/**
 * The catalogue is read with the owner's keys, only while its sources are read: Gemini for its few
 * AI steps (reading funding news) and the optional job APIs (Adzuna, Jooble, Google for Jobs) connected for everyone.
 */
function lendKeys(owner: UserRow | undefined): string[] {
  const lent: string[] = [];
  if (!owner) return lent;
  const KEYS = { gemini_api_key: "GEMINI_API_KEY", adzuna_app_id: "ADZUNA_APP_ID", adzuna_app_key: "ADZUNA_APP_KEY", jooble_api_key: "JOOBLE_API_KEY", jsearch_api_key: "COLDDOOR_JSEARCH_API_KEY" } as const;
  for (const [name, env] of Object.entries(KEYS) as [keyof typeof KEYS, string][]) {
    const value = runAs(tenantOf(owner), () => getSecret(name));
    if (value && !process.env[env]) {
      process.env[env] = value;
      lent.push(env);
    }
  }
  return lent;
}
