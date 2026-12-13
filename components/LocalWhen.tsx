"use client";

import { useInBrowser } from "./useInBrowser";

/** A date and time in the viewer's own time zone, e.g. "Mon 14 Dec, 09:32" (written once in the browser). */
export function LocalWhen({ iso, dateOnly = false }: { iso: string; dateOnly?: boolean }) {
  const ready = useInBrowser();
  if (!ready) return <span className="tabular-nums">…</span>;
  const d = new Date(iso);
  const text = dateOnly
    ? d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })
    : `${d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}, ${d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`;
  return (
    <time dateTime={iso} title={d.toLocaleString()} className="tabular-nums">
      {text}
    </time>
  );
}
