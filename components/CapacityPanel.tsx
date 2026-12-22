import Link from "@/components/Link";
import type { Capacity } from "@/lib/capacity";

const TONE: Record<Capacity["binding"], string> = {
  "gmail-limit": "border-red-200 bg-red-50 text-red-900",
  "send-cap": "border-amber-200 bg-amber-50 text-amber-900",
  "write-cap": "border-sky-200 bg-sky-50 text-sky-900",
  matches: "border-amber-200 bg-amber-50 text-amber-900",
  none: "border-emerald-200 bg-emerald-50 text-emerald-900",
};

function Stat({ label, value, note, hot }: { label: string; value: string; note?: string; hot?: boolean }) {
  return (
    <div className={`rounded-xl p-3 ${hot ? "bg-amber-50 ring-1 ring-amber-200" : "bg-canvas"}`}>
      <p className="text-[12px] text-muted">{label}</p>
      <p className="font-medium tabular-nums">{value}</p>
      {note && <p className="text-[12px] text-muted">{note}</p>}
    </div>
  );
}

/** Today's sending limits side by side, the one holding the day back marked, and what would help. */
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
  return (
    <div id="capacity" className="scroll-mt-24 space-y-3">
      <div className="grid grid-cols-2 gap-2 text-sm lg:grid-cols-4">
        <Stat label="New emails written today" value={`${c.writtenToday} of ${c.writeCap}`} note="the autopilot's daily count" hot={c.binding === "write-cap"} />
        <Stat
          label={c.gmail ? "Sent in the last 24 hours" : "Sent today"}
          value={`${c.sentToday} of ${c.sendCap}`}
          note={c.warming ? `warming up, grows to ${c.ceiling}` : `your limit${c.ceiling < 100 ? "" : " (Gmail allows about 100)"}`}
          hot={c.binding === "send-cap" || c.binding === "gmail-limit"}
        />
        <Stat label="Ready for a first email" value={c.ready >= 500 ? "500+" : String(c.ready)} note="recent role, trusted address" hot={c.binding === "matches"} />
        <Stat label="Good matches, no address yet" value={String(c.noAddress)} note={c.noWebsite ? `${c.noWebsite} with no known website` : "being looked up"} />
      </div>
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
    </div>
  );
}
