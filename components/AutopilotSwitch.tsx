"use client";

import { useState, useTransition } from "react";
import { enableAutopilotAction, setAutomationAction } from "@/app/actions";
import { Spinner } from "./ui";
import { whyNot } from "./why-not";

export type AutopilotState = { auto: boolean; paused: boolean; stopped: boolean; note: string; scheduled: number };

/**
 * The one control for the whole pipeline: on, the autopilot writes, approves and schedules new emails
 * by itself; paused, nothing new goes out until you resume. Dark for the sidebar, light elsewhere.
 */
export function AutopilotSwitch({ state, dark = false, compact = false }: { state: AutopilotState; dark?: boolean; compact?: boolean }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  // which button started the work (the switch, or "pause and cancel"): only that one shows the wheel
  const [busyKey, setBusyKey] = useState<"switch" | "cancel" | null>(null);
  if (!pending && busyKey !== null) setBusyKey(null); // the transition has ended: forget it
  const busy = (key: "switch" | "cancel") => pending && busyKey === key;
  const on = state.auto && !state.paused;
  const run = (key: "switch" | "cancel", fn: () => Promise<string>) => {
    setBusyKey(key);
    start(async () => {
      try {
        setNote(await fn());
      } catch (e) {
        setNote(whyNot(e));
      }
    });
  };

  // ColdDoor's owner stopped everything automatic (Admin): there's nothing to switch here until that ends
  if (state.stopped)
    return (
      <div title="ColdDoor's owner stopped everything automatic. Approved emails wait.">
        <p className={`flex items-center gap-2 text-sm font-semibold ${dark ? "text-white/90" : "text-ink"}`}>
          <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" /> Stopped for everyone
        </p>
        <p className={`mt-1.5 text-[12px] ${dark ? "pl-4 text-white/65" : "text-muted"}`}>By ColdDoor&apos;s owner. Approved emails wait.</p>
      </div>
    );

  const tone = dark
    ? { text: "text-white/85", muted: "text-white/65", btn: "border-white/15 bg-white/10 text-white hover:bg-white/15", ghost: "text-white/60 hover:text-white" }
    : { text: "text-ink", muted: "text-muted", btn: "btn btn-sm", ghost: "text-xs font-semibold text-red-700 hover:underline" };
  const dot = on ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" : state.paused ? "bg-amber-400" : "bg-white/30";
  const label = on ? "Autopilot on" : state.paused ? "Autopilot paused" : "Autopilot off";
  const about = on
    ? "Finds matches, writes, approves and plans emails by itself."
    : state.paused
      ? state.note
        ? `Paused: ${state.note}.`
        : "Nothing new goes out until you resume."
      : "Emails wait in To review for you.";

  // the sidebar's version: status and its button on one line, one quiet line below
  if (compact)
    return (
      <div>
        <div className="flex items-center gap-2" title={about}>
          <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-white/90">{label}</span>
          <button
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-2.5 text-[12.5px] font-semibold text-white transition duration-200 hover:-translate-y-px hover:border-white/30 hover:bg-white/[0.18] hover:shadow-[0_6px_16px_-8px_rgba(165,243,252,0.6)] active:translate-y-0 disabled:opacity-60"
            disabled={pending}
            aria-busy={busy("switch") || undefined}
            onClick={() => run("switch", () => (on ? setAutomationAction(true) : state.auto ? setAutomationAction(false) : enableAutopilotAction()))}
          >
            {busy("switch") && <Spinner />}
            {on ? "Pause" : state.paused ? "Resume" : "Turn on"}
          </button>
        </div>
        <p className="mt-1.5 truncate pl-4 text-[12px] text-white/65" title={about}>
          {on && state.scheduled > 0 ? (
            <>
              {state.scheduled} planned ·{" "}
              <button
                className="inline-flex items-center gap-1 font-semibold text-white/60 transition hover:text-white"
                disabled={pending}
                aria-busy={busy("cancel") || undefined}
                onClick={() => {
                  if (window.confirm(`Pause and take back the ${state.scheduled} planned email${state.scheduled === 1 ? "" : "s"} that haven't gone out yet? They move back to Approved.`))
                    run("cancel", () => setAutomationAction(true, true));
                }}
              >
                {busy("cancel") && <Spinner />}
                take back
              </button>
            </>
          ) : on ? (
            "Writing and planning on its own"
          ) : state.paused ? (
            state.note ? `Paused: ${state.note}` : "Nothing new goes out"
          ) : (
            "You review each email"
          )}
        </p>
        {note && <p role="status" className="mt-1.5 pl-4 text-[12px] text-white/65">{note}</p>}
      </div>
    );

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className={`h-2 w-2 shrink-0 rounded-full ${dark ? dot : on ? "bg-emerald-500" : state.paused ? "bg-amber-500" : "bg-faint"}`} />
        <span className={`text-sm font-semibold ${tone.text}`}>{on ? "Autopilot on" : state.paused ? "Autopilot paused" : "Autopilot off"}</span>
      </div>
      <p className={`text-xs ${tone.muted}`}>
        {on
          ? "Finds matches, writes, approves and schedules emails by itself."
          : state.paused
            ? state.note
              ? `${state.note.charAt(0).toUpperCase()}${state.note.slice(1)}.`
              : "Nothing new goes out until you resume."
            : "Emails wait in To review for you."}
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {on ? (
          <button
            className={dark ? `inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${tone.btn}` : tone.btn}
            disabled={pending}
            aria-busy={busy("switch") || undefined}
            onClick={() => run("switch", () => setAutomationAction(true))}
          >
            {busy("switch") && <Spinner />}
            Pause
          </button>
        ) : (
          <button
            className={dark ? `inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${tone.btn}` : "btn btn-sm btn-primary"}
            disabled={pending}
            aria-busy={busy("switch") || undefined}
            onClick={() => run("switch", () => (state.auto ? setAutomationAction(false) : enableAutopilotAction()))}
          >
            {busy("switch") && <Spinner />}
            {state.paused ? "Resume" : "Turn on"}
          </button>
        )}
        {on && state.scheduled > 0 && (
          <button
            className={`inline-flex items-center gap-1.5 ${dark ? `text-xs font-semibold ${tone.ghost}` : tone.ghost}`}
            disabled={pending}
            aria-busy={busy("cancel") || undefined}
            onClick={() => {
              if (window.confirm(`Pause and take back the ${state.scheduled} planned email${state.scheduled === 1 ? "" : "s"} that haven't gone out yet? They move back to Approved.`))
                run("cancel", () => setAutomationAction(true, true));
            }}
          >
            {busy("cancel") && <Spinner />}
            Pause and cancel {state.scheduled} scheduled
          </button>
        )}
      </div>
      {note && <p role="status" className={`text-xs ${tone.muted}`}>{note}</p>}
    </div>
  );
}
