import { forgetConnection } from "../db";
import { seekerOf } from "../freelance/match";
import { whoIsLooking } from "../freelance/store";
import { steady } from "../scheduler";
import { runAs } from "../tenant";
import { allFreelanceWorkspaces, tenantIn } from "../workspaces";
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
