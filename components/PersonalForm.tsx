"use client";

import { savePersonalAction } from "@/app/actions";
import type { Personal } from "@/lib/personal";
import { KeepForm } from "./KeepForm";
import { Spinner } from "./ui";
import { useAnswer } from "./press";

const FIELDS: { key: keyof Personal; label: string; placeholder?: string; type?: string; wide?: boolean }[] = [
  { key: "date_of_birth", label: "Date of birth", type: "date" },
  { key: "gender", label: "Gender", placeholder: "As you'd pick it on a form" },
  { key: "address", label: "Current address", placeholder: "House, street, area", wide: true },
  { key: "state", label: "State", placeholder: "Karnataka" },
  { key: "postal_code", label: "PIN or postal code", placeholder: "560001" },
  { key: "permanent_address", label: "Permanent address (if it's another one)", wide: true },
];

/** What some forms insist on and no résumé says. Nothing here ever goes to an AI. */
export function PersonalForm({ personal }: { personal: Personal }) {
  const [message, action, pending] = useAnswer(savePersonalAction);
  const saved = !pending && Boolean(message?.startsWith("Saved"));
  return (
    <KeepForm action={action} saved={saved} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <label key={f.key} className={f.wide ? "sm:col-span-2" : ""}>
            <span className="label">{f.label}</span>
            <input name={f.key} type={f.type ?? "text"} defaultValue={personal[f.key]} placeholder={f.placeholder} autoComplete="off" className="input" />
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          {pending ? "Saving…" : "Save details"}
        </button>
        {message && <span role="status" className={`text-xs ${saved ? "text-emerald-700" : "text-red-700"}`}>{message}</span>}
      </div>
    </KeepForm>
  );
}
