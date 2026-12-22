/**
 * The Freelance & Contractor pass (GitHub Actions, its own step after the job refresh, so neither
 * can fail the other): reads each freelance source that's due (lib/freelance/sources.ts) once, and
 * gives every open freelance workspace the new listings in its own database. Sources are read no
 * more often than they ask, whoever is waiting. A workspace with its own Google for Jobs (JSearch)
 * key is also searched twice a day, within its free plan. The log has counts only: the run logs
 * are public.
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
  const { JSearchError, jsearchDue, readJSearch } = await import("../lib/freelance/jsearch");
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
  const found: Found[] = [];
  if (!due.length) console.log(`Freelance: no shared source due yet (${spaces.length} workspace${spaces.length === 1 ? "" : "s"} waiting).`);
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
  // Google for Jobs (JSearch) is read with each workspace's own key, twice a day, inside its own
  // request limits (lib/freelance/jsearch.ts). The log says only how it went, never what was searched.
  const WHY: Record<string, string> = { key: "its key was refused", limit: "its request limit is reached", other: "unreachable" };
  let i = 0;
  for (const w of spaces) {
    i++;
    try {
      const r = await runAs(tenantIn(w.user, w), async () => {
        let own: Found[] = [];
        let note = "";
        if (jsearchDue()) {
          try {
            own = await readJSearch();
            note = `; Google for Jobs: ${own.length} listings`;
          } catch (err) {
            note = `; Google for Jobs: not read (${WHY[err instanceof JSearchError ? err.kind : "other"]})`;
          }
        }
        const all = own.length ? [...found, ...own] : found;
        if (all.length) return { ...takeFound(all), note };
        return note ? { added: 0, updated: 0, repeats: 0, skipped: 0, note } : null; // say why Google for Jobs wasn't read
      });
      if (r) console.log(`Freelance: workspace ${i} of ${spaces.length}: ${r.added} new, ${r.updated} seen again, ${r.repeats} repeats, ${r.skipped} not freelance work or too old${r.note}`);
    } catch (err) {
      console.log(`Freelance: workspace ${i} of ${spaces.length}: failed (${err instanceof Error ? err.message.slice(0, 80) : "error"})`);
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
