"use client";

import { useActionState, useState, useTransition } from "react";
import { archiveWorkspaceAction, renameWorkspaceAction, saveKindsAction, setWorkspaceModeAction } from "@/app/actions";
import { CLASS_LABEL, FREELANCE_CLASSES, type OpportunityClass } from "@/lib/freelance/classify";
import { MODES, type WorkspaceMode } from "@/lib/workspace-types";
import { KeepForm } from "./KeepForm";
import { Spinner } from "./ui";
import { useHere } from "./workspace-here";

const MODE_TEXT: Record<WorkspaceMode, { name: string; body: string }> = {
  contractor: { name: "Contractor", body: "Contracts, fixed-term, part-time, B2B, consulting and staff augmentation, applied for by one person from their own experience." },
  freelance: { name: "Freelance", body: "Projects, agency work and retainers, for a person, a team or a business with a portfolio." },
  combined: { name: "Both together", body: "Every kind in one list, as workspaces were before the two were apart." },
};

/** What the workspace is for (its owner). Changing it moves nothing: only what's looked for from now on, and the address. */
export function WorkspaceModeForm({ id, mode }: { id: number; mode: WorkspaceMode }) {
  const [message, action, pending] = useActionState(setWorkspaceModeAction.bind(null, id), null);
  const [chosen, setChosen] = useState<WorkspaceMode | null>(null); // not saved yet
  const picked = chosen ?? mode;
  return (
    <form action={action} onReset={() => setChosen(null)} className="space-y-3">
      <fieldset className="grid gap-2 lg:grid-cols-3">
        <legend className="sr-only">What this workspace is for</legend>
        {(Object.keys(MODE_TEXT) as WorkspaceMode[]).map((m) => (
          <label key={m} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${picked === m ? "border-brand-300 bg-brand-50/60" : "border-line hover:border-brand-200"}`}>
            <input type="radio" name="mode" value={m} defaultChecked={mode === m} onChange={() => setChosen(m)} className="mt-1 accent-brand-600" />
            <span>
              <span className="block text-sm font-semibold">{MODE_TEXT[m].name}</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-muted">{MODE_TEXT[m].body}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {picked !== mode && (
        <p className="text-sm text-muted">
          Everything already here stays here: listings, {MODES[mode].pieces}, clients and settings. From the next update it looks for the usual kinds of {MODE_TEXT[picked].name.toLowerCase()} work, and
          its pages move to a new address (old links still lead there).
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn" disabled={pending || picked === mode} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          Change it
        </button>
        {message && <p className="text-sm text-red-700">{message}</p>}
      </div>
    </form>
  );
}

/** The kinds of work it looks for: the usual ones of what it's for, or your own pick. */
export function KindsForm({ kinds }: { kinds: OpportunityClass[] }) {
  const here = useHere();
  const [message, action, pending] = useActionState(saveKindsAction.bind(null, here.id), null);
  return (
    <form action={action} className="space-y-3" key={kinds.join()}>
      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">Kinds of work to look for</legend>
        {FREELANCE_CLASSES.map((c) => (
          <label key={c} className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-sm transition hover:border-brand-200 has-[:checked]:border-brand-200 has-[:checked]:bg-brand-50 has-[:checked]:text-brand-700">
            <input type="checkbox" name="kind" value={c} defaultChecked={kinds.includes(c)} className="accent-brand-600" />
            {CLASS_LABEL[c]}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          Save kinds
        </button>
        {message && <p className={`text-sm ${message.startsWith("Saved") ? "text-emerald-700" : "text-red-700"}`}>{message}</p>}
      </div>
    </form>
  );
}

/** The workspace's name (its owner). */
export function WorkspaceNameForm({ id, name }: { id: number; name: string }) {
  const [message, action, pending] = useActionState(renameWorkspaceAction.bind(null, id), null);
  return (
    <KeepForm action={action} saved={!pending && Boolean(message?.startsWith("Saved"))} className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
      <label className="block">
        <span className="label">Workspace name</span>
        <input name="name" defaultValue={name} required maxLength={80} className="input" />
      </label>
      <button className="btn" disabled={pending} aria-busy={pending || undefined}>
        {pending && <Spinner />}
        Save
      </button>
      {message && <p className={`text-sm sm:col-span-2 ${message === "Saved." ? "text-emerald-700" : "text-red-700"}`}>{message}</p>}
    </KeepForm>
  );
}

/** Archive: the workspace closes and its automation stops; its data is kept. */
export function ArchiveWorkspace({ id, name }: { id: number; name: string }) {
  const [sure, setSure] = useState(false);
  const [pending, start] = useTransition();
  if (!sure)
    return (
      <button type="button" className="btn btn-sm" onClick={() => setSure(true)}>
        Archive this workspace…
      </button>
    );
  return (
    <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      <p>
        Archive <strong>{name}</strong>? It closes for everyone in it and its automation stops. Its data is kept (nothing is deleted), and your Regular Jobs workspace
        isn&apos;t touched.
      </p>
      <div className="flex gap-2">
        <button type="button" className="btn btn-sm" disabled={pending} onClick={() => start(() => archiveWorkspaceAction(id))}>
          {pending && <Spinner />}
          Yes, archive it
        </button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSure(false)}>
          Keep it
        </button>
      </div>
    </div>
  );
}
