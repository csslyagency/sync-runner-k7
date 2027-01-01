import { after, NextResponse } from "next/server";
import { cronAllowed } from "@/lib/cron-key";
import { noteUsage } from "@/lib/db-usage";
import { ownerWatch } from "@/lib/owner-watch";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * The once-a-day autopilot on Vercel (vercel.json → crons, ~07:00 IST), so new emails and
 * follow-ups are written, approved and handed to each person's Google sender even when no
 * computer is on. Only Vercel's scheduler can call it: it sends `Authorization: Bearer $CRON_SECRET`.
 * With accounts it runs every active person's autopilot, each in their own database; anyone whose
 * autopilot already ran in the last 2 hours (an hourly refresh) is skipped. It's also the one clock
 * that isn't GitHub's, so it's the one that notices when the job search itself has stopped.
 */
export async function GET(req: Request) {
  if (!cronAllowed(req)) return new NextResponse("Unauthorized", { status: 401 });
  const force = new URL(req.url).searchParams.get("force") === "1";
  const { db } = await import("@/lib/db");
  const { startRun } = await import("@/lib/runner");
  const { runAutopilot } = await import("@/lib/autopilot");
  const { multiUser, runAs } = await import("@/lib/tenant");

  const once = () => {
    const recent = db()
      .prepare("SELECT started_at FROM runs WHERE kind = 'autopilot' AND status = 'done' AND julianday(started_at) > julianday('now', '-2 hours') ORDER BY id DESC LIMIT 1")
      .get() as { started_at: string } | undefined;
    if (recent && !force) return { skipped: `ran at ${recent.started_at}` };
    try {
      return { started: startRun("autopilot", runAutopilot) }; // runs after this response, within the 5-minute limit
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  };

  if (!multiUser()) return NextResponse.json({ ok: true, ...once() });

  const { listUsers, tenantOf } = await import("@/lib/accounts");
  const { tellIfStale } = await import("@/lib/alerts");
  const { keepBlockedDomains } = await import("@/lib/settings");
  keepBlockedDomains(); // the scheduled runs elsewhere follow the same rule
  after(() => noteUsage().then(() => ownerWatch()).then(() => undefined, () => undefined));
  const results: Record<string, unknown> = {};
  for (const u of listUsers().filter((x) => x.status === "active")) {
    try {
      results[`user ${u.id}`] = runAs(tenantOf(u), once);
      if (u.role !== "admin") after(() => runAs(tenantOf(u), tellIfStale).then(() => undefined, () => undefined));
    } catch (err) {
      results[`user ${u.id}`] = { error: err instanceof Error ? err.message : String(err) };
    }
  }
  return NextResponse.json({ ok: true, results });
}
