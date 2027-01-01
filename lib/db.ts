import Database from "libsql";
import fs from "node:fs";
import path from "node:path";
import { WATCH_SCHEMA } from "./companies/watch-schema";
import { currentTenant, multiUser, NoTenantError, readsThisRender, type Tenant } from "./tenant";

// Turso rewrites unquoted keyword-like column names in CREATE TABLE to capitals (key → KEY),
// and results then come back as row.KEY; the quotes around "key" below keep it lowercase.
/**
 * One SQLite database holds everything: your profile, the startups and founders
 * pulled from public sources, match scores, drafts, files and what was sent.
 *
 * - Locally (no database address): a plain file, data/founderline.db.
 * - With an address (Vercel, or your Mac once you share one database): an
 *   embedded replica. Reads come from a local copy; writes go to the Turso database
 *   and every copy catches up on its next sync. Same synchronous API either way.
 */
const DB_PATH = process.env.FOUNDERLINE_DB || path.join(process.cwd(), "data", "founderline.db");
// FOUNDERLINE_DB_URL/_TOKEN win over Vercel's Turso integration values (TURSO_DATABASE_URL/_AUTH_TOKEN):
// on 11 Dec saves made through the integration's address were lost while reads worked, so the website
// uses the same address and pass as the Mac. Always taken as a pair, never mixed.
const OWN_DB = Boolean(process.env.FOUNDERLINE_DB_URL?.trim());
const TURSO_URL = (OWN_DB ? process.env.FOUNDERLINE_DB_URL : process.env.TURSO_DATABASE_URL)?.trim() || "";
const TURSO_TOKEN = (OWN_DB ? process.env.FOUNDERLINE_DB_TOKEN : process.env.TURSO_AUTH_TOKEN)?.trim() || "";
const REPLICA_PATH =
  process.env.FOUNDERLINE_REPLICA || (process.env.VERCEL ? "/tmp/founderline-replica.db" : path.join(process.cwd(), "data", "founderline-replica.db"));
const SYNC_EVERY_MS = 10_000;
// "remote" queries Turso directly (default on Vercel); "replica" keeps a synced local copy (default on the Mac).
const REMOTE = (process.env.FOUNDERLINE_TURSO_MODE || (process.env.VERCEL ? "remote" : "replica")) === "remote";

export const usingTurso = () => multiUser() || Boolean(TURSO_URL);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT, email TEXT, location TEXT,
  linkedin_url TEXT, github TEXT, website TEXT,
  headline TEXT,
  raw_text TEXT,
  analysis_json TEXT,
  proof_points TEXT,
  preferences_json TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  "key" TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  website TEXT, domain TEXT,
  one_liner TEXT, description TEXT,
  location TEXT, country TEXT,
  team_size INTEGER,
  batch TEXT, tags TEXT,
  yc_slug TEXT,
  status TEXT NOT NULL DEFAULT 'new',          -- new | shortlisted | skipped
  best_score INTEGER, ai_score INTEGER, ai_reason TEXT, ai_angle TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS people (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  title TEXT, bio TEXT,
  linkedin_url TEXT, twitter_url TEXT, hn_user TEXT,
  email TEXT,
  email_status TEXT NOT NULL DEFAULT 'none',   -- public | site | verified | guess | none
  email_source TEXT,
  is_founder INTEGER NOT NULL DEFAULT 0,
  UNIQUE(company_id, full_name)
);

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,                        -- hn | yc
  source_id TEXT NOT NULL,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title TEXT, location TEXT, remote TEXT, visa TEXT, salary TEXT, experience TEXT,
  url TEXT, apply_url TEXT,
  text TEXT,
  posted_at TEXT,
  contact_emails TEXT,                         -- JSON array of emails written in the post
  poster TEXT,
  rule_score INTEGER, rule_reasons TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(source, source_id)
);

CREATE TABLE IF NOT EXISTS drafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
  person_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  to_email TEXT, to_name TEXT,
  subject TEXT NOT NULL, body TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'first',          -- first | followup
  parent_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft',        -- draft | approved | scheduled | sending | sent | failed | skipped | replied | interview | closed
  generated_by TEXT,
  message_id TEXT, error TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings ("key" TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',      -- running | done | failed
  message TEXT,
  log TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL, finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_jobs_company ON jobs(company_id);
CREATE INDEX IF NOT EXISTS idx_people_company ON people(company_id);
CREATE INDEX IF NOT EXISTS idx_drafts_company ON drafts(company_id);
CREATE INDEX IF NOT EXISTS idx_drafts_status ON drafts(status);
`;

type Conn = InstanceType<typeof Database>;

// Bump when migrate() gains a step: hosted databases run it once, then skip the checks.
export const SCHEMA_VERSION = "25";
type GlobalWithDb = typeof globalThis & {
  __founderlineDb?: Conn;
  __founderlineSyncedAt?: number;
  __founderlineUsedAt?: number;
  /** accounts mode: one connection per person's database (or local working copy) */
  __flTenantDbs?: Map<string, { conn: Conn; usedAt: number }>;
  /** databases whose schema this server has already checked */
  __flSchemaOk?: Set<string>;
};

/** Additive column changes for databases created by an earlier version. */
function migrate(conn: Conn) {
  const cols = (table: string) => new Set((conn.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));
  const company = cols("companies");
  if (!company.has("regions")) conn.exec("ALTER TABLE companies ADD COLUMN regions TEXT");
  if (!company.has("enriched_at")) conn.exec("ALTER TABLE companies ADD COLUMN enriched_at TEXT");
  if (!company.has("funded_at")) conn.exec("ALTER TABLE companies ADD COLUMN funded_at TEXT"); // when news reported a round
  if (!company.has("funding")) conn.exec("ALTER TABLE companies ADD COLUMN funding TEXT"); // e.g. "$5M Seed"
  if (!company.has("funding_url")) conn.exec("ALTER TABLE companies ADD COLUMN funding_url TEXT"); // the article
  const job = cols("jobs");
  if (!job.has("board")) conn.exec("ALTER TABLE jobs ADD COLUMN board TEXT"); // e.g. hn:<thread>, yc:<slug>, greenhouse:<slug>
  if (!job.has("last_seen_at")) conn.exec("ALTER TABLE jobs ADD COLUMN last_seen_at TEXT");
  if (!job.has("closed_at")) conn.exec("ALTER TABLE jobs ADD COLUMN closed_at TEXT");
  const draft = cols("drafts");
  if (!draft.has("resume_path")) conn.exec("ALTER TABLE drafts ADD COLUMN resume_path TEXT"); // tailored resume for this application
  if (!draft.has("sender_email")) conn.exec("ALTER TABLE drafts ADD COLUMN sender_email TEXT"); // which of your senders it goes from
  if (!draft.has("sender_name")) conn.exec("ALTER TABLE drafts ADD COLUMN sender_name TEXT");
  if (!draft.has("provider")) conn.exec("ALTER TABLE drafts ADD COLUMN provider TEXT"); // brevo | smtp | gmail
  if (!draft.has("provider_ref")) conn.exec("ALTER TABLE drafts ADD COLUMN provider_ref TEXT"); // Brevo batch id (cancel a scheduled email)
  if (!draft.has("resume_variant")) conn.exec("ALTER TABLE drafts ADD COLUMN resume_variant TEXT"); // resume choice for this email (null = fits the role)
  if (!draft.has("delivery")) conn.exec("ALTER TABLE drafts ADD COLUMN delivery TEXT"); // what Brevo reports for it
  if (!draft.has("delivery_at")) conn.exec("ALTER TABLE drafts ADD COLUMN delivery_at TEXT");
  if (!draft.has("delivery_note")) conn.exec("ALTER TABLE drafts ADD COLUMN delivery_note TEXT");
  if (!draft.has("reply_at")) conn.exec("ALTER TABLE drafts ADD COLUMN reply_at TEXT"); // their reply, found in Gmail
  if (!draft.has("reply_from")) conn.exec("ALTER TABLE drafts ADD COLUMN reply_from TEXT");
  if (!draft.has("reply_subject")) conn.exec("ALTER TABLE drafts ADD COLUMN reply_subject TEXT");
  if (!draft.has("reply_note")) conn.exec("ALTER TABLE drafts ADD COLUMN reply_note TEXT"); // an automatic answer (out of office)
  if (!draft.has("reply_snippet")) conn.exec("ALTER TABLE drafts ADD COLUMN reply_snippet TEXT"); // the start of their reply (Replies page)
  if (!draft.has("reply_kind")) conn.exec("ALTER TABLE drafts ADD COLUMN reply_kind TEXT"); // interview, positive, info, rejection, auto, ooo, other
  if (!draft.has("reply_seen_at")) conn.exec("ALTER TABLE drafts ADD COLUMN reply_seen_at TEXT"); // when you read it in ColdDoor
  if (!draft.has("reply_message_id")) conn.exec("ALTER TABLE drafts ADD COLUMN reply_message_id TEXT");
  // one process sends an email, and what became of it is known or said to be unknown (lib/send-state.ts)
  if (!draft.has("claim")) conn.exec("ALTER TABLE drafts ADD COLUMN claim TEXT"); // the process that has it in hand
  if (!draft.has("claimed_at")) conn.exec("ALTER TABLE drafts ADD COLUMN claimed_at TEXT");
  if (!draft.has("outcome")) conn.exec("ALTER TABLE drafts ADD COLUMN outcome TEXT"); // 'unknown': handed over, no answer came back
  // whose yes it goes by ('you', or 'auto' when ColdDoor approved it itself), and when it was last held back (lib/freshness.ts)
  addColumns(conn, "drafts", { approved_by: "TEXT", held_at: "TEXT" }, draft);
  const profile = cols("profile");
  if (!profile.has("linkedin_text")) conn.exec("ALTER TABLE profile ADD COLUMN linkedin_text TEXT");
  if (!profile.has("resume_text")) conn.exec("ALTER TABLE profile ADD COLUMN resume_text TEXT");
  conn.exec(`CREATE TABLE IF NOT EXISTS source_checks (
    source TEXT NOT NULL, "key" TEXT NOT NULL, checked_at TEXT NOT NULL, ok INTEGER NOT NULL DEFAULT 1, note TEXT,
    PRIMARY KEY (source, "key"))`);
  conn.exec("CREATE TABLE IF NOT EXISTS files (name TEXT PRIMARY KEY, mime TEXT NOT NULL, bytes BLOB NOT NULL, updated_at TEXT NOT NULL)");
  // résumés tailored to one listing (lib/tailored.ts): what they were made from decides whether they still count
  conn.exec(`CREATE TABLE IF NOT EXISTS tailored (
    id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, item_id INTEGER NOT NULL, jd_hash TEXT NOT NULL, base_hash TEXT NOT NULL, config TEXT NOT NULL,
    status TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, ref TEXT, hash TEXT, model TEXT, content TEXT, error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    UNIQUE(kind, item_id, jd_hash, base_hash, config))`);
  conn.exec("CREATE INDEX IF NOT EXISTS idx_jobs_board ON jobs(board)");
  conn.exec("CREATE INDEX IF NOT EXISTS idx_jobs_open ON jobs(closed_at)");
  conn.exec("CREATE INDEX IF NOT EXISTS idx_jobs_company_open ON jobs(company_id, closed_at, rule_score)");
  conn.exec("CREATE INDEX IF NOT EXISTS idx_drafts_sent ON drafts(sent_at)");
  // Jobs page: your marks (saved, applied, hidden…) and Gemini write-ups per job
  conn.exec(`CREATE TABLE IF NOT EXISTS job_marks (
    job_id INTEGER PRIMARY KEY, status TEXT NOT NULL, note TEXT, applied_at TEXT, updated_at TEXT NOT NULL)`);
  conn.exec("CREATE INDEX IF NOT EXISTS idx_job_marks_status ON job_marks(status)");
  conn.exec(`CREATE TABLE IF NOT EXISTS job_ai (
    job_id INTEGER NOT NULL, kind TEXT NOT NULL, content TEXT NOT NULL, model TEXT, created_at TEXT NOT NULL,
    PRIMARY KEY (job_id, kind))`);
  conn.exec("CREATE INDEX IF NOT EXISTS idx_jobs_open_score ON jobs(closed_at, rule_score)");
  // Job alerts (lib/alerts.ts): the companies you watch, and every role already sent (or seen) once
  conn.exec(`CREATE TABLE IF NOT EXISTS watched_boards (
    id INTEGER PRIMARY KEY AUTOINCREMENT, provider TEXT NOT NULL, slug TEXT NOT NULL, name TEXT, url TEXT, added_at TEXT NOT NULL,
    checked_at TEXT, status INTEGER, fails INTEGER NOT NULL DEFAULT 0, fail_notified INTEGER NOT NULL DEFAULT 0, total INTEGER, kept INTEGER,
    UNIQUE(provider, slug))`);
  conn.exec(`CREATE TABLE IF NOT EXISTS job_alerts (job_id INTEGER PRIMARY KEY, status TEXT NOT NULL, sent_at TEXT NOT NULL)`);
  conn.exec("CREATE INDEX IF NOT EXISTS idx_jobs_created ON jobs(created_at)");
  // each paid AI call (Claude, the backup writer): tokens, cost and why it was needed
  conn.exec(`CREATE TABLE IF NOT EXISTS ai_usage (
    id INTEGER PRIMARY KEY,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    purpose TEXT,
    reason TEXT,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    cache_write_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    usd REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`);
  conn.exec("CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON ai_usage(created_at)");
  // answers the AI already gave, so the same question isn't asked twice (lib/ai-cache.ts)
  conn.exec(`CREATE TABLE IF NOT EXISTS ai_cache (
    id TEXT PRIMARY KEY,
    purpose TEXT NOT NULL,
    model TEXT NOT NULL,
    answer TEXT NOT NULL,
    uses INTEGER NOT NULL DEFAULT 0,
    used_at TEXT,
    created_at TEXT NOT NULL
  )`);
  // who changed the AI's plan, models, limits, keys or the paid backup, and to what (lib/ai-usage.ts)
  conn.exec(`CREATE TABLE IF NOT EXISTS ai_changes (
    id INTEGER PRIMARY KEY,
    by_user INTEGER,
    by_name TEXT,
    what TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  // jobs from your LinkedIn job-alert emails (read from your Gmail when you switch it on)
  conn.exec(`CREATE TABLE IF NOT EXISTS inbox_jobs (
    id INTEGER PRIMARY KEY,
    source TEXT NOT NULL,
    ext_id TEXT NOT NULL,
    title TEXT NOT NULL,
    company TEXT,
    location TEXT,
    url TEXT NOT NULL,
    seen_at TEXT NOT NULL,
    status TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (source, ext_id)
  )`);
  // what the Jobs list, the Outbox and the repeat check look up row by row (each was a scan before)
  // (the plain title is there too, or Turso's SQLite 3.45 opens every job to read it)
  conn.exec("CREATE INDEX IF NOT EXISTS idx_jobs_same_role ON jobs(company_id, lower(trim(COALESCE(title, ''))), closed_at, posted_at, created_at, title)");
  // everything the Jobs list filters, counts and sorts by, so it never opens each job's full text for it
  conn.exec(
    "CREATE INDEX IF NOT EXISTS idx_jobs_list ON jobs(closed_at, company_id, title, rule_score, posted_at, created_at, source, remote, location, experience)",
  );
  conn.exec("CREATE INDEX IF NOT EXISTS idx_drafts_parent ON drafts(parent_id)");
  conn.exec("CREATE INDEX IF NOT EXISTS idx_drafts_address ON drafts(lower(trim(to_email)))");
  conn.exec("CREATE INDEX IF NOT EXISTS idx_drafts_reply ON drafts(reply_at)");
  // answers you typed on a form once and kept for the next ones (lib/saved-answers.ts)
  conn.exec(`CREATE TABLE IF NOT EXISTS saved_answers (
    id INTEGER PRIMARY KEY,
    question_key TEXT NOT NULL UNIQUE,
    question TEXT NOT NULL,
    value TEXT NOT NULL,
    personal INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  // what each day's runs did and what held them back (lib/send-days.ts), for "why no more than this a day"
  conn.exec(`CREATE TABLE IF NOT EXISTS sending_days (
    day TEXT PRIMARY KEY,
    runs INTEGER NOT NULL DEFAULT 0,
    full_runs INTEGER NOT NULL DEFAULT 0,
    no_match INTEGER NOT NULL DEFAULT 0,
    ai_waiting INTEGER NOT NULL DEFAULT 0,
    ai_stopped INTEGER NOT NULL DEFAULT 0,
    held INTEGER NOT NULL DEFAULT 0,
    no_slot INTEGER NOT NULL DEFAULT 0,
    paused INTEGER NOT NULL DEFAULT 0,
    for_you INTEGER NOT NULL DEFAULT 0
  )`);
  // where a saved answer may be used again (a company's own questions only there), when you last confirmed it and
  // what your profile said then (lib/saved-answers.ts)
  addColumns(conn, "saved_answers", { company: "TEXT", field_type: "TEXT", confirmed_at: "TEXT", profile_version: "TEXT" }, cols("saved_answers"));
  // how long you've used a skill, in your own words (lib/skill-facts.ts); a form that asked about one nobody has said is kept too
  conn.exec(`CREATE TABLE IF NOT EXISTS skill_facts (
    skill TEXT PRIMARY KEY COLLATE NOCASE,
    state TEXT NOT NULL,
    months INTEGER,
    basis TEXT,
    source TEXT NOT NULL,
    question TEXT,
    confirmed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  // what your profile said when the AI wrote something, so an answer from an older profile isn't used as if it were new
  addColumns(conn, "job_ai", { version: "TEXT" }, cols("job_ai"));
  // every time Submit was pressed, and what became of it: kept apart from "applied" (lib/apply-attempts.ts)
  conn.exec(`CREATE TABLE IF NOT EXISTS apply_attempts (
    id INTEGER PRIMARY KEY,
    job_id INTEGER NOT NULL,
    state TEXT NOT NULL,
    auto INTEGER NOT NULL DEFAULT 0,
    written_by TEXT,
    host TEXT,
    resume TEXT,
    answers TEXT NOT NULL DEFAULT '[]',
    proof TEXT,
    evidence TEXT,
    started_at TEXT NOT NULL,
    settled_at TEXT,
    settled_by TEXT
  )`);
  conn.exec("CREATE INDEX IF NOT EXISTS idx_apply_attempts_job ON apply_attempts(job_id, id)");
  conn.exec("CREATE INDEX IF NOT EXISTS idx_apply_attempts_state ON apply_attempts(state)");
  // the ones from before the table: confirmed by the site, or pressed and never heard of again
  conn.exec(`INSERT INTO apply_attempts (job_id, state, auto, written_by, answers, proof, started_at, settled_at, settled_by)
    SELECT a.job_id, CASE json_extract(a.content, '$.state') WHEN 'submitted' THEN 'confirmed' ELSE 'unknown' END,
           CASE WHEN json_extract(a.content, '$.auto') THEN 1 ELSE 0 END, json_extract(a.content, '$.by'),
           COALESCE(json_extract(a.content, '$.answers'), '[]'), json_extract(a.content, '$.proof'),
           COALESCE(json_extract(a.content, '$.at'), a.created_at), a.created_at, CASE json_extract(a.content, '$.state') WHEN 'submitted' THEN 'site' END
    FROM job_ai a WHERE a.kind = 'sent' AND json_valid(a.content) AND NOT EXISTS (SELECT 1 FROM apply_attempts t WHERE t.job_id = a.job_id)`);
  // what each listing says of itself (its profession, who may take it), read once for everybody, and what
  // came of comparing it with you: fits, to check, or left out, why, and the parts of its fit (lib/relevance)
  addColumns(conn, "jobs", { reading: "TEXT", reading_v: "INTEGER", reading_of: "INTEGER", verdict: "TEXT", verdict_why: "TEXT", verdict_code: "TEXT", fit_parts: "TEXT", ai_reading: "TEXT", access: "TEXT", from_country: "TEXT", kept_sum: "TEXT" }, cols("jobs"));
  conn.exec("CREATE INDEX IF NOT EXISTS idx_jobs_verdict ON jobs(closed_at, verdict, verdict_code, rule_score, posted_at, created_at, company_id, title)");
  // the repeat check again, now that the copy that's most for them is the one that shows (lib/jobs.ts)
  conn.exec("CREATE INDEX IF NOT EXISTS idx_jobs_same_kind ON jobs(company_id, lower(trim(COALESCE(title, ''))), closed_at, verdict, posted_at, created_at, title)");
  // the Jobs list walks it from the newest job and stops after thirty; its totals only go through the days your age limit leaves
  conn.exec("CREATE INDEX IF NOT EXISTS idx_jobs_newest ON jobs(closed_at, posted_at, verdict, rule_score, company_id, created_at, title)");
  // "was this job written about already" (lib/relevance/results.ts), by the job and not through every email that went out
  conn.exec("CREATE INDEX IF NOT EXISTS idx_drafts_job ON drafts(job_id)");
  // what the Numbers page counts by, so it never opens a job's text for it
  conn.exec("CREATE INDEX IF NOT EXISTS idx_jobs_counted ON jobs(created_at, source, verdict, verdict_code, access, from_country, rule_score)");
  // companies and lists you watch in the company directory, and the news about them (lib/companies/watch.ts)
  for (const sql of WATCH_SCHEMA) conn.exec(sql);
  // a running job stamps this every minute, so one whose server died is noticed in minutes (lib/runner.ts)
  if (!cols("runs").has("beat_at")) conn.exec("ALTER TABLE runs ADD COLUMN beat_at TEXT");
  conn.exec(`INSERT INTO settings ("key", value) VALUES ('schema_version', '${SCHEMA_VERSION}') ON CONFLICT("key") DO UPDATE SET value = excluded.value`);
}

/** True when this database already has the current schema (one cheap query). */
function schemaCurrent(conn: Conn): boolean {
  try {
    const row = conn.prepare(`SELECT value FROM settings WHERE "key" = 'schema_version'`).get() as { value: string } | undefined;
    return row?.value === SCHEMA_VERSION;
  } catch {
    return false; // brand-new database: no settings table yet
  }
}

// ---------------------------------------------------------------- named placeholders
// libsql sends named placeholders (@name, :name, $name) to Turso as blanks: on 11 Dec one Profile
// save stored NULL in every column. Statements that use them are rewritten to plain ? placeholders,
// with the values passed in the same order, so every caller can keep writing @name.

type Positional = { sql: string; names: string[] };
const positionalCache = new Map<string, Positional | null>();

/** "… VALUES (@a, @b)" → "… VALUES (?, ?)" + ["a", "b"]; quoted text and -- comments are left alone. */
export function toPositional(sql: string): Positional | null {
  const cached = positionalCache.get(sql);
  if (cached !== undefined) return cached;
  let out = "";
  const names: string[] = [];
  let plain = false;
  for (let i = 0; i < sql.length; ) {
    const ch = sql[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      let j = i + 1;
      while (j < sql.length && !(sql[j] === ch && sql[j + 1] !== ch)) j += sql[j] === ch ? 2 : 1;
      out += sql.slice(i, j + 1);
      i = j + 1;
    } else if (ch === "-" && sql[i + 1] === "-") {
      const end = sql.indexOf("\n", i) === -1 ? sql.length : sql.indexOf("\n", i);
      out += sql.slice(i, end);
      i = end;
    } else if ((ch === "@" || ch === ":" || ch === "$") && /[A-Za-z_]/.test(sql[i + 1] ?? "") && !/\w/.test(sql[i - 1] ?? "")) {
      let j = i + 1;
      while (j < sql.length && /\w/.test(sql[j])) j++;
      names.push(sql.slice(i + 1, j));
      out += "?";
      i = j;
    } else {
      if (ch === "?") plain = true;
      out += ch;
      i++;
    }
  }
  const result = names.length && !plain ? { sql: out, names } : null;
  positionalCache.set(sql, result);
  return result;
}

// Turso can drop a remote session ("stream not found") between requests on a warm Vercel server; on
// 11 Dec that failed a Schedule click halfway. A connection idle for a while is replaced, and a statement
// that hits a dropped session is prepared again on a fresh connection and run once more (never inside
// a transaction, where the earlier statements would be lost).
// Opening a connection takes the server about a tenth of a second, so one that was idle is asked
// a tiny question first and only replaced when it really was dropped.
const REMOTE_IDLE_MS = 30_000;
const STALE = /stream not found|stream expired|invalid baton|baton.*(expired|invalid)/i;

/**
 * A fault on the way to the database, not an answer from it: the session was dropped, the connection
 * closed or the service was briefly away (22 Dec: "connection closed before message completed"
 * stopped two workspaces mid-pass). Whether the statement ran is unknown, so only reads, and work
 * that's safe to run twice, may be tried again.
 */
export const connectionLost = (err: unknown): boolean =>
  STALE.test(String(err)) || /connection (closed|reset|refused|aborted)|closed before message|broken pipe|error sending request|operation timed out|dns error|unexpected eof|end of file before|fetch failed|ECONNRESET|ETIMEDOUT|EPIPE|socket hang up|other side closed|(HTTP )?status[= ](code )?(429|50[0234])/i.test(String(err));

/** The next question for this database opens a new connection. */
export function forgetConnection(t: Tenant): void {
  (globalThis as GlobalWithDb).__flTenantDbs?.delete(t.localPath ? `file:${t.localPath}` : t.dbUrl);
}

const inTransaction = (conn: Conn) => {
  try {
    return Boolean((conn as unknown as { inTransaction: boolean }).inTransaction);
  } catch {
    return false;
  }
};

// one statement is tried at most twice: the new connection it's tried on doesn't try again itself
let tryingAgain = false;
function onFreshConnection<T>(work: (conn: Conn) => T): T {
  tryingAgain = true;
  try {
    return work(freshConnection());
  } finally {
    tryingAgain = false;
  }
}

function freshConnection(): Conn {
  if (multiUser()) {
    const t = currentTenant();
    if (t) (globalThis as GlobalWithDb).__flTenantDbs?.delete(t.localPath ? `file:${t.localPath}` : t.dbUrl);
  } else (globalThis as GlobalWithDb).__founderlineDb = undefined;
  return db();
}

// Turso is asked to describe every new statement before it runs, a round trip of its own. A statement
// is kept for as long as its connection, so from the second time on each query costs one trip, not two.
const KEEP_STATEMENTS = 400;
function keeper<T>(on: boolean) {
  const kept = new Map<string, T>();
  return {
    get: (sql: string) => (on ? kept.get(sql) : undefined),
    set: (sql: string, stmt: T) => {
      if (!on) return stmt;
      if (kept.size >= KEEP_STATEMENTS) kept.delete(kept.keys().next().value!);
      kept.set(sql, stmt);
      return stmt;
    },
  };
}

/**
 * With a database file the driver gives a statement its new values before putting it back to the
 * start. .all(), .run() and .iterate() cope with that; .get() after one of them answers for the
 * values before, so for somebody else's row, and after a question that was refused it's refused the
 * same way again (tests/statements.test.ts). From then on .get() has a statement of its own, a new one
 * after each refusal. A database far away gets the values with every question: nothing to do there.
 */
function getApart(conn: Conn): Conn {
  type Ways = Record<string, ((...values: unknown[]) => unknown) | undefined>;
  const prepare = conn.prepare.bind(conn) as unknown as (sql: string) => Ways;
  (conn as unknown as { prepare: (sql: string) => Ways }).prepare = (sql) => {
    const stmt = prepare(sql);
    let own: Ways | undefined;
    let used = false;
    for (const way of ["all", "run", "iterate"]) {
      const ask = stmt[way]?.bind(stmt);
      if (ask) stmt[way] = (...values) => ((used = true), ask(...values));
    }
    const get = stmt.get?.bind(stmt);
    if (get)
      stmt.get = (...values) => {
        try {
          return used ? (own ??= prepare(sql)).get!(...values) : get(...values);
        } catch (e) {
          used = true;
          own = undefined;
          throw e;
        }
      };
    return stmt;
  };
  return conn;
}

/** Every database the app opens is opened here: a file on this computer, or one far away (libsql://…). */
export function openDatabase(where: string, options?: object): Conn {
  const conn = new Database(where, options as never);
  return /^(libsql|https?|wss?):/i.test(where) ? sayLimit(conn) : getApart(conn);
}

/** The code a page's error carries when the database plan's monthly limit is used up (components/PageError.tsx). */
export const LIMIT_CODE = "database-limit";
/** The provider refuses everything until the month is over: not a slow database, and trying again is no use. */
export const overLimit = (err: unknown): boolean => /\bBLOCKED\b|(?:reads|writes) are blocked/.test(String(err instanceof Error ? `${(err as { code?: string }).code ?? ""} ${err.message}` : err));
function sayLimit(conn: Conn): Conn {
  const told = <T>(work: () => T): T => {
    try {
      return work();
    } catch (err) {
      if (err instanceof Error && overLimit(err)) (err as { digest?: string }).digest = LIMIT_CODE; // Next keeps a code an error already has
      throw err;
    }
  };
  const prepare = conn.prepare.bind(conn) as unknown as (sql: string) => Record<string, unknown>;
  const exec = conn.exec.bind(conn);
  Object.assign(conn, {
    exec: (sql: string) => told(() => exec(sql)),
    prepare: (sql: string) => {
      const st = told(() => prepare(sql));
      for (const m of ["run", "get", "all"]) {
        const f = (st[m] as ((...a: unknown[]) => unknown) | undefined)?.bind(st);
        if (f) st[m] = (...a: unknown[]) => told(() => f(...a));
      }
      return st;
    },
  });
  return conn;
}

const columnsOf = (conn: Pick<Conn, "prepare">, table: string) => new Set((conn.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));

/** Every table's columns in one question: a database far away answers table by table slowly. */
export function columnsNow(conn: Pick<Conn, "prepare">): (table: string) => Set<string> {
  const all = new Map<string, Set<string>>();
  try {
    const rows = conn.prepare("SELECT m.name AS in_table, p.name AS col FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table'").all() as { in_table: string; col: string }[];
    for (const r of rows) (all.get(r.in_table) ?? all.set(r.in_table, new Set()).get(r.in_table)!).add(r.col);
  } catch {
    // it can't say it like that: each table is asked below
  }
  return (table) => all.get(table) ?? columnsOf(conn, table);
}

/** Columns that came after a table was first made. Only ever added; two servers starting together may both try, and that's fine. */
export function addColumns(conn: Pick<Conn, "exec" | "prepare">, table: string, columns: Record<string, string>, have = columnsOf(conn, table)): void {
  for (const [name, type] of Object.entries(columns)) {
    if (have.has(name)) continue;
    try {
      conn.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
    } catch (err) {
      if (!/duplicate column/i.test(String(err))) throw err;
    }
  }
}

/** For a connection used as it is (the accounts database): keeps its prepared statements. */
export function keepStatements(conn: Conn): Conn {
  const prepare = conn.prepare.bind(conn);
  const kept = keeper<ReturnType<Conn["prepare"]>>(true);
  (conn as unknown as { prepare: (sql: string) => unknown }).prepare = (sql: string) => kept.get(sql) ?? kept.set(sql, prepare(sql));
  return conn;
}

/** Is a connection that was idle still usable? (one small question; false when Turso dropped it) */
export function stillOpen(conn: Conn): boolean {
  try {
    (conn as unknown as { __ping?: () => unknown }).__ping?.();
    return true;
  } catch {
    return false;
  }
}
export function withPing(conn: Conn): Conn {
  const prepare = conn.prepare.bind(conn);
  let stmt: { get(): unknown } | undefined;
  (conn as unknown as { __ping: () => unknown }).__ping = () => (stmt ??= prepare("SELECT 1 AS ok") as unknown as { get(): unknown }).get();
  return conn;
}

/** A statement that only reads. */
export const isRead = (sql: string): boolean => /^\s*(SELECT|WITH)\b/i.test(sql) && !/\b(INSERT|UPDATE|DELETE|REPLACE)\s+(INTO|OR|FROM|[a-z_]+\s+SET)\b/i.test(sql);
const copy = (v: unknown): unknown => (Array.isArray(v) ? v.map((r) => ({ ...(r as object) })) : v && typeof v === "object" ? { ...v } : v);

let connections = 0;

/** Exported for tests. */
export function wrapConnection(conn: Conn, remote: boolean = Boolean(TURSO_URL && REMOTE)): Conn {
  const id = ++connections; // part of what a render remembers: two people's databases never share an answer
  const prepare = conn.prepare.bind(conn) as (sql: string) => unknown;
  // a dropped session never ran the statement; after any other fault only a read is asked again
  const canRetry = (err: unknown, reads = false) => Boolean(remote && !tryingAgain && (reads ? connectionLost(err) : STALE.test(String(err))) && !inTransaction(conn));
  const kept = keeper<Record<string, (...args: unknown[]) => unknown>>(remote);
  const exec = conn.exec.bind(conn);
  (conn as unknown as { exec: (sql: string) => unknown }).exec = (sql: string) => {
    readsThisRender()?.clear();
    return exec(sql);
  };
  (conn as unknown as { prepare: (sql: string) => unknown }).prepare = (sql: string) => {
    const known = kept.get(sql);
    if (known) return known;
    const p = toPositional(sql);
    const reads = isRead(sql);
    let stmt: Record<string, (...args: unknown[]) => unknown>;
    try {
      stmt = prepare(p ? p.sql : sql) as typeof stmt;
    } catch (err) {
      if (canRetry(err, true)) return onFreshConnection((c) => c.prepare(sql)); // preparing changes nothing
      throw err;
    }
    const order = (args: unknown[]) => {
      const one = args[0];
      if (!p || args.length !== 1 || !one || typeof one !== "object" || Array.isArray(one) || one instanceof Uint8Array) return args;
      return p.names.map((n) => (one as Record<string, unknown>)[n] ?? null);
    };
    for (const m of ["run", "get", "all", "iterate"]) {
      const f = stmt[m]?.bind(stmt);
      if (!f) continue;
      stmt[m] = (...args: unknown[]) => {
        // within one page render the same question is asked once; anything written starts afresh
        const seen = readsThisRender();
        let key: string | null = null;
        if (reads && seen && (m === "get" || m === "all")) {
          try {
            key = `${id}|${m}|${sql}|${JSON.stringify(args)}`;
          } catch {
            key = null;
          }
          if (key && seen.has(key)) return copy(seen.get(key));
        } else if (!reads) seen?.clear();
        try {
          const out = f(...order(args));
          if (key) seen!.set(key, copy(out));
          return out;
        } catch (err) {
          if (m !== "iterate" && canRetry(err, reads)) return onFreshConnection((c) => (c.prepare(sql) as unknown as typeof stmt)[m](...args));
          throw err;
        }
      };
    }
    return kept.set(sql, stmt);
  };
  return conn;
}

function openLocal(file: string): Conn {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const conn = openDatabase(file);
  conn.pragma("journal_mode = WAL");
  conn.pragma("foreign_keys = ON");
  conn.pragma("busy_timeout = 5000");
  conn.exec(SCHEMA);
  migrate(conn);
  return conn;
}

/**
 * Accounts mode: the signed-in person's own database (or, in a refresh, a local working copy of
 * it). With nobody signed in it refuses, so a request can never fall back to someone else's data.
 */
function tenantDb(): Conn {
  const t = currentTenant();
  if (!t) throw new NoTenantError();
  const g = globalThis as GlobalWithDb;
  const conns = (g.__flTenantDbs ??= new Map());
  const key = t.localPath ? `file:${t.localPath}` : t.dbUrl;
  let e = conns.get(key);
  if (e && !t.localPath && Date.now() - e.usedAt > REMOTE_IDLE_MS && !inTransaction(e.conn) && !stillOpen(e.conn)) {
    conns.delete(key); // idle a while, and Turso dropped the session
    e = undefined;
  }
  if (!e) {
    let conn: Conn;
    if (t.localPath) conn = openLocal(t.localPath);
    else {
      conn = withPing(openDatabase(t.dbUrl, { authToken: process.env.FOUNDERLINE_GROUP_TOKEN?.trim() ?? "" }));
      const checked = (g.__flSchemaOk ??= new Set());
      if (!checked.has(key)) {
        if (!schemaCurrent(conn)) {
          conn.exec(SCHEMA);
          migrate(conn);
        }
        checked.add(key); // once per server: a new connection to the same database doesn't check again
      }
    }
    e = { conn: wrapConnection(conn, !t.localPath), usedAt: Date.now() };
    conns.set(key, e);
  }
  e.usedAt = Date.now();
  return e.conn;
}

export function db(): Conn {
  if (multiUser()) return tenantDb();
  const g = globalThis as GlobalWithDb;
  if (g.__founderlineDb && TURSO_URL && REMOTE && Date.now() - (g.__founderlineUsedAt ?? 0) > REMOTE_IDLE_MS && !inTransaction(g.__founderlineDb)) {
    g.__founderlineDb = undefined; // idle a while on a warm server: start a fresh session
  }
  g.__founderlineUsedAt = Date.now();
  if (!g.__founderlineDb) {
    let conn: Conn;
    if (TURSO_URL && REMOTE) {
      // Vercel: query Turso directly. A local copy would be re-downloaded on every cold start
      // (each new server starts empty), which eats Turso's monthly sync allowance.
      conn = openDatabase(TURSO_URL, { authToken: TURSO_TOKEN });
      if (!schemaCurrent(conn)) {
        conn.exec(SCHEMA);
        migrate(conn);
      }
    } else if (TURSO_URL) {
      fs.mkdirSync(path.dirname(REPLICA_PATH), { recursive: true });
      conn = openDatabase(REPLICA_PATH, { syncUrl: TURSO_URL, authToken: TURSO_TOKEN });
      (conn as unknown as { sync(): unknown }).sync();
      g.__founderlineSyncedAt = Date.now();
      // Schema changes are idempotent; skip the round trips once the remote has them.
      if (!schemaCurrent(conn)) {
        conn.exec(SCHEMA);
        migrate(conn);
        (conn as unknown as { sync(): unknown }).sync();
      }
    } else {
      fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
      conn = openDatabase(DB_PATH);
      conn.pragma("journal_mode = WAL");
      conn.pragma("foreign_keys = ON");
      conn.pragma("busy_timeout = 5000");
      conn.exec(SCHEMA);
      migrate(conn);
    }
    g.__founderlineDb = wrapConnection(conn);
  } else if (TURSO_URL && !REMOTE && Date.now() - (g.__founderlineSyncedAt ?? 0) > SYNC_EVERY_MS) {
    // pick up what other copies (your Mac, the daily refresh) wrote since the last look
    try {
      (g.__founderlineDb as unknown as { sync(): unknown }).sync();
    } catch {
      // offline for a moment: keep serving the local copy
    }
    g.__founderlineSyncedAt = Date.now();
  }
  return g.__founderlineDb;
}

/** Push pending writes and pull others' (no-op for a plain local file). */
export function syncNow(): void {
  if (multiUser()) return; // every person's database is queried directly
  const g = globalThis as GlobalWithDb;
  if (TURSO_URL && !REMOTE && g.__founderlineDb) {
    (g.__founderlineDb as unknown as { sync(): unknown }).sync();
    g.__founderlineSyncedAt = Date.now();
  }
}

export const now = () => new Date().toISOString();

export function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
