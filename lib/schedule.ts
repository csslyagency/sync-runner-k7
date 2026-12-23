import { execFile } from "node:child_process";
import path from "node:path";
import { multiUser } from "./tenant";
import { Told } from "./told";

/** Thin wrapper around scripts/schedule.sh (macOS launchd). Never with accounts: there jobs arrive for everybody, and the Mac isn't one person's to schedule. */
function run(args: string[]): Promise<string> {
  if (multiUser()) return Promise.reject(new Told("Jobs are refreshed for every account through the day. This computer's own schedule isn't used."));
  const script = path.join(process.cwd(), "scripts", "schedule.sh");
  return new Promise((resolve, reject) =>
    execFile("/bin/sh", [script, ...args], { cwd: process.cwd(), timeout: 20_000 }, (err, stdout, stderr) =>
      err ? reject(new Told((stderr || err.message).trim())) : resolve(stdout.trim()),
    ),
  );
}

export async function scheduleStatus(): Promise<{ on: boolean; time: string | null }> {
  try {
    const out = await run(["status"]);
    const m = /^on (\d\d:\d\d)/.exec(out);
    return m ? { on: true, time: m[1] } : { on: false, time: null };
  } catch {
    return { on: false, time: null };
  }
}

export async function setSchedule(on: boolean, time = "07:30"): Promise<string> {
  if (!/^\d{1,2}:\d{2}$/.test(time)) throw new Told("Use a time like 07:30");
  return run(on ? ["install", time] : ["uninstall"]);
}

export async function runScheduledNow(): Promise<string> {
  return run(["run-now"]);
}

/** Every hour: fast sources (Hacker News, remote boards, job APIs, funding news), then the autopilot. */
export async function hourlyStatus(): Promise<boolean> {
  try {
    return (await run(["hourly-status"])) === "on";
  } catch {
    return false;
  }
}

export async function setHourly(on: boolean): Promise<string> {
  return run([on ? "hourly-install" : "hourly-uninstall"]);
}
