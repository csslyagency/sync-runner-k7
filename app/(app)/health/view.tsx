import { FreePlan } from "@/components/FreePlan";
import { LocalTime } from "@/components/Connections";
import { GapsChart, KeepFresh, ShortWhen } from "@/components/HealthRuns";
import Link from "@/components/Link";
import { LocalWhen } from "@/components/LocalWhen";
import { Card, EmptyState, Icon, PageHeader, Section, Stat, type IconName } from "@/components/ui";
import { telegramStatus } from "@/lib/alerts";
import { knownUsage, planNow, READ_LIMIT } from "@/lib/db-usage";
import { BOARD_HOURS } from "@/lib/ingest/names";
import { healthReport, inWords, type SourceState, type StageReport } from "@/lib/health";
import { minutes, RUN_WORDS, took, whatItDid } from "@/lib/health-words";
import { AUTO_MODES } from "@/lib/freelance/auto-modes";
import { runAs, type Tenant } from "@/lib/tenant";
import { baseOf } from "@/lib/workspace-types";

const STATE: Record<SourceState, { label: string; cls: string; icon: IconName }> = {
  ok: { label: "Working", cls: "border-emerald-200 bg-emerald-50 text-emerald-700", icon: "check" },
  late: { label: "Late", cls: "border-amber-200 bg-amber-50 text-amber-800", icon: "clock" },
  resting: { label: "Resting", cls: "border-amber-200 bg-amber-50 text-amber-800", icon: "alert" },
  never: { label: "Not read yet", cls: "border-line bg-stone-50 text-muted", icon: "clock" },
  idle: { label: "Not needed", cls: "border-line bg-stone-50 text-muted", icon: "clock" },
};
const every = (min: number) => (min < 60 ? `every ${min} min` : min === 60 ? "every hour" : min < 1440 ? `every ${min / 60} hours` : "once a day");

/** One stage's runs as a table: the chart's numbers, and what each run did. */
function RunsTable({ s }: { s: StageReport }) {
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-xs font-medium text-muted hover:text-ink">Show the last 24 hours as a table</summary>
      <div className="mt-2 max-h-80 overflow-auto rounded-xl border border-line">
        <table className="w-full min-w-[640px] text-left text-xs">
          <thead className="sticky top-0 bg-canvas text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Began</th>
              <th className="px-3 py-2 text-right font-medium">After the one before</th>
              <th className="px-3 py-2 text-right font-medium">Took</th>
              <th className="px-3 py-2 font-medium">Result</th>
              <th className="px-3 py-2 font-medium">What it did</th>
              <th className="px-3 py-2 font-medium">Started by</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {s.runs.map((r) => (
              <tr key={r.id} className="border-t border-line align-top">
                <td className="whitespace-nowrap px-3 py-1.5">
                  <LocalWhen iso={r.at} />
                </td>
                <td className="px-3 py-1.5 text-right">{r.gapMin === null ? "–" : minutes(r.gapMin)}</td>
                <td className="px-3 py-1.5 text-right">{r.ms === null ? "–" : took(r.ms)}</td>
                <td className="px-3 py-1.5">
                  {RUN_WORDS[r.status]}
                  {r.error && <span className="text-muted"> ({inWords(r.error)})</span>}
                </td>
                <td className="px-3 py-1.5 text-muted">{whatItDid(s.stage, r.counts)}</td>
                <td className="px-3 py-1.5 text-muted">{r.trigger}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Whether ColdDoor is finding things, how often, and what's in the way: the job search's (/health) or a workspace's (/c/health, /f/health). */
export async function HealthView({ me }: { me: Tenant | null }) {
  if (!me)
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Health" title="Health" />
        <EmptyState icon="pulse" title="Only with accounts">
          This page follows the scheduled work of a ColdDoor with accounts. Here, the Dashboard shows when jobs were last refreshed.
        </EmptyState>
      </div>
    );
  const r = await runAs(me, () => healthReport(me));
  const [main, ...others] = r.stages;
  const free = me.workspace?.kind === "freelance";
  const owner = me.role === "admin";
  const plan = owner ? planNow() : null;
  const pace = plan?.projected ? { projected: plan.projected, resets: plan.resets, at: knownUsage()?.at ?? null } : null;
  const telegram = owner && runAs(me, () => telegramStatus().connected);
  const lag = r.stages.find((s) => s.stage === "jobs")?.runs.find((x) => x.counts.lagJobs)?.counts;
  const seen = lag ? { jobs: lag.lagJobs, half: lag.lagHalf / 10, most: lag.lagMost / 10 } : null;
  const hours = (h: number) => (h < 1 ? "an hour" : h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`);
  const things = free ? "opportunities" : "jobs";
  const troubled = r.sources.filter((s) => s.state === "resting" || s.state === "late");
  const slow = main.day.meant >= 6 && main.day.runs < main.day.meant * 0.6;
  const title = !main.last && !main.workingSince
    ? "No check on record yet"
    : main.stale
      ? `No new ${things} looked for in a while`
      : r.mine.failures
        ? "This workspace is waiting for its update"
        : slow
          ? "Working, less often than it should"
          : troubled.length
            ? `Working; ${troubled.length} ${troubled.length === 1 ? "source needs" : "sources need"} patience`
            : "Everything is working";
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={me.workspace ? `Health · ${me.workspace.name}` : "Health"}
        title={title}
        subtitle={`When ColdDoor last looked for ${things}, how often it really does, and which sources answer. Refreshes by itself every minute.`}
        actions={<KeepFresh />}
      />

      {main.stale && (
        <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="alert">
          <span className="font-semibold">Nothing new is coming in.</span> The last good check began <LocalWhen iso={main.lastGoodAt!} />.{" "}
          {owner ? "See “Keeping the checks regular” below." : "ColdDoor's owner sees the same notice."} What&apos;s already here still works.
        </p>
      )}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Last check" value={main.workingSince ? "Now" : <LocalTime iso={main.last?.at ?? null} empty="none" />} hint={main.workingSince ? "One is at work" : main.last ? `${RUN_WORDS[main.last.status]}${main.last.ms !== null ? ` in ${took(main.last.ms)}` : ""}` : "The first one shows here"} tone={main.stale ? "warn" : "default"} icon="clock" />
        <Stat label="Next one, about" value={main.nextExpected ? <ShortWhen iso={main.nextExpected} /> : "–"} hint={main.usualGapMin !== null ? `Lately every ${minutes(main.usualGapMin)}` : `Meant ${every(main.everyMinutes)}`} icon="refresh" />
        <Stat label="Checks, 24 hours" value={main.day.runs} hint={`${main.day.meant} meant${main.day.failed ? `, ${main.day.failed} failed` : ""}`} tone={slow ? "warn" : "default"} icon="pulse" />
        <Stat label="Longest gap, 24 hours" value={main.day.longestGapMin === null ? "–" : minutes(main.day.longestGapMin)} hint={`Meant ${every(main.everyMinutes)}`} tone={(main.day.longestGapMin ?? 0) > 180 ? "warn" : "default"} icon="chart" />
      </section>

      <Section title="Time between checks" description="The last 24 hours. Short, even columns are healthy; a tall one is a hole.">
        {main.runs.length ? (
          <>
            <GapsChart runs={main.runs} everyMinutes={main.everyMinutes} />
            <RunsTable s={main} />
          </>
        ) : (
          <p className="text-sm text-muted">No check in the last 24 hours is on record. The record starts with the first scheduled run after this version went live.</p>
        )}
      </Section>

      <Section
        title="Sources"
        description={
          <>
            {free ? "The shared ones are read once for everybody, then given to each workspace." : "Read once for everybody, then given to each account."}{" "}
            <Link href={me.workspace ? `${baseOf(me.workspace.mode)}/sources` : "/sources"} className="font-medium text-brand-600 hover:underline">
              What each one allows
            </Link>
          </>
        }
      >
        <ul className="divide-y divide-line">
          {r.sources.map((s) => {
            const st = STATE[s.state];
            return (
              <li key={s.id} className="grid gap-x-4 gap-y-1 py-3 sm:grid-cols-[13rem_9rem_1fr] sm:items-center">
                <p className="font-medium">{s.name}</p>
                <span className={`chip w-fit ${st.cls}`}>
                  <Icon name={st.icon} className="h-3.5 w-3.5" /> {st.label}
                </span>
                <p className="text-sm text-muted">
                  {s.problem ? (
                    <>
                      It {s.problem}. {s.nextDueAt && <>Tried again about <LocalWhen iso={s.nextDueAt} />. </>}
                      {s.lastGoodAt && <>Last good read <LocalTime iso={s.lastGoodAt} />.</>}
                    </>
                  ) : s.lastGoodAt ? (
                    <>
                      Read <LocalTime iso={s.lastGoodAt} />
                      {s.found !== null && <>: {s.found.toLocaleString("en")} listings{s.added !== null && `, ${s.added.toLocaleString("en")} new`}</>}
                      {s.ms !== null && ` in ${took(s.ms)}`} · {every(s.everyMinutes)}
                    </>
                  ) : (
                    <>Read {every(s.everyMinutes)}.</>
                  )}
                </p>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title={free ? "This workspace" : "Your account"} description="How far it has been given what was found, and what waits for you.">
        <p className="text-sm">
          {r.mine.problem ? (
            <span className="text-amber-800">
              Its last update didn&apos;t work ({r.mine.problem}; {r.mine.failures === 1 ? "once" : `${r.mine.failures} times`}). Nothing is lost: it&apos;s given everything it missed when it answers again.
            </span>
          ) : r.mine.updatedAt ? (
            <>
              Up to date: last updated <LocalTime iso={r.mine.updatedAt} />
              {r.mine.added !== null && `, with ${r.mine.added.toLocaleString("en")} ${things} new or changed`}.
            </>
          ) : (
            "It gets its first update with the next check."
          )}
        </p>
        <ul className="mt-3 divide-y divide-line">
          {r.queues.map((q) => (
            <li key={q.label}>
              <Link href={q.href} className="flex items-baseline justify-between gap-3 py-2.5 text-sm transition hover:text-brand-700">
                <span>{q.label}</span>
                <span className="text-right">
                  <span className="font-semibold tabular-nums">{q.count.toLocaleString("en")}</span>
                  {q.count > 0 && q.at && (
                    <span className="ml-2 text-xs text-muted">
                      {q.when === "oldest" ? "oldest " : "next "}
                      {q.when === "oldest" ? <LocalTime iso={q.at} /> : <LocalWhen iso={q.at} />}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {r.autopilot && (
          <p className="mt-3 border-t border-line pt-3 text-sm text-muted">
            Email autopilot: {r.autopilot.status === "running" ? "at work since" : r.autopilot.status === "done" ? "last ran" : "last try failed"} <LocalTime iso={r.autopilot.at} />
            {r.autopilot.message && `. ${r.autopilot.message.slice(0, 240)}`}
          </p>
        )}
        {r.work && me.workspace && (
          <p className="mt-3 border-t border-line pt-3 text-sm text-muted">
            By itself: {r.work.stopped ? "stopped" : r.work.mode === "off" ? "nothing (that's how every workspace starts)" : AUTO_MODES[r.work.mode].label.toLowerCase()}.{" "}
            {r.work.next && !r.work.stopped && (
              <>
                Next turn from <LocalWhen iso={r.work.next} />, with the first run after that.{" "}
              </>
            )}
            {r.work.lastDay && `On ${r.work.lastDay.day}: ${r.work.lastDay.drafted} written by itself, ${r.work.lastDay.sent} sent. `}
            <Link href={`${baseOf(me.workspace.mode)}/automation`} className="font-medium text-brand-600 hover:underline">
              Automation
            </Link>
          </p>
        )}
      </Section>

      {owner && seen && (
        <Section title="How soon a new job is seen" description="On companies' own boards, over the last week, from the time they posted it.">
          <p className="text-sm">
            Half within <strong>{hours(seen.half)}</strong>, 95% within <strong>{hours(seen.most)}</strong> ({seen.jobs} jobs). Boards that put up something for you in the last week are read every{" "}
            {BOARD_HOURS.hot} hours, the other ones with work for you every {BOARD_HOURS.warm}, and the rest every {BOARD_HOURS.quiet / 24} to {BOARD_HOURS.empty / 24} days.
          </p>
        </Section>
      )}

      {owner && (
        <>
          <Section title="The other scheduled work" description="Only you, the owner, see this and what follows.">
            <div className="space-y-6">
              {others.map((s) => (
                <div key={s.stage}>
                  <h3 className="text-sm font-semibold">{s.name}</h3>
                  <p className="mt-0.5 text-sm text-muted">
                    {s.workingSince ? (
                      <>At work since <LocalWhen iso={s.workingSince} />.</>
                    ) : s.last ? (
                      <>
                        {RUN_WORDS[s.last.status]} <LocalTime iso={s.last.at} />
                        {s.last.ms !== null && ` in ${took(s.last.ms)}`}: {whatItDid(s.stage, s.last.counts)}.
                      </>
                    ) : (
                      "None on record yet."
                    )}{" "}
                    {s.day.runs > 0 && `${s.day.runs} in 24 hours${s.day.failed ? `, ${s.day.failed} failed` : ""}.`}
                  </p>
                  {s.runs.length > 0 && <RunsTable s={s} />}
                </div>
              ))}
              {r.workRuns && (
                <div>
                  <h3 className="text-sm font-semibold">Client work by itself</h3>
                  <p className="mt-0.5 text-sm text-muted">
                    {r.workRuns.runs ? (
                      <>
                        {r.workRuns.runs} run{r.workRuns.runs === 1 ? "" : "s"} in 24 hours had something to do, the last one <LocalTime iso={r.workRuns.lastAt} />: {r.workRuns.written} written, {r.workRuns.held} left for their owners, {r.workRuns.planned} planned,{" "}
                        {r.workRuns.sent} sent{r.workRuns.unsure ? `, ${r.workRuns.unsure} not sure` : ""}
                        {r.workRuns.failed ? `, ${r.workRuns.failed} failed` : ""}.
                      </>
                    ) : (
                      "Nothing to do in the last 24 hours. It runs after each check for listings, only where something is planned or switched on."
                    )}
                  </p>
                </div>
              )}
            </div>
          </Section>

          <Section title="Free database plan (Turso), this month" description="Shared by every account. Past any limit every database stops until the month resets.">
            {r.plan ? <FreePlan usage={r.plan} /> : <p className="text-sm text-muted">Turso didn&apos;t answer just now.</p>}
            {pace && (
              <p className="mt-3 text-sm text-muted">
                At this pace: {Math.round((pace.projected / READ_LIMIT) * 100)}% of the reads by the end of the month. This is Turso&apos;s own count, last written down <LocalTime iso={pace.at} />; it can be
                some hours behind. You&apos;re told on Telegram at 50%, 80% and 90%, and when no jobs were looked for in two hours
                {telegram ? "" : " (connect it on the Job alerts page; until then the Dashboard says it)"}. It starts again <LocalWhen iso={pace.resets} />.
              </p>
            )}
          </Section>

          <Card className="p-5 sm:p-6">
            <h2 className="text-base font-semibold">Keeping the checks regular</h2>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              The work runs on GitHub&apos;s servers. GitHub&apos;s own clock is only a spare: it delays runs, and drops most of them when it&apos;s busy. What keeps the 20 minutes is the free outside
              clock at cron-job.org.
            </p>
            <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm">
              <li>
                Sign in to{" "}
                <a className="font-medium text-brand-700 underline underline-offset-4" href="https://console.cron-job.org" target="_blank" rel="noopener noreferrer">
                  cron-job.org
                </a>{" "}
                and open the job that starts ColdDoor&apos;s refresh.
              </li>
              <li>
                Under Execution schedule pick Custom, and set minutes 5, 25 and 45 of every hour, every day.
              </li>
              <li>Save. Within the hour the columns above turn short and even.</li>
              <li>
                If its history shows 401 or 403, its GitHub key has expired: make a new one (only this repository, permission &ldquo;Actions: read and write&rdquo;) and paste it into the job&apos;s
                Authorization header.
              </li>
            </ol>
          </Card>
        </>
      )}
    </div>
  );
}
