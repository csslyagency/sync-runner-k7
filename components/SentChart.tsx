"use client";

import { useEffect, useState } from "react";
import { Columns, type Column } from "./Columns";

/** What a workspace of client work sent, and how much of it was answered: each one stands on the day, week or month it went out. */
const WORDS = {
  30: { head: "Day", every: 7, what: "per day in the last 30 days" },
  90: { head: "Week", every: 3, what: "per week in the last 13 weeks" },
  365: { head: "Month", every: 1, what: "per month in the last 12 months" },
} as const;

/** Empty columns from the oldest to now, and which one a moment belongs to (days, weeks from Monday and months are the reader's own). */
function columnsOf(days: keyof typeof WORDS): { columns: Column[]; of: (d: Date) => string } {
  const now = new Date();
  const start = (d: Date, back = 0): Date =>
    days === 365
      ? new Date(d.getFullYear(), d.getMonth() - back, 1)
      : new Date(d.getFullYear(), d.getMonth(), d.getDate() - (days === 90 ? ((d.getDay() + 6) % 7) + back * 7 : back));
  const count = days === 365 ? 12 : days === 90 ? 13 : 30;
  const columns = Array.from({ length: count }, (_, i) => {
    const d = start(now, count - 1 - i);
    const short = d.toLocaleDateString(undefined, days === 365 ? { month: "short" } : { day: "numeric", month: "short" });
    const name = days === 365 ? d.toLocaleDateString(undefined, { month: "long", year: "numeric" }) : days === 90 ? `Week from ${short}` : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
    return { key: d.toDateString(), label: short, name, parts: [0, 0] };
  });
  return { columns, of: (d) => start(d).toDateString() };
}

export function SentChart({ went, days, pieces }: { went: [number, 0 | 1][]; days: keyof typeof WORDS; pieces: string }) {
  const [columns, setColumns] = useState<Column[] | null>(null); // made after mount: where a day ends is known in the browser
  useEffect(() => {
    const { columns: out, of } = columnsOf(days);
    const at = new Map(out.map((c) => [c.key, c]));
    for (const [minute, answered] of went) {
      const c = at.get(of(new Date(minute * 60_000)));
      if (c) c.parts[answered ? 0 : 1]++;
    }
    setColumns(out);
  }, [went, days]);
  const w = WORDS[days];
  return <Columns columns={columns} series={["Answered", "No answer so far"]} head={w.head} every={w.every} what={`${pieces} sent ${w.what}: ${went.length} in all.`} />;
}
