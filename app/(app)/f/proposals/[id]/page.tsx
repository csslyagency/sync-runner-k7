import { fileFor } from "@/lib/freelance/outbox";
import { TailoredPanel } from "@/components/Tailored";
import { stateOf } from "@/lib/tailored";
import { notFound } from "next/navigation";
import Link from "@/components/Link";
import { LocalWhen } from "@/components/LocalWhen";
import { ProposalEditor } from "@/components/ProposalEditor";
import { WorkspacePage } from "@/components/WorkspacePage";
import { chosenBox, fullNote, pausedNote } from "@/lib/freelance/mailbox";
import { planTime } from "@/lib/freelance/outbox";
import { channelFor, getProposal } from "@/lib/freelance/proposals";
import { SEND_STATE } from "@/lib/freelance/send-states";
import { liveSend } from "@/lib/freelance/sends";
import { getOpportunity } from "@/lib/freelance/store";
import { workFile } from "@/lib/freelance/work-file";
import { requireFreelance } from "@/lib/session";
import { baseOf, MODES } from "@/lib/workspace-types";

export const metadata = { title: "Proposal" };

export default async function ProposalPage({ params }: { params: Promise<{ id: string }> }) {
  const w = (await requireFreelance()).workspace;
  const words = MODES[w.mode];
  const one = words.piece[0].toUpperCase() + words.piece.slice(1);
  const p = getProposal(Number((await params).id));
  if (!p || p.status === "archived") notFound();
  const o = p.opportunityId ? getOpportunity(p.opportunityId) : null;
  const live = liveSend(p.id);
  const route = o ? channelFor(o) : null;
  const byEmail = route?.via !== "marketplace";
  const box = chosenBox();
  const ready = box?.password ? box : null;
  const draft = p.status === "draft" && !live;
  const how = p.toBy === "you" && p.toEmail ? `It goes by email to ${p.toEmail}, the address you gave.` : (route?.how ?? (p.toEmail ? `Send it by email to ${p.toEmail}.` : "Send it where the client asked."));
  return (
    <WorkspacePage
      w={w}
      className="space-y-5"
      eyebrow={`${one} · ${live ? SEND_STATE[live.state].label.toLowerCase() : p.status} · ${w.name}`}
      title={o?.title ?? p.subject}
      subtitle={
        <>
          {o?.client ? `${o.client} · ` : ""}
          {p.model ? `Written by ${/claude/i.test(p.model) ? "Claude" : "Gemini"}${p.auto ? ", by itself," : ""} from your ${words.profile.toLowerCase()}. ` : ""}
          {o?.closedAt ? "Its listing was taken down. " : ""}
          <Link href={`${baseOf(w.mode)}/proposals`} className="underline underline-offset-4">
            All {words.pieces}
          </Link>
        </>
      }
    >
      {live?.repliedAt && (
        <p className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          They answered <LocalWhen iso={live.repliedAt} />.{" "}
          <Link href={`${baseOf(w.mode)}/replies?letter=${live.id}`} className="font-medium underline underline-offset-4">
            Read it
          </Link>
        </p>
      )}
      {o && (
        <section className="card p-5">
          <h2 className="mb-2 font-semibold">Resume for this listing</h2>
          <TailoredPanel id={o.id} state={stateOf("work", o.id)} />
        </section>
      )}
      <ProposalEditor
        key={`${p.id}:${live?.id ?? 0}`}
        p={p}
        live={live && { id: live.id, proposalId: p.id, state: live.state, auto: live.auto, from: live.from, to: live.to, file: live.file?.name ?? null, dueAt: live.dueAt, dueWhy: live.dueWhy, sentAt: live.sentAt, said: live.said, error: live.error }}
        applyUrl={o ? (o.applyUrl ?? o.url) || null : null}
        how={how}
        byEmail={byEmail}
        clientId={p.clientId}
        mailbox={ready ? { address: ready.address, note: draft ? (pausedNote(ready) ?? fullNote(ready)) : null } : null}
        file={(draft ? fileFor({ ...p, channel: "email", attach: true }) : workFile())?.name ?? null}
        plan={draft && ready && p.channel === "email" ? planTime(ready, o) : null}
      />
    </WorkspacePage>
  );
}
