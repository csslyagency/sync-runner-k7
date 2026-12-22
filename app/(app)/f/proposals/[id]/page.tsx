import { notFound } from "next/navigation";
import Link from "@/components/Link";
import { ProposalEditor } from "@/components/ProposalEditor";
import { PageHeader } from "@/components/ui";
import { channelFor, getProposal } from "@/lib/freelance/proposals";
import { getOpportunity } from "@/lib/freelance/store";
import { requireFreelance } from "@/lib/session";
import { activeMailbox } from "@/lib/freelance/mailbox";

export const metadata = { title: "Proposal" };

export default async function ProposalPage({ params }: { params: Promise<{ id: string }> }) {
  await requireFreelance();
  const p = getProposal(Number((await params).id));
  if (!p || p.status === "archived") notFound();
  const o = p.opportunityId ? getOpportunity(p.opportunityId) : null;
  const box = activeMailbox();
  const how = o ? channelFor(o).how : p.channel === "email" && p.toEmail ? `Send it by email to ${p.toEmail}.` : "Send it where the client asked.";
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={p.status === "sent" ? "Proposal · sent" : "Proposal · draft"}
        title={o?.title ?? p.subject}
        subtitle={
          <>
            {o?.client ? `${o.client} · ` : ""}
            {p.model ? `Written by ${/claude/i.test(p.model) ? "Claude" : "Gemini"} from your business profile. ` : ""}
            <Link href="/f/proposals" className="underline underline-offset-4">
              All proposals
            </Link>
          </>
        }
      />
      <ProposalEditor p={p} applyUrl={o ? (o.applyUrl ?? o.url) : null} how={how} clientId={p.clientId} mailbox={box?.ready ? { address: box.address } : null} />
    </div>
  );
}
