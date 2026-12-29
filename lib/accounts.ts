import { multiUser } from "./tenant";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type Database from "libsql";
import { addColumns, columnsNow, connectionLost, isRead, keepStatements, openDatabase, stillOpen, withPing } from "./db";
import type { Tenant } from "./tenant";
import { Told } from "./told";

/**
 * Accounts, when several people use one ColdDoor (FOUNDERLINE_MULTI_USER=1).
 *
 * The accounts database (FOUNDERLINE_HOME_DB_URL) holds only who has signed up: email, name, a
 * scrypt hash of the password, their role and the name of their own database. Everything else a
 * person has (profile, resume, emails, replies, settings, encrypted keys) lives in that database
 * and nowhere else. Every database is in one Turso group and opened with its group key
 * (FOUNDERLINE_GROUP_TOKEN); new ones are made through Turso's API (TURSO_PLATFORM_TOKEN) as a
 * copy of the job catalogue (FOUNDERLINE_CATALOG_DB), so a new account starts with every job.
 */

type Conn = InstanceType<typeof Database>;

export interface UserRow {
  id: number;
  email: string;
  name: string;
  password_hash: string;
  role: "admin" | "member";
  db_name: string;
  db_url: string;
  secret_material: string | null;
  status: "active" | "disabled";
  session_version: number;
  created_at: string;
  last_login_at: string | null;
  failed_logins: number;
  locked_until: string | null;
  /** "Sign in with Google": the Google account's id (its "sub"), and its email for display */
  google_sub: string | null;
  google_email: string | null;
  /** when this person showed that the email is theirs (a code sent to it, or Google's word); empty: nobody has checked */
  email_proved_at: string | null;
}

const HOME_SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  db_name TEXT NOT NULL UNIQUE,
  db_url TEXT NOT NULL,
  secret_material TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  session_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  last_login_at TEXT,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT
);
CREATE TABLE IF NOT EXISTS app_settings ("key" TEXT PRIMARY KEY, value TEXT NOT NULL);
-- the browser extension's keys, one for each browser: only their SHA-256 hash (lib/extension-keys.ts)
CREATE TABLE IF NOT EXISTS extension_keys (
  key_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS extension_keys_user ON extension_keys (user_id);
-- a code a signed-in page makes and the extension swaps for its key: once, within ten minutes (lib/extension-keys.ts)
CREATE TABLE IF NOT EXISTS extension_codes (
  code_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  what TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
-- workspaces (lib/workspaces.ts): a person's Regular Jobs workspace is their own database (users.db_url,
-- no row here); every workspace of client work has a database of its own and a row here. Its mode column
-- (contractor, freelance, or empty for one that holds both, as they all did at first) is added below
CREATE TABLE IF NOT EXISTS workspaces (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('freelance')),
  name TEXT NOT NULL,
  profile_type TEXT,
  owner_user_id INTEGER NOT NULL,
  db_name TEXT NOT NULL UNIQUE,
  db_url TEXT NOT NULL,
  secret_material TEXT,
  created_at TEXT NOT NULL,
  archived_at TEXT
);
CREATE TABLE IF NOT EXISTS workspace_members (
  workspace_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'member')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS workspace_members_user ON workspace_members (user_id);
-- "Forgot password": an HMAC of the emailed 6-digit code and its limits (lib/password-reset.ts)
CREATE TABLE IF NOT EXISTS password_resets (
  user_id INTEGER PRIMARY KEY,
  code_hash TEXT,
  expires_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT,
  sends INTEGER NOT NULL DEFAULT 0,
  window_start TEXT
);
-- companies that hire in other countries, by what their own public listings say (lib/companies): each
-- point with its words, the listing and the day it was last seen; and what changed. Nothing about users.
CREATE TABLE IF NOT EXISTS company_book (
  "key" TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  domain TEXT,
  website TEXT,
  board TEXT,
  one_liner TEXT,
  hq TEXT,
  stage TEXT,
  tags TEXT NOT NULL DEFAULT ',',
  takes TEXT NOT NULL DEFAULT ',',
  open INTEGER NOT NULL DEFAULT 0,
  facts TEXT NOT NULL,
  work_facts TEXT,
  last_seen TEXT,
  added_at TEXT NOT NULL,
  changed_at TEXT,
  written_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS company_book_name ON company_book (lower(name));
CREATE TABLE IF NOT EXISTS company_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  "key" TEXT NOT NULL,
  what TEXT NOT NULL,
  quote TEXT,
  url TEXT,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS company_changes_key ON company_changes ("key", id);
-- the scheduled work (lib/scheduler.ts): who is working, when each source was read and is due again,
-- how far each workspace has been given the shared listings, and a short history for the Health page.
-- Counts, times and short codes only: nothing personal.
CREATE TABLE IF NOT EXISTS leases (
  name TEXT PRIMARY KEY,
  holder TEXT NOT NULL,
  acquired_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS source_health (
  source TEXT PRIMARY KEY,
  every_minutes INTEGER NOT NULL,
  last_started_at TEXT,
  last_success_at TEXT,
  last_ms INTEGER,
  last_count INTEGER,
  last_added INTEGER,
  last_changed INTEGER,
  last_error TEXT,
  failures INTEGER NOT NULL DEFAULT 0,
  next_due_at TEXT
);
CREATE TABLE IF NOT EXISTS workspace_feeds (
  workspace_id INTEGER PRIMARY KEY,
  "cursor" INTEGER NOT NULL DEFAULT 0,
  checked_at TEXT,
  filled_at TEXT,
  last_added INTEGER,
  last_updated INTEGER,
  last_error TEXT,
  failures INTEGER NOT NULL DEFAULT 0,
  retry_at TEXT
);
CREATE TABLE IF NOT EXISTS account_feeds (
  user_id INTEGER PRIMARY KEY,
  "cursor" INTEGER NOT NULL DEFAULT 0,
  checked_at TEXT,
  filled_at TEXT,
  last_jobs INTEGER,
  new_jobs_at TEXT,
  autopilot_at TEXT,
  last_error TEXT,
  failures INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS pipeline_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  stage TEXT NOT NULL,
  "trigger" TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  beat_at TEXT NOT NULL,
  finished_at TEXT,
  counts TEXT NOT NULL DEFAULT '{}',
  error TEXT
);
CREATE INDEX IF NOT EXISTS pipeline_runs_stage ON pipeline_runs (stage, started_at);
-- a mailbox used in more than one place keeps one daily limit, one pause and one email per person
-- (lib/mailbox-ledger.ts). Addresses are keyed hashes; nothing here says what an email was about.
CREATE TABLE IF NOT EXISTS mailbox_sends (
  ref TEXT PRIMARY KEY,
  mailbox TEXT NOT NULL,
  recipient TEXT NOT NULL,
  at TEXT NOT NULL,
  state TEXT NOT NULL,
  letter TEXT
);
CREATE INDEX IF NOT EXISTS mailbox_sends_day ON mailbox_sends (mailbox, at);
CREATE INDEX IF NOT EXISTS mailbox_sends_person ON mailbox_sends (mailbox, recipient);
CREATE TABLE IF NOT EXISTS mailbox_pauses (
  mailbox TEXT PRIMARY KEY,
  until TEXT NOT NULL
);
`;

/** What a sign-up can be told (the sign-up page shows these by code, never text from the address bar). */
export const SIGNUP_MESSAGES = {
  email: "Enter a valid email address.",
  name: "Enter your name.",
  password: "Use at least 10 characters that aren't easy to guess.",
  taken: "There's already an account with that email. Sign in instead.",
  not_open: "ColdDoor isn't open yet: the owner sets it up first.",
  closed: "New sign-ups are closed. Ask the owner to let you in.",
  full: "ColdDoor is full right now. Ask the owner to raise the seat limit.",
  code: "That setup code isn't right.",
} as const;
export type SignupCode = keyof typeof SIGNUP_MESSAGES;

export class AccountError extends Told {
  constructor(
    message: string,
    readonly code?: SignupCode,
  ) {
    super(message);
  }
}
const signupError = (code: SignupCode, message: string = SIGNUP_MESSAGES[code]) => new AccountError(message, code);

type GlobalWithHome = typeof globalThis & { __flHome?: { conn: Conn; at: number }; __flHomeChecked?: string; __flUsers?: Map<number, { at: number; user: UserRow }> };
const g = globalThis as GlobalWithHome;

/** Turso drops a connection that sat idle for a few seconds; its next question then fails with one of these. */
const STALE = /stream not found|stream expired|invalid baton|baton.*(expired|invalid)/i;

/**
 * Any question on the accounts database that finds its connection dropped (22 Dec: sign-ins with
 * Google and new workspaces failed after a few idle seconds) is asked again once on a new one.
 */
let askingAgain = false; // one more try, on a new connection, never a chain of them
export function retrying(conn: Conn): Conn {
  const prepare = conn.prepare.bind(conn);
  const exec = conn.exec.bind(conn);
  const again = <T>(work: (fresh: Conn) => T): T => {
    askingAgain = true;
    try {
      g.__flHome = undefined;
      return work(homeDb());
    } finally {
      askingAgain = false;
    }
  };
  (conn as unknown as { exec: (sql: string) => unknown }).exec = (sql: string) => {
    try {
      return exec(sql);
    } catch (err) {
      if (!askingAgain && STALE.test(String(err))) return again((c) => c.exec(sql));
      throw err;
    }
  };
  (conn as unknown as { prepare: (sql: string) => unknown }).prepare = (sql: string) => {
    let stmt: Record<string, (...args: unknown[]) => unknown>;
    try {
      stmt = prepare(sql) as unknown as typeof stmt;
    } catch (err) {
      if (!askingAgain && connectionLost(err)) return again((c) => c.prepare(sql)); // preparing changes nothing
      throw err;
    }
    // after a dropped session the statement never ran; after any other fault only a read is asked again
    const askAgain = (err: unknown) => !askingAgain && (isRead(sql) ? connectionLost(err) : STALE.test(String(err)));
    for (const m of ["run", "get", "all"]) {
      const f = stmt[m]?.bind(stmt);
      if (!f) continue;
      stmt[m] = (...args: unknown[]) => {
        try {
          return f(...args);
        } catch (err) {
          if (askAgain(err)) return again((c) => (c.prepare(sql) as unknown as typeof stmt)[m](...args));
          throw err;
        }
      };
    }
    return stmt;
  };
  return conn;
}

export function homeDb(): Conn {
  const url = process.env.FOUNDERLINE_HOME_DB_URL?.trim();
  const token = process.env.FOUNDERLINE_GROUP_TOKEN?.trim();
  if (!url || !token) throw new AccountError("Accounts aren't set up (FOUNDERLINE_HOME_DB_URL / FOUNDERLINE_GROUP_TOKEN).");
  // a remote session idle for a while may have been dropped by Turso: replace it only when it was
  if (g.__flHome && Date.now() - g.__flHome.at > 30_000 && !stillOpen(g.__flHome.conn)) g.__flHome = undefined;
  if (!g.__flHome && g.__flHomeChecked === url) g.__flHome = { conn: keepStatements(retrying(withPing(openDatabase(url, { authToken: token })))), at: Date.now() };
  if (!g.__flHome) {
    const conn = keepStatements(retrying(withPing(openDatabase(url, { authToken: token }))));
    conn.exec(HOME_SCHEMA);
    const have = columnsNow(conn);
    addColumns(conn, "users", { failed_logins: "INTEGER NOT NULL DEFAULT 0", locked_until: "TEXT", google_sub: "TEXT", google_email: "TEXT", email_proved_at: "TEXT" }, have("users"));
    addColumns(conn, "workspaces", { mode: "TEXT" }, have("workspaces"));
    // when a workspace has something to do by itself next (lib/freelance/automation.ts); empty: nothing
    addColumns(conn, "workspace_feeds", { next_work_at: "TEXT" }, have("workspace_feeds"));
    addColumns(conn, "mailbox_sends", { letter: "TEXT" }, have("mailbox_sends"));
    // what a connected browser may do and where, when its key ends, and the one before (lib/extension-keys.ts)
    addColumns(conn, "extension_keys", { scopes: "TEXT", workspaces: "TEXT", expires_at: "TEXT", name: "TEXT", renewed_at: "TEXT", previous_hash: "TEXT", previous_until: "TEXT" }, have("extension_keys"));
    // one ColdDoor account per Google account (after the columns exist, so older databases work too)
    conn.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub ON users (google_sub) WHERE google_sub IS NOT NULL");
    g.__flHome = { conn, at: Date.now() };
    g.__flHomeChecked = url; // the tables are checked once per server
  }
  g.__flHome.at = Date.now();
  return g.__flHome.conn;
}

const now = () => new Date().toISOString();

// ---------------------------------------------------------------- passwords

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [kind, n, r, p, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const got = crypto.scryptSync(password, Buffer.from(salt, "base64"), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

/**
 * What an account made with Google (and no password yet) has in password_hash. It never matches a
 * password; Forgot password or Account → Password sets a real one. (An empty hash means something
 * else: the owner's account waiting for its setup code.)
 */
export const NO_PASSWORD = "none$google";

export const hasPassword = (u: Pick<UserRow, "password_hash">): boolean => u.password_hash.startsWith("scrypt$");

export function passwordProblem(password: string): string | null {
  if (password.length < 10) return "Use at least 10 characters.";
  if (password.length > 200) return "That password is too long.";
  if (/^(.)\1+$/.test(password) || /^(password|1234567890|qwertyuiop)/i.test(password)) return "Pick a less guessable password.";
  return null;
}

// ---------------------------------------------------------------- settings of the whole app

export function appSetting(key: string, fallback: string): string {
  const r = homeDb().prepare(`SELECT value FROM app_settings WHERE "key" = ?`).get(key) as { value: string } | undefined;
  return r?.value ?? fallback;
}

/** Several at once, in one request. */
export function setAppSettings(entries: [key: string, value: string][]): void {
  homeDb()
    .prepare(`INSERT INTO app_settings ("key", value) SELECT value->>0, value->>1 FROM json_each(?) WHERE true ON CONFLICT("key") DO UPDATE SET value = excluded.value`)
    .run(JSON.stringify(entries));
}

export function setAppSetting(key: string, value: string): void {
  homeDb().prepare(`INSERT INTO app_settings ("key", value) VALUES (?, ?) ON CONFLICT("key") DO UPDATE SET value = excluded.value`).run(key, value);
}

/** The country somebody's job search goes by, noted by the refresh for their client work: a country code or two, nothing else. */
export const noteHomes = (homes: [userId: number, countries: string[]][]): void => setAppSettings(homes.map(([id, c]) => [`home_of:${id}`, c.slice(0, 2).join(",")]));
export const homeFromJobs = (userId: number): string[] => (multiUser() && userId > 0 ? appSetting(`home_of:${userId}`, "").split(",").filter((c) => /^[A-Z]{2}$/.test(c)) : []);

export const seatLimit = () => Math.max(1, Number(appSetting("seat_limit", "10")) || 10);
export const signupsOpen = () => appSetting("signups", "open") === "open";

// ---------------------------------------------------------------- users

export function userCount(): number {
  return (homeDb().prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
}

export function listUsers(): UserRow[] {
  return homeDb().prepare("SELECT * FROM users ORDER BY id").all() as UserRow[];
}

export function findUserByEmail(email: string): UserRow | undefined {
  return homeDb().prepare("SELECT * FROM users WHERE email = ?").get(email.trim().toLowerCase()) as UserRow | undefined;
}

/** The account behind a session (cached 30 s per server, so pages don't ask on every render). */
export function getUser(id: number): UserRow | undefined {
  const cache = (g.__flUsers ??= new Map());
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < 30_000) return hit.user;
  const user = homeDb().prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow | undefined;
  if (user) cache.set(id, { at: Date.now(), user });
  else cache.delete(id);
  return user;
}

export function forgetUser(id: number): void {
  g.__flUsers?.delete(id);
}

export function tenantOf(u: UserRow): Tenant {
  return {
    userId: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    dbUrl: u.db_url,
    secretMaterial: u.secret_material || u.db_name,
  };
}

export function recordLogin(id: number): void {
  homeDb().prepare("UPDATE users SET last_login_at = ?, failed_logins = 0, locked_until = NULL WHERE id = ?").run(now(), id);
  forgetUser(id);
}

const LOCK_AFTER = 8; // wrong passwords in a row
const LOCK_MINUTES = 15;
/** Same work for unknown emails. Random bytes instead of a real hash: nothing to calculate each time a server starts. */
const DUMMY_HASH = `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${crypto.randomBytes(16).toString("base64")}$${crypto.randomBytes(SCRYPT.keylen).toString("base64")}`;

/** Checks a sign-in. Eight wrong passwords in a row lock the account for 15 minutes. */
export function checkLogin(email: string, password: string): { user: UserRow } | { error: "invalid" | "disabled" | "locked" } {
  const user = findUserByEmail(email);
  if (!user) {
    verifyPassword(password, DUMMY_HASH);
    return { error: "invalid" };
  }
  // The try is counted before the password is looked at, and the eighth closes the account in the same
  // step (the right password opens it again): many sent in the same moment share the same eight.
  const mine = homeDb()
    .prepare(
      `UPDATE users SET locked_until = CASE WHEN failed_logins + 1 >= ? THEN ? END, failed_logins = CASE WHEN failed_logins + 1 >= ? THEN 0 ELSE failed_logins + 1 END
       WHERE id = ? AND (locked_until IS NULL OR locked_until <= ?) RETURNING locked_until AS until`,
    )
    .get(LOCK_AFTER, new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString(), LOCK_AFTER, user.id, now()) as { until: string | null } | undefined;
  forgetUser(user.id);
  if (!mine) return { error: "locked" };
  if (!verifyPassword(password, user.password_hash)) return { error: mine.until ? "locked" : "invalid" };
  homeDb().prepare("UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?").run(user.id);
  if (user.status !== "active") return { error: "disabled" };
  return { user };
}

// ---------------------------------------------------------------- databases (Turso Platform API)

const TURSO_API = "https://api.turso.tech/v1";

/** libsql://fl-u-1a2b3c-my-org.aws-ap-south-1.turso.io → fl-u-1a2b3c */
export function dbNameFromUrl(url: string): string {
  const label = url.replace(/^[a-z]+:\/\//i, "").split(".")[0];
  const org = process.env.TURSO_ORG?.trim();
  return org && label.endsWith(`-${org}`) ? label.slice(0, -(org.length + 1)) : label;
}

async function turso<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = process.env.TURSO_PLATFORM_TOKEN?.trim();
  const org = process.env.TURSO_ORG?.trim();
  if (!token || !org) throw new AccountError("New accounts can't get a database yet (TURSO_PLATFORM_TOKEN / TURSO_ORG missing).");
  const r = await fetch(`${TURSO_API}/organizations/${org}${path}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(60_000),
  });
  const text = await r.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {
    // an empty or HTML answer
  }
  if (!r.ok) throw new AccountError(`Turso said ${r.status}: ${String(json.error ?? text).slice(0, 200)}`);
  return json as T;
}

/**
 * A new database for a new account: a copy of the job catalogue, so it starts with every job. A
 * workspace's database (`fl-w-…`, lib/workspaces.ts) starts empty instead: its opportunities come
 * from its own pipeline.
 */
export async function createPersonalDatabase({ workspace = false }: { workspace?: boolean } = {}): Promise<{ name: string; url: string }> {
  const name = `${workspace ? "fl-w" : "fl-u"}-${crypto.randomBytes(5).toString("hex")}`;
  // local tests only (never on Vercel): new accounts get a file database in this folder
  const localDir = process.env.FOUNDERLINE_LOCAL_ACCOUNT_DIR?.trim();
  if (localDir && !process.env.VERCEL) return { name, url: path.join(localDir, `${name}.db`) };
  const catalog = workspace ? "" : process.env.FOUNDERLINE_CATALOG_DB?.trim();
  const res = await turso<{ database?: { Hostname?: string; Name?: string } }>("/databases", {
    method: "POST",
    body: { name, group: process.env.TURSO_GROUP?.trim() || "default", ...(catalog ? { seed: { type: "database", name: catalog } } : {}) },
  });
  const host = res.database?.Hostname;
  if (!host) throw new AccountError("Turso didn't return the new database's address.");
  const url = `libsql://${host}`;
  // a copied database can take a few seconds before it answers
  const token = process.env.FOUNDERLINE_GROUP_TOKEN?.trim();
  for (let i = 0; i < 20; i++) {
    try {
      const c = openDatabase(url, { authToken: token });
      c.prepare("SELECT 1").get();
      // the catalogue's own run history and crawl notes aren't this person's
      if (catalog) c.exec("DELETE FROM runs; DELETE FROM source_checks;");
      c.close();
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  return { name, url };
}

/** Deletes one account's (`fl-u-…`) or one freelance workspace's (`fl-w-…`) database, and nothing else. One that's gone already is fine. */
export async function dropPersonalDatabase(name: string): Promise<void> {
  if (!/^fl-[uw]-[a-f0-9]+$/.test(name)) throw new AccountError("Only account and workspace databases can be deleted here.");
  const localDir = process.env.FOUNDERLINE_LOCAL_ACCOUNT_DIR?.trim(); // local tests: a file of their own (createPersonalDatabase)
  if (localDir && !process.env.VERCEL) {
    for (const end of ["", "-wal", "-shm"]) fs.rmSync(path.join(localDir, `${name}.db${end}`), { force: true });
    return;
  }
  try {
    await turso(`/databases/${name}`, { method: "DELETE" });
  } catch (err) {
    if (!/Turso said 404/.test(String(err))) throw err;
  }
}

/** Rows read and written this month across every database (Turso's free plan blocks all of them past its limits). */
export async function tursoUsage(): Promise<{ rowsRead: number; rowsWritten: number; storageBytes: number; databases: number } | null> {
  try {
    const u = await turso<{ organization?: { usage?: { rows_read?: number; rows_written?: number; storage_bytes?: number; databases?: number } } }>("/usage");
    const x = u.organization?.usage ?? {};
    return { rowsRead: x.rows_read ?? 0, rowsWritten: x.rows_written ?? 0, storageBytes: x.storage_bytes ?? 0, databases: x.databases ?? 0 };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- sign-up

/**
 * The owner's account can be made ahead of time, with no password, when the original single-user
 * data moves to accounts (scripts/multiuser-migrate.ts create-owner): automation keeps running for
 * it, and the owner claims it by signing up with the one-time setup code (FOUNDERLINE_OWNER_CLAIM_CODE).
 */
export function unclaimedOwner(): UserRow | undefined {
  return homeDb().prepare("SELECT * FROM users WHERE role = 'admin' AND password_hash = '' ORDER BY id LIMIT 1").get() as UserRow | undefined;
}

/** Whether the sign-up page should ask for the setup code. */
export function setupCodeNeeded(): boolean {
  return Boolean(process.env.FOUNDERLINE_OWNER_CLAIM_CODE?.trim()) && (Boolean(unclaimedOwner()) || userCount() === 0);
}

function codeMatches(given: string | undefined): boolean {
  const expected = process.env.FOUNDERLINE_OWNER_CLAIM_CODE?.trim() ?? "";
  const a = Buffer.from((given ?? "").trim());
  const b = Buffer.from(expected);
  return expected.length >= 8 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** A new account: with a password, or with Google (password null and the Google account's id). */
export async function createAccount(input: {
  email: string;
  name: string;
  password: string | null;
  code?: string;
  google?: { sub: string; email: string };
}): Promise<UserRow> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim().slice(0, 80);
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) throw signupError("email");
  if (!name) throw signupError("name");
  if (input.password === null && !input.google) throw signupError("password");
  const weak = input.password === null ? null : passwordProblem(input.password);
  if (weak) throw signupError("password", weak);
  const passwordHash = input.password === null ? NO_PASSWORD : hashPassword(input.password);
  const taken = findUserByEmail(email);

  // the owner claiming the account made for them: their data, their keys, their automation
  const waiting = unclaimedOwner();
  if (input.code?.trim() && !input.google) {
    if (!codeMatches(input.code)) throw signupError("code");
    if (waiting) {
      if (taken && taken.id !== waiting.id) throw signupError("taken");
      const r = homeDb()
        .prepare("UPDATE users SET email = ?, name = ?, password_hash = ?, session_version = session_version + 1, last_login_at = ? WHERE id = ? RETURNING *")
        .get(email, name, passwordHash, now(), waiting.id) as UserRow;
      forgetUser(r.id);
      return r;
    }
  }
  if (taken) throw signupError("taken");

  const first = userCount() === 0;
  // Who becomes the owner: with a setup code, whoever has it; with FOUNDERLINE_OWNER_EMAIL_SHA256,
  // that email; otherwise the first account.
  const ownerHash = process.env.FOUNDERLINE_OWNER_EMAIL_SHA256?.trim().toLowerCase();
  const claimCode = Boolean(process.env.FOUNDERLINE_OWNER_CLAIM_CODE?.trim());
  const ownerExists = listUsers().some((u) => u.role === "admin");
  const isOwner = ownerExists
    ? false
    : claimCode
      ? codeMatches(input.code)
      : ownerHash
        ? crypto.createHash("sha256").update(email).digest("hex") === ownerHash
        : first;
  if (!isOwner && !ownerExists) throw signupError("not_open");
  if (!isOwner && !signupsOpen()) throw signupError("closed");
  if (userCount() >= seatLimit()) throw signupError("full");
  // the owner takes over the original single-user data, if it was moved for them (once)
  const ownerUrl = isOwner ? process.env.FOUNDERLINE_OWNER_DB_URL?.trim() : "";
  const claimed = ownerUrl ? Boolean(homeDb().prepare("SELECT 1 FROM users WHERE db_url = ?").get(ownerUrl)) : true;
  const useOwnerDb = Boolean(ownerUrl) && !claimed;
  const db = useOwnerDb ? { name: dbNameFromUrl(ownerUrl!), url: ownerUrl! } : await createPersonalDatabase();
  try {
    // Making a database takes seconds, in which others can sign up too: whether there's a seat left
    // (and still no owner) is looked at again in the same step that adds the person.
    const r = homeDb()
      .prepare(
        `INSERT INTO users (email, name, password_hash, role, db_name, db_url, secret_material, created_at, last_login_at, google_sub, google_email, email_proved_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
         WHERE (SELECT COUNT(*) FROM users) < ?${isOwner ? " AND NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin')" : ""} RETURNING *`,
      )
      .get(
        email,
        name,
        passwordHash,
        isOwner ? "admin" : "member",
        db.name,
        db.url,
        useOwnerDb ? process.env.FOUNDERLINE_OWNER_SECRET_MATERIAL?.trim() || null : null,
        now(),
        now(),
        input.google?.sub ?? null,
        input.google?.email ?? null,
        input.google?.email.trim().toLowerCase() === email ? now() : null, // Google checked it; a password proves nothing
        seatLimit(),
      ) as UserRow | undefined;
    if (r) return r;
    throw userCount() >= seatLimit() ? signupError("full") : new AccountError("Somebody else became the owner in the same moment.");
  } catch (e) {
    // the answer can get lost on its way back although the account was made; otherwise nothing half-made stays
    const made = homeDb().prepare("SELECT * FROM users WHERE db_name = ?").get(db.name) as UserRow | undefined;
    if (made && !useOwnerDb) return made;
    if (!useOwnerDb) await dropPersonalDatabase(db.name).catch(() => undefined);
    if (!(e instanceof AccountError) && findUserByEmail(email)) throw signupError("taken"); // the same address twice in the same moment
    throw e;
  }
}

// ---------------------------------------------------------------- Google sign-in links

export function findUserByGoogle(sub: string): UserRow | undefined {
  return homeDb().prepare("SELECT * FROM users WHERE google_sub = ?").get(sub) as UserRow | undefined;
}

/** Connects a Google account to a ColdDoor account (false if that Google account is already on another one). */
export function linkGoogle(id: number, sub: string, googleEmail: string): boolean {
  const other = findUserByGoogle(sub);
  if (other && other.id !== id) return false;
  homeDb().prepare("UPDATE users SET google_sub = ?, google_email = ? WHERE id = ?").run(sub, googleEmail.toLowerCase(), id);
  forgetUser(id);
  return true;
}

/** They've shown that the account's email is theirs. */
export function proveEmail(id: number): void {
  homeDb().prepare("UPDATE users SET email_proved_at = COALESCE(email_proved_at, ?) WHERE id = ?").run(now(), id);
  forgetUser(id);
}

export function unlinkGoogle(id: number): void {
  homeDb().prepare("UPDATE users SET google_sub = NULL, google_email = NULL WHERE id = ?").run(id);
  forgetUser(id);
}

// ---------------------------------------------------------------- the owner's tools

export function setUserStatus(id: number, status: "active" | "disabled"): void {
  homeDb().prepare("UPDATE users SET status = ?, session_version = session_version + 1 WHERE id = ?").run(status, id);
  forgetUser(id);
}

export function setUserRole(id: number, role: "admin" | "member"): void {
  homeDb().prepare("UPDATE users SET role = ? WHERE id = ?").run(role, id);
  forgetUser(id);
}

/** Every sign-in of this person ends, on every device. The one asking gets a fresh one from the new number. */
export function endSessions(id: number): number {
  homeDb().prepare("UPDATE users SET session_version = session_version + 1 WHERE id = ?").run(id);
  forgetUser(id);
  return getUser(id)?.session_version ?? 0;
}

/** Every browser this person connected stops at once: their keys, and a code nobody used yet. */
export function dropExtensionKeys(id: number): void {
  homeDb().prepare("DELETE FROM extension_keys WHERE user_id = ?").run(id);
  homeDb().prepare("DELETE FROM extension_codes WHERE user_id = ?").run(id);
}

/** A temporary password the owner passes on; every session of that account ends. */
export function resetPassword(id: number): string {
  const temp = crypto.randomBytes(9).toString("base64url");
  homeDb().prepare("UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?").run(hashPassword(temp), id);
  dropExtensionKeys(id); // and the browser extension's keys
  forgetUser(id);
  return temp;
}

export function changePassword(id: number, current: string, next: string): void {
  const u = getUser(id);
  if (!u) throw new AccountError("Sign in again.");
  // an account made with Google has no password to confirm: this sets its first one
  if (hasPassword(u) && !verifyPassword(current, u.password_hash)) throw new AccountError("Your current password isn't right.");
  const weak = passwordProblem(next);
  if (weak) throw new AccountError(weak);
  homeDb().prepare("UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?").run(hashPassword(next), id);
  dropExtensionKeys(id); // and the browser extension's keys
  forgetUser(id);
}

export async function deleteAccount(id: number): Promise<void> {
  const u = getUser(id);
  if (!u) return;
  if (u.role === "admin" && listUsers().filter((x) => x.role === "admin" && x.status === "active").length <= 1) throw new AccountError("You can't delete the last owner.");
  // closed first: nobody signs in and no scheduled run opens it while its databases go. If the database
  // service stops half-way, the account is still listed (switched off) and Delete can be pressed again.
  setUserStatus(id, "disabled");
  // the workspaces they own go with them (their databases too); memberships elsewhere are removed
  const owned = homeDb().prepare("SELECT id, db_name FROM workspaces WHERE owner_user_id = ?").all(id) as { id: number; db_name: string }[];
  for (const w of owned) {
    if (/^fl-w-[a-f0-9]+$/.test(w.db_name)) await dropPersonalDatabase(w.db_name);
    homeDb().prepare("DELETE FROM workspace_members WHERE workspace_id = ?").run(w.id);
    homeDb().prepare("DELETE FROM workspace_feeds WHERE workspace_id = ?").run(w.id);
    homeDb().prepare("DELETE FROM mailbox_sends WHERE ref LIKE ?").run(`w${w.id}:%`);
    homeDb().prepare("DELETE FROM workspaces WHERE id = ?").run(w.id);
  }
  if (/^fl-u-[a-f0-9]+$/.test(u.db_name)) await dropPersonalDatabase(u.db_name);
  homeDb().prepare("DELETE FROM account_feeds WHERE user_id = ?").run(id);
  homeDb().prepare("DELETE FROM workspace_members WHERE user_id = ?").run(id);
  dropExtensionKeys(id);
  homeDb().prepare("DELETE FROM password_resets WHERE user_id = ?").run(id);
  homeDb().prepare("DELETE FROM users WHERE id = ?").run(id);
  forgetUser(id);
}
