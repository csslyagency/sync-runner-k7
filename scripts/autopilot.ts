/**
 * npm run autopilot  -> Gemini writes the morning's new emails; in automatic mode they're
 * approved and scheduled through Brevo. The daily refresh runs this after uploading new openings.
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

// The autopilot talks to the shared database directly, like the website does, not through the
// local copy (data/founderline-replica.db): a local app left open holds that file, and the
// autopilot then failed with "database is locked" (13 Dec).
process.env.FOUNDERLINE_TURSO_MODE ??= "remote";

/** A dropped connection or a busy database is worth one more try; a real error isn't. */
const TRANSIENT = /hrana|connection closed|database is locked|fetch failed|econnreset|etimedout|eai_again|stream not found|socket hang up/i;

async function main() {
  const { runAutopilot } = await import("../lib/autopilot");
  const { getRun, sleep, startRun } = await import("../lib/runner");
  const { syncNow } = await import("../lib/db");
  console.log(`--- autopilot ${new Date().toString()}`);
  for (let attempt = 1; ; attempt++) {
    const id = startRun("autopilot", runAutopilot);
    let printed = 0;
    let run = getRun(id);
    while (run && run.status === "running") {
      await sleep(1500);
      run = getRun(id);
      const lines = (run?.log ?? "").split("\n");
      for (const l of lines.slice(printed)) if (l) console.log(l);
      printed = Math.max(printed, lines.length - 1);
    }
    try {
      syncNow();
    } catch {
      // the shared database catches up on the next sync
    }
    const status = run?.status ?? "failed";
    const message = run?.message ?? "";
    if (status !== "done" && attempt === 1 && TRANSIENT.test(message)) {
      console.log(`Connection trouble (${message.slice(0, 120)}); trying once more in 30 s…`);
      await sleep(30_000);
      continue;
    }
    console.log(`AUTOPILOT ${status}: ${message}`);
    process.exit(status === "done" ? 0 : 1);
  }
}

main().catch((err) => {
  // the message is what the refresh reports ("AUTOPILOT failed: …")
  console.log(`AUTOPILOT failed: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
