"use client";

import { useActionState, useState, useTransition } from "react";
import { createFreelanceWorkspaceAction, setWorkspaceAutoOpenAction } from "@/app/actions";
import { Icon, Spinner } from "./ui";

/** The chooser's "Set up Freelance & Contractor": a name and the kind of business, then its own workspace. */
export function NewFreelanceWorkspace({ first, defaultName }: { first: boolean; defaultName: string }) {
  const [open, setOpen] = useState(first);
  const [message, action, pending] = useActionState(createFreelanceWorkspaceAction, null);
  if (!open)
    return (
      <button type="button" className="btn btn-light w-full" onClick={() => setOpen(true)}>
        <Icon name="plus" className="h-4 w-4" />
        Add another freelance workspace
      </button>
    );
  return (
    <form action={action} className="space-y-3">
      <label className="block">
        <span className="mb-1 block text-[13px] font-semibold text-white/70">Name (you, or your business)</span>
        <input name="name" required maxLength={80} defaultValue={defaultName} className="input border-white/15 bg-white/[0.06] text-white placeholder:text-white/35" placeholder="e.g. Your Studio" />
      </label>
      <p className="text-[12.5px] leading-relaxed text-white/50">
        It gets its own database: its own profile, sender email, AI keys, opportunities, proposals and clients. Nothing from Regular Jobs is copied into it, and
        nothing in it touches your job search.
      </p>
      {message && <p className="text-sm text-rose-300">{message}</p>}
      <button className="btn btn-light w-full" disabled={pending} aria-busy={pending || undefined}>
        {pending && <Spinner />}
        {pending ? "Setting it up (a few seconds)…" : "Set up Freelance & Contractor"}
      </button>
    </form>
  );
}

/** "Open my last workspace straight away" (this browser only). */
export function AutoOpenSwitch({ on }: { on: boolean }) {
  const [value, setValue] = useState(on);
  const [pending, start] = useTransition();
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-white/60">
      <input
        type="checkbox"
        className="accent-[#a594ff]"
        checked={value}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.checked;
          setValue(next);
          start(() => setWorkspaceAutoOpenAction(next).catch(() => setValue(!next)));
        }}
      />
      Next time, open the workspace I was in straight away (you can always switch from the menu)
    </label>
  );
}

/** The same switch on a light page (Settings). */
export function AutoOpenSwitchLight({ on }: { on: boolean }) {
  const [value, setValue] = useState(on);
  const [pending, start] = useTransition();
  return (
    <label className="flex cursor-pointer items-start gap-2 text-sm text-muted">
      <input
        type="checkbox"
        className="mt-0.5 accent-brand-600"
        checked={value}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.checked;
          setValue(next);
          start(() => setWorkspaceAutoOpenAction(next).catch(() => setValue(!next)));
        }}
      />
      After signing in, open the workspace I was in straight away (instead of asking)
    </label>
  );
}
