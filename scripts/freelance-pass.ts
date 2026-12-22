/**
 * The contractor and freelance pass (GitHub Actions, its own step after the job refresh, so neither
 * can fail the other): lib/freelance/pass.ts says what it does. The log has counts only: the run
 * logs are public.
 *
 *   FOUNDERLINE_MULTI_USER=1 FOUNDERLINE_HOME_DB_URL=… FOUNDERLINE_CATALOG_DB_URL=… FOUNDERLINE_GROUP_TOKEN=… npx tsx scripts/freelance-pass.ts
 */

async function main() {
  if (process.env.FOUNDERLINE_MULTI_USER !== "1") {
    console.log("Freelance: workspaces need accounts (FOUNDERLINE_MULTI_USER=1); nothing to do.");
    return;
  }
  const { freelancePass } = await import("../lib/freelance/pass");
  const at = Date.now();
  const r = await freelancePass({ log: (l) => console.log(l), budgetMs: Number(process.env.FREELANCE_BUDGET_MIN || 10) * 60_000 });
  console.log(`Freelance: ${r.status} in ${((Date.now() - at) / 1000).toFixed(1)} s`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message.replace(/[^\s@]+@[^\s@]+/g, "(email)").slice(0, 200) : "failed");
  process.exit(1);
});
