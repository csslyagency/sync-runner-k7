"use client";

import { useState, useTransition } from "react";
import { setPersonEmailAction } from "@/app/actions";
import { Spinner } from "./ui";

/** Lets you correct or confirm a founder's email (e.g. after checking LinkedIn). */
export function PersonEmail({ personId, email, isGuess }: { personId: number; email: string | null; isGuess: boolean }) {
  const [value, setValue] = useState(email ?? "");
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  if (!editing)
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        {email ? <span className="font-mono text-xs">{email}</span> : <span className="text-xs text-stone-400">no email</span>}
        <button className="text-xs text-brand-600 hover:underline" onClick={() => setEditing(true)}>
          {email ? "edit" : "add"}
        </button>
        {isGuess && email && (
          <button
            className="inline-flex items-center gap-1.5 text-xs text-emerald-700 hover:underline"
            disabled={pending}
            aria-busy={pending || undefined}
            onClick={() => start(() => setPersonEmailAction(personId, email, "verified"))}
          >
            {pending && <Spinner />}
            I checked it, mark verified
          </button>
        )}
      </span>
    );
  return (
    <span className="inline-flex items-center gap-2">
      <input className="input w-full max-w-xs font-mono sm:text-xs" value={value} onChange={(e) => setValue(e.target.value)} placeholder="name@company.com" />
      <button
        className="btn py-1"
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={() =>
          start(async () => {
            await setPersonEmailAction(personId, value, "verified");
            setEditing(false);
          })
        }
      >
        {pending && <Spinner />}
        Save
      </button>
      <button className="btn btn-ghost py-1" onClick={() => setEditing(false)}>
        Cancel
      </button>
    </span>
  );
}
