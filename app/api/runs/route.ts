import { NextResponse } from "next/server";
import { getRun, latestRuns } from "@/lib/runner";
import { withUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Progress of background jobs, polled by the run buttons. Local only. */
async function handle(req: Request) {
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (id) {
    const run = getRun(id);
    return run ? NextResponse.json(run) : NextResponse.json({ error: "not found" }, { status: 404 });
  }
  return NextResponse.json(latestRuns());
}

/** Runs as the signed-in person (their database only). */
export async function GET(req: Request) {
  return withUser(() => handle(req));
}
