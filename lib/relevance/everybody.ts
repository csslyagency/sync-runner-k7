import { forgetConnection } from "../db";
import { seekerOf } from "../freelance/match";
import { whoIsLooking } from "../freelance/store";
import { steady } from "../scheduler";
import { runAs } from "../tenant";
import { allFreelanceWorkspaces, tenantIn } from "../workspaces";
import { watchedCompanies } from "../companies/watch";
import type { Seeker } from "./seeker";

/**
 * What every workspace of client work looks for, for the runs that read the shared sources once for
 * everybody. Only its preferences are read. `null` for a workspace whose database doesn't answer:
 * what the others look for is still asked for, and nothing is dropped on its behalf.
 */
export async function workSeekers(spaces = allFreelanceWorkspaces()): Promise<(Seeker | null)[]> {
  const out: (Seeker | null)[] = [];
  for (const w of spaces) {
    const tenant = tenantIn(w.user, w);
    out.push(await steady(() => runAs(tenant, () => seekerOf(whoIsLooking())), () => forgetConnection(tenant)).catch(() => null));
  }
  return out;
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
