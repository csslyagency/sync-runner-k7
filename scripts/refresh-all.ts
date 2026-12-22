/**
 * The scheduled refresh when several people use Founderline (FOUNDERLINE_MULTI_USER=1):
 *
 *   npx tsx scripts/refresh-all.ts [hn yc boards ats apis funding directory] [--fast] [--autopilot] [--emails=N] [--minutes=N]
 *
 * --fast (every 20 minutes, or the interval the owner picks in Settings): new posts only (HN,
 * remote boards, job APIs) into the catalogue; each person's database is updated only when new
 * jobs came in or the hourly pass is due (with the board directory and funding news). Every run
 * notes how many rows it read; when this month's reads head past the budget (Turso's free plan
 * blocks the databases at about 500 million), the in-between runs stop updating accounts and
 * everything falls back to hourly. lib/refresh.ts says what it does and how it recovers.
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

/** A computer that just woke up has no network for a moment; GitHub's servers always do. */
async function waitForNetwork() {
  if (process.env.GITHUB_ACTIONS) return;
  for (let i = 0; i < 24; i++) {
    try {
      if ((await fetch("https://hn.algolia.com/api/v1/search?query=hiring&hitsPerPage=1", { signal: AbortSignal.timeout(8000) })).ok) return;
    } catch {
      // not yet
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
}

async function main() {
  const { ALL_SOURCES } = await import("../lib/ingest");
  const { refreshAll } = await import("../lib/refresh");
  type Source = (typeof ALL_SOURCES)[number];
  const argv = process.argv.slice(2);
  const number = (name: string, d: number) => Number(new RegExp(`^--${name}=(\\d+)$`).exec(argv.find((a) => a.startsWith(`--${name}=`)) ?? "")?.[1] ?? d);
  await waitForNetwork();
  console.log(`--- refresh for every account ${new Date().toISOString()}`);
  const r = await refreshAll({
    fast: argv.includes("--fast"),
    autopilot: argv.includes("--autopilot"),
    emails: number("emails", 60),
    budgetMs: number("minutes", 45) * 60_000,
    sources: argv.filter((a): a is Source => (ALL_SOURCES as string[]).includes(a)),
    log: (l) => console.log(l),
  });
  if (r.status !== "skipped") console.log(`\n${r.status}: ${r.message}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message.replace(/[^\s@]+@[^\s@]+/g, "(email)").slice(0, 300) : "failed");
  process.exit(1);
});
