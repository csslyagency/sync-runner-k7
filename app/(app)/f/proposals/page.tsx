import Link from "@/components/Link";
import { ApproveReady, LookInSent } from "@/components/OutboxButtons";
import { LocalWhen } from "@/components/LocalWhen";
import { WorkspacePage } from "@/components/WorkspacePage";
import { WORK_CHIP, WORK_LABEL } from "@/lib/freelance/kinds";
import { listProposals, type ListedProposal } from "@/lib/freelance/proposals";
import { SEND_STATE, TONE } from "@/lib/freelance/send-states";
import { getAutomation } from "@/lib/freelance/work-settings";
import { requireFreelance } from "@/lib/session";
import { baseOf, MODES } from "@/lib/workspace-types";

export const metadata = { title: "Proposals" };

const when = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** Every proposal (or application) of this workspace: what's ready, planned or unsure, drafts to finish, and what went. */
export default async function ProposalsPage() {
  const w = (await requireFreelance()).workspace;
  const words = MODES[w.mode];
  const at = baseOf(w.mode);
  const all = listProposals();
  const open = all.filter((p) => p.status === "draft" && !p.live);
  const ready = open.filter((p) => p.held === "");
  const drafts = open.filter((p) => p.held !== "");
  const planned = all.filter((p) => p.live?.state === "scheduled" || p.live?.state === "sending").sort((a, b) => (a.live?.dueAt ?? "").localeCompare(b.live?.dueAt ?? ""));
  const unsure = all.filter((p) => p.live?.state === "unknown");
  const sent = all.filter((p) => p.status === "sent");
  const auto = getAutomation();
  /** written by itself, and not judged yet though it should have been */
  const unchecked = (p: ListedProposal) => p.auto && p.status === "draft" && !p.live && p.held === null && auto.mode !== "off" && auto.mode !== "draft";
  const Row = ({ p }: { p: ListedProposal }) => (
    <li>
      <Link href={`${at}/proposals/${p.id}`} className="block px-1 py-3 transition hover:bg-canvas">
        <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="min-w-0 flex-1 basis-60 font-medium">{p.subject}</span>
          {w.mode === "combined" && (
            <span className={`chip ${WORK_CHIP[p.belongs.work]}`} title={p.belongs.why}>
              {WORK_LABEL[p.belongs.work]}
            </span>
          )}
          {p.live && p.live.state !== "scheduled" && <span className={`chip ${TONE[SEND_STATE[p.live.state].tone]}`}>{SEND_STATE[p.live.state].label}</span>}
          <span className="text-sm text-muted">{p.client ?? "No client card"}</span>
          <span className="text-xs text-faint">
            {p.live?.state === "scheduled" && p.live.dueAt ? (
              <>
                Goes <LocalWhen iso={p.live.dueAt} />
              </>
            ) : (
              <>
                {p.channel === "email" ? "By email" : "On the project's page"} · {when(p.sentAt ?? p.updatedAt)}
              </>
            )}
            {p.status === "draft" && !p.live && (p.unchecked.length > 0 || p.checks.length > 0) ? " · something to check" : ""}
            {p.status === "draft" && p.closed ? " · listing taken down" : ""}
          </span>
        </span>
        {p.status === "draft" && !p.live && p.held && <span className="mt-1 block text-sm text-amber-800">{p.held}</span>}
        {unchecked(p) && <span className="mt-1 block text-sm text-muted">Its checks aren&apos;t done yet: a mail server didn&apos;t answer. It&apos;s looked at again on the next turn, or send it yourself.</span>}
      </Link>
    </li>
  );
  const List = ({ rows, empty }: { rows: ListedProposal[]; empty: string }) =>
    rows.length ? (
      <ul className="mt-1 divide-y divide-line">
        {rows.map((p) => (
          <Row key={p.id} p={p} />
        ))}
      </ul>
    ) : (
      <p className="py-2 text-sm text-muted">{empty}</p>
    );
  return (
    <WorkspacePage
      w={w}
      title={words.Pieces}
      subtitle={`Written by this workspace's AI from your ${words.profile.toLowerCase()} and the ${w.mode === "contractor" ? "post" : "project"}. ${
        auto.mode === "auto" && !auto.stoppedAt ? "The plain ones go by themselves, as you allowed; everything else waits for you." : "Nothing is sent until you approve it."
      }`}
      actions={
        <Link href={`${at}/outbox`} className="btn btn-sm">
          Outbox
        </Link>
      }
    >
      {unsure.length > 0 && (
        <section className="card border-amber-200 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 basis-72">
              <h2 className="font-semibold">Not sure {unsure.length === 1 ? "it" : "they"} went out</h2>
              <p className="mt-1 text-sm text-muted">The connection was lost before Gmail answered. Nothing is sent twice: Sent mail settles it, or you do.</p>
            </div>
            <LookInSent />
          </div>
          <List rows={unsure} empty="" />
        </section>
      )}
      {ready.length > 0 && (
        <section className="card p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 basis-72">
              <h2 className="font-semibold">Ready for your OK</h2>
              <p className="mt-1 text-sm text-muted">{ready.length === 1 ? "It passed" : "They passed"} every check. Approved ones go at a good time, one by one.</p>
            </div>
            <ApproveReady count={ready.length} />
          </div>
          <List rows={ready} empty="" />
        </section>
      )}
      {planned.length > 0 && (
        <section className="card p-5 sm:p-6">
          <h2 className="font-semibold">Planned</h2>
          {auto.stoppedAt && <p className="mt-1 text-sm text-amber-800">Everything automatic is stopped here, so these wait until you let it go on (Automation).</p>}
          <List rows={planned} empty="" />
        </section>
      )}
      <section className="card p-5 sm:p-6">
        <h2 className="font-semibold">Drafts</h2>
        <List rows={drafts} empty={`No drafts. On Opportunities, press Write ${words.piece === "application" ? "an application" : "a proposal"} on one that fits.`} />
      </section>
      <section className="card p-5 sm:p-6">
        <h2 className="font-semibold">Sent</h2>
        <List rows={sent} empty="None sent yet." />
      </section>
    </WorkspacePage>
  );
}
