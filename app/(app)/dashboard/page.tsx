import Link from "next/link";
import { ActivityChart } from "@/components/ActivityChart";
import { ApplyToday } from "@/components/ApplyToday";
import { LocalTime } from "@/components/Connections";
import { LocalWhen } from "@/components/LocalWhen";
import { Card, Dot, Icon } from "@/components/ui";
import { applyToday } from "@/lib/apply-list";
import { dashboardData } from "@/lib/dashboard";
import { extensionKeyInfo } from "@/lib/extension";
import { gasStatus } from "@/lib/gas";
import { dailyAllowance } from "@/lib/mailer";
import { setupSteps } from "@/lib/onboarding";
import { chromeStatus } from "@/lib/secrets";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Dashboard" };

export const dynamic = "force-dynamic";

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "–");

function Panel({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="flex flex-col p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      <div className="mt-4 flex-1">{children}</div>
    </Card>
  );
}

export default async function DashboardPage() {
  const me = await requireUser(); // this person's own data only
  const d = dashboardData();
  const t = d.totals;
  const chrome = chromeStatus();
  const gas = gasStatus();
  const allowance = dailyAllowance();
  const first = (me?.name ?? "").trim().split(" ")[0];
  const steps = setupSteps();
  const left = steps.filter((x) => !x.done);
  const apply = applyToday();
  const extensionOn = Boolean(extensionKeyInfo());

  return (
    <div className="space-y-6">
      <section className="hero rise p-5 sm:p-8">
        <div className="relative z-10">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-white/60">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1">
              <span
                className={`h-1.5 w-1.5 rounded-full ${chrome.autopilot.auto && !chrome.autopilot.paused ? "animate-pulse bg-emerald-400" : chrome.autopilot.paused ? "bg-amber-400" : "bg-sky-300"}`}
              />
              {chrome.autopilot.paused ? "Autopilot paused" : chrome.autopilot.auto ? "Autopilot on" : "You review each email"}
            </span>
            <span>
              Today: {allowance.used} of {allowance.cap} sent{allowance.warming ? " (warming up)" : ""}
              {apply.target > 0 ? ` · ${apply.counts.today} of ${apply.target} applied` : apply.counts.today ? ` · ${apply.counts.today} applied` : ""}
            </span>
          </div>
          <h1 className="mt-4 max-w-2xl text-[28px] font-semibold leading-[1.1] tracking-tight sm:text-[40px]">
            {first ? `${first}'s ` : "Your "}
            <span className="bg-gradient-to-r from-white via-[#d9d2ff] to-[#a5f3fc] bg-clip-text text-transparent">outreach at a glance</span>
          </h1>
          <p className="mt-3 max-w-xl text-[16px] leading-relaxed text-white/70">What went out, what came back and what&apos;s planned next, from your own data.</p>

          <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5">
            {[
              { label: "Emails sent", value: t.sent.toLocaleString(), hint: `${t.firstSent} first · ${t.followupsSent} follow-ups`, href: "/outbox?tab=sent" },
              { label: "Applied today", value: apply.counts.today.toLocaleString(), hint: `${apply.counts.total} application${apply.counts.total === 1 ? "" : "s"} in all`, href: "/jobs?tab=applied" },
              { label: "Replies", value: t.replied.toLocaleString(), hint: `${pct(t.replied, t.contacted)} of ${t.contacted} companies`, href: "/outbox?tab=sent" },
              { label: "Planned to send", value: t.scheduled.toLocaleString(), hint: gas.connected ? `${t.atGoogle} waiting at Google` : `${t.approved} approved`, href: "/outbox?tab=scheduled" },
              { label: "To review", value: t.toReview.toLocaleString(), hint: t.toReview ? "drafts waiting for you" : "nothing waiting", href: "/outbox" },
            ].map((k, i, all) => (
              <Link
                key={k.label}
                href={k.href}
                className={`group rounded-2xl border border-white/10 bg-white/[0.06] p-3.5 transition hover:border-white/20 hover:bg-white/[0.1] sm:p-4 ${i === all.length - 1 ? "col-span-2 sm:col-span-1" : ""}`}
              >
                <p className="text-xs font-medium text-white/60">{k.label}</p>
                <p className="mt-1.5 text-2xl font-semibold leading-none tracking-tight tabular-nums sm:text-[28px]">{k.value}</p>
                <p className="mt-1.5 truncate text-[12px] text-white/45 group-hover:text-white/70">{k.hint} →</p>
              </Link>
            ))}
          </div>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            <Link href="/outbox" className="btn btn-light">
              <Icon name="send" className="h-4 w-4 text-brand-600" /> Open the Outbox
            </Link>
            <Link href="/" className="btn btn-glass">
              <Icon name="target" /> See today&apos;s matches
            </Link>
          </div>
        </div>
      </section>

      {left.length > 0 && (
        <Card className="flex flex-col gap-3 border-brand-100 bg-brand-50/60 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="min-w-0">
            <p className="font-semibold">
              Finish setting up: {steps.length - left.length} of {steps.length} done
            </p>
            <p className="mt-0.5 text-sm text-muted">Next: {left[0].title}. {left[0].body}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Link href="/welcome" className="btn btn-sm">
              Checklist
            </Link>
            <Link href={left[0].href} className="btn btn-sm btn-primary">
              {left[0].title} <Icon name="chevron" className="h-3.5 w-3.5" />
            </Link>
          </div>
        </Card>
      )}


      {apply.target > 0 && <ApplyToday items={apply.items} target={apply.target} appliedToday={apply.counts.today} appliedTotal={apply.counts.total} extension={extensionOn} />}

      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Emails per day</h2>
          <p className="text-xs text-muted">
            Today: {allowance.used} of {allowance.cap} sent{allowance.warming ? " (warming up)" : ""}
          </p>
        </div>
        <div className="mt-4">
          <ActivityChart sent={d.sent} replies={d.replies} />
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Coming up" action={<Link href="/outbox?tab=scheduled" className="text-xs font-medium text-brand-600 hover:underline">All planned</Link>}>
          {d.upcoming.length ? (
            <ul className="divide-y divide-line">
              {d.upcoming.map((u) => (
                <li key={u.id} className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-sm transition-colors hover:bg-canvas">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{u.company}</span>
                    <span className="text-xs text-muted">{u.kind === "first" ? "First email" : "Follow-up"}{u.toName ? ` to ${u.toName}` : ""}</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted">
                    <LocalWhen iso={u.at} />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Nothing planned. Approved emails are planned into each founder&apos;s working hours by the autopilot.</p>
          )}
        </Panel>

        <Panel title="Latest replies" action={<Link href="/outbox?tab=sent" className="text-xs font-medium text-brand-600 hover:underline">Sent emails</Link>}>
          {d.recentReplies.length ? (
            <ul className="divide-y divide-line">
              {d.recentReplies.map((r) => (
                <li key={r.id} className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-sm transition-colors hover:bg-canvas">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{r.company}</span>
                    <span className="block truncate text-xs text-muted">{r.auto ? "Automatic answer (out of office)" : r.subject || "Replied"}</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted">
                    <LocalTime iso={r.at} />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No replies yet. Connect Gmail in Settings and ColdDoor spots them for you.</p>
          )}
        </Panel>

        <Panel title="Follow-ups">
          <div className="flex items-baseline gap-2">
            <p className="text-[28px] font-semibold leading-none">{d.followups.overdue}</p>
            <p className="text-sm text-muted">due now (no reply after {d.followupDays} days)</p>
          </div>
          {d.followups.next.length > 0 && (
            <ul className="mt-3 divide-y divide-line">
              {d.followups.next.map((f, i) => (
                <li key={`${f.company}-${i}`} className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-sm transition-colors hover:bg-canvas">
                  <span className="truncate">{f.company}</span>
                  <span className="shrink-0 text-xs text-muted">
                    <LocalWhen iso={f.due} dateOnly />
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs leading-relaxed text-muted">
            {chrome.autopilot.auto ? "The autopilot writes these for you once Gmail shows no reply." : "Turn on Send automatically in Settings to have follow-ups written for you."}
          </p>
        </Panel>

        <Panel title="From match to interview">
          <ul className="space-y-3">
            {d.funnel.map((f, i) => {
              const prev = i > 0 ? d.funnel[i - 1].value : 0;
              const share = i === 0 ? 1 : prev > 0 ? Math.min(1, f.value / prev) : 0;
              return (
                <li key={f.label}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span>{f.label}</span>
                    <span className="font-semibold tabular-nums">{f.value.toLocaleString()}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 rounded-full bg-[#cce3fd]">
                    <div className="h-1.5 rounded-full bg-[#257de0]" style={{ width: `${Math.round(share * 100)}%` }} />
                  </div>
                  {f.hint && <p className="mt-1 text-[11px] text-faint">{f.hint}</p>}
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>

      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Automation</h2>
          <Link href="/settings" className="text-xs font-medium text-brand-600 hover:underline">
            Settings
          </Link>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
          <div className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wide text-faint">Connections</p>
            <Dot ok={chrome.gemini} label={chrome.gemini ? "Gemini connected" : "Gemini not connected"} />
            <Dot ok={chrome.sender.ok} label={chrome.sender.ok ? `${chrome.sender.via === "gmail" ? "Gmail" : "Brevo"} connected` : `${chrome.sender.via === "gmail" ? "Gmail" : "Brevo"} not connected`} />
            <Dot ok={gas.connected} label={gas.connected ? "Google sends on time" : "Google sender off"} />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-faint">Last autopilot</p>
            {d.lastAutopilot ? (
              <>
                <p>
                  {d.lastAutopilot.status === "done" ? "Done" : d.lastAutopilot.status === "running" ? "Running" : "Failed"} · <LocalTime iso={d.lastAutopilot.at} />
                </p>
                {d.lastAutopilot.message && <p className="text-xs leading-relaxed text-muted">{d.lastAutopilot.message.slice(0, 220)}</p>}
              </>
            ) : (
              <p className="text-muted">Not run yet</p>
            )}
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-faint">Jobs refreshed</p>
            {d.lastRefresh ? (
              <p>
                <LocalTime iso={d.lastRefresh.at} />
              </p>
            ) : (
              <p className="text-muted">Waiting for the first refresh</p>
            )}
            <p className="text-xs leading-relaxed text-muted">Every hour (a full read of every source at 6:00 India time), with your autopilot right after.</p>
          </div>
        </div>
      </Card>
    </div>
  );
}
