import Link from "@/components/Link";
import type { Capacity, DayLine } from "@/lib/capacity";

const TONE: Record<Capacity["binding"], string> = {
  "gmail-limit": "border-red-200 bg-red-50 text-red-900",
  "send-cap": "border-amber-200 bg-amber-50 text-amber-900",
  "write-cap": "border-sky-200 bg-sky-50 text-sky-900",
  matches: "border-amber-200 bg-amber-50 text-amber-900",
  none: "border-emerald-200 bg-emerald-50 text-emerald-900",
};

function Stat({ label, value, note, hot, href }: { label: string; value: string; note?: string; hot?: boolean; href?: string }) {
  const inner = (
    <>
      <span className="block text-[12px] text-muted">{label}</span>
      <span className="block font-medium tabular-nums">{value}</span>
      {note && <span className="block text-[12px] text-muted">{note}</span>}
    </>
  );
  const box = `rounded-xl p-3 ${hot ? "bg-amber-50 ring-1 ring-amber-200" : "bg-canvas"}`;
  return (
    <li className="contents">
      {href ? (
        <Link href={href} className={`${box} transition-colors hover:bg-brand-50/60`}>
          {inner}
        </Link>
      ) : (
        <div className={box}>{inner}</div>
      )}
    </li>
  );
}

const dayName = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const HELD: Record<DayLine["tone"], string> = { full: "text-ink", short: "text-amber-800", quiet: "text-muted" };

/** Each step from a good match to a sent email, the one that holds the day back marked, then the last week day by day. */
export function CapacityPanel({ c, compact = false }: { c: Capacity; compact?: boolean }) {
  if (compact)
    return (
      <p className={`rounded-xl border px-3 py-2 text-xs ${TONE[c.binding]}`}>
        {c.headline}{" "}
        <Link href="/settings#capacity" className="font-medium underline">
          Why, and what helps
        </Link>
      </p>
    );
  const bounced = c.days.some((d) => d.bounced > 0);
  return (
    <div id="capacity" className="scroll-mt-24 space-y-3">
      <ol className="grid grid-cols-2 gap-2 text-sm lg:grid-cols-4" aria-label="From match to sent">
        <Stat label="Good matches, no address yet" value={String(c.noAddress)} note={c.noWebsite ? `${c.noWebsite} with no known website` : "being looked up"} />
        <Stat label="Ready for a first email" value={c.ready >= 500 ? "500+" : String(c.ready)} note="recent role, trusted address" hot={c.binding === "matches"} />
        <Stat label="New emails written today" value={`${c.writtenToday} of ${c.writeCap}`} note="the number you set below" hot={c.binding === "write-cap"} />
        <Stat label="Waiting for your review" value={String(c.toReview)} href="/outbox" />
        <Stat label="Approved, no time yet" value={String(c.approved)} href="/outbox?tab=approved" />
        <Stat label="Planned, next 24 hours" value={String(c.planned)} href="/outbox?tab=scheduled" />
        <Stat
          label="Sent today"
          value={`${c.sentToday} of ${c.sendCap}`}
          note={c.warming ? `warming up, grows to ${c.ceiling}` : c.elsewhere ? `${c.elsewhere} of them from your client work` : c.last24 !== null ? `${c.last24} of at most ${c.most24} in 24 hours` : "since midnight"}
          hot={c.binding === "send-cap" || c.binding === "gmail-limit"}
        />
        <Stat label="Not sure it went out" value={String(c.unsure)} note={c.unsure ? "have a look" : "none"} hot={c.unsure > 0} href="/outbox" />
      </ol>
      <div className={`rounded-xl border px-3.5 py-2.5 text-sm ${TONE[c.binding]}`} role="status">
        <p className="font-medium">{c.headline}</p>
        {c.advice.length > 0 && (
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs leading-relaxed opacity-90">
            {c.advice.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="rounded-xl border border-line p-3.5">
        <h4 className="text-sm font-medium">The last 7 days</h4>
        {c.typical && <p className="mt-0.5 text-xs text-muted">{c.typical.line}</p>}
        <table className="mt-2 w-full text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 pr-2 font-medium">Day ({c.zone})</th>
              <th className="py-1 pr-2 text-right font-medium">Written</th>
              <th className="hidden py-1 pr-2 text-right font-medium sm:table-cell">Follow-ups</th>
              <th className="py-1 pr-2 text-right font-medium">Sent</th>
              {bounced && <th className="hidden py-1 pr-2 text-right font-medium sm:table-cell">Bounced</th>}
              <th className="py-1 pl-2 font-medium">What held it back</th>
            </tr>
          </thead>
          <tbody>
            {c.days.map((d, i) => (
              <tr key={d.day} className="border-t border-line align-top">
                <td className="whitespace-nowrap py-1.5 pr-2">{i === 0 ? "Today" : dayName(d.day)}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{d.written}</td>
                <td className="hidden py-1.5 pr-2 text-right tabular-nums sm:table-cell">{d.followups}</td>
                <td className="py-1.5 pr-2 text-right font-medium tabular-nums">{d.sent}</td>
                {bounced && <td className="hidden py-1.5 pr-2 text-right tabular-nums sm:table-cell">{d.bounced}</td>}
                <td className={`py-1.5 pl-2 ${HELD[d.tone]}`}>
                  {d.held ?? <span className="text-faint">nothing noted</span>}
                  {d.aiRefused > 0 && <span className="text-muted"> · AI refused {d.aiRefused} times</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[12px] leading-relaxed text-muted">
          Written counts new first emails; each can lead to one follow-up later, and both count in the send limit. {c.gmail ? "Google's sender handles up to 24 an hour, so it isn't what limits a day. " : ""}A paid
          AI plan writes when the free one is used up; it doesn&apos;t raise how many may be sent.
        </p>
      </div>
    </div>
  );
}
