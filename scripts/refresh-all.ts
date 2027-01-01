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
 * --autopilot also runs everyone's email autopilot afterwards (on GitHub it's a step of its own).
 */
import { failed, loadEnv } from "./env";

loadEnv();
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
  const { ALL_SOURCES } = await import("../lib/ingest/names");
  const { refreshAll } = await import("../lib/refresh");
  type Source = (typeof ALL_SOURCES)[number];
  const argv = process.argv.slice(2);
  const number = (name: string, d: number) => Number(new RegExp(`^--${name}=(\\d+)$`).exec(argv.find((a) => a.startsWith(`--${name}=`)) ?? "")?.[1] ?? d);
  await waitForNetwork();
  console.log(`--- refresh for every account ${new Date().toISOString()}`);
  const { keepForNext, openKept } = await import("../lib/kept-copy");
  const say = (l: string) => console.log(l);
  openKept(say);
  const r = await refreshAll({
    fast: argv.includes("--fast"),
    emails: number("emails", 60),
    sources: argv.filter((a): a is Source => (ALL_SOURCES as string[]).includes(a)),
    log: (l) => console.log(l),
  });
  if (r.status === "done" || r.status === "partial") keepForNext(say);
  if (r.status !== "skipped") console.log(`\n${r.status}: ${r.message}`);
  if (argv.includes("--autopilot")) {
    const { autopilotAll } = await import("../lib/autopilot-all");
    const a = await autopilotAll({ log: (l) => console.log(l), budgetMs: number("minutes", 25) * 60_000 });
    console.log(`Autopilots: ${a.status}`);
  }
}

main().catch(failed);
