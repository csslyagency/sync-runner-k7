import { after } from "next/server";
import { isHosted } from "../hosted";
import { lastBegan } from "../scheduler";

/**
 * Two ways to start the freelance pass from the website, for when the scheduled run on GitHub is late
 * or gone. Both only top it up: the pass takes its lease, reads only sources that are due, and
 * carries on from each workspace's checkpoint, so an extra start (or one cut off half-way) does no harm.
 */

/** A pass this recent is enough: nothing to top up. */
export const VISIT_AFTER_MS = 80 * 60_000; // later than an hourly run ever is: a pass here holds up the pages of whoever is looking
export const TRIGGER_AFTER_MS = 10 * 60_000;
/** Vercel stops a function after 5 minutes; workspaces not reached go first next time. */
const BUDGET_MS = 3 * 60_000;
/** Nothing new is written or sent after this much of those 5 minutes: one answer from the AI may take two. */
const WORK_UNTIL_MS = 2.5 * 60_000;

/** The shared pool lives next to the job catalogue: without its address nothing can be read here. */
export const canPassHere = (): boolean => Boolean(process.env.FOUNDERLINE_CATALOG_DB_URL?.trim());

export async function topUp(trigger: "visit" | "web_cron", quietMs: number): Promise<"started" | "recent"> {
  const last = lastBegan("freelance");
  if (last !== null && Date.now() - last < quietMs) return "recent";
  const began = Date.now();
  const { freelancePass } = await import("./pass");
  const { workPass } = await import("./work-pass");
  let fresh: number[] = [];
  try {
    fresh = (await freelancePass({ budgetMs: BUDGET_MS, trigger })).fresh;
  } finally {
    const left = WORK_UNTIL_MS - (Date.now() - began);
    if (left > 20_000) await workPass({ budgetMs: left, trigger, fresh });
  }
  return "started";
}

type GlobalWithWake = typeof globalThis & { __flWake?: number };

/** Someone opened a freelance page: once it's sent, look for new work if nobody has for a while. */
export function topUpAfterVisit(): void {
  if (!isHosted() || !canPassHere()) return;
  const g = globalThis as GlobalWithWake;
  if (g.__flWake && Date.now() - g.__flWake < 10 * 60_000) return; // asked a moment ago on this server
  g.__flWake = Date.now();
  after(() => topUp("visit", VISIT_AFTER_MS).then(() => undefined, () => undefined));
}
