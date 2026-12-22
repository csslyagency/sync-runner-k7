import { AddClient, ClientBoard } from "@/components/ClientBoard";
import Link from "@/components/Link";
import { PageHeader } from "@/components/ui";
import { listClients, pipelineSummary } from "@/lib/freelance/crm";
import { requireFreelance } from "@/lib/session";

export const metadata = { title: "Clients" };

const sums = (m: Record<string, number>) =>
  Object.entries(m)
    .map(([cur, n]) => `${cur} ${n.toLocaleString("en", { maximumFractionDigits: 0 })}`)
    .join(" + ") || "none";

/** The client CRM: every client or project from first look to won or lost. */
export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  await requireFreelance();
  const view = (await searchParams).view === "table" ? "table" : "board";
  const clients = listClients();
  const sum = pipelineSummary();
  const tab = (on: boolean) => `rounded-full border px-3 py-1 text-sm transition ${on ? "border-brand-200 bg-brand-50 font-medium text-brand-700" : "border-line bg-white text-muted hover:text-ink"}`;
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Freelance & Contractor"
        title="Clients"
        subtitle="Every client and project, from first look to won or lost. Cards appear when you write a proposal or apply; you can add others."
        actions={<AddClient />}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Link href="/f/clients" className={tab(view === "board")}>
          Board
        </Link>
        <Link href="/f/clients?view=table" className={tab(view === "table")}>
          Table
        </Link>
        <span className="ml-auto text-sm text-muted">
          Quoted, still open: <strong className="text-ink">{sums(sum.quoted)}</strong> · Confirmed (won): <strong className="text-ink">{sums(sum.confirmed)}</strong>
        </span>
      </div>
      {sum.due.length > 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          Follow up today: {sum.due.map((c) => c.name).slice(0, 6).join(", ")}
          {sum.due.length > 6 ? ` and ${sum.due.length - 6} more` : ""}.
        </p>
      )}
      {clients.length ? (
        <ClientBoard clients={clients} view={view} />
      ) : (
        <div className="card p-6 text-sm text-muted">
          No clients yet. Write a proposal for an opportunity, or press I applied, and its card appears here at its stage. You can also add a client yourself.
        </div>
      )}
    </div>
  );
}
