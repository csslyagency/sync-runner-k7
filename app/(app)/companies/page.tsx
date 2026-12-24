import { CompanyBook } from "@/components/CompanyBook";
import { EmptyState, PageHeader } from "@/components/ui";
import { companyPage } from "@/lib/companies/page";
import { whoLooks } from "@/lib/relevance/regular";
import { requireUser } from "@/lib/session";
import { multiUser } from "@/lib/tenant";

export const metadata = { title: "Companies that hire abroad" };

/** Who hires in other countries, by what companies' own listings say; the ones you watch, and what's new there. */
export default async function CompaniesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(); // this person's own data only
  const sp = await searchParams;
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Regular Jobs" title="Companies that hire abroad" subtitle="Who takes people from other countries, by what their own listings say: each point with its words, the listing and the day it was last seen." />
      {multiUser() ? <CompanyBook p={companyPage(sp, whoLooks(), "")} /> : <EmptyState icon="globe" title="The directory comes with accounts">It&apos;s filled by the scheduled update, which a ColdDoor on one computer doesn&apos;t have.</EmptyState>}
    </div>
  );
}
