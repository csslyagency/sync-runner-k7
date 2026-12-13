/**
 * npm run send  -> sends approved emails now (same rules as the Outbox button:
 * daily cap, pauses, no guessed addresses unless allowed, never from a work domain).
 */
import { startSendQueue } from "../lib/mailer";
import { getRun, sleep } from "../lib/runner";

async function main() {
  const id = startSendQueue();
  let printed = 0;
  while (true) {
    await sleep(2000);
    const run = getRun(id);
    if (!run) break;
    const lines = run.log.split("\n");
    for (const l of lines.slice(printed)) if (l) console.log(l);
    printed = lines.length - 1;
    if (run.status !== "running") {
      console.log(`\n${run.status}: ${run.message}`);
      process.exit(run.status === "done" ? 0 : 1);
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
