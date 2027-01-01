import type { Client, InStatement } from "@libsql/client";
import crypto from "node:crypto";
import Database from "libsql";
import { jsonChunks } from "./batch";
import { connectionLost } from "./db";
import { wordsIn } from "./relevance/regular";

/**
 * The daily refresh against the shared Turso database, done fast:
 *   1. pull: copy what the refresh needs from Turso into a local working file;
 *   2. the refresh runs on that file at local-disk speed (thousands of writes);
 *   3. push: send back only what the refresh owns, 100 statements per request.
 * One write at a time from here costs ~150–400 ms; a batch of 100 costs ~0.4 s.
 *
 * Only rows that really changed go back (each row's content is fingerprinted at pull time;
 * "last seen" stamps don't count as a change). Turso's free plan allows 10M row writes a
 * month and locks every database when any limit is passed, so this matters at scale.
 *
 * Ownership, so nothing you do in the app is overwritten:
 *   refresh owns  jobs, source_checks, company details + best_score, people's
 *                 public details and emails it found
 *   you own       drafts, profile, settings, files, company status / AI scores,
 *                 what your AI read in a listing (jobs.ai_reading),
 *                 emails you entered yourself ("Entered by you")
 */

const PULL_TABLES = ["settings", "profile", "companies", "people", "jobs", "source_checks"];
/** Columns that change on every visit without meaning anything changed. */
const VOLATILE: Record<string, string[]> = { jobs: ["last_seen_at", "ai_reading"], companies: ["updated_at"], people: [] };
const FINGERPRINTED = Object.keys(VOLATILE);
/**
 * Columns ColdDoor works out itself (what a listing says of itself, how it suits its owner). When
 * nothing else of a row changed, only these are sent, many rows to a statement: a new version of the
 * rules touches every job, and sending each one's whole text again would take minutes a database.
 */
const WORKED_OUT: Record<string, string[]> = { jobs: ["reading", "reading_v", "reading_of", "rule_score", "rule_reasons", "verdict", "verdict_why", "verdict_code", "fit_parts", "access", "from_country", "kept_sum"], companies: ["best_score"], people: [] };

function fingerprint(table: string, cols: string[], row: Row, without: string[] = []): string {
  const skip = [...(VOLATILE[table] ?? []), ...without];
  return crypto
    .createHash("sha1")
    .update(JSON.stringify(cols.filter((c) => !skip.includes(c)).map((c) => row[c] ?? null)))
    .digest("hex");
}
/** A request holds up to a hundred statements, and about a megabyte: one that carries many rows is heavy by itself. */
const BATCH = 100;
const BATCH_CHARS = 1_000_000;
/** Rows a request brings back: a job carries its whole text. */
const PAGE: Record<string, number> = { jobs: 1000 };

type Row = Record<string, unknown>;
type Conn = InstanceType<typeof Database>;

const weight = (s: InStatement): number => (typeof s === "string" ? s.length : s.sql.length + Object.values(s.args ?? {}).reduce<number>((n, a) => n + (typeof a === "string" ? a.length : 8), 0));
async function batched(client: Client, stmts: InStatement[]): Promise<void> {
  let part: InStatement[] = [];
  let size = 0;
  const send = async () => {
    if (part.length) await client.batch(part, "write");
    part = [];
    size = 0;
  };
  for (const s of stmts) {
    const n = weight(s);
    if (part.length >= BATCH || size + n > BATCH_CHARS) await send();
    part.push(s);
    size += n;
  }
  await send();
}

type Columns = Map<string, Set<string>>;
/** What columns the shared database has, table by table. Asked before anything is read from it or sent to it. */
async function columnsThere(client: Client, tables: string[]): Promise<Columns> {
  const out: Columns = new Map();
  try {
    const { rows } = await client.execute("SELECT m.name AS t, p.name AS c FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table'");
    for (const r of rows) (out.get(String(r[0])) ?? out.set(String(r[0]), new Set()).get(String(r[0]))!).add(String(r[1]));
  } catch (err) {
    if (connectionLost(err)) throw err;
  }
  // it can't say it like that: table by table
  for (const t of tables) if (!out.get(t)?.size) out.set(t, new Set((await client.execute(`PRAGMA table_info(${t})`)).rows.map((r) => String(r.name ?? r[1]))));
  return out;
}
const ownColumns = (conn: Conn, table: string): string[] => (conn.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
/** The working copy's columns that the shared database also has: one it lacks can't be asked for, nor sent. */
const columns = (conn: Conn, table: string, there: Columns): string[] => ownColumns(conn, table).filter((c) => there.get(table)?.has(c));

const q = (c: string) => `"${c}"`;

/**
 * Replaces the working file's copy of the refresh's tables with Turso's current rows. `bringUp` gives the
 * shared database this version's columns: nobody may have opened it since the release, and the job
 * catalogue is never opened by anything but the refresh.
 */
export async function pullToWorkCopy(client: Client, work: Conn, log: (s: string) => void = () => {}, tables: string[] = PULL_TABLES, bringUp?: () => void): Promise<number> {
  let total = 0;
  let there = await columnsThere(client, tables);
  if (bringUp && tables.some((t) => columns(work, t, there).length < ownColumns(work, t).length)) {
    bringUp();
    there = await columnsThere(client, tables);
  }
  for (const table of tables) {
    const cols = columns(work, table, there);
    if (!cols.length) throw new Error(`the shared database has no table ${table}`);
    const rows: Row[] = [];
    const page = PAGE[table] ?? 2000;
    for (let after = Number.MIN_SAFE_INTEGER; ; ) {
      // on from the last row: with OFFSET each page would read every row before it once more
      const res = await client.execute(`SELECT rowid AS "#", ${cols.map(q).join(", ")} FROM ${table} WHERE rowid > ${after} ORDER BY rowid LIMIT ${page}`);
      for (const r of res.rows) rows.push(Object.fromEntries(cols.map((c, i) => [c, r[i + 1] ?? null])));
      if (res.rows.length < page) break;
      after = Number(res.rows[res.rows.length - 1][0]);
    }
    const insert = work.prepare(`INSERT OR REPLACE INTO ${table} (${cols.map(q).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`);
    work.exec("CREATE TABLE IF NOT EXISTS _pulled2 (tbl TEXT NOT NULL, id INTEGER NOT NULL, h TEXT NOT NULL, own TEXT NOT NULL, PRIMARY KEY (tbl, id))");
    const remember = work.prepare("INSERT OR REPLACE INTO _pulled2 (tbl, id, h, own) VALUES (?, ?, ?, ?)");
    work.transaction(() => {
      work.prepare(`DELETE FROM ${table}`).run();
      work.prepare("DELETE FROM _pulled2 WHERE tbl = ?").run(table);
      if (table === "companies") {
        // the ones with a score, to know after the refresh which were merged away (pushFromWorkCopy)
        work.exec("CREATE TABLE IF NOT EXISTS _scored (id INTEGER PRIMARY KEY)");
        work.prepare("DELETE FROM _scored").run();
        const scored = work.prepare("INSERT OR IGNORE INTO _scored (id) VALUES (?)");
        for (const r of rows) if (r.best_score !== null && r.id !== null) scored.run(Number(r.id));
      }
      for (const r of rows) {
        insert.run(...cols.map((c) => r[c] as never));
        if (FINGERPRINTED.includes(table) && r.id !== null && r.id !== undefined) remember.run(table, Number(r.id), fingerprint(table, cols, r), fingerprint(table, cols, r, WORKED_OUT[table]));
      }
    })();
    total += rows.length;
  }
  // Rows this refresh adds get numbers far above the shared copy's, so they can't take the number of
  // a row the website adds meanwhile (the push matches rows by number).
  for (const t of ["companies", "people", "jobs"].filter((x) => tables.includes(x))) {
    const max = (work.prepare(`SELECT COALESCE(MAX(id), 0) AS m FROM ${t}`).get() as { m: number }).m;
    work.prepare("DELETE FROM sqlite_sequence WHERE name = ?").run(t);
    work.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)").run(t, max + 10_000);
  }
  log(`Pulled ${total} rows from the shared database into the working copy`);
  return total;
}

/** The catalogue's setting that says which kept copy it equals (lib/kept-copy.ts). */
export const KEPT_TOKEN = "work_copy";
const KEPT_FOR = 24 * 3_600_000;
export interface Kept {
  token: string;
  /** when everything was last copied */
  at: string;
  schema: string;
  /** the run that left it. A run of an older version (after a step back) knows of no token, but it's on record as well. */
  run: number;
}
/** What the working copy says of itself, when it was left whole by a run of this version less than a day after a full copy. */
export function keptCopy(work: Conn, schema: string, t = Date.now()): Kept | null {
  try {
    const k = work.prepare("SELECT token, at, schema, run FROM _kept").get() as Kept | undefined;
    const age = t - Date.parse(k?.at ?? "");
    return k && k.token && k.schema === schema && age >= 0 && age < KEPT_FOR ? k : null;
  } catch {
    return null;
  }
}
/**
 * A row the run merges away here stays in the shared database (pushFromWorkCopy only hides it). To be the same as
 * that, the copy has to get it back in the end: so what's deleted from here on is set aside. Before the run's work.
 */
export function setAside(work: Conn): void {
  for (const t of FINGERPRINTED) {
    const cols = ownColumns(work, t);
    work.exec(`DROP TRIGGER IF EXISTS _aside_${t}; DROP TABLE IF EXISTS _gone_${t}; CREATE TABLE _gone_${t} AS SELECT * FROM ${t} WHERE 0;
      CREATE TRIGGER _aside_${t} AFTER DELETE ON ${t} BEGIN INSERT INTO _gone_${t} (${cols.map(q).join(", ")}) VALUES (${cols.map((c) => `OLD.${q(c)}`).join(", ")}); END`);
  }
}
/** After everything was sent: this copy is the shared database as it stands, and says so. False when it isn't quite, and the next run needs everything again. */
export function keepCopy(work: Conn, kept: Kept): boolean {
  for (const t of ["companies", "people", "jobs"]) {
    if (!work.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(`_gone_${t}`)) return forgetKept(work);
    const cols = ownColumns(work, t);
    work.exec(`DROP TRIGGER IF EXISTS _aside_${t}`);
    // as the push left it there: hidden, when it had a score
    work.exec(`INSERT OR IGNORE INTO ${t} (${cols.map(q).join(", ")}) SELECT ${cols.map((c) => (t === "companies" && c === "best_score" ? "NULL" : q(c))).join(", ")} FROM _gone_${t} WHERE id IN (SELECT id FROM _pulled2 WHERE tbl = '${t}')`);
    work.exec(`DROP TABLE _gone_${t}`);
  }
  for (const t of FINGERPRINTED) if (work.prepare(`SELECT 1 FROM _pulled2 p WHERE p.tbl = ? AND NOT EXISTS (SELECT 1 FROM ${t} x WHERE x.id = p.id) LIMIT 1`).get(t)) return forgetKept(work);
  const remember = work.prepare("INSERT OR REPLACE INTO _pulled2 (tbl, id, h, own) VALUES (?, ?, ?, ?)");
  work.transaction(() => {
    for (const t of FINGERPRINTED) {
      const cols = ownColumns(work, t);
      for (const r of work.prepare(`SELECT ${cols.map(q).join(", ")} FROM ${t}`).all() as Row[]) remember.run(t, Number(r.id), fingerprint(t, cols, r), fingerprint(t, cols, r, WORKED_OUT[t]));
    }
    work.exec("DELETE FROM _scored; INSERT INTO _scored (id) SELECT id FROM companies WHERE best_score IS NOT NULL");
    work.exec("CREATE TABLE IF NOT EXISTS _kept (token TEXT NOT NULL, at TEXT NOT NULL, schema TEXT NOT NULL, run INTEGER NOT NULL); DELETE FROM _kept");
    work.prepare("INSERT INTO _kept (token, at, schema, run) VALUES (?, ?, ?, ?)").run(kept.token, kept.at, kept.schema, kept.run);
  })();
  work.pragma("wal_checkpoint(TRUNCATE)");
  return true;
}
/** This copy is being changed, or isn't whole: the next run copies everything. */
export function forgetKept(work: Conn): false {
  work.exec("DROP TABLE IF EXISTS _kept");
  return false;
}

function upsert(table: string, cols: string[], update: string, row: Row): InStatement {
  return {
    sql: `INSERT INTO ${table} (${cols.map(q).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})
          ON CONFLICT(id) DO UPDATE SET ${update} ON CONFLICT DO NOTHING`,
    args: cols.map((c) => (row[c] ?? null) as never),
  };
}

/** Sends the refresh's results to Turso. `since` = when this refresh started. */
export async function pushFromWorkCopy(client: Client, work: Conn, since: string, log: (s: string) => void = () => {}): Promise<number> {
  const started = Date.now();
  const there = await columnsThere(client, [...FINGERPRINTED, "source_checks"]);
  const stmts: InStatement[] = [];
  const hasPulled = (work.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '_pulled2'").get() as unknown) !== undefined;
  const pulled = new Map<string, { h: string; own: string }>();
  if (hasPulled) for (const r of work.prepare("SELECT tbl, id, h, own FROM _pulled2").all() as { tbl: string; id: number; h: string; own: string }[]) pulled.set(`${r.tbl}:${r.id}`, r);
  let unchanged = 0;
  /** rows of which only what ColdDoor works out changed */
  const again: Record<string, Row[]> = {};
  let light = 0;
  const changed = (table: string, cols: string[], row: Row) => {
    const before = pulled.get(`${table}:${row.id}`);
    if (before && before.h === fingerprint(table, cols, row)) {
      unchanged++;
      return false;
    }
    if (before && WORKED_OUT[table].length && before.own === fingerprint(table, cols, row, WORKED_OUT[table])) {
      (again[table] ??= []).push(row);
      light++;
      return false;
    }
    return true;
  };

  // companies: details and best_score; status and AI scores stay as you left them
  const cCols = columns(work, "companies", there);
  const cOwned = ["key", "name", "website", "domain", "one_liner", "description", "location", "country", "team_size", "batch", "tags", "yc_slug", "regions", "best_score", "enriched_at", "funded_at", "funding", "funding_url", "updated_at"].filter((c) => cCols.includes(c));
  const cUpdate = cOwned.map((c) => `${q(c)} = excluded.${q(c)}`).join(", ");
  const companies = work.prepare(`SELECT ${cCols.map(q).join(", ")} FROM companies`).all() as Row[];
  for (const r of companies) if (changed("companies", cCols, r)) stmts.push(upsert("companies", cCols, cUpdate, r));
  // companies the refresh merged away locally: hide them in the shared copy instead of deleting (drafts may point at them)
  const localIds = new Set(companies.map((r) => Number(r.id)));
  // …known from the pull. Asking the shared copy for all its companies again read every one of them, each run
  const known = work.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '_scored'").get() !== undefined;
  const before = known ? (work.prepare("SELECT id FROM _scored").all() as { id: number }[]).map((r) => Number(r.id)) : (await client.execute("SELECT id FROM companies WHERE best_score IS NOT NULL")).rows.map((r) => Number(r[0]));
  for (const id of before) if (!localIds.has(id)) stmts.push({ sql: "UPDATE companies SET best_score = NULL WHERE id = ?", args: [id] });

  // people: public details always; emails only where you didn't enter one yourself
  const pCols = columns(work, "people", there);
  const keepMine = (c: string) => `${q(c)} = CASE WHEN people.email_source = 'Entered by you' THEN people.${q(c)} ELSE excluded.${q(c)} END`;
  const pUpdate = [
    ...["company_id", "full_name", "title", "bio", "linkedin_url", "twitter_url", "hn_user"].map((c) => `${q(c)} = excluded.${q(c)}`),
    "is_founder = MAX(people.is_founder, excluded.is_founder)",
    keepMine("email"),
    keepMine("email_status"),
    keepMine("email_source"),
  ].join(", ");
  for (const r of work.prepare(`SELECT ${pCols.map(q).join(", ")} FROM people`).all() as Row[]) if (changed("people", pCols, r)) stmts.push(upsert("people", pCols, pUpdate, r));

  // jobs: new ones, changed ones (text, scores…) and closed ones, whenever they closed: an account that was away
  // then learns of it now, and what was read in one is kept with it, so it isn't read again in every run. A fresh
  // "last seen" stamp alone isn't sent (the shared copy doesn't need it)
  const jCols = columns(work, "jobs", there);
  // what the account's AI read may be newer there than in this copy: it stays, unless the listing itself changed
  const jMine = jCols.includes("ai_reading") ? ["ai_reading = CASE WHEN jobs.title IS excluded.title AND jobs.location IS excluded.location AND jobs.text IS excluded.text THEN jobs.ai_reading END"] : [];
  const jUpdate = [...jCols.filter((c) => c !== "id" && c !== "ai_reading").map((c) => `${q(c)} = excluded.${q(c)}`), ...jMine].join(", ");
  for (const r of work.prepare(`SELECT ${jCols.map(q).join(", ")} FROM jobs`).all() as Row[]) if (changed("jobs", jCols, r)) stmts.push(upsert("jobs", jCols, jUpdate, r));

  for (const [table, rows] of Object.entries(again)) {
    const cols = WORKED_OUT[table].filter((c) => there.get(table)?.has(c));
    const set = cols.map((c) => `${q(c)} = x.v->>'${c}'`).join(", ");
    // what's worked out from a listing's words belongs to them: one that changed there meanwhile ("Check now") waits for the next run
    const same = cols.includes("reading_of") ? ` AND (x.v->>'reading_of' IS NULL OR x.v->>'reading_of' = ${wordsIn("jobs")})` : "";
    for (const part of jsonChunks(rows.map((r) => ({ id: r.id, ...Object.fromEntries(cols.map((c) => [c, r[c] ?? null])) })), { maxRows: 500 }))
      stmts.push({ sql: `UPDATE ${table} SET ${set} FROM (SELECT value AS v FROM json_each(?)) AS x WHERE ${table}.id = x.v->>'id'${same}`, args: [part] });
  }

  // what was checked this time (sites, boards, YC pages)
  const sCols = columns(work, "source_checks", there);
  for (const r of work.prepare(`SELECT ${sCols.map(q).join(", ")} FROM source_checks WHERE checked_at >= ?`).all(since) as Row[])
    stmts.push({ sql: `INSERT OR REPLACE INTO source_checks (${sCols.map(q).join(", ")}) VALUES (${sCols.map(() => "?").join(", ")})`, args: sCols.map((c) => (r[c] ?? null) as never) });

  await batched(client, stmts);
  log(`Pushed ${stmts.length} changes to the shared database in ${Math.round((Date.now() - started) / 1000)} s (${light ? `${light} rows only compared again, ` : ""}${unchanged} unchanged rows skipped)`);
  return stmts.length;
}


/**
 * Rows of a working copy that are new or changed since it was pulled (same test as the push:
 * "last seen" stamps don't count). With accounts, these are what each person's database gets.
 */
export function changedRows(work: Conn, table: "companies" | "jobs" | "people", since?: Map<number, string>): Row[] {
  const cols = ownColumns(work, table);
  let base = since;
  if (!base) {
    base = new Map<number, string>();
    for (const r of work.prepare("SELECT id, h FROM _pulled2 WHERE tbl = ?").all(table) as { id: number; h: string }[]) base.set(r.id, r.h);
  }
  return (work.prepare(`SELECT ${cols.map(q).join(", ")} FROM ${table}`).all() as Row[]).filter((r) => base.get(Number(r.id)) !== fingerprint(table, cols, r));
}

/** Every row's fingerprint now, to find later what changed after this point (see changedRows). */
export function fingerprints(work: Conn, table: "companies" | "jobs" | "people"): Map<number, string> {
  const cols = ownColumns(work, table);
  const out = new Map<number, string>();
  for (const r of work.prepare(`SELECT ${cols.map(q).join(", ")} FROM ${table}`).all() as Row[]) out.set(Number(r.id), fingerprint(table, cols, r));
  return out;
}
