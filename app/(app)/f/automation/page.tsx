import { AutomationButtons, AutomationForm } from "@/components/AutomationForm";
import Link from "@/components/Link";
import { LocalWhen } from "@/components/LocalWhen";
import { WorkspacePage } from "@/components/WorkspacePage";
import { Icon, Section, Stat } from "@/components/ui";
import { AUTO_MODES } from "@/lib/freelance/auto-modes";
import { automationView } from "@/lib/freelance/automation-view";
import { requireFreelance } from "@/lib/session";
import { baseOf, MODES } from "@/lib/workspace-types";

export const metadata = { title: "Automation" };

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** What this workspace may do by itself: off until its owner says otherwise, with a stop that works at once. */
export default async function AutomationPage() {
  const w = (await requireFreelance()).workspace;
  const words = MODES[w.mode];
  const at = baseOf(w.mode);
  const v = automationView();
  const { a } = v;
  const on = a.mode !== "off";
  const stopped = Boolean(a.stoppedAt || v.stoppedForAll);
  const title = stopped ? "Everything automatic is stopped" : v.blocked ? "On, but it isn't sending" : AUTO_MODES[a.mode].on;
  const missing = [
    v.gaps.length ? { text: `Your ${words.profile.toLowerCase()} is missing ${v.gaps.join(", ")}.`, href: `${at}/profile`, action: "Fill it in" } : null,
    v.ai ? null : { text: "This workspace's AI isn't connected.", href: `${at}/settings#connections`, action: "Connect it" },
    v.box ? null : { text: "No address to send from is chosen and connected. Drafts work without one.", href: `${at}/settings#mailbox`, action: "Choose one" },
  ].filter((x) => x !== null);
  return (
    <WorkspacePage
      w={w}
      title={title}
      subtitle={`Writing and sending ${words.pieces} without you is off unless you switch it on here, for this workspace only. It never bids on a marketplace, fills in a form, accepts terms, or writes to anyone twice.`}
      actions={on || a.stoppedAt || v.planned > 0 ? <AutomationButtons stopped={Boolean(a.stoppedAt)} on={on && !v.stoppedForAll} /> : undefined}
    >
      {v.stoppedForAll && (
        <p role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>Stopped for everyone</strong> by ColdDoor&apos;s owner, since <LocalWhen iso={v.stoppedForAll} />. What&apos;s planned waits. You can still write and send by hand.
        </p>
      )}
      {a.stoppedAt && (
        <p role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>Stopped in this workspace</strong> since <LocalWhen iso={a.stoppedAt} />. Nothing is written or sent by itself, and what&apos;s planned waits. You can still write and send by hand.
        </p>
      )}
      {v.blocked && !stopped && (
        <p role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>It isn&apos;t sending:</strong> {v.blocked} Until then it writes and checks, and waits for your OK.
        </p>
      )}
      {v.resting && !stopped && (
        <p role="status" className="rounded-2xl border border-line bg-white px-4 py-3 text-sm text-muted">
          {v.resting.why} It tries again after <LocalWhen iso={v.resting.until} />.
        </p>
      )}

      {(on || v.planned > 0 || v.unsure > 0 || v.ready > 0) && (
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Written today" value={v.written} hint={`of ${a.drafts} a day`} icon="file" />
          <Stat label="Ready for your OK" value={v.ready} hint="Passed every check" icon="check" href={`${at}/proposals`} />
          <Stat label="Planned" value={v.planned} hint={stopped ? "Waiting while it's stopped" : "Each at its own time"} icon="clock" href={`${at}/outbox?view=planned`} />
          <Stat label="Not sure they went out" value={v.unsure} hint={v.unsure ? "Settled from Sent mail, or by you" : "None"} tone={v.unsure ? "warn" : "default"} icon="alert" href={`${at}/outbox?view=unsure`} />
        </section>
      )}

      <Section title="What it may do" description="Start with drafts or a trial run: you see exactly what it would write and send before anything leaves.">
        {missing.length > 0 && (
          <ul className="mb-5 space-y-2">
            {missing.map((m) => (
              <li key={m.href} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <Icon name="alert" className="h-4 w-4 text-amber-600" />
                <span className="min-w-0 flex-1 basis-52">{m.text}</span>
                <Link href={m.href} className="btn btn-sm">
                  {m.action}
                </Link>
              </li>
            ))}
          </ul>
        )}
        <AutomationForm
          a={{ mode: a.mode, drafts: a.drafts, sends: a.sends, minScore: a.minScore, maxAgeHours: a.maxAgeHours, start: a.start, end: a.end, weekdays: a.weekdays, allowed: a.consent?.address ?? null }}
          box={v.box}
        />
      </Section>

      <Section
        title="What fits right now"
        description={`Open listings you may take, posted within ${a.maxAgeHours} hours, that match at ${a.minScore} or more and have nothing written yet${v.fits.total >= 60 ? " (the best 60)" : ""}.`}
      >
        {v.fits.total ? (
          <div className="space-y-4">
            <p className="text-sm">
              <strong className="tabular-nums">{v.fits.could.length}</strong> of <strong className="tabular-nums">{v.fits.total}</strong> could go by email without you. The others need you, mostly because they&apos;re applied to on a page.
            </p>
            {v.fits.could.length > 0 && (
              <ul className="divide-y divide-line border-y border-line">
                {v.fits.could.slice(0, 5).map((o) => (
                  <li key={o.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2.5 text-sm">
                    <span className="min-w-0 flex-1 basis-60 font-medium">{o.title}</span>
                    <span className="text-muted">{o.client || "Client not named"}</span>
                    <span className="chip tabular-nums">Match {o.score}</span>
                  </li>
                ))}
              </ul>
            )}
            {v.fits.others.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer font-medium">Why the other {v.fits.others.length} wait for you</summary>
                <ul className="mt-2 divide-y divide-line">
                  {v.fits.others.slice(0, 25).map(({ o, why }) => (
                    <li key={o.id} className="py-2.5">
                      <p className="font-medium">{o.title}</p>
                      <p className="text-muted">{why}</p>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        ) : v.comparing ? (
          <p className="text-sm text-muted">Your listings are being compared by newer rules. What fits is here after the next look for work, usually within the hour; nothing is written before that.</p>
        ) : (
          <p className="text-sm text-muted">
            Nothing at the moment. New listings come in all day; a lower match or a longer age lets more in, and your{" "}
            <Link href={`${at}/searches`} className="font-medium text-brand-700 underline underline-offset-4">
              preferences
            </Link>{" "}
            decide what matches.
          </p>
        )}
      </Section>

      <Section title="What it did" description="The last 14 days that had anything, by UTC day.">
        {v.days.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <thead className="text-left text-xs text-muted">
                <tr>
                  {["Day", "Written", "Waiting for you", "Planned", "Sent", "Trial", "Didn't go", "Not sure"].map((h, i) => (
                    <th key={h} scope="col" className={`px-2 py-1.5 font-medium ${i ? "text-right" : ""}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line tabular-nums">
                {v.days.map((d) => (
                  <tr key={d.day}>
                    <th scope="row" className="whitespace-nowrap px-2 py-1.5 text-left font-medium">
                      {day(d.day)}
                    </th>
                    {[d.drafted, d.held, d.planned, d.sent, d.trial, d.failed, d.unsure].map((n, i) => (
                      <td key={i} className={`px-2 py-1.5 text-right ${n ? "" : "text-faint"}`}>
                        {n}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-muted">&ldquo;Planned&rdquo; and &ldquo;Sent&rdquo; count the ones you approved or sent from here yourself too.</p>
          </div>
        ) : (
          <p className="text-sm text-muted">Nothing yet.</p>
        )}
      </Section>
    </WorkspacePage>
  );
}
