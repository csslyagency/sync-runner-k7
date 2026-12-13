/**
 * Moving the single-user Founderline to accounts (run once, from the Mac):
 *
 *   npx tsx scripts/multiuser-migrate.ts copy-owner <fl-u-name>    copy the current database (TURSO_* in
 *                                                                  .env.local) into a new account database
 *   npx tsx scripts/multiuser-migrate.ts make-catalog <fl-u-name>  the job catalogue: a copy of that database
 *                                                                  with everything personal removed
 *   npx tsx scripts/multiuser-migrate.ts create-owner <fl-u-name>  the owner's account for that database, with
 *                                                                  no password yet: it's claimed on the sign-up page
 *                                                                  with the setup code (FOUNDERLINE_OWNER_CLAIM_CODE)
 *
 * Needs TURSO_PLATFORM_TOKEN, TURSO_ORG and FOUNDERLINE_GROUP_TOKEN in the environment. The source
 * database is only read; copying again replaces the target's tables (for a final copy at switch-over).
 */
import fs from "node:fs";
import { createClient, type Client, type InValue } from "@libsql/client";

const env: Record<string, string> = {};
for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
  if (m && !line.trim().startsWith("#")) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const PLATFORM = process.env.TURSO_PLATFORM_TOKEN ?? "";
const ORG = process.env.TURSO_ORG ?? "";
const GROUP_TOKEN = process.env.FOUNDERLINE_GROUP_TOKEN ?? "";
const CATALOG = "founderline-catalog";
if (!PLATFORM || !ORG || !GROUP_TOKEN) throw new Error("TURSO_PLATFORM_TOKEN, TURSO_ORG and FOUNDERLINE_GROUP_TOKEN are needed");

async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(`https://api.turso.tech/v1/organizations/${ORG}${path}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${PLATFORM}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const text = await r.text();
  if (!r.ok && r.status !== 409) throw new Error(`Turso ${r.status}: ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : {}) as T;
}

async function ensureDb(name: string, seedFrom?: string): Promise<string> {
  const existing = await api<{ database?: { Hostname: string } }>(`/databases/${name}`).catch(() => ({}) as { database?: { Hostname: string } });
  if (existing.database?.Hostname) return `libsql://${existing.database.Hostname}`;
  const made = await api<{ database?: { Hostname: string } }>("/databases", { method: "POST", body: { name, group: "default", ...(seedFrom ? { seed: { type: "database", name: seedFrom } } : {}) } });
  if (!made.database?.Hostname) throw new Error(`no hostname for ${name}`);
  const url = `libsql://${made.database.Hostname}`;
  for (let i = 0; i < 30; i++) {
    try {
      await createClient({ url, authToken: GROUP_TOKEN }).execute("SELECT 1");
      return url;
    } catch {
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error(`${name} didn't come up`);
}

async function tables(c: Client): Promise<{ name: string; sql: string }[]> {
  return (await c.execute("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_litestream%' AND name NOT LIKE 'libsql_%' ORDER BY name")).rows.map(
    (r) => ({ name: String(r.name), sql: String(r.sql) }),
  );
}

async function count(c: Client, t: string): Promise<number> {
  return Number((await c.execute(`SELECT COUNT(*) AS n FROM "${t}"`)).rows[0].n);
}

async function copyOwner(target: string) {
  const src = createClient({ url: env.TURSO_DATABASE_URL, authToken: env.TURSO_AUTH_TOKEN });
  const url = await ensureDb(target);
  const dst = createClient({ url, authToken: GROUP_TOKEN });
  // parents before children: emails point to companies, jobs and contacts
  const ORDER = ["companies", "people", "jobs", "drafts", "job_ai", "job_marks"];
  const rank = (n: string) => (ORDER.includes(n) ? ORDER.indexOf(n) : ORDER.length);
  const list = (await tables(src)).sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
  for (const t of [...list].reverse()) await dst.execute(`DROP TABLE IF EXISTS "${t.name}"`);
  for (const t of list) await dst.execute(t.sql);
  const indexes = (await src.execute("SELECT sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL")).rows.map((r) => String(r.sql));
  for (const sql of indexes) await dst.execute(sql.replace(/^CREATE (UNIQUE )?INDEX (IF NOT EXISTS )?/i, (m, u) => `CREATE ${u ?? ""}INDEX IF NOT EXISTS `));
  for (const t of list) {
    // the crawl notes now live in the job catalogue only
    if (t.name === "source_checks") {
      console.log("skip source_checks (kept in the catalogue)");
      continue;
    }
    const cols = (await src.execute(`PRAGMA table_info("${t.name}")`)).rows.map((r) => String(r.name));
    const per = Math.max(1, Math.min(200, Math.floor(30000 / cols.length)));
    let copied = 0;
    for (let offset = 0; ; offset += 500) {
      const rows = (await src.execute(`SELECT ${cols.map((c) => `"${c}"`).join(", ")} FROM "${t.name}" ORDER BY rowid LIMIT 500 OFFSET ${offset}`)).rows;
      if (!rows.length) break;
      const stmts = [];
      for (let i = 0; i < rows.length; i += per) {
        const chunk = rows.slice(i, i + per);
        stmts.push({
          sql: `INSERT INTO "${t.name}" (${cols.map((c) => `"${c}"`).join(", ")}) VALUES ${chunk.map(() => `(${cols.map(() => "?").join(", ")})`).join(", ")}`,
          args: chunk.flatMap((r) => cols.map((_, j) => (r[j] ?? null) as InValue)),
        });
      }
      await dst.batch([{ sql: "PRAGMA defer_foreign_keys = ON", args: [] }, ...stmts], "write");
      copied += rows.length;
      if (rows.length < 500) break;
    }
    const [a, b] = [await count(src, t.name), await count(dst, t.name)];
    console.log(`${a === b ? "ok " : "MISMATCH"} ${t.name}: ${b} of ${a}`);
    if (a !== b) process.exitCode = 1;
  }
  console.log(`owner database: ${url}`);
}

async function makeCatalog(from: string) {
  await api(`/databases/${CATALOG}`, { method: "DELETE" }).catch(() => undefined);
  const url = await ensureDb(CATALOG, from);
  const c = createClient({ url, authToken: GROUP_TOKEN });
  // everything personal goes: profile, emails, files, runs, settings (keys), notes, marks, scores
  await c.batch(
    [
      "DELETE FROM drafts",
      "DELETE FROM files",
      "DELETE FROM runs",
      "DELETE FROM profile",
      "DELETE FROM job_ai",
      "DELETE FROM job_marks",
      `DELETE FROM settings WHERE "key" != 'schema_version'`,
      "UPDATE companies SET status = 'new', best_score = NULL, ai_score = NULL, ai_reason = NULL, ai_angle = NULL",
      "UPDATE jobs SET rule_score = NULL, rule_reasons = NULL",
      "UPDATE people SET email = NULL, email_status = NULL, email_source = NULL WHERE email_source = 'Entered by you'",
    ],
    "write",
  );
  for (const t of ["drafts", "files", "runs", "profile", "job_ai", "job_marks", "settings", "companies", "jobs", "people", "source_checks"]) console.log(`${t}: ${await count(c, t)}`);
  const left = Number((await c.execute("SELECT COUNT(*) AS n FROM settings WHERE \"key\" LIKE 'secret:%'")).rows[0].n);
  console.log(`keys left in the catalogue: ${left}`);
  console.log(`catalogue: ${url}`);
}

async function createOwner(dbName: string) {
  const material = process.env.FOUNDERLINE_OWNER_SECRET_MATERIAL?.trim();
  if (!material || !process.env.FOUNDERLINE_HOME_DB_URL) throw new Error("FOUNDERLINE_HOME_DB_URL and FOUNDERLINE_OWNER_SECRET_MATERIAL are needed");
  const url = `libsql://${dbName}-${ORG}.aws-ap-south-1.turso.io`;
  const own = createClient({ url, authToken: GROUP_TOKEN });
  const p = (await own.execute("SELECT name, email FROM profile WHERE id = 1")).rows[0];
  const email = String(p?.email ?? "").trim().toLowerCase();
  const name = String(p?.name ?? "").trim() || "Owner";
  if (!email.includes("@")) throw new Error("the profile in that database has no email");
  const { homeDb } = await import("../lib/accounts");
  const home = homeDb();
  if ((home.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n > 0) throw new Error("the accounts database already has accounts");
  home
    .prepare(
      `INSERT INTO users (email, name, password_hash, role, db_name, db_url, secret_material, created_at)
       VALUES (?, ?, '', 'admin', ?, ?, ?, ?)`,
    )
    .run(email, name, dbName, url, material, new Date().toISOString());
  console.log("owner account made (no password yet; claim it with the setup code)");
}

async function main() {
  const [cmd, name] = process.argv.slice(2);
  if (!/^fl-u-[a-f0-9]+$/.test(name ?? "")) throw new Error("give the owner database name, like fl-u-1a2b3c4d5e");
  if (cmd === "copy-owner") await copyOwner(name);
  else if (cmd === "make-catalog") await makeCatalog(name);
  else if (cmd === "create-owner") await createOwner(name);
  else throw new Error("copy-owner | make-catalog | create-owner");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
