/**
 * The contractor and freelance pass (GitHub Actions, its own step after the job refresh, so neither
 * can fail the other): the listings first (lib/freelance/pass.ts), then what workspaces do by
 * themselves (lib/freelance/work-pass.ts). The log has counts only: the run logs are public.
 *
 *   FOUNDERLINE_MULTI_USER=1 FOUNDERLINE_HOME_DB_URL=… FOUNDERLINE_CATALOG_DB_URL=… FOUNDERLINE_GROUP_TOKEN=… npx tsx scripts/freelance-pass.ts
 */

async function main() {
  if (process.env.FOUNDERLINE_MULTI_USER !== "1") {
    console.log("Freelance: workspaces need accounts (FOUNDERLINE_MULTI_USER=1); nothing to do.");
    return;
  }
  const { freelancePass } = await import("../lib/freelance/pass");
  const { workPass } = await import("../lib/freelance/work-pass");
  const log = (l: string) => console.log(l);
  const at = Date.now();
  let fresh: number[] = [];
  let failed: unknown = null;
  try {
    const r = await freelancePass({ log, budgetMs: Number(process.env.FREELANCE_BUDGET_MIN || 10) * 60_000 });
    fresh = r.fresh;
    console.log(`Freelance: ${r.status} in ${((Date.now() - at) / 1000).toFixed(1)} s`);
  } catch (err) {
    failed = err; // planned emails still go out, and the run still ends as failed
  }
  if (fresh.length) {
    const { aiPass } = await import("../lib/relevance/ai-pass");
    await aiPass({ fresh, budgetMs: Math.max(0, Math.min(90_000, 8 * 60_000 - (Date.now() - at))), log });
  }
  const from = Date.now();
  // the workflow stops this step after 12 minutes, and one answer from the AI may take two
  const minutes = Math.max(0.5, Math.min(Number(process.env.FREELANCE_WORK_MIN || 6), 9.5 - (from - at) / 60_000));
  const w = await workPass({ log, fresh, budgetMs: minutes * 60_000 });
  if (w.status) console.log(`Freelance: work by itself: ${w.status} in ${((Date.now() - from) / 1000).toFixed(1)} s`);
  if (failed) throw failed;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message.replace(/[^\s@]+@[^\s@]+/g, "(email)").slice(0, 200) : "failed");
  process.exit(1);
});
