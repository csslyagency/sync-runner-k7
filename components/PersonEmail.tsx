"use client";

import { useState, useTransition } from "react";
import { setPersonEmailAction } from "@/app/actions";
import { Spinner } from "./ui";
import { whyNot } from "./why-not";

/** Lets you correct or confirm a founder's email (e.g. after checking LinkedIn). */
export function PersonEmail({ personId, email, isGuess }: { personId: number; email: string | null; isGuess: boolean }) {
  const [value, setValue] = useState(email ?? "");
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const save = (address: string) =>
    start(async () => {
      setProblem(null);
      try {
        await setPersonEmailAction(personId, address, "verified");
        setEditing(false);
      } catch (e) {
        setProblem(whyNot(e));
      }
    });
  const why = problem && (
    <span role="status" className="text-xs text-red-700">
      {problem}
    </span>
  );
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
            onClick={() => save(email)}
          >
            {pending && <Spinner />}
            I checked it, mark verified
          </button>
        )}
        {why}
      </span>
    );
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <input aria-label="Email address" className="input w-full max-w-xs font-mono sm:text-xs" value={value} onChange={(e) => setValue(e.target.value)} placeholder="name@company.com" />
      <button
        className="btn py-1"
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={() => save(value)}
      >
        {pending && <Spinner />}
        Save
      </button>
      <button className="btn btn-ghost py-1" onClick={() => setEditing(false)}>
        Cancel
      </button>
      {why}
    </span>
  );
}
