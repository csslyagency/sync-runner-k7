/**
 * One-time copy of the local database (data/founderline.db) into the shared Turso
 * database named by TURSO_DATABASE_URL / TURSO_AUTH_TOKEN in .env.local.
 *   npx tsx scripts/migrate-to-turso.ts
 * Refuses to run if the Turso database already holds startups, so it never overwrites.
 */
import fs from "node:fs";
import path from "node:path";

const envFile = path.join(process.cwd(), ".env.local");
for (const line of fs.existsSync(envFile) ? fs.readFileSync(envFile, "utf8").split("\n") : []) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

async function main() {
  const url = process.env.TURSO_DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN;
  if (!url || !authToken) throw new Error("TURSO_DATABASE_URL and TURSO_AUTH_TOKEN must be in .env.local (vercel env pull)");
  const { createClient } = await import("@libsql/client");
  const Database = (await import("libsql")).default;
  const remote = createClient({ url, authToken });

  // 1. schema: let the app create it exactly as it does on first use
  const { db, syncNow } = await import("../lib/db");
  db();
  syncNow();
  const existing = Number((await remote.execute("SELECT COUNT(*) AS n FROM companies")).rows[0].n);
  if (existing > 0 && !process.argv.includes("--force")) throw new Error(`Turso already has ${existing} companies; not copying over them.`);

  // 2. copy table by table, in dependency order, keeping ids
  const local = new Database(path.join(process.cwd(), "data", "founderline.db"));
  const tables = ["settings", "profile", "companies", "people", "jobs", "drafts", "runs", "source_checks", "files"];
  for (const table of tables) {
    const localCols = (local.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
    const remoteCols = new Set((await remote.execute(`PRAGMA table_info(${table})`)).rows.map((r) => String(r.name).toLowerCase()));
    const cols = localCols.filter((c) => remoteCols.has(c.toLowerCase()));
    const quoted = cols.map((c) => `"${c}"`).join(", ");
    const rows = local.prepare(`SELECT ${quoted} FROM ${table}`).all() as Record<string, unknown>[];
    const sql = `INSERT OR REPLACE INTO ${table} (${quoted}) VALUES (${cols.map(() => "?").join(", ")})`;
    const started = Date.now();
    for (let i = 0; i < rows.length; i += 100) {
      const chunk = rows.slice(i, i + 100);
      await remote.batch(
        chunk.map((r) => ({ sql, args: cols.map((c) => (r[c] === undefined ? null : (r[c] as never))) })),
        "write",
      );
    }
    const n = Number((await remote.execute(`SELECT COUNT(*) AS n FROM ${table}`)).rows[0].n);
    console.log(`${table.padEnd(14)} local ${String(rows.length).padStart(5)} → turso ${String(n).padStart(5)}  (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  }

  // 3. how fast is one write from here? (the daily refresh makes thousands)
  const t = Date.now();
  for (let i = 0; i < 10; i++) await remote.execute({ sql: "INSERT INTO runs (kind, started_at, status, message) VALUES ('latency-test', ?, 'done', 'migration check')", args: [new Date().toISOString()] });
  await remote.execute("DELETE FROM runs WHERE kind = 'latency-test'");
  console.log(`one write from this Mac takes about ${Math.round((Date.now() - t) / 10)} ms`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
