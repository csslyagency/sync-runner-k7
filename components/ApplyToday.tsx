"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { addToApplyTodayAction, setJobMarkAction } from "@/app/actions";
import type { ApplyItem } from "@/lib/apply-list";
import type { JobMark } from "@/lib/jobs";
import { askExtension } from "./extension-bridge";
import { Avatar, Icon, Spinner } from "./ui";

const done = (m: JobMark | null) => m === "applied" || m === "interview" || m === "offer" || m === "rejected";

function Row({ item, onApplied, extReady }: { item: ApplyItem; onApplied: (delta: number) => void; extReady: boolean }) {
  const [mark, setMark] = useState<JobMark | null>(item.mark);
  const [pending, start] = useTransition();
  const [busyKey, setBusyKey] = useState<"applied" | "skip" | null>(null);
  if (!pending && busyKey !== null) setBusyKey(null);
  const set = (key: "applied" | "skip", next: JobMark | null) => {
    const prev = mark;
    setMark(next);
    setBusyKey(key);
    if (done(next) !== done(prev)) onApplied(done(next) ? 1 : -1);
    start(async () => {
      try {
        await setJobMarkAction(item.id, next);
      } catch {
        setMark(prev);
        if (done(next) !== done(prev)) onApplied(done(next) ? -1 : 1);
      }
    });
  };
  if (mark === "hidden") return null;
  const applied = done(mark);
  const score = Math.max(0, Math.min(100, item.score ?? 0));
  return (
    <li className={`-mx-2 flex flex-col gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-canvas sm:flex-row sm:items-center ${applied ? "opacity-70" : ""}`}>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {applied ? (
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
            <Icon name="check" className="h-4 w-4" />
          </span>
        ) : (
          <Avatar name={item.company} size={36} />
        )}
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-muted">
            {item.company}
            {item.place && <span className="text-faint"> · {item.place}</span>}
          </p>
          <Link href={`/jobs/${item.id}`} className={`block truncate text-[15px] font-semibold leading-snug hover:text-brand-700 ${applied ? "line-through decoration-emerald-500/60" : ""}`}>
            {item.title}
          </Link>
        </div>
        <span
          className={`ml-auto shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold tabular-nums sm:ml-2 ${
            score >= 80 ? "border-emerald-200 bg-emerald-50 text-emerald-700" : score >= 60 ? "border-amber-200 bg-amber-50 text-amber-700" : "border-stone-200 bg-stone-100 text-stone-600"
          }`}
        >
          {score}%
        </span>
      </div>
      <div className="grid shrink-0 grid-cols-3 gap-2 sm:flex sm:items-center">
        {item.apply ? (
          <a
            className="btn btn-sm btn-primary px-2 sm:px-3"
            href={item.apply}
            target="_blank"
            rel="noreferrer"
            title={extReady ? "Opens their application page; the ColdDoor extension fills it (you press Submit)" : "Opens their application page: click the ColdDoor extension there to fill it"}
            onClick={(e) => {
              if (!extReady || !item.apply) return; // a plain link
              e.preventDefault();
              const url = item.apply;
              // the extension opens it and fills the form when it appears; a plain tab if it doesn't answer
              void askExtension<{ ok?: boolean }>({ type: "colddoor-open", job: item.id, url }, 3000).then((r) => {
                if (!r?.ok) window.open(url, "_blank", "noopener");
              });
            }}
          >
            Apply <Icon name="external" className="h-3 w-3" />
          </a>
        ) : (
          <Link className="btn btn-sm btn-primary px-2 sm:px-3" href={`/jobs/${item.id}`}>
            Open
          </Link>
        )}
        <button
          type="button"
          className={`btn btn-sm px-2 sm:px-3 ${applied ? "border-emerald-200 bg-emerald-50 text-emerald-700" : ""}`}
          disabled={pending}
          aria-busy={(pending && busyKey === "applied") || undefined}
          onClick={() => set("applied", applied ? null : "applied")}
        >
          {pending && busyKey === "applied" && <Spinner />}
          {applied ? "Applied ✓" : "Applied"}
        </button>
        {!applied && (
          <button
            type="button"
            className="btn btn-sm btn-ghost px-2 text-muted sm:px-3"
            disabled={pending}
            aria-busy={(pending && busyKey === "skip") || undefined}
            onClick={() => set("skip", "hidden")}
            title="Not for you: hide this job"
          >
            {pending && busyKey === "skip" && <Spinner />}
            Skip
          </button>
        )}
      </div>
    </li>
  );
}

export function ApplyToday({ items, target, appliedToday, appliedTotal, extension }: { items: ApplyItem[]; target: number; appliedToday: number; appliedTotal: number; extension: boolean }) {
  const [today, setToday] = useState(appliedToday);
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const [extReady, setExtReady] = useState(false); // the extension is in this browser and connected
  useEffect(() => {
    if (!extension) return;
    let live = true;
    void askExtension<{ installed?: boolean; connected?: boolean }>({ type: "colddoor-ping" }, 2500).then((p) => live && setExtReady(Boolean(p?.installed && p.connected)));
    return () => {
      live = false;
    };
  }, [extension]);
  const share = target > 0 ? Math.min(1, today / target) : 0;
  const more = () =>
    start(async () => {
      const n = await addToApplyTodayAction(5);
      setNote(n ? null : "No more fresh roles to add right now. New ones arrive with every hourly refresh.");
    });
  return (
    <section className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Apply today</h2>
          <p className="mt-0.5 text-sm text-muted">Your best-fit open roles, one per company, saved jobs first. Picked once a day.</p>
        </div>
        <div className="w-full sm:w-auto sm:min-w-[10rem] sm:text-right">
          <p className="text-sm">
            <span className="text-xl font-semibold tabular-nums">{today}</span>
            <span className="text-muted"> of {target} applied today</span>
          </p>
          <div className="mt-1.5 h-1.5 rounded-full bg-[#cce3fd]">
            <div className="h-1.5 rounded-full bg-[#257de0] transition-all" style={{ width: `${Math.round(share * 100)}%` }} />
          </div>
          <p className="mt-1 text-[11px] text-faint">{(() => {
            const n = appliedTotal + (today - appliedToday);
            return `${n} application${n === 1 ? "" : "s"} in all`;
          })()}</p>
        </div>
      </div>

      {!extension && (
        <Link href="/settings#extension" className="mt-4 flex items-center gap-3 rounded-xl border border-brand-100 bg-brand-50/60 px-3.5 py-2.5 text-sm transition hover:border-brand-200">
          <Icon name="bolt" className="h-4 w-4 shrink-0 text-brand-600" />
          <span className="min-w-0 flex-1">
            <span className="font-medium">Fill these forms in seconds:</span> set up the free browser extension.
          </span>
          <Icon name="chevron" className="h-4 w-4 shrink-0 text-brand-600" />
        </Link>
      )}

      {items.length ? (
        <ul className="mt-3 divide-y divide-line">
          {items.map((it) => (
            <Row key={it.id} item={it} extReady={extReady} onApplied={(d) => setToday((t) => Math.max(0, t + d))} />
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-muted">No fresh roles to suggest right now. New ones arrive with every hourly refresh; the Jobs page has everything.</p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-sm" disabled={pending} aria-busy={pending || undefined} onClick={more}>
          {pending ? <Spinner /> : <Icon name="plus" className="h-3.5 w-3.5" />}
          Add 5 more
        </button>
        <Link href="/jobs" className="btn btn-sm btn-ghost">
          All jobs
        </Link>
        <Link href="/settings#extension" className="btn btn-sm btn-ghost text-muted">
          How many a day
        </Link>
        {note && <p className="w-full text-xs text-muted">{note}</p>}
      </div>
    </section>
  );
}
