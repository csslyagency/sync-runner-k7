"use client";

import { useState } from "react";
import { markInboxJobAction } from "@/app/actions";
import type { InboxJob } from "@/lib/linkedin-alerts";
import { LocalTime } from "./Connections";
import { Icon } from "./ui";
import { usePress } from "./press";

function Row({ j }: { j: InboxJob }) {
  const [status, setStatus] = useState(j.status);
  const [, press] = usePress();
  if (status === "hidden") return null;
  const set = (next: "applied" | "hidden" | null) => {
    setStatus(next);
    press(() => markInboxJobAction(j.id, next), () => setStatus(status));
  };
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{j.title}</p>
        {j.check && <p className="text-xs text-amber-800">Check first: {j.check}</p>}
        <p className="truncate text-xs text-muted">
          {[j.company, j.location].filter(Boolean).join(" · ")} · in your alert <LocalTime iso={j.seen_at} />
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <a className="btn btn-sm btn-primary" href={j.url} target="_blank" rel="noreferrer">
          Open on LinkedIn <Icon name="external" className="h-3 w-3" />
        </a>
        <button type="button" className={`btn btn-sm ${status === "applied" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : ""}`} onClick={() => set(status === "applied" ? null : "applied")}>
          {status === "applied" ? "Applied ✓" : "Applied"}
        </button>
        <button type="button" className="btn btn-sm btn-ghost text-muted" onClick={() => set("hidden")}>
          Hide
        </button>
      </div>
    </li>
  );
}

/** Jobs from your LinkedIn job-alert emails, newest first; the ones that aren't for you are folded away, each with why. */
export function InboxJobs({ jobs }: { jobs: InboxJob[] }) {
  const out = jobs.filter((j) => j.out);
  return (
    <>
      <ul className="divide-y divide-line">
        {jobs
          .filter((j) => !j.out)
          .map((j) => (
            <Row key={j.id} j={j} />
          ))}
      </ul>
      {out.length > 0 && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-muted">
            {out.length} more {out.length === 1 ? "isn't" : "aren't"} for you by your preferences
          </summary>
          <ul className="mt-2 space-y-1.5">
            {out.map((j) => (
              <li key={j.id}>
                <a className="font-medium text-ink hover:text-brand-700" href={j.url} target="_blank" rel="noreferrer">
                  {j.title}
                </a>
                <span className="text-muted">
                  {j.company ? ` · ${j.company}` : ""}: {j.out}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
