import { aiReady } from "../ai";
import { stoppedForAll } from "../stop";
import { currentTenant } from "../tenant";
import { againstListing, allowedBox, candidates, waitingCounts, writtenToday } from "./automation";
import { boxOf, chosenBy, mailboxChoice } from "./mailbox";
import { writingGaps } from "./proposals";
import { comparedByPresentRules, type Opportunity } from "./store";
import { workDays, type WorkDay } from "./work-days";
import { getAutomation, resting, type Automation, type Rest } from "./work-settings";

/** What the Automation page shows: how far it may go, what it would do now, and what it did. */
export interface AutomationView {
  a: Automation;
  stoppedForAll: string | null;
  /** what's missing before it can be switched on */
  gaps: string[];
  ai: boolean;
  /** the address it would send from: chosen and connected, and whether this person may allow it */
  box: { address: string; mine: boolean } | null;
  /** switched to sending by itself, but it can't: why */
  blocked: string | null;
  resting: Rest | null;
  written: number;
  ready: number;
  planned: number;
  unsure: number;
  /** listings good enough to write to now; `could`: those that could go by themselves */
  fits: { total: number; could: Opportunity[]; others: { o: Opportunity; why: string }[] };
  /** after an update, until the next look for work has compared the listings again */
  comparing: boolean;
  days: WorkDay[];
}

const LOOK_AT = 60;

export function automationView(): AutomationView {
  const a = getAutomation();
  const me = currentTenant()?.userId ?? 0;
  const kind = mailboxChoice();
  const b = kind ? boxOf(kind, kind === "personal" ? chosenBy() : me) : null;
  const fits = candidates(a, LOOK_AT);
  const judged = fits.map((o) => ({ o, why: againstListing(o, a)[0] ?? "" }));
  const allowed = a.mode === "auto" ? allowedBox(a) : null;
  return {
    a,
    stoppedForAll: stoppedForAll(),
    gaps: writingGaps(),
    ai: aiReady(),
    box: b?.password ? { address: b.address, mine: b.kind === "business" || chosenBy() === me } : null,
    blocked: typeof allowed === "string" ? allowed : null,
    resting: resting(),
    written: writtenToday(),
    ...waitingCounts(),
    comparing: !comparedByPresentRules(),
    fits: { total: fits.length, could: judged.filter((x) => !x.why).map((x) => x.o), others: judged.filter((x) => x.why) },
    days: workDays(14),
  };
}
