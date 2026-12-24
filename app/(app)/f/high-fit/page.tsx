import { HighFitShell } from "@/components/HighFitShell";
import { OpportunityCard } from "@/components/OpportunityCard";
import { WorkspacePage } from "@/components/WorkspacePage";
import { seekerOf } from "@/lib/freelance/match";
import { forCard } from "@/lib/freelance/say";
import { getWorkPrefs, listOpportunities, PAGE_SIZE, sortedWork, whoIsLooking, type OpportunityFilter } from "@/lib/freelance/store";
import { hintsForClients } from "@/lib/companies/hints";
import { viewOfWork } from "@/lib/relevance/fit-facts";
import { requireFreelance } from "@/lib/session";
import { baseOf } from "@/lib/workspace-types";

export const metadata = { title: "High-fit work" };

/** Only the listings that passed every check and suit this workspace well, then the ones to look at yourself first. */
export default async function HighFitWorkPage({ searchParams }: { searchParams: Promise<{ sort?: string; p?: string }> }) {
  const w = (await requireFreelance()).workspace;
  const at = baseOf(w.mode);
  const sp = await searchParams;
  const sort = sp.sort === "new" ? "new" : "match";
  const page = Math.max(1, Number(sp.p) || 1);
  const { highFit } = getWorkPrefs();
  const me = seekerOf(whoIsLooking());
  const every: OpportunityFilter = { view: "live", cls: "", source: "", age: "all", page: 1 };
  const fit = listOpportunities({ ...every, can: "yes", min: highFit, sort: sort === "new" ? "new" : "fit", page });
  const check = page === 1 ? listOpportunities({ ...every, can: "check", sort: "fit" }) : { rows: [], total: 0 };
  const hint = hintsForClients([...fit.rows, ...check.rows.slice(0, 10)].map((o) => o.client));
  return (
    <WorkspacePage w={w} title="High-fit work" subtitle="This workspace's kind of work, open to you by the listing's own words, and a strong match. ColdDoor writes by itself only about these.">
      <HighFitShell
        base={`${at}/high-fit`}
        what="listing"
        from={highFit}
        sorted={sortedWork()}
        links={{ fit: `${at}/opportunities?can=yes&age=all`, check: `${at}/opportunities?can=check&age=all`, out: `${at}/opportunities?can=no&age=all`, preferences: `${at}/searches` }}
        sort={sort}
        page={page}
        pages={Math.max(1, Math.ceil(fit.total / PAGE_SIZE))}
        total={fit.total}
        checkTotal={check.total}
        items
        cards={fit.rows.map((o) => (
          <OpportunityCard key={o.id} o={forCard(o)} view={hint(o.client, viewOfWork(o, me))} detailed />
        ))}
        checkCards={check.rows.slice(0, 10).map((o) => (
          <OpportunityCard key={o.id} o={forCard(o)} view={hint(o.client, viewOfWork(o, me))} detailed />
        ))}
      />
    </WorkspacePage>
  );
}
