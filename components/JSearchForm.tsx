"use client";

import { useActionState } from "react";
import { connectJSearchAction, removeJSearchKeyAction, searchJSearchNowAction } from "@/app/actions";
import { ServerButton } from "./Connections";
import { PasswordInput } from "./PasswordInput";
import { Select } from "./Select";
import { Spinner } from "./ui";
import { useHere } from "./workspace-here";

/** Google for Jobs (JSearch) in a workspace of client work: what to search for, and its own RapidAPI key. */
export function JSearchForm({
  connected,
  words,
  defaultWords,
  turns,
  country,
  countries,
}: {
  connected: boolean;
  words: string;
  defaultWords: string;
  turns: string[];
  country: string;
  countries: [string, string][];
}) {
  const here = useHere();
  const [message, action, pending] = useActionState(connectJSearchAction.bind(null, here.id), null);
  const ok = Boolean(message && /^(Connected|Saved|Key saved)/.test(message));
  return (
    <div className="space-y-3">
      <form action={action} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-[1fr_13rem]">
          <label className="block space-y-1 text-sm">
            <span className="font-medium">What to search for</span>
            <textarea name="words" rows={2} defaultValue={words} placeholder={turns.length > 1 ? turns.slice(0, 2).join("\n") : defaultWords} className="input" />
            <span className="block text-xs text-muted">
              One or two job titles, one per line. With one line it searches twice: all roles, then remote ones only.{" "}
              {turns.length > 1
                ? `Empty: what you look for takes turns, two searches at a time, each at least every 3 days (${turns.slice(0, 3).join(", ")}${turns.length > 3 ? ` and ${turns.length - 3} more` : ""}).`
                : `Empty uses “${defaultWords}” from your profile.`}
            </span>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Country</span>
            <Select name="country" defaultValue={country} className="input">
              {countries.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <PasswordInput
          name="api_key"
          placeholder={connected ? "Paste a new key to replace it (optional)" : "Paste your RapidAPI key (X-RapidAPI-Key)"}
          className="font-mono"
          ariaLabel="RapidAPI key for JSearch"
        />
        <button className="btn" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          {pending ? "Checking and searching…" : connected ? "Save" : "Connect and search"}
        </button>
        {message && <p className={`text-xs ${ok ? "text-emerald-700" : "text-red-700"}`}>{message}</p>}
      </form>
      {connected && (
        <div className="flex flex-wrap items-start gap-2">
          <ServerButton action={() => searchJSearchNowAction(here.id)} label="Search now (2 requests)" busy="Searching…" className="btn btn-sm" />
          <ServerButton
            action={() => removeJSearchKeyAction(here.id)}
            label="Remove key"
            className="btn btn-sm btn-ghost btn-danger"
            confirmText="Remove the JSearch key? Nothing more is searched; roles already found stay."
          />
        </div>
      )}
    </div>
  );
}
