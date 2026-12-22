import Link from "@/components/Link";
import { PageHeader } from "@/components/ui";
import { listProposals } from "@/lib/freelance/proposals";
import { requireFreelance } from "@/lib/session";

export const metadata = { title: "Proposals" };

const when = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** Every proposal of this workspace: drafts to finish, and what you sent. */
export default async function ProposalsPage() {
  await requireFreelance();
  const all = listProposals();
  const drafts = all.filter((p) => p.status === "draft");
  const sent = all.filter((p) => p.status === "sent");
  const List = ({ rows, empty }: { rows: typeof all; empty: string }) =>
    rows.length ? (
      <ul className="divide-y divide-line">
        {rows.map((p) => (
          <li key={p.id}>
            <Link href={`/f/proposals/${p.id}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-1 py-3 transition hover:bg-canvas">
              <span className="min-w-0 flex-1 font-medium">{p.subject}</span>
              <span className="text-sm text-muted">{p.client ?? "No client card"}</span>
              <span className="text-xs text-faint">
                {p.channel === "email" ? "By email" : "On the project's page"} · {when(p.sentAt ?? p.updatedAt)}
                {p.unchecked.length > 0 && p.status === "draft" ? " · figures to check" : ""}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    ) : (
      <p className="py-2 text-sm text-muted">{empty}</p>
    );
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Freelance & Contractor"
        title="Proposals"
        subtitle="Written by this workspace's AI from your business profile and the project, for you to read, change and send yourself."
      />
      <section className="card p-5 sm:p-6">
        <h2 className="font-semibold">Drafts</h2>
        <List rows={drafts} empty="No drafts. On Opportunities, press Write a proposal on one that fits." />
      </section>
      <section className="card p-5 sm:p-6">
        <h2 className="font-semibold">Sent</h2>
        <List rows={sent} empty="None sent yet." />
      </section>
    </div>
  );
}
