import { appSetting, setAppSettings } from "../accounts";
import { forgetConnection, parseJson } from "../db";
import { seekerOf } from "../freelance/match";
import { whoIsLooking } from "../freelance/store";
import { steady } from "../scheduler";
import { runAs } from "../tenant";
import { allFreelanceWorkspaces, tenantIn } from "../workspaces";
import { watchedCompanies } from "../companies/watch";
import { askOf, together, type Asking } from "./asking";
import type { Seeker } from "./seeker";

/**
 * What every workspace of client work looks for, for the runs that read the shared sources once for
 * everybody. Only its preferences are read. `null` for a workspace whose database doesn't answer.
 */
export async function workSeekers(spaces = allFreelanceWorkspaces()): Promise<(Seeker | null)[]> {
  const out: (Seeker | null)[] = [];
  for (const w of spaces) {
    const tenant = tenantIn(w.user, w);
    out.push(await steady(() => runAs(tenant, () => seekerOf(whoIsLooking())), () => forgetConnection(tenant)).catch(() => null));
  }
  return out;
}

const SOUGHT = "freelance_sought";
/**
 * The same, put together (lib/relevance/asking.ts). While a workspace's database doesn't answer, it goes
 * by what everybody looked for the last time all of them did, so that nothing of its is dropped and the
 * others aren't sent everything there is. One that never answered yet may want anything.
 */
export async function soughtByWorkspaces(spaces = allFreelanceWorkspaces()): Promise<Asking> {
  const people = await workSeekers(spaces);
  const told = people.filter((p) => p !== null);
  const silent = spaces.filter((_, i) => people[i] === null).map((w) => w.id);
  if (!silent.length) {
    const a = askOf(told);
    setAppSettings([[SOUGHT, JSON.stringify({ of: spaces.map((w) => w.id), a })]]);
    return a;
  }
  const last = parseJson<{ of: number[]; a: Asking } | null>(appSetting(SOUGHT, ""), null);
  if (last && silent.every((id) => last.of.includes(id))) return told.length ? together(askOf(told), last.a) : last.a;
  return { ...askOf(told), unsaid: true, unplaced: true };
}

/** Careers boards of the companies these workspaces watch: read in every run, like the ones watched in Regular Jobs. */
export async function boardsWatchedByWorkspaces(spaces = allFreelanceWorkspaces()): Promise<{ board: string; name: string }[]> {
  const out: { board: string; name: string }[] = [];
  for (const w of spaces) {
    const tenant = tenantIn(w.user, w);
    const theirs = await steady(() => runAs(tenant, watchedCompanies), () => forgetConnection(tenant)).catch(() => []);
    for (const c of theirs) if (c.board) out.push({ board: c.board, name: c.name });
  }
  return out;
}
