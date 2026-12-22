"use client";

import { useActionState, useState, useTransition } from "react";
import { archiveWorkspaceAction, renameWorkspaceAction } from "@/app/actions";
import { Spinner } from "./ui";

/** The freelance workspace's name and kind of business (its owner). */
export function WorkspaceNameForm({ name, profileType }: { name: string; profileType: string | null }) {
  const [message, action, pending] = useActionState(renameWorkspaceAction, null);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
      <label className="block">
        <span className="label">Workspace name</span>
        <input name="name" defaultValue={name} required maxLength={80} className="input" />
      </label>
      <button className="btn" disabled={pending} aria-busy={pending || undefined}>
        {pending && <Spinner />}
        Save
      </button>
      {message && <p className={`text-sm sm:col-span-2 ${message === "Saved." ? "text-emerald-700" : "text-red-700"}`}>{message}</p>}
    </form>
  );
}

/** Archive: the workspace closes and its automation stops; its data is kept. */
export function ArchiveWorkspace({ name }: { name: string }) {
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
        <button type="button" className="btn btn-sm" disabled={pending} onClick={() => start(() => archiveWorkspaceAction())}>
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
