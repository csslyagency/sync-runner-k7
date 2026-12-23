"use client";

import { useState } from "react";
import { createWorkspaceAction, setWorkspaceAutoOpenAction } from "@/app/actions";
import { KeepForm } from "./KeepForm";
import { Icon, Spinner } from "./ui";
import { useAnswer, usePress } from "./press";

const WORDS = {
  contractor: { set: "Set up Contractor", another: "Add another workspace", label: "Name (usually yours)", placeholder: "e.g. Your name" },
  freelance: { set: "Set up Freelance", another: "Add another workspace", label: "Name (you, or your business)", placeholder: "e.g. Your Studio" },
} as const;

/** The chooser's "Set up Contractor" and "Set up Freelance": a name, then its own workspace. */
export function NewWorkspace({ mode, first, open: startOpen, defaultName }: { mode: "contractor" | "freelance"; first: boolean; open: boolean; defaultName: string }) {
  const [open, setOpen] = useState(startOpen);
  const [message, action, pending] = useAnswer(createWorkspaceAction.bind(null, mode));
  const w = WORDS[mode];
  if (!open)
    return (
      <button type="button" className={`btn w-full ${first ? "btn-light" : "border-white/15 bg-white/[0.06] text-white hover:bg-white/[0.1]"}`} aria-label={first ? undefined : `${w.another}: ${mode === "contractor" ? "Contractor" : "Freelance"}`} onClick={() => setOpen(true)}>
        <Icon name="plus" className="h-4 w-4" />
        {first ? w.set : w.another}
      </button>
    );
  return (
    <KeepForm action={action} className="space-y-3">
      <label className="block">
        <span className="mb-1 block text-[13px] font-semibold text-white/70">{w.label}</span>
        <input name="name" required maxLength={80} defaultValue={defaultName} autoFocus={!startOpen} className="input border-white/15 bg-white/[0.06] text-white placeholder:text-white/60" placeholder={w.placeholder} />
      </label>
      <p className="text-[12.5px] leading-relaxed text-white/65">
        It gets its own database: its own profile, sender email, AI keys, opportunities, {mode === "contractor" ? "applications" : "proposals"} and clients. Nothing is copied into it, and nothing in it
        touches your other workspaces.
      </p>
      {message && <p className="text-sm text-rose-300">{message}</p>}
      <button className="btn btn-light w-full" disabled={pending} aria-busy={pending || undefined}>
        {pending && <Spinner />}
        {pending ? "Setting it up (a few seconds)…" : w.set}
      </button>
    </KeepForm>
  );
}

/** "Open my last workspace straight away" (this browser only). */
export function AutoOpenSwitch({ on, light = false }: { on: boolean; light?: boolean }) {
  const [value, setValue] = useState(on);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, press] = usePress(setProblem);
  return (
    <label className={light ? "flex cursor-pointer flex-wrap items-start gap-2 text-sm text-muted" : "inline-flex cursor-pointer flex-wrap items-center gap-2 text-[13px] text-white/60"}>
      <input
        type="checkbox"
        className={light ? "mt-0.5 accent-brand-600" : "accent-[#a594ff]"}
        checked={value}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.checked;
          setValue(next);
          press(() => setWorkspaceAutoOpenAction(next), () => setValue(!next));
        }}
      />
      <span className="flex-1">{light ? "After signing in, open the workspace I was in straight away (instead of asking)" : "Next time, open the workspace I was in straight away (you can always switch from the menu)"}</span>
      {problem && (
        <span role="alert" className={`w-full ${light ? "text-red-700" : "text-rose-300"}`}>
          {problem}
        </span>
      )}
    </label>
  );
}
