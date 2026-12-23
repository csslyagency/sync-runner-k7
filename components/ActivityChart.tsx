"use client";

import { useEffect, useState } from "react";
import { Columns, Ranges, type Column } from "./Columns";

/** Emails sent per day (first emails and follow-ups stacked), by the reader's own days. Times come as minutes since 1970. */
const RANGES = [
  { id: 7, label: "7 days" },
  { id: 30, label: "30 days" },
  { id: 60, label: "60 days" },
] as const;

export function ActivityChart({ first, followup, replies }: { first: number[]; followup: number[]; replies: number[] }) {
  const [range, setRange] = useState<(typeof RANGES)[number]["id"]>(30);
  const [days, setDays] = useState<Column[] | null>(null); // made after mount: where a day ends is known in the browser
  useEffect(() => {
    const today = new Date();
    const out: Column[] = [];
    const at = new Map<string, Column>();
    for (let i = range - 1; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const day: Column = {
        key: d.toDateString(),
        label: d.toLocaleDateString(undefined, { day: "numeric", month: "short" }),
        name: d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }),
        parts: [0, 0],
        aside: 0,
      };
      out.push(day);
      at.set(day.key, day);
    }
    const dayOf = (minute: number) => at.get(new Date(minute * 60_000).toDateString());
    first.forEach((m) => dayOf(m)?.parts && dayOf(m)!.parts[0]++);
    followup.forEach((m) => dayOf(m)?.parts && dayOf(m)!.parts[1]++);
    replies.forEach((m) => {
      const day = dayOf(m);
      if (day) day.aside = (day.aside ?? 0) + 1;
    });
    setDays(out);
  }, [first, followup, replies, range]);
  const sent = (days ?? []).reduce((sum, d) => sum + d.parts[0] + d.parts[1], 0);
  return (
    <div className="space-y-3">
      <Ranges items={RANGES} now={range} pick={setRange} />
      <Columns
        columns={days}
        series={["First emails", "Follow-ups"]}
        aside="Replies"
        head="Day"
        every={range === 7 ? 1 : range === 30 ? 7 : 14}
        what={`Emails sent per day in the last ${range} days: ${sent} in all.`}
      />
      {days && sent === 0 && <p className="text-sm text-muted">Nothing sent in the last {range} days yet.</p>}
    </div>
  );
}
