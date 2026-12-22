import Link from "@/components/Link";
import { Icon, PageHeader } from "@/components/ui";
import { getBusinessProfile, profileGaps } from "@/lib/freelance/profile";
import { opportunityCounts } from "@/lib/freelance/store";
import { integratedSources } from "@/lib/freelance/sources";
import { activeMailbox } from "@/lib/freelance/mailbox";
import { pipelineSummary, stageLabel, type Stage } from "@/lib/freelance/crm";
import { secretSource } from "@/lib/secrets";
import { requireFreelance } from "@/lib/session";
import { PROFILE_TYPES, isProfileType } from "@/lib/workspace-types";

export const metadata = { title: "Freelance & Contractor" };

function Step({ done, title, body, href, action }: { done: boolean; title: string; body: string; href?: string; action?: string }) {
  return (
    <li className="flex items-start gap-3 py-3.5">
      <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ${done ? "bg-emerald-100 text-emerald-700" : "border border-line bg-white text-faint"}`}>
        {done ? <Icon name="check" className="h-3.5 w-3.5" /> : <span className="h-1.5 w-1.5 rounded-full bg-stone-300" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold">{title}</span>
        <span className="block text-sm text-muted">{body}</span>
      </span>
      {href && action && (
        <Link href={href} className="btn btn-sm shrink-0">
          {action}
        </Link>
      )}
    </li>
  );
}

/** Freelance & Contractor overview: what's set up in this workspace, and what isn't yet. */
export default async function FreelanceOverview() {
  const me = await requireFreelance();
  const w = me.workspace!;
  const profile = getBusinessProfile();
  const gaps = profileGaps(profile);
  const ai = Boolean(secretSource("gemini_api_key") || secretSource("anthropic_api_key"));
  const counts = opportunityCounts();
  const box = activeMailbox();
  const found = Boolean(counts.lastFound);
  const crm = pipelineSummary();
  const sums = (m: Record<string, number>) =>
    Object.entries(m)
      .map(([cur, n]) => `${cur} ${n.toLocaleString("en", { maximumFractionDigits: 0 })}`)
      .join(" + ") || "none yet";
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={isProfileType(w.profileType) ? PROFILE_TYPES[w.profileType] : "Freelance & Contractor"}
        title={w.name}
        subtitle="Your freelance, contract, consulting and agency work, kept apart from your job search."
      />
      {found && (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["To look at", counts.open],
            ["Last 3 days", counts.fresh],
            ["Saved", counts.saved],
            ["You applied", counts.applied],
          ].map(([k, v]) => (
            <Link key={String(k)} href={k === "Saved" ? "/f/opportunities?view=saved" : k === "You applied" ? "/f/opportunities?view=applied" : "/f/opportunities"} className="card p-4 transition hover:border-brand-200">
              <p className="text-xs font-medium text-muted">{k}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{v}</p>
            </Link>
          ))}
        </section>
      )}
      {crm.total > 0 && (
        <section className="card p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">Clients</h2>
            <Link href="/f/clients" className="text-sm font-medium text-brand-700 underline underline-offset-4">
              Open the board
            </Link>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            {(["proposal_drafted", "submitted", "replied", "meeting", "negotiation", "won", "lost"] as Stage[])
              .filter((s) => crm.byStage[s])
              .map((s) => (
                <span key={s} className="chip border-line bg-white text-ink">
                  {stageLabel(s)}: {crm.byStage[s]}
                </span>
              ))}
          </div>
          <p className="mt-3 text-sm text-muted">
            Quoted, still open (estimates): <strong className="text-ink">{sums(crm.quoted)}</strong>. Confirmed by clients (won): <strong className="text-ink">{sums(crm.confirmed)}</strong>.
          </p>
          {crm.due.length > 0 && (
            <p className="mt-2 text-sm text-amber-800">
              Follow up today:{" "}
              {crm.due.slice(0, 5).map((c, i) => (
                <span key={c.id}>
                  {i > 0 && ", "}
                  <Link href={`/f/clients/${c.id}`} className="underline underline-offset-4">
                    {c.name}
                  </Link>
                </span>
              ))}
            </p>
          )}
        </section>
      )}
      <section className="card p-5 sm:p-6">
        <h2 className="font-semibold">Set up this workspace</h2>
        <ul className="mt-1 divide-y divide-line">
          <Step
            done={!gaps.length}
            title="Business profile"
            body={gaps.length ? `Still missing: ${gaps.join(", ")}. Proposals are written only from what's there.` : "Proposals will be written from it, and only from it."}
            href="/f/profile"
            action={gaps.length ? "Fill it in" : "Edit"}
          />
          <Step done={ai} title="AI key for this workspace" body={ai ? "Connected. Its use counts here, not in Regular Jobs." : "Gemini (free) or Claude: this workspace's own key."} href="/f/settings#connections" action={ai ? "Change" : "Connect"} />
          <Step
            done={Boolean(box?.ready)}
            title="Email to send proposals from"
            body={box?.ready ? `Proposals you send go from ${box.address}${box.kind === "personal" ? " (your personal Gmail)" : ""}.` : "Your personal Gmail or a business address. Until one is chosen, you copy proposals into your own email."}
            href="/f/settings#mailbox"
            action={box?.ready ? "Change" : "Choose"}
          />
          <Step
            done={found}
            title="Opportunities"
            body={
              found
                ? `${counts.open} to look at, ${counts.fresh} of them posted in the last 3 days. ${integratedSources().length} sources are checked by the scheduled run, most of them every hour.`
                : `${integratedSources().length} sources are checked by the scheduled run, most of them every hour; the first listings arrive within the hour.`
            }
            href={found ? "/f/opportunities" : "/f/sources"}
            action={found ? "Look at them" : "See the sources"}
          />
        </ul>
      </section>
      <p className="text-sm text-muted">
        Everything here is in this workspace&apos;s own database. Your Regular Jobs workspace, its résumé, emails and automation are unchanged;{" "}
        <Link href="/start?choose=1" className="font-medium text-brand-700 underline underline-offset-4">
          switch back
        </Link>{" "}
        any time.
      </p>
    </div>
  );
}
