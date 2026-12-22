/**
 * The Freelance & Contractor pass (GitHub Actions, its own step after the job refresh, so neither
 * can fail the other): reads each freelance source that's due (lib/freelance/sources.ts) once, and
 * gives every open freelance workspace the new listings in its own database. Sources are read no
 * more often than they ask, whoever is waiting. The log has counts only: the run logs are public.
 *
 *   FOUNDERLINE_MULTI_USER=1 FOUNDERLINE_HOME_DB_URL=… FOUNDERLINE_GROUP_TOKEN=… npx tsx scripts/freelance-pass.ts
 */

async function main() {
  if (process.env.FOUNDERLINE_MULTI_USER !== "1") {
    console.log("Freelance: workspaces need accounts (FOUNDERLINE_MULTI_USER=1); nothing to do.");
    return;
  }
  const { appSetting, setAppSetting } = await import("../lib/accounts");
  const { runAs } = await import("../lib/tenant");
  const { allFreelanceWorkspaces, tenantIn } = await import("../lib/workspaces");
  const { READERS } = await import("../lib/freelance/fetch");
  const { integratedSources } = await import("../lib/freelance/sources");
  const { takeFound } = await import("../lib/freelance/store");
  type Found = import("../lib/freelance/fetch").Found;

  const spaces = allFreelanceWorkspaces();
  if (!spaces.length) {
    console.log("Freelance: no freelance workspaces yet.");
    return;
  }
  const now = Date.now();
  const SLACK_MS = 3 * 60_000; // a run a few minutes early still counts as due
  const due = integratedSources().filter((s) => {
    const last = Date.parse(appSetting(`freelance_read:${s.id}`, ""));
    return !Number.isFinite(last) || now - last >= (s.everyMinutes ?? 60) * 60_000 - SLACK_MS;
  });
  if (!due.length) {
    console.log(`Freelance: no source due yet (${spaces.length} workspace${spaces.length === 1 ? "" : "s"} waiting).`);
    return;
  }
  const found: Found[] = [];
  for (const s of due) {
    try {
      const got = await READERS[s.id]();
      found.push(...got);
      setAppSetting(`freelance_read:${s.id}`, new Date().toISOString());
      console.log(`Freelance: ${s.name}: ${got.length} listings`);
    } catch (err) {
      // one source failing doesn't stop the others; it's tried again next run
      console.log(`Freelance: ${s.name}: failed (${err instanceof Error ? err.message.slice(0, 80) : "error"})`);
    }
  }
  let i = 0;
  for (const w of spaces) {
    i++;
    try {
      const r = runAs(tenantIn(w.user, w), () => takeFound(found));
      console.log(`Freelance: workspace ${i} of ${spaces.length}: ${r.added} new, ${r.updated} seen again, ${r.repeats} repeats, ${r.skipped} not freelance work or too old`);
    } catch (err) {
      console.log(`Freelance: workspace ${i} of ${spaces.length}: failed (${err instanceof Error ? err.message.slice(0, 80) : "error"})`);
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
