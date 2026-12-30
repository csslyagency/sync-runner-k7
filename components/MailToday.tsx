import Link from "@/components/Link";
import type { MailToday as Today } from "@/lib/mail-today";
import { LocalTime } from "./Connections";

const s = (n: number) => (n === 1 ? "" : "s");

/** Today's emails, by what became of them, and whether Gmail's own Sent mail agrees. */
export function MailToday({ m }: { m: Today }) {
  const width = Math.min(100, (m.used / Math.max(1, m.cap)) * 100);
  const rows: [string, number, string][] = [
    ["Sent", m.used, "/outbox?tab=sent"],
    ["Pending", m.pending, "/outbox?tab=approved"],
    ["Scheduled", m.scheduled, "/outbox?tab=scheduled"],
    ["Retrying", m.retrying, "/outbox?tab=scheduled"],
    ["Failed", m.failed, "/outbox"],
    ["Left today", m.left, "/settings#capacity"],
  ];
  const held = m.last24 !== null && m.left < m.cap - m.used - m.waiting;
  return (
    <div>
      <div className="flex justify-between text-xs text-muted">
        <span>Sent today</span>
        <span className="tabular-nums">
          {m.used} of {m.cap}
          {m.warming ? " (warming up)" : ""}
        </span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-canvas">
        <div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-700" style={{ width: `${width}%` }} />
      </div>
      <ul className="mt-3 grid grid-cols-3 gap-1.5 xl:grid-cols-6" aria-label="Today's emails">
        {rows.map(([label, n, href]) => (
          <li key={label} className="contents">
            <Link href={href} className="rounded-lg bg-canvas px-2 py-1.5 transition-colors hover:bg-brand-50/60">
              <span className="block text-[12px] text-muted">{label}</span>
              <span className="block text-sm font-semibold tabular-nums text-ink">{n}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs leading-relaxed text-muted">
        The day starts at midnight{m.zone === "UTC" ? " UTC" : `, ${m.zone} time`}.
        {m.elsewhere > 0 && ` ${m.elsewhere} of today's went out from your client work, through the same Gmail.`}
        {held && ` ${m.last24} left this Gmail in the last 24 hours, and at most ${m.most24} may, so fewer can go today.`}
        {m.gmail && (
          <>
            {" "}
            {m.gmail.missing.length ? (
              <strong className="font-medium text-amber-800">
                {m.gmail.missing.length} email{s(m.gmail.missing.length)} marked sent {m.gmail.missing.length === 1 ? "isn't" : "aren't"} in your Gmail&apos;s Sent mail, so {m.gmail.missing.length === 1 ? "it isn't" : "they aren't"} counted.
              </strong>
            ) : (
              "Your Gmail's Sent mail agrees"
            )}{" "}
            (checked <LocalTime iso={m.gmail.at} />
            {m.gmail.inGmail - m.gmail.mine - m.gmail.work > 0 ? `; ${m.gmail.inGmail - m.gmail.mine - m.gmail.work} more there you sent yourself` : ""}).
          </>
        )}
      </p>
    </div>
  );
}
