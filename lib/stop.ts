import { appSetting, setAppSetting } from "./accounts";
import { multiUser } from "./tenant";

/**
 * The emergency stop for everything that happens by itself, in every account (Admin, 23 Dec 2026).
 * While it's on, no run writes, approves, plans or sends an email, and emails that were planned come
 * back from Google's sender and from Brevo (lib/mailer.ts recallPlanned): they wait as approved.
 * People can still write, and send a proposal of client work with their own press. Each account and
 * workspace also has a pause of its own.
 */

export const STOPPED_NOTE = "Everything automatic is stopped by ColdDoor's owner just now. Approved emails wait, and go out once it's switched on again.";

type GlobalWithStop = typeof globalThis & { __flStop?: { at: number; since: string } };
const g = globalThis as GlobalWithStop;

/** Since when everything automatic is stopped, or null. Asked again after 10 seconds. */
export function stoppedForAll(): string | null {
  if (!multiUser()) return null;
  if (!g.__flStop || Date.now() - g.__flStop.at > 10_000) g.__flStop = { at: Date.now(), since: appSetting("automation_stopped", "") };
  return g.__flStop.since || null;
}

export function stopForAll(on: boolean): void {
  setAppSetting("automation_stopped", on ? new Date().toISOString() : "");
  g.__flStop = undefined;
}
