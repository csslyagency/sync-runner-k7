"use client";

import { removeSourceKeyAction, saveSourceKeysAction } from "@/app/actions";
import { ServerButton } from "./Connections";
import { PasswordInput } from "./PasswordInput";
import { Spinner } from "./ui";
import { useAnswer } from "./press";

export function SourceKeyForm({ which, connected }: { which: "adzuna" | "jooble" | "jsearch"; connected: boolean }) {
  const [message, action, pending] = useAnswer(saveSourceKeysAction);
  const name = which === "jsearch" ? "Google for Jobs" : "Jooble";
  if (connected)
    return (
      <div className="flex flex-wrap items-center gap-3">
        <span className="chip border-emerald-200 bg-emerald-50 text-emerald-700">Connected</span>
        <ServerButton action={() => removeSourceKeyAction(which)} label="Remove key" className="btn btn-sm btn-ghost btn-danger" confirmText={which === "adzuna" ? "Remove the Adzuna key? Its roles are deleted now, as Adzuna's terms ask." : `Remove the ${name} key? Its roles close now.`} />
      </div>
    );
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="which" value={which} />
      <div className="flex flex-col gap-2 sm:flex-row">
        {which === "adzuna" ? (
          <>
            <input name="app_id" autoComplete="off" spellCheck={false} placeholder="Application ID" className="input font-mono" aria-label="Adzuna Application ID" />
            <PasswordInput name="app_key" placeholder="Application Key" className="font-mono" ariaLabel="Adzuna Application Key" />
          </>
        ) : (
          <PasswordInput name="api_key" placeholder={which === "jsearch" ? "X-RapidAPI-Key" : "Jooble API key"} className="font-mono" ariaLabel={`${name} API key`} />
        )}
        <button className="btn shrink-0" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          {pending ? "Checking…" : "Connect"}
        </button>
      </div>
      {message && <p className={`text-xs ${/connected/i.test(message) ? "text-emerald-700" : "text-red-700"}`}>{message}</p>}
    </form>
  );
}
