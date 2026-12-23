"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Spinner } from "./ui";
import { whyNot } from "./why-not";

interface Run {
  id: number;
  status: "running" | "done" | "failed";
  message: string | null;
  log: string;
}

/**
 * Starts a background job through a server action, then follows its log until it
 * finishes and refreshes the page. Works for refresh, scoring, drafting and sending.
 */
export function RunButton({
  action,
  label,
  busyLabel,
  primary,
  confirmText,
  disabled,
  title,
  icon,
  small,
  block,
  stretch,
  variant,
}: {
  action: () => Promise<number | { error: string }>;
  label: string;
  busyLabel?: string;
  primary?: boolean;
  confirmText?: string;
  disabled?: boolean;
  title?: string;
  icon?: ReactNode;
  small?: boolean;
  block?: boolean;
  stretch?: boolean; // full width on phones, normal from the sm breakpoint
  variant?: "light" | "glass"; // for dark surfaces (the Matches banner)
}) {
  const router = useRouter();
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => void (timer.current && clearInterval(timer.current)), []);

  async function start() {
    if (confirmText && !window.confirm(confirmText)) return;
    setError(null);
    setStarting(true);
    try {
      const started = await action();
      if (typeof started !== "number") {
        setError(started.error);
        return;
      }
      const id = started;
      setRun({ id, status: "running", message: null, log: "" });
      timer.current = setInterval(async () => {
        const res = await fetch(`/api/runs?id=${id}`, { cache: "no-store" });
        if (!res.ok) return;
        const r = (await res.json()) as Run;
        setRun(r);
        if (r.status !== "running") {
          if (timer.current) clearInterval(timer.current);
          router.refresh();
        }
      }, 1500);
    } catch (e) {
      setError(whyNot(e));
    } finally {
      setStarting(false);
    }
  }

  const running = starting || run?.status === "running";
  const lastLine = run?.log.trim().split("\n").pop()?.replace(/^\d\d:\d\d:\d\d /, "");

  return (
    <div className={`${block ? "flex w-full" : stretch ? "flex w-full items-stretch sm:inline-flex sm:w-auto sm:items-start" : "inline-flex items-start"} flex-col gap-1`}>
      <button
        type="button"
        className={`btn ${variant === "light" ? "btn-light" : variant === "glass" ? "btn-glass" : primary ? "btn-primary" : ""} ${small ? "btn-sm" : ""} ${block ? "w-full" : stretch ? "w-full sm:w-auto" : ""}`}
        onClick={start}
        disabled={disabled || running}
        aria-busy={running || undefined}
        title={title}
      >
        {running ? <Spinner /> : icon}
        {running ? busyLabel ?? "Working…" : label}
      </button>
      {(run || error) && (
        <div className={`max-w-md text-xs ${variant ? "text-white/70" : "text-muted"}`}>
          {error && <span role="alert" className="text-red-700">{error}</span>}
          {run?.status === "running" && lastLine && <span>{lastLine}</span>}
          {run && run.status !== "running" && (
            <span className={run.status === "failed" ? "text-red-700" : "text-emerald-700"}>
              {run.status === "failed" ? "Failed: " : "✓ "}
              {run.message}
            </span>
          )}
          {run?.log && (
            <button type="button" className="ml-2 underline" onClick={() => setShowLog((v) => !v)}>
              {showLog ? "hide log" : "log"}
            </button>
          )}
          {showLog && run?.log && <pre className="mt-1 max-h-48 overflow-auto rounded-xl bg-ink p-2.5 text-[12px] leading-snug text-stone-100">{run.log}</pre>}
        </div>
      )}
    </div>
  );
}
