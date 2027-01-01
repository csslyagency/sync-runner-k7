/**
 * Everyone's email autopilot, after the job refresh (GitHub Actions, its own step): lib/autopilot-all.ts.
 *
 *   npx tsx scripts/autopilot-all.ts [--minutes=25]
 */
import { failed, loadEnv } from "./env";

loadEnv();
process.env.FOUNDERLINE_MULTI_USER = "1";

async function main() {
  const { autopilotAll } = await import("../lib/autopilot-all");
  const minutes = Number(/^--minutes=(\d+)$/.exec(process.argv.find((a) => a.startsWith("--minutes=")) ?? "")?.[1] ?? 25);
  // this step runs even when the search before it failed, so it's the one that says so
  const { ownerWatch } = await import("../lib/owner-watch");
  const said = await ownerWatch().catch(() => []);
  if (said.length) console.log(`The owner was told: ${said.join(", ")}`);
  const r = await autopilotAll({ log: (l) => console.log(l), budgetMs: minutes * 60_000 });
  console.log(`Autopilots: ${r.status}; ${r.ran} ran, ${r.upToDate} not due, ${r.failed} failed, ${r.left} left`);
  process.exitCode = r.status === "failed" ? 1 : 0; // one still at work may finish; the step has its own time limit
}

main().catch(failed);
