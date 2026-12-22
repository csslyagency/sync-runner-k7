"use client";

import { useActionState } from "react";
import { saveWishesAction } from "@/app/actions";
import type { JobWishes } from "@/lib/types";
import { Field, PillChecks } from "./Field";
import { KeepForm } from "./KeepForm";
import { Select } from "./Select";
import { Spinner } from "./ui";

export interface WishChoices {
  presets: { title: string; presets: { id: string; label: string }[] }[];
  modes: { id: string; label: string }[];
  types: { id: string; label: string }[];
}

/** What you look for in a permanent job. Every part is optional, and nothing here goes to a job site but the role names. */
export function JobWishesForm({ w, choices, places, saved }: { w: JobWishes; choices: WishChoices; places: string; saved: boolean }) {
  const [message, action, pending] = useActionState(saveWishesAction, null);
  const good = Boolean(message?.startsWith("Saved"));
  return (
    <KeepForm action={action} saved={!pending && good} className="space-y-5">
      {choices.presets.map((g) => (
        <PillChecks key={g.title} legend={g.title} name="preset" options={g.presets} on={w.presets} />
      ))}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Other job titles" hint="One per line: Solutions engineer, Android developer, Physiotherapist…">
          <textarea name="titles" rows={3} defaultValue={w.titles.join("\n")} className="input" />
        </Field>
        <Field label="Leave out" hint="One per line. A role with one of these in its title or company name gets no match, so nothing is written about it.">
          <textarea name="exclude" rows={3} defaultValue={w.exclude.join("\n")} className="input" />
        </Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <PillChecks legend="Where you'd work (none: any)" name="mode" options={choices.modes} on={w.modes} />
        <PillChecks legend="Employment (none: any)" name="type" options={choices.types} on={w.types} />
      </div>
      <div className="grid gap-4 sm:grid-cols-4">
        <Field className="sm:col-span-4" label="Countries where you can take a job" hint={places ? `Read as: ${places}.` : "Where you live, or may already work. Empty: India, remote roles, and ones abroad with visa help."}>
          <input name="places" defaultValue={w.places.join(", ")} className="input" placeholder="India, Germany" />
        </Field>
        <Field className="sm:col-span-2" label="The least you'd take" hint="Compared only with roles that name their pay in this currency. Never converted, never shown to an employer.">
          <input name="least" defaultValue={w.least ?? ""} className="input" inputMode="decimal" />
        </Field>
        <Field label="For each">
          <Select name="leastPer" defaultValue={w.leastPer} className="input">
            <option value="year">Year</option>
            <option value="month">Month</option>
          </Select>
        </Field>
        <Field label="Currency">
          <input name="currency" defaultValue={w.currency} maxLength={3} className="input uppercase" placeholder="INR" />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          {pending ? "Saving and comparing…" : "Save what you look for"}
        </button>
        {message ? (
          <p role="status" className={`text-sm ${good ? "text-emerald-700" : "text-red-700"}`}>
            {message}
          </p>
        ) : (
          !saved && <p className="text-sm text-muted">Nothing here counts until you save it.</p>
        )}
      </div>
    </KeepForm>
  );
}
