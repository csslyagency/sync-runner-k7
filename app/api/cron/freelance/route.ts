import { after, NextResponse } from "next/server";
import { cronAllowed } from "@/lib/cron-key";
import { canPassHere, TRIGGER_AFTER_MS, topUp } from "@/lib/freelance/wake";
import { noteUsage } from "@/lib/db-usage";
import { ownerWatch } from "@/lib/owner-watch";
import { lastBegan } from "@/lib/scheduler";
import { multiUser } from "@/lib/tenant";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Starts the freelance pass without GitHub, for an outside clock such as cron-job.org
 * (docs/scheduling.md). It answers at once and works afterwards, because such clocks give up after 30
 * seconds. Use a key of its own (COLDDOOR_TRIGGER_KEY): it can start this and nothing else, unlike
 * CRON_SECRET, which also starts everyone's email autopilot.
 */
async function handle(req: Request) {
  if (!cronAllowed(req, ["COLDDOOR_TRIGGER_KEY", "CRON_SECRET"])) return new NextResponse("Unauthorized", { status: 401 });
  if (!multiUser() || !canPassHere()) return NextResponse.json({ ok: false, reason: "not set up here" }, { status: 503 });
  after(() => noteUsage().then(() => ownerWatch()).then(() => undefined, () => undefined)); // the clock that comes by most often: the plan's real count for every run
  const last = lastBegan("freelance");
  if (last !== null && Date.now() - last < TRIGGER_AFTER_MS) return NextResponse.json({ ok: true, started: false, reason: "one began a moment ago" });
  after(() => topUp("web_cron", TRIGGER_AFTER_MS).then(() => undefined, () => undefined));
  return NextResponse.json({ ok: true, started: true });
}

export const GET = handle;
export const POST = handle;
