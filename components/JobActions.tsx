"use client";

import { useState } from "react";
import { setJobMarkAction } from "@/app/actions";
import type { JobMark } from "@/lib/jobs";
import { useRefreshSoon } from "./refresh-soon";
import { Icon, Spinner } from "./ui";
import { usePress } from "./press";
import { tellApplied } from "./tell-extension";
import { useWho } from "./workspace-here";

/** What was said about a job: shown at once, and set again when the server says something else (so "Outcome" appears once a job was marked applied, without a reload). */
function useMark(mark: JobMark | null) {
  const [state, setState] = useState<JobMark | null>(mark);
  const [said, setSaid] = useState(mark);
  if (said !== mark) {
    setSaid(mark);
    setState(mark);
  }
  return [state, setState] as const;
}

/** Save / Applied / Hide for one job. Optimistic: the button flips at once, the server catches up. */
export function JobActions({ jobId, mark, compact }: { jobId: number; mark: JobMark | null; compact?: boolean }) {
  const [state, setState] = useMark(mark);
  const [pending, press] = usePress();
  const refreshSoon = useRefreshSoon();
  const who = useWho();
  // the button that was pressed shows the wheel until the server has saved (the others stay disabled)
  const [busyKey, setBusyKey] = useState<"save" | "applied" | "hide" | null>(null);
  if (!pending && busyKey !== null) setBusyKey(null); // the transition has ended: forget it
  const busy = (key: "save" | "applied" | "hide") => pending && busyKey === key;
  const set = (key: "save" | "applied" | "hide", next: JobMark | null) => {
    const prev = state;
    setState(next);
    setBusyKey(key);
    press(
      async () => {
        await setJobMarkAction(jobId, next);
        if (key === "applied") tellApplied(jobId, 0, next === "applied", who);
        refreshSoon();
      },
      () => setState(prev),
    );
  };
  const applied = state === "applied" || state === "interview" || state === "offer" || state === "rejected";
  const sm = compact ? "btn-sm" : "";
  return (
    <>
      <button type="button" className={`btn w-full px-2 sm:w-auto sm:px-4 ${sm} ${state === "saved" ? "border-brand-200 bg-brand-50 text-brand-700" : ""}`} disabled={busy("save")} aria-busy={busy("save") || undefined} onClick={() => set("save", state === "saved" ? null : "saved")}>
        {busy("save") ? <Spinner /> : <Icon name={state === "saved" ? "check" : "plus"} className="h-3.5 w-3.5" />}
        {state === "saved" ? "Saved" : "Save"}
      </button>
      <button type="button" className={`btn w-full px-2 sm:w-auto sm:px-4 ${sm} ${applied ? "border-emerald-200 bg-emerald-50 text-emerald-700" : ""}`} disabled={busy("applied")} aria-busy={busy("applied") || undefined} onClick={() => set("applied", applied ? null : "applied")}>
        {busy("applied") && <Spinner />}
        {applied ? "Applied ✓" : <><span className="sm:hidden">I applied</span><span className="hidden sm:inline">Mark applied</span></>}
      </button>
      {state !== "hidden" ? (
        <button type="button" className={`btn btn-ghost w-full px-2 sm:w-auto sm:px-4 ${sm} text-muted`} disabled={busy("hide")} aria-busy={busy("hide") || undefined} onClick={() => set("hide", "hidden")} title="Hide this job from the list">
          {busy("hide") && <Spinner />}
          Hide
        </button>
      ) : (
        <button type="button" className={`btn btn-ghost w-full px-2 sm:w-auto sm:px-4 ${sm}`} disabled={busy("hide")} aria-busy={busy("hide") || undefined} onClick={() => set("hide", null)}>
          {busy("hide") && <Spinner />}
          Unhide
        </button>
      )}
    </>
  );
}

/** Outcome after applying: interview, offer, rejected. Nothing is drawn before that. */
export function OutcomeButtons({ jobId, mark }: { jobId: number; mark: JobMark | null }) {
  const [state, setState] = useMark(mark);
  const [pending, press] = usePress();
  const refreshSoon = useRefreshSoon();
  const [busyKey, setBusyKey] = useState<string | null>(null); // the outcome that was pressed shows the wheel
  if (!pending && busyKey !== null) setBusyKey(null); // the transition has ended: forget it
  if (!state || !["applied", "interview", "offer", "rejected"].includes(state)) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5">
      <span className="text-xs text-muted">Outcome:</span>
      {(["interview", "offer", "rejected"] as const).map((o) => (
        <button
          key={o}
          type="button"
          className={`btn btn-sm ${state === o ? "btn-primary" : ""}`}
          disabled={pending}
          aria-busy={(pending && busyKey === o) || undefined}
          onClick={() => {
            const next = state === o ? "applied" : o;
            setState(next);
            setBusyKey(o);
            press(() => setJobMarkAction(jobId, next).then(refreshSoon), () => setState(state));
          }}
        >
          {pending && busyKey === o && <Spinner />}
          {o === "interview" ? "Interview" : o === "offer" ? "Offer" : "Rejected"}
        </button>
      ))}
    </div>
  );
}
