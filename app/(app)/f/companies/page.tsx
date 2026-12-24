import { CompanyBook } from "@/components/CompanyBook";
import { WorkspacePage } from "@/components/WorkspacePage";
import { companyPage } from "@/lib/companies/page";
import { seekerOf } from "@/lib/freelance/match";
import { whoIsLooking } from "@/lib/freelance/store";
import { requireFreelance } from "@/lib/session";
import { baseOf } from "@/lib/workspace-types";

export const metadata = { title: "Companies that hire abroad" };

/** Who works with contractors, freelancers and agencies in other countries, by what their own listings say. */
export default async function WorkCompaniesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const w = (await requireFreelance()).workspace;
  const sp = await searchParams;
  return (
    <WorkspacePage w={w} title="Companies that hire abroad" subtitle="Who works with people in other countries, by what their own listings say: each point with its words, the listing and the day it was last seen.">
      <CompanyBook p={companyPage(sp, seekerOf(whoIsLooking()), baseOf(w.mode))} />
    </WorkspacePage>
  );
}
