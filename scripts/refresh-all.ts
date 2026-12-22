/**
 * The scheduled refresh when several people use Founderline (FOUNDERLINE_MULTI_USER=1):
 *
 *   npx tsx scripts/refresh-all.ts [hn yc boards ats apis funding directory] [--fast] [--autopilot] [--emails=N]
 *
 * --fast (every 20 minutes, or the interval the owner picks in Settings): new posts only (HN,
 * remote boards, job APIs) into the catalogue; each person's database is updated only when new
 * jobs came in or the hourly pass is due (with the board directory and funding news). Every run
 * notes how many rows it read; when this month's reads head past the budget (Turso's free plan
 * blocks the databases at about 500 million), the in-between runs stop updating accounts and
 * everything falls back to hourly.
 *
 * 1. Jobs are found once, into the shared job catalogue (a local working copy of it).
 * 2. Each person's database is pulled; what changed in the catalogue is copied in (matched by what
 *    each row is, never by row numbers) and their matches are scored against their own profile.
 * 3. Contact emails are looked up once, in the catalogue, for everyone's best matches together
 *    (so two people interested in one startup don't both fetch its website). The catalogue is pushed.
 * 4. Each person gets those emails, is scored again and pushed; with --autopilot their autopilot then
 *    runs with their own keys and settings. Three people at a time.
 * The log shows counts per account, never anyone's companies or addresses.
 */
import fs from "node:fs";
import path from "node:path";

const envFile = path.join(process.cwd(), ".env.local");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith("#") && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
process.env.FOUNDERLINE_MULTI_USER = "1";

async function waitForNetwork() {
  for (let i = 0; i < 24; i++) {
    try {
      if ((await fetch("https://hn.algolia.com/api/v1/search?query=hiring&hitsPerPage=1", { signal: AbortSignal.timeout(8000) })).ok) return;
    } catch {
      // not yet
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
}

const PERSONAL_TABLES = ["settings", "profile", "companies", "people", "jobs"]; // what scoring needs

async function main() {
  const { createClient } = await import("@libsql/client");
  type Client = import("@libsql/client").Client;
  const { changedRows, fingerprints, pullToWorkCopy, pushFromWorkCopy } = await import("../lib/sync");
  const { db } = await import("../lib/db");
  const { runAs } = await import("../lib/tenant");
  type Tenant = import("../lib/tenant").Tenant;
  const { listUsers, tenantOf } = await import("../lib/accounts");
  type UserRow = import("../lib/accounts").UserRow;
  const { ALL_SOURCES, refreshStartups } = await import("../lib/ingest");
  const { replayCatalog } = await import("../lib/replay");
  const { rescoreAll } = await import("../lib/score");
  const { mergeDuplicateCompanies } = await import("../lib/ingest/store");
  const { enrichCompanies, enrichmentCandidates } = await import("../lib/contacts");
  const { domainCandidates, findDomains } = await import("../lib/domains");
  const { getSecret } = await import("../lib/secrets");
  const { getRun, pool, sleep, startRun } = await import("../lib/runner");
  const { runAutopilot } = await import("../lib/autopilot");
  const { boardKey, readWatched, recordBoardChecks, runJobAlerts } = await import("../lib/alerts");
  type WatchedBoard = import("../lib/alerts").WatchedBoard;
  type Source = (typeof ALL_SOURCES)[number];
  type Row = Record<string, unknown>;

  const GROUP = process.env.FOUNDERLINE_GROUP_TOKEN?.trim();
  const CATALOG_URL = process.env.FOUNDERLINE_CATALOG_DB_URL?.trim();
  if (!GROUP || !CATALOG_URL || !process.env.FOUNDERLINE_HOME_DB_URL) throw new Error("FOUNDERLINE_GROUP_TOKEN, FOUNDERLINE_CATALOG_DB_URL and FOUNDERLINE_HOME_DB_URL are needed");
  const argv = process.argv.slice(2);
  const autopilot = argv.includes("--autopilot");
  const perPerson = Number(/^--emails=(\d+)$/.exec(argv.find((a) => a.startsWith("--emails=")) ?? "")?.[1] ?? 60);
  const picked = argv.filter((a): a is Source => (ALL_SOURCES as string[]).includes(a));
  const fast = argv.includes("--fast");
  const log = (l: string) => console.log(l);
  const { setting } = await import("../lib/settings");

  await waitForNetwork();
  console.log(`--- refresh for every account ${new Date().toString()}`);
  const catalog = createClient({ url: CATALOG_URL, authToken: GROUP });
  // Two triggers can fire close together (the outside hourly trigger and GitHub's own schedule): a
  // quick refresh right after another one, or a full one soon after another full one, has nothing new
  // to do, so it stops at once.
  const full = !fast && !picked.length;
  // how often the owner wants new jobs checked (Settings), 20 minutes unless set
  const owner0 = listUsers().find((u) => u.status === "active" && u.role === "admin");
  const fetchMinutes = Math.max(10, Math.min(120, Number(owner0 ? runAs(tenantOf(owner0), () => setting("fetch_minutes")) : null) || 20));
  const skipMin = Number(process.env.FOUNDERLINE_SKIP_IF_RECENT_MIN || (fast ? Math.max(5, fetchMinutes - 5) : 0));
  if (skipMin > 0) {
    // counted from when the last one started: one that took 12 minutes mustn't push the next 20-minute run out
    const recent = await catalog.execute({
      sql: `SELECT started_at FROM runs WHERE kind = 'ingest' AND status = 'done' AND julianday(started_at) > julianday('now', ?)${full ? " AND message LIKE 'full%'" : ""} ORDER BY id DESC LIMIT 1`,
      args: [`-${full ? Math.max(skipMin, 180) : skipMin} minutes`],
    });
    if (recent.rows.length) {
      console.log(`Skipped: a ${full ? "full " : ""}refresh started at ${recent.rows[0][0]}, a short while ago.`);
      return;
    }
  }
  const busy = await catalog.execute("SELECT started_at FROM runs WHERE kind = 'ingest' AND status = 'running' AND julianday(started_at) > julianday('now', '-3 hours')");
  if (busy.rows.length) throw new Error(`A refresh is already running (started ${busy.rows[0][0]}).`);
  // the hourly pass: every account updated, the board directory and funding news read
  const lastAccounts = await catalog.execute("SELECT finished_at FROM runs WHERE kind = 'accounts' AND status = 'done' ORDER BY id DESC LIMIT 1");
  const accountsDue = !fast || !lastAccounts.rows.length || Date.now() - Date.parse(String(lastAccounts.rows[0][0])) > 55 * 60_000;
  const sources: Source[] = picked.length ? picked : fast ? (accountsDue ? ["hn", "boards", "apis", "funding", "directory"] : ["hn", "boards", "apis"]) : ALL_SOURCES;
  // rows read this month (this script's pulls), against a budget under Turso's free-plan limit
  const month = new Date().toISOString().slice(0, 7);
  const readKey = `rows_read:${month}`;
  const readSoFar = Number((await catalog.execute({ sql: `SELECT value FROM settings WHERE "key" = ?`, args: [readKey] })).rows[0]?.[0] ?? 0);
  const nowUtc = new Date();
  const daysInMonth = new Date(Date.UTC(nowUtc.getUTCFullYear(), nowUtc.getUTCMonth() + 1, 0)).getUTCDate();
  const elapsedDays = Math.max(1, nowUtc.getUTCDate() - 1 + nowUtc.getUTCHours() / 24);
  const projected = (readSoFar / elapsedDays) * daysInMonth;
  const readBudget = Number(process.env.FOUNDERLINE_READ_BUDGET || 300_000_000);
  const readsOk = projected < readBudget;
  let pulled = 0;
  const millions = (n: number) => `${(n / 1e6).toFixed(1)}M`;
  const runId = Number((await catalog.execute({ sql: "INSERT INTO runs (kind, status, message, started_at) VALUES ('ingest', 'running', 'Refreshing every account', ?) RETURNING id", args: [new Date().toISOString()] })).rows[0][0]);
  let status = "done";
  let message = "";
  try {
    // ------------------------------------------------------------ 1. jobs, once, into the catalogue
    fs.mkdirSync(path.join(process.cwd(), "data"), { recursive: true });
    const catalogTenant: Tenant = { userId: 0, email: "catalog", name: "Job catalogue", role: "admin", dbUrl: CATALOG_URL, secretMaterial: "catalog", localPath: path.join(process.cwd(), "data", "catalog-work.db") };
    const master = runAs(catalogTenant, () => db());
    pulled += await pullToWorkCopy(catalog, master, log);
    const users = listUsers().filter((u) => u.status === "active");
    // The catalogue is read with the owner's keys, only here: Gemini for its few AI steps (reading
    // funding news) and the optional job APIs (Adzuna, Jooble) the owner connected for everyone.
    const owner = users.find((u) => u.role === "admin");
    const lent: string[] = [];
    if (owner) {
      const KEYS = { gemini_api_key: "GEMINI_API_KEY", adzuna_app_id: "ADZUNA_APP_ID", adzuna_app_key: "ADZUNA_APP_KEY", jooble_api_key: "JOOBLE_API_KEY" } as const;
      for (const [name, env] of Object.entries(KEYS) as [keyof typeof KEYS, string][]) {
        const value = runAs(tenantOf(owner), () => getSecret(name));
        if (value && !process.env[env]) {
          process.env[env] = value;
          lent.push(env);
        }
      }
    }
    // Job alerts: everyone's watched companies (one read per board, quick runs too), into the catalogue
    const watchedBoards = new Map<string, WatchedBoard>();
    for (const u of users) {
      try {
        const rs = await createClient({ url: u.db_url, authToken: GROUP }).execute("SELECT * FROM watched_boards");
        for (const r of rs.rows) {
          const b = r as unknown as WatchedBoard;
          watchedBoards.set(boardKey(b), b);
        }
      } catch {
        // no watch list in this account yet
      }
    }
    const since = new Date().toISOString();
    let summary: string;
    try {
      summary = await runAs(catalogTenant, () => refreshStartups(log, sources, { catalog: true }));
    } finally {
      for (const env of lent) delete process.env[env];
    }
    const watchResults = watchedBoards.size
      ? await runAs(catalogTenant, () => readWatched([...watchedBoards.values()]))
      : new Map<string, { status: number; total: number; kept: number }>();
    // counts only: these logs are public
    if (watchedBoards.size) log(`Watched companies: ${watchedBoards.size} boards read, ${[...watchResults.values()].filter((r) => r.status !== 200).length} didn't answer`);
    const found1 = { companies: changedRows(master, "companies"), jobs: changedRows(master, "jobs"), people: changedRows(master, "people") };
    const after1 = { companies: fingerprints(master, "companies"), people: fingerprints(master, "people") };
    const companiesOf = () => new Map((master.prepare("SELECT * FROM companies").all() as Row[]).map((r) => [Number(r.id), r]));
    log(`Catalogue: ${summary}`);
    log(`Changed this run: ${found1.companies.length} companies, ${found1.jobs.length} jobs, ${found1.people.length} contacts`);
    const doAccounts = !fast || accountsDue || (found1.jobs.length > 0 && readsOk);
    if (!doAccounts) {
      await pushFromWorkCopy(catalog, master, since, log);
      message = `fast · ${summary.split(" · ").slice(0, 2).join(" · ")} · accounts at the next hourly pass${readsOk ? "" : " (reads budget)"}`;
      return;
    }

    // ------------------------------------------------------------ 2. each person: their copy, scored
    type Work = { u: UserRow; label: string; remote: Tenant; local: Tenant; client: Client; wanted: { key: string; score: number }[]; noSite: { key: string; score: number }[] };
    const works: Work[] = [];
    const failed = new Set<number>();
    let masterCompanies = companiesOf();
    await pool(users, 3, async (u) => {
      const label = `Account #${u.id}`;
      try {
        const remote = tenantOf(u);
        const local: Tenant = { ...remote, localPath: path.join(process.cwd(), "data", `work-${u.db_name}.db`) };
        const client = createClient({ url: u.db_url, authToken: GROUP });
        const conn = runAs(local, () => db());
        pulled += await pullToWorkCopy(client, conn, () => {}, PERSONAL_TABLES);
        const { wanted, noSite } = runAs(local, () => {
          const copied = replayCatalog(found1, masterCompanies);
          mergeDuplicateCompanies();
          rescoreAll();
          log(`${label}: ${copied.jobs} job and ${copied.companies} company changes copied, matches scored`);
          return {
            wanted: enrichmentCandidates(perPerson).map((c) => ({ key: c.key, score: Number(c.ai_score ?? c.best_score ?? 0) })),
            // good matches ColdDoor knows no website for: their founders can't be looked up until it does
            noSite: domainCandidates(120),
          };
        });
        works.push({ u, label, remote, local, client, wanted, noSite });
      } catch (err) {
        failed.add(u.id);
        log(`${label}: failed (${err instanceof Error ? err.message : err})`);
      }
    });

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
        const sited = await runAs(catalogTenant, () => findDomains(log, idsOf(siteKeys.slice(0, 200)), { max: 40 }));
        for (const id of sited) if (!ids.includes(id)) ids.push(id);
      } catch (err) {
        log(`Websites: failed (${err instanceof Error ? err.message.slice(0, 80) : "error"})`);
      }
    }
    const emails = ids.length ? await runAs(catalogTenant, () => enrichCompanies(log, ids)) : 0;
    const found2 = { companies: changedRows(master, "companies", after1.companies), jobs: [] as Row[], people: changedRows(master, "people", after1.people) };
    masterCompanies = companiesOf();
    await pushFromWorkCopy(catalog, master, since, log);
    log(`Emails: looked up ${ids.length} companies for ${works.length} accounts, ${emails} found or guessed`);

    // ------------------------------------------------------------ 4. each person: emails in, pushed, autopilot
    let ok = 0;
    await pool(works, 3, async (w) => {
      try {
        const conn = runAs(w.local, () => db());
        runAs(w.local, () => {
          replayCatalog(found2, masterCompanies);
          rescoreAll();
        });
        await pushFromWorkCopy(w.client, conn, since, () => {});
        await w.client.execute(`DELETE FROM settings WHERE "key" = 'stats_cache'`);
        // the refresh shows up in this person's own history (Dashboard, Matches, Settings)
        await w.client.execute({
          sql: "INSERT INTO runs (kind, status, message, started_at, finished_at) VALUES ('ingest', 'done', ?, ?, ?)",
          args: [`${summary.split(" · ").slice(0, 4).join(" · ")} · ${emails} contact emails found for everyone`, since, new Date().toISOString()],
        });
        await w.client.execute("DELETE FROM runs WHERE kind = 'ingest' AND id NOT IN (SELECT id FROM runs WHERE kind = 'ingest' ORDER BY id DESC LIMIT 20)");
        if (autopilot) {
          const result = await runAs(w.remote, async () => {
            const id = startRun("autopilot", runAutopilot);
            for (;;) {
              await sleep(2000);
              const run = getRun(id);
              if (!run || run.status !== "running") return `${run?.status ?? "?"}: ${run?.message ?? ""}`;
            }
          });
          log(`${w.label} autopilot ${result.replace(/[^\s@]+@[^\s@]+/g, "(email)")}`);
        }
        // job alerts on Telegram (after the jobs above are in this person's database); a problem here
        // doesn't undo the refresh
        try {
          const alerts = await runAs(w.remote, async () => {
            recordBoardChecks(watchResults);
            return runJobAlerts();
          });
          if (alerts.sent || alerts.note)
            log(`${w.label} alerts: ${alerts.sent} sent${alerts.waiting > 0 ? `, ${alerts.waiting} waiting` : ""}${alerts.sent || alerts.waiting ? "" : " (Telegram didn't take them)"}`);
        } catch (err) {
          log(`${w.label} alerts: failed (${err instanceof Error ? err.message.slice(0, 80) : "error"})`);
        }
        ok++;
      } catch (err) {
        failed.add(w.u.id);
        log(`${w.label}: failed (${err instanceof Error ? err.message : err})`);
      }
    });
    message = `${full ? "full" : fast ? "fast" : "quick"} · ${summary.split(" · ").slice(0, 3).join(" · ")} · ${emails} emails · ${ok} of ${users.length} accounts updated`;
    if (failed.size) status = ok ? "done" : "failed";
    if (ok) {
      const t = new Date().toISOString();
      await catalog.execute({ sql: "INSERT INTO runs (kind, status, message, started_at, finished_at) VALUES ('accounts', 'done', ?, ?, ?)", args: [`${ok} of ${users.length} accounts updated`, since, t] });
      await catalog.execute("DELETE FROM runs WHERE kind = 'accounts' AND id NOT IN (SELECT id FROM runs WHERE kind = 'accounts' ORDER BY id DESC LIMIT 50)");
    }
  } catch (err) {
    status = "failed";
    message = err instanceof Error ? err.message : String(err);
    throw err;
  } finally {
    await catalog.execute({ sql: "UPDATE runs SET status = ?, message = ?, finished_at = ? WHERE id = ?", args: [status, message.slice(0, 500), new Date().toISOString(), runId] });
    // rows this run read, for the month's budget
    try {
      await catalog.execute({
        sql: `INSERT INTO settings ("key", value) VALUES (?, ?) ON CONFLICT("key") DO UPDATE SET value = CAST(CAST(value AS INTEGER) + CAST(excluded.value AS INTEGER) AS TEXT)`,
        args: [readKey, String(pulled)],
      });
    } catch {
      // the count is a safety net, not a reason to fail the run
    }
    console.log(`Database reads: ${millions(pulled)} rows this run, ${millions(readSoFar + pulled)} this month (projected ${millions(projected)}, budget ${millions(readBudget)})`);
    console.log(`\n${status}: ${message}`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
