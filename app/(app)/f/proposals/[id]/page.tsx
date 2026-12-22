import { notFound } from "next/navigation";
import Link from "@/components/Link";
import { ProposalEditor } from "@/components/ProposalEditor";
import { WorkspacePage } from "@/components/WorkspacePage";
import { channelFor, getProposal } from "@/lib/freelance/proposals";
import { getOpportunity } from "@/lib/freelance/store";
import { requireFreelance } from "@/lib/session";
import { activeMailbox } from "@/lib/freelance/mailbox";
import { baseOf, MODES } from "@/lib/workspace-types";

export const metadata = { title: "Proposal" };

export default async function ProposalPage({ params }: { params: Promise<{ id: string }> }) {
  const w = (await requireFreelance()).workspace;
  const words = MODES[w.mode];
  const one = words.piece[0].toUpperCase() + words.piece.slice(1);
  const p = getProposal(Number((await params).id));
  if (!p || p.status === "archived") notFound();
  const o = p.opportunityId ? getOpportunity(p.opportunityId) : null;
  const box = activeMailbox();
  const how = o ? channelFor(o).how : p.channel === "email" && p.toEmail ? `Send it by email to ${p.toEmail}.` : "Send it where the client asked.";
  return (
    <WorkspacePage
      w={w}
      className="space-y-5"
      eyebrow={`${one} · ${p.status === "sent" ? "sent" : "draft"} · ${w.name}`}
      title={o?.title ?? p.subject}
      subtitle={
        <>
          {o?.client ? `${o.client} · ` : ""}
          {p.model ? `Written by ${/claude/i.test(p.model) ? "Claude" : "Gemini"} from your ${words.profile.toLowerCase()}. ` : ""}
          <Link href={`${baseOf(w.mode)}/proposals`} className="underline underline-offset-4">
            All {words.pieces}
          </Link>
        </>
      }
    >
      <ProposalEditor p={p} applyUrl={o ? (o.applyUrl ?? o.url) : null} how={how} clientId={p.clientId} mailbox={box?.ready ? { address: box.address } : null} />
    </WorkspacePage>
  );
}
