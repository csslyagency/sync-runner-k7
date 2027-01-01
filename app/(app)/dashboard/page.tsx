import { CapacityPanel } from "@/components/CapacityPanel";
import { sendingCapacity } from "@/lib/capacity";
import Link from "@/components/Link";
import { ActivityChart } from "@/components/ActivityChart";
import { ApplyToday } from "@/components/ApplyToday";
import { CompanyNewsCard } from "@/components/CompanyNewsCard";
import { DidItArrive } from "@/components/DidItArrive";
import { Funnel } from "@/components/Funnel";
import { LocalTime } from "@/components/Connections";
import { LocalWhen } from "@/components/LocalWhen";
import { Card, Dot, Icon } from "@/components/ui";
import { applyToday } from "@/lib/apply-list";
import { dashboardData } from "@/lib/dashboard";
import { pipelineStats } from "@/lib/pipeline-stats";
import { openJobPresses } from "@/lib/extension";
import { extensionKeyInfo } from "@/lib/extension-keys";
import { gasStatus } from "@/lib/gas";
import { planNow, READ_LIMIT } from "@/lib/db-usage";
import { usageMark } from "@/lib/owner-watch";
import { dailyAllowance } from "@/lib/mailer";
import { setupSteps } from "@/lib/onboarding";
import { chromeStatus } from "@/lib/secrets";
import { requireUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { aiReady } from "@/lib/ai";
import { claudeConnected } from "@/lib/claude";

export const metadata = { title: "Dashboard" };

export const dynamic = "force-dynamic";

const SOURCE_NAMES: Record<string, string> = {
  hn: "Hacker News",
  yc: "YC",
  wwr: "We Work Remotely",
  remoteok: "RemoteOK",
  workablejobs: "Workable jobs",
  fourdayweek: "4 Day Week",
  vcboard: "VC job boards",
  zohorecruit: "Zoho Recruit",
  smartrecruiters: "SmartRecruiters",
  bamboohr: "BambooHR",
  jazzhr: "JazzHR",
  talentbrew: "TalentBrew",
  jsearch: "Google for Jobs",
  careers: "Careers pages",
};

/** Moments as minutes since 1970: a fifth of the size on the way to the browser. */
const minutes = (times: string[]) => times.map((t) => Math.floor(Date.parse(t) / 60_000));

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
  const ps = pipelineStats(d.lastRefresh);
  const MODE: Record<string, string> = { auto: "Automatic", review: "You review each email", draft: "Drafts only", dryrun: "Dry run (nothing sent)" };
  const chrome = chromeStatus();
  const gas = gasStatus();
  const allowance = dailyAllowance();
  const first = (me?.name ?? "").trim().split(" ")[0];
  const steps = setupSteps();
  const left = steps.filter((x) => !x.done);
  const apply = applyToday();
  const extensionOn = Boolean(extensionKeyInfo());

  const reads = me?.role === "admin" ? planNow() : null;
  const noAi = !aiReady(); // the autopilot can't write a word without one, whatever it's set to
  const mark = reads?.level === "fine" ? usageMark() : null;

  return (
    <div className="space-y-6">
      {reads && reads.read !== null && reads.level !== "fine" && (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong className="font-medium">
            {reads.level === "stop" ? "Looking for new jobs is stopped" : reads.level === "last" ? "The free database plan is nearly used up" : reads.today ? "The free database plan: today has used its share" : "The free database plan is going faster than the month"}:
          </strong>{" "}
          {Math.round((reads.read / READ_LIMIT) * 100)}% of this month&apos;s reading is gone.{" "}
          {reads.level === "stop" ? (
            <>Your pages and planned emails go on.</>
          ) : (
            <>
              Accounts are brought up to date every {reads.every} hours instead of every hour
              {reads.level === "careful" && reads.today ? ", and at the usual pace again tomorrow" : <>, so it lasts until <LocalWhen iso={reads.resets} /></>}.
            </>
          )}{" "}
          <Link href="/admin" className="font-medium underline">
            Details
          </Link>
        </p>
      )}
      {noAi && (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong className="font-medium">No AI is connected, so no email is written and no resume is tailored.</strong> Jobs are still found and sorted for you. Connect Gemini (free) or Claude to start.{" "}
          <Link href="/settings#connections" className="font-medium underline">
            Connect one
          </Link>
        </p>
      )}
      {mark && (
        <p role="status" className={`rounded-xl border px-4 py-3 text-sm ${mark.mark >= 80 ? "border-amber-200 bg-amber-50 text-amber-900" : "border-line bg-canvas text-muted"}`}>
          <strong className="font-medium text-ink">The free database plan:</strong> {mark.text}{" "}
          <Link href="/health" className="font-medium underline">
            Details
          </Link>
        </p>
      )}
      <section className="hero rise p-5 sm:p-8">
        <div className="relative z-10">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-white/60">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1">
              <span
                className={`h-1.5 w-1.5 rounded-full ${noAi ? "bg-amber-400" : chrome.autopilot.auto && !chrome.autopilot.paused ? "animate-pulse bg-emerald-400" : chrome.autopilot.paused ? "bg-amber-400" : "bg-sky-300"}`}
              />
              {noAi ? "Autopilot can't write yet" : chrome.autopilot.paused ? "Autopilot paused" : chrome.autopilot.auto ? "Autopilot on" : "You review each email"}
            </span>
            <span>
              Today: {allowance.used} of {allowance.cap} emails sent{allowance.warming ? " (warming up)" : ""}
              {apply.target > 0 ? ` · ${apply.counts.today} of ${apply.target} applied` : apply.counts.today ? ` · ${apply.counts.today} applied` : ""}
            </span>
          </div>
          <h1 className="mt-4 max-w-2xl text-[28px] font-semibold leading-[1.1] tracking-tight sm:text-[40px]">
            {first ? `${first}'s ` : "Your "}
            <span className="bg-gradient-to-r from-[#fff] via-[#d9d2ff] to-[#a5f3fc] bg-clip-text text-transparent">outreach at a glance</span>
          </h1>
          <p className="mt-3 max-w-xl text-[16px] leading-relaxed text-white/70">What went out, what came back and what&apos;s planned next, from your own data.</p>

          <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5">
            {[
              { label: "Emails sent", value: t.sent.toLocaleString(), hint: `${t.firstSent} first · ${t.followupsSent} follow-ups`, href: "/outbox?tab=sent" },
              { label: "Applied today", value: apply.counts.today.toLocaleString(), hint: `${apply.counts.total} application${apply.counts.total === 1 ? "" : "s"} in all`, href: "/jobs?tab=applied" },
              { label: "Replies", value: t.replied.toLocaleString(), hint: `${pct(t.replied, t.contacted)} of ${t.contacted} companies`, href: "/outbox?tab=sent" },
              { label: "Planned to send", value: t.scheduled.toLocaleString(), hint: gas.connected ? `${t.atGoogle} waiting at Google` : `${t.approved} approved`, href: "/outbox?tab=scheduled" },
              { label: "To review", value: t.toReview.toLocaleString(), hint: t.toReview ? "waiting for you" : "nothing waiting", href: "/outbox" },
            ].map((k, i, all) => (
              <Link
                key={k.label}
                href={k.href}
                className={`group rounded-2xl border border-white/10 bg-white/[0.06] p-3.5 transition hover:border-white/20 hover:bg-white/[0.1] sm:p-4 ${i === all.length - 1 ? "col-span-2 sm:col-span-1" : ""}`}
              >
                <p className="text-xs font-medium text-white/60">{k.label}</p>
                <p className="mt-1.5 text-2xl font-semibold leading-none tracking-tight tabular-nums sm:text-[28px]">{k.value}</p>
                <p className="mt-1.5 text-pretty text-[12px] leading-snug text-white/65 group-hover:text-white/80">{k.hint}&nbsp;→</p>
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


      <DidItArrive items={openJobPresses()} />
      <CompanyNewsCard href="/companies" />

      {apply.target > 0 && <ApplyToday items={apply.items} target={apply.target} appliedToday={apply.counts.today} appliedTotal={apply.counts.total} extension={extensionOn} autoSubmit={getSettings().auto_submit} autoConsent={getSettings().auto_consent} formsByClaude={getSettings().forms_by_claude} claudeReady={claudeConnected()} applyDaily={getSettings().apply_daily} applyHour={getSettings().apply_daily_hour} />}

      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Emails per day</h2>
          <p className="text-xs text-muted">
            Today: {allowance.used} of {allowance.cap} emails sent{allowance.warming ? " (warming up)" : ""}
          </p>
        </div>
        <div className="mt-3">
          <CapacityPanel c={sendingCapacity()} compact />
        </div>
        <div className="mt-4">
          <ActivityChart first={minutes(d.sent.filter((x) => x.kind === "first").map((x) => x.at))} followup={minutes(d.sent.filter((x) => x.kind !== "first").map((x) => x.at))} replies={minutes(d.replies)} />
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

        <Panel title="From match to interview">
          <Funnel steps={d.funnel} />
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
          <div className="flex flex-col items-start gap-2">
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
            <p className="text-xs leading-relaxed text-muted">
              {me ? (
                <>
                  New roles are looked for all day, and every source is read in full at 6:00 India time. Your autopilot follows each time. When each check ran is on the{" "}
                  <Link href="/health" className="font-medium text-brand-700 underline underline-offset-4">
                    Health page
                  </Link>
                  .
                </>
              ) : (
                "On your computer's own schedule (Settings), with your autopilot right after."
              )}
            </p>
          </div>
        </div>
      </Card>

      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Job pipeline</h2>
          <p className="text-xs text-muted">
            {MODE[ps.mode] ?? ps.mode} · newest roles first{ps.maxAgeHours ? ` · only roles posted in the last ${ps.maxAgeHours} h` : ""} ·{" "}
            <Link href="/settings#latest-first" className="font-medium text-brand-600 hover:underline">
              Change
            </Link>
          </p>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
          {[
            ["Open roles", ps.jobs.open, `${ps.jobs.foundToday.toLocaleString()} found today`],
            ["Posted in the last hour", ps.jobs.postedHour, `${ps.jobs.postedDay.toLocaleString()} in the last 24 h`],
            ["Matched", ps.jobs.matched, `match score ${"≥"} your minimum`],
            ["No posting time", ps.jobs.unknownTime, "they go last"],
            ["Sent today", ps.emails.sentToday, `${ps.emails.pending.toLocaleString()} approved or planned`],
            ["Held for review", ps.emails.held, `${ps.emails.failed.toLocaleString()} failed`],
            ["Bounce rate, 30 days", ps.emails.bounceRate === null ? "–" : `${ps.emails.bounceRate}%`, `${ps.emails.bounced30} of ${ps.emails.sent30} sent`],
            ["Trusted contact emails", ps.emails.trusted, "published, on the site or confirmed"],
          ].map(([label, value, hint]) => (
            <div key={String(label)}>
              <p className="text-xs text-muted">{label}</p>
              <p className="text-[20px] font-semibold tabular-nums tracking-tight">{typeof value === "number" ? value.toLocaleString() : value}</p>
              <p className="text-[11px] text-faint">{hint}</p>
            </div>
          ))}
        </div>
        <div className="mt-5 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-faint">Sources</p>
            <table className="mt-2 w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] text-faint">
                  <th className="py-1 font-medium">Source</th>
                  <th className="py-1 pl-3 text-right font-medium">Open</th>
                  <th className="py-1 pl-3 text-right font-medium">New, 24 h</th>
                  <th className="hidden py-1 pl-3 text-right font-medium sm:table-cell">Newest post</th>
                  <th className="py-1 pl-3 text-right font-medium" title="Companies emailed about a role from there, last 30 days">
                    Written to
                  </th>
                  <th className="py-1 pl-3 text-right font-medium" title="Of those, the ones that answered">
                    Replied
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {ps.sources.map((r) => (
                  <tr key={r.source}>
                    <td className="py-1.5">{SOURCE_NAMES[r.source] ?? r.source.charAt(0).toUpperCase() + r.source.slice(1)}</td>
                    <td className="whitespace-nowrap py-1.5 pl-3 text-right tabular-nums">{r.open.toLocaleString()}</td>
                    <td className="whitespace-nowrap py-1.5 pl-3 text-right tabular-nums">{r.new24h.toLocaleString()}</td>
                    <td className="hidden whitespace-nowrap py-1.5 pl-3 text-right text-muted sm:table-cell">{r.newest ? <LocalTime iso={r.newest} /> : "–"}</td>
                    <td className="whitespace-nowrap py-1.5 pl-3 text-right tabular-nums">{r.written ? r.written.toLocaleString() : "–"}</td>
                    <td className="whitespace-nowrap py-1.5 pl-3 text-right tabular-nums">{r.written ? `${r.replied.toLocaleString()} (${pct(r.replied, r.written)})` : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="space-y-3 text-sm">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-faint">Last refresh</p>
              <p>{ps.lastFetch ? <><LocalTime iso={ps.lastFetch.at} /> · {ps.lastFetch.status === "done" ? "worked" : ps.lastFetch.status}</> : "Not yet"}</p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-faint">Next refresh</p>
              <p>{ps.nextFetch ? <>About <LocalWhen iso={ps.nextFetch} /></> : "No time to go by yet"}</p>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
