/**
 * npm run ingest                 -> everything: Hacker News, YC, company careers pages, remote boards
 * npm run ingest -- hn ats       -> only the sources named (hn, yc, boards, ats)
 * npm run ingest -- --notify     -> also show a macOS notification when it finishes
 * npm run ingest -- --autopilot  -> after a good refresh, run the autopilot (write, approve, schedule)
 * Scheduled runs wait for the network after the Mac wakes and try again if it isn't back yet.
 * Same work as the "Refresh startups" button. The daily schedule runs this with --notify.
 */
import { execFile, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// Load .env.local like Next.js does (no dependency needed for KEY=value lines).
const envFile = path.join(process.cwd(), ".env.local");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith("#") && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

// The morning autopilot (Gemini drafts, Brevo scheduling) runs against the shared database itself.
const ORIGINAL_ENV = { ...process.env };

// With a shared Turso database, the refresh works on a local copy and uploads in batches
// (lib/sync.ts): one write at a time over the network would turn 20 minutes into hours.
const OWN_DB = Boolean(process.env.FOUNDERLINE_DB_URL?.trim()); // same pairing as lib/db.ts
const TURSO_URL = (OWN_DB ? process.env.FOUNDERLINE_DB_URL : process.env.TURSO_DATABASE_URL)?.trim();
const TURSO_TOKEN = (OWN_DB ? process.env.FOUNDERLINE_DB_TOKEN : process.env.TURSO_AUTH_TOKEN)?.trim();
const SHARED = Boolean(TURSO_URL && TURSO_TOKEN);
if (SHARED) {
  // saved API keys stay readable once the database address is removed below (lib/secrets.ts)
  process.env.FOUNDERLINE_SECRET_ADDRESS = TURSO_URL!;
  process.env.FOUNDERLINE_DB = path.join(process.cwd(), "data", "founderline-work.db");
  delete process.env.TURSO_DATABASE_URL; // lib/db then uses the plain working file
  delete process.env.TURSO_AUTH_TOKEN;
  delete process.env.FOUNDERLINE_DB_URL;
  delete process.env.FOUNDERLINE_DB_TOKEN;
}

/** A scheduled run can start right as the Mac wakes, before Wi-Fi is back. */
async function waitForNetwork() {
  for (let i = 0; i < 24; i++) {
    try {
      const r = await fetch("https://hn.algolia.com/api/v1/search?query=hiring&hitsPerPage=1", { signal: AbortSignal.timeout(8000) });
      if (r.ok) return;
    } catch {
      // offline: try again shortly
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
}

async function main() {
  const { refreshStartups } = await import("../lib/ingest");
  const { ALL_SOURCES } = await import("../lib/ingest/names");
  const { getRun, sleep, startRun } = await import("../lib/runner");
  const { db } = await import("../lib/db");
  type Source = (typeof ALL_SOURCES)[number];

  const argv = process.argv.slice(2);
  const notify = argv.includes("--notify");
  const picked = argv.filter((a): a is Source => (ALL_SOURCES as string[]).includes(a));
  const sources: Source[] = picked.length ? picked : ALL_SOURCES;

  if (notify || argv.includes("--autopilot")) await waitForNetwork();
  console.log(`--- refresh ${new Date().toString()}${SHARED ? " (shared database)" : ""}`);

  // Shared database: take the lock there (so the website and other Macs see it), then pull.
  let client: import("@libsql/client").Client | null = null;
  let remoteRunId: number | null = null;
  if (SHARED) {
    const { createClient } = await import("@libsql/client");
    const { pullToWorkCopy } = await import("../lib/sync");
    client = createClient({ url: TURSO_URL!, authToken: TURSO_TOKEN! });
    remoteRunId = process.env.FOUNDERLINE_RUN_ID ? Number(process.env.FOUNDERLINE_RUN_ID) : null;
    const busy = await client.execute({
      sql: "SELECT id, started_at FROM runs WHERE kind = 'ingest' AND status = 'running' AND julianday(started_at) > julianday('now', '-3 hours') AND id != ?",
      args: [remoteRunId ?? -1],
    });
    if (busy.rows.length) throw new Error(`A refresh is already running (started ${busy.rows[0][1]}).`);
    if (!remoteRunId) {
      const r = await client.execute({ sql: "INSERT INTO runs (kind, status, message, started_at) VALUES ('ingest', 'running', 'Running on your Mac', ?) RETURNING id", args: [new Date().toISOString()] });
      remoteRunId = Number(r.rows[0][0]);
      process.env.FOUNDERLINE_RUN_ID = String(remoteRunId); // a retry after a network error reuses it
    }
    await pullToWorkCopy(client, db(), (l) => console.log(l));
  }
  const since = new Date().toISOString();
  const id = startRun("ingest", (log) => refreshStartups(log, sources));
  let printed = 0;
  while (true) {
    await sleep(2000);
    const run = getRun(id);
    if (!run) break;
    const lines = run.log.split("\n");
    for (const l of lines.slice(printed)) if (l) console.log(l);
    printed = Math.max(printed, lines.length - 1);
    if (run.status === "running") continue;
    let status = run.status;
    let message = run.message ?? "";
    if (client && remoteRunId) {
      try {
        if (status === "done") {
          const { pushFromWorkCopy } = await import("../lib/sync");
          await pushFromWorkCopy(client, db(), since, (l) => console.log(l));
          // the Matches totals are cached for 30 minutes; show the new numbers at once
          await client.execute("DELETE FROM settings WHERE \"key\" = 'stats_cache'");
        }
      } catch (err) {
        status = "failed";
        message = `Upload to the shared database failed: ${err instanceof Error ? err.message : err}`;
      }
      await client.execute({
        sql: "UPDATE runs SET status = ?, message = ?, log = ?, finished_at = ? WHERE id = ?",
        args: [status, message, run.log.slice(-20_000), new Date().toISOString(), remoteRunId],
      });
    }
    console.log(`\n${status}: ${message}`);
    let autopilot = "";
    if (status === "done" && (notify || argv.includes("--autopilot"))) {
      const r = spawnSync(path.join(process.cwd(), "node_modules", ".bin", "tsx"), ["scripts/autopilot.ts"], {
        cwd: process.cwd(),
        env: ORIGINAL_ENV,
        encoding: "utf8",
        timeout: 3 * 3_600_000,
      });
      const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
      process.stdout.write(out);
      autopilot = /AUTOPILOT \w+: (.*)/.exec(out)?.[1]?.trim() ?? "";
    }
    if (notify) {
      const q = (sql: string) => (db().prepare(sql).get() as { n: number }).n;
      const fresh = q(
        "SELECT COUNT(DISTINCT j.company_id) AS n FROM jobs j JOIN companies c ON c.id = j.company_id WHERE j.closed_at IS NULL AND c.best_score IS NOT NULL AND julianday(j.created_at) > julianday('now', '-1 day')",
      );
      const reachable = q(
        `SELECT COUNT(DISTINCT j.company_id) AS n FROM jobs j JOIN people p ON p.company_id = j.company_id
         WHERE j.closed_at IS NULL AND julianday(j.created_at) > julianday('now', '-1 day') AND p.email_status IN ('public','site','verified')`,
      );
      const msg =
        status === "done"
          ? `${fresh} companies with new openings today, ${reachable} with an email to write to.${autopilot ? ` ${autopilot}.` : ""}`.slice(0, 220)
          : `Refresh failed: ${message}`.slice(0, 180);
      await new Promise<void>((resolve) =>
        execFile("osascript", ["-e", `display notification ${JSON.stringify(msg)} with title "Founderline" subtitle "Daily refresh"`], () => resolve()),
      );
    }
    process.exit(status === "done" ? 0 : 1);
  }
}

/** The Mac may wake before Wi-Fi or DNS is back ("fetch failed" on 12 Dec): try again a few times. */
async function withRetries() {
  for (let attempt = 1; ; attempt++) {
    try {
      return await main();
    } catch (err) {
      const msg = err instanceof Error ? `${err.message} ${(err as { cause?: { code?: string } }).cause?.code ?? ""}` : String(err);
      if (attempt >= 5 || !/fetch failed|ENOTFOUND|EAI_AGAIN|ECONNRESET|ETIMEDOUT|ECONNREFUSED|socket hang up|network/i.test(msg)) throw err;
      console.log(`Network not ready (${msg.trim()}); trying again in ${attempt} min…`);
      await new Promise((r) => setTimeout(r, attempt * 60_000));
    }
  }
}

withRetries().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
