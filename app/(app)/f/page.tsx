import { CompanyNewsCard } from "@/components/CompanyNewsCard";
import { DidItArrive } from "@/components/DidItArrive";
import Link from "@/components/Link";
import { WorkspacePage } from "@/components/WorkspacePage";
import { Icon } from "@/components/ui";
import { KEEP_BOTH } from "@/lib/freelance/actions";
import { AUTO_MODES } from "@/lib/freelance/auto-modes";
import { waitingCounts } from "@/lib/freelance/automation";
import { getAutomation } from "@/lib/freelance/work-settings";
import { pipelineSummary, stageLabel, type Stage } from "@/lib/freelance/crm";
import { openWorkPresses } from "@/lib/freelance/extension";
import { activeMailbox } from "@/lib/freelance/mailbox";
import { getBusinessProfile, profileGaps } from "@/lib/freelance/profile";
import { replyBadge } from "@/lib/freelance/replies";
import { replyConsents } from "@/lib/freelance/reply-settings";
import { integratedSources } from "@/lib/freelance/sources";
import { opportunityCounts } from "@/lib/freelance/store";
import { secretSource } from "@/lib/secrets";
import { requireFreelance } from "@/lib/session";
import { setting } from "@/lib/settings";
import { baseOf, isProfileType, MODES, PROFILE_TYPES } from "@/lib/workspace-types";

export const metadata = { title: "Overview" };

function Step({ done, title, body, href, action }: { done: boolean; title: string; body: string; href?: string; action?: string }) {
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 py-3.5">
      <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ${done ? "bg-emerald-100 text-emerald-700" : "border border-line bg-white text-faint"}`}>
        {done ? <Icon name="check" className="h-3.5 w-3.5" /> : <span className="h-1.5 w-1.5 rounded-full bg-stone-300" />}
      </span>
      <span className="min-w-0 flex-1 basis-[calc(100%-2.25rem)] sm:basis-0">
        <span className="block text-[15px] font-semibold">{title}</span>
        <span className="block text-sm text-muted">{body}</span>
      </span>
      {href && action && (
        <Link href={href} className="btn btn-sm ml-9 shrink-0 sm:ml-0">
          {action}
        </Link>
      )}
    </li>
  );
}

/** A workspace's Overview: what waits, how the clients stand, and what isn't set up yet. */
export default async function WorkspaceOverview({ searchParams }: { searchParams: Promise<{ switched?: string }> }) {
  const me = await requireFreelance();
  const { switched } = await searchParams;
  const w = me.workspace;
  const words = MODES[w.mode];
  const at = baseOf(w.mode);
  const profile = getBusinessProfile();
  const gaps = profileGaps(profile, w.mode);
  const ai = Boolean(secretSource("gemini_api_key") || secretSource("anthropic_api_key"));
  const counts = opportunityCounts();
  const box = activeMailbox();
  const found = Boolean(counts.lastFound);
  const crm = pipelineSummary();
  const waits = waitingCounts();
  const auto = getAutomation();
  const answers = replyBadge();
  const readIn = replyConsents().map((c) => c.address);
  const sums = (m: Record<string, number>) =>
    Object.entries(m)
      .map(([cur, n]) => `${cur} ${n.toLocaleString("en", { maximumFractionDigits: 0 })}`)
      .join(" + ") || "none yet";
  const askToSplit = w.mode === "combined" && (found || crm.total > 0) && !setting(KEEP_BOTH);
  return (
    <WorkspacePage w={w} eyebrow={isProfileType(w.profileType) ? PROFILE_TYPES[w.profileType] : words.title} title={w.name} subtitle={words.about}>
      {switched && (
        <p role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="font-semibold">Nothing was changed.</span> You pressed a button on a page of another workspace, but {w.name} was opened in a different tab since. This is {w.name}: switch back in the menu to carry
          on there.
        </p>
      )}
      {askToSplit && (
        <section className="card flex flex-wrap items-center gap-x-4 gap-y-3 p-5">
          <div className="min-w-0 flex-1 basis-72">
            <h2 className="font-semibold">Contractor and freelance work can now be apart</h2>
            <p className="mt-1 text-sm text-muted">
              This workspace holds both, and stays exactly as it is unless you change it. See which of your listings, proposals and clients are which, then keep them together or give each its own workspace.
            </p>
          </div>
          <Link href={`${at}/review`} className="btn btn-sm">
            Look through it
          </Link>
        </section>
      )}
      {found && (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: "To look at", n: counts.open, href: `${at}/opportunities?age=all` },
            { label: "Last 3 days", n: counts.fresh, href: `${at}/opportunities` },
            { label: "Saved", n: counts.saved, href: `${at}/opportunities?view=saved` },
            { label: "You applied", n: counts.applied, href: `${at}/opportunities?view=applied` },
          ].map((x) => (
            <Link key={x.label} href={x.href} className="card p-4 transition hover:border-brand-200">
              <p className="text-xs font-medium text-muted">{x.label}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{x.n.toLocaleString("en")}</p>
            </Link>
          ))}
        </section>
      )}
      <DidItArrive items={openWorkPresses()} />
      <CompanyNewsCard href={`${at}/companies`} />
      {(waits.ready > 0 || waits.planned > 0 || waits.unsure > 0 || auto.mode !== "off" || auto.stoppedAt) && (
        <section className="card flex flex-wrap items-center gap-x-4 gap-y-3 p-5">
          <div className="min-w-0 flex-1 basis-72">
            <h2 className="font-semibold">{words.Pieces}</h2>
            <p className="mt-1 text-sm text-muted">
              {[
                waits.ready && `${waits.ready} ready for your OK`,
                waits.planned && `${waits.planned} planned`,
                waits.unsure && `${waits.unsure} not sure ${waits.unsure === 1 ? "it" : "they"} went out`,
              ]
                .filter(Boolean)
                .join(" · ") || "Nothing waits for you."}{" "}
              {auto.stoppedAt ? "Everything automatic is stopped here." : auto.mode === "off" ? "" : `${AUTO_MODES[auto.mode].on}.`}
            </p>
          </div>
          {(waits.ready > 0 || waits.unsure > 0) && (
            <Link href={`${at}/proposals`} className="btn btn-sm btn-primary">
              Look at them
            </Link>
          )}
          <Link href={`${at}/automation`} className="btn btn-sm">
            Automation
          </Link>
        </section>
      )}
      {answers.unread + answers.answer + answers.sort > 0 && (
        <section className="card flex flex-wrap items-center gap-x-4 gap-y-3 p-5">
          <div className="min-w-0 flex-1 basis-72">
            <h2 className="font-semibold">Answers</h2>
            <p className="mt-1 text-sm text-muted">
              {[answers.unread && `${answers.unread} to read`, answers.answer && `${answers.answer} waiting for your answer`, answers.sort && `${answers.sort} to sort`].filter(Boolean).join(" · ")}
            </p>
          </div>
          <Link href={`${at}/replies${answers.unread ? "" : answers.answer ? "?view=answer" : "?view=sort"}`} className="btn btn-sm btn-primary">
            Read them
          </Link>
        </section>
      )}
      {crm.total > 0 && (
        <section className="card p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">Clients</h2>
            <Link href={`${at}/clients`} className="text-sm font-medium text-brand-700 underline underline-offset-4">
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
                  <Link href={`${at}/clients/${c.id}`} className="underline underline-offset-4">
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
            title={words.profile}
            body={gaps.length ? `Still missing: ${gaps.join(", ")}. ${words.Pieces} are written only from what's there.` : `${words.Pieces} will be written from it, and only from it.`}
            href={`${at}/profile`}
            action={gaps.length ? "Fill it in" : "Edit"}
          />
          <Step done={ai} title="AI key for this workspace" body={ai ? "Connected. Its use counts here, not in your other workspaces." : "Gemini (free) or Claude: this workspace's own key."} href={`${at}/settings#connections`} action={ai ? "Change" : "Connect"} />
          <Step
            done={Boolean(box?.ready)}
            title={`Email to send ${words.pieces} from`}
            body={box?.ready ? `${words.Pieces} you send go from ${box.address}${box.kind === "personal" ? " (your personal Gmail)" : ""}.` : `Your personal Gmail or another address. Until one is chosen, you copy ${words.pieces} into your own email.`}
            href={`${at}/settings#mailbox`}
            action={box?.ready ? "Change" : "Choose"}
          />
          <Step
            done={readIn.length > 0}
            title="Answers"
            body={readIn.length ? `Looked for in ${readIn.join(" and ")}, without changing anything there.` : "Let ColdDoor look for answers in the mailbox they arrive in, so they show up here by themselves. Off until you allow it."}
            href={readIn.length ? `${at}/settings#answers` : `${at}/replies`}
            action={readIn.length ? "Change" : "Look at it"}
          />
          <Step
            done={found}
            title="Opportunities"
            body={
              found
                ? `${counts.open} to look at, ${counts.fresh} of them posted in the last 3 days. ${integratedSources().length} sources are checked by the scheduled run, most of them every hour.`
                : `${integratedSources().length} sources are checked by the scheduled run, most of them every hour; the first listings arrive within the hour.`
            }
            href={found ? `${at}/opportunities` : `${at}/sources`}
            action={found ? "Look at them" : "See the sources"}
          />
        </ul>
      </section>
      <p className="text-sm text-muted">
        Everything here is in this workspace&apos;s own database. Your Regular Jobs workspace, its résumé, emails and automation are unchanged;{" "}
        <Link href="/start?choose=1" className="font-medium text-brand-700 underline underline-offset-4">
          switch
        </Link>{" "}
        any time.
      </p>
    </WorkspacePage>
  );
}
