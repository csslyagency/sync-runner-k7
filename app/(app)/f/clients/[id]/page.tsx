import { notFound } from "next/navigation";
import { ClientForm, NoteForm } from "@/components/ClientDetails";
import Link from "@/components/Link";
import { Icon, PageHeader } from "@/components/ui";
import { clientEvents, getClient, stageLabel } from "@/lib/freelance/crm";
import { proposalsForClient } from "@/lib/freelance/proposals";
import { requireFreelance } from "@/lib/session";

export const metadata = { title: "Client" };

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  await requireFreelance();
  const c = getClient(Number((await params).id));
  if (!c) notFound();
  const events = clientEvents(c.id);
  const proposals = proposalsForClient(c.id).filter((p) => p.status !== "archived");
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={`Client · ${stageLabel(c.stage)}`}
        title={c.name}
        subtitle={
          <>
            {c.project}{" "}
            <Link href="/f/clients" className="underline underline-offset-4">
              All clients
            </Link>
          </>
        }
        actions={
          c.url ? (
            <a href={c.url} target="_blank" rel="noopener" className="btn btn-sm">
              Open the project <Icon name="external" className="h-3.5 w-3.5" />
            </a>
          ) : undefined
        }
      />
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <ClientForm c={c} />
        <div className="space-y-5">
          {proposals.length > 0 && (
            <section className="card p-5">
              <h2 className="font-semibold">Proposals</h2>
              <ul className="mt-2 divide-y divide-line">
                {proposals.map((p) => (
                  <li key={p.id} className="py-2 text-sm">
                    <Link href={`/f/proposals/${p.id}`} className="font-medium hover:underline">
                      {p.subject}
                    </Link>
                    <span className="ml-2 text-xs text-faint">{p.status === "sent" ? `sent ${when(p.sentAt ?? p.updatedAt)}` : "draft"}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="card space-y-3 p-5">
            <h2 className="font-semibold">Timeline</h2>
            <NoteForm id={c.id} />
            <ol className="space-y-2.5 border-t border-line pt-3">
              {events.map((e) => (
                <li key={e.id} className="text-sm">
                  <span className="block text-xs text-faint">
                    {when(e.at)} · {e.kind === "note" ? "Note" : e.kind === "stage" ? "Stage" : e.kind === "value" ? "Amount" : "Proposal"}
                  </span>
                  <span className="whitespace-pre-line">{e.body}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}
