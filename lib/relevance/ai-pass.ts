import { faultCode } from "../scheduler";
import { runAs } from "../tenant";
import { allFreelanceWorkspaces, tenantIn } from "../workspaces";
import { askUnclear } from "./ask-unclear";

/**
 * The AI's look at unclear listings in client work, between the listings and what workspaces do by
 * themselves: only workspaces that were just given new listings and want it, one after the other, and
 * never longer than `budgetMs` altogether. The log has counts only.
 */
export async function aiPass({ fresh, budgetMs, log = () => {} }: { fresh: number[]; budgetMs: number; log?: (line: string) => void }): Promise<number> {
  const until = Date.now() + budgetMs;
  let all = 0;
  for (const [i, w] of allFreelanceWorkspaces().entries()) {
    if (!fresh.includes(w.id) || Date.now() > until) continue;
    try {
      const n = await runAs(tenantIn(w.user, w), () => askUnclear({ until }));
      if (n) log(`Freelance: workspace ${i + 1}: ${n} unclear listing${n === 1 ? "" : "s"} read by its AI`);
      all += n;
    } catch (err) {
      log(`Freelance: workspace ${i + 1}: unclear listings not read this time (${faultCode(err)})`);
    }
  }
  return all;
}
