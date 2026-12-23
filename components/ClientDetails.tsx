"use client";

import { useActionState } from "react";
import { addClientNoteAction, updateClientAction } from "@/app/actions";
import { STAGES, type Client } from "@/lib/freelance/stages";
import { KeepForm } from "./KeepForm";
import { Select } from "./Select";
import { Spinner } from "./ui";
import { useHere } from "./workspace-here";

function Field({ label, hint, children, wide }: { label: string; hint?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={`block ${wide ? "sm:col-span-2" : ""}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

/** A client card's details: who, what, the stage, what was quoted and what was confirmed. */
export function ClientForm({ c }: { c: Client }) {
  const here = useHere();
  const [message, action, pending] = useActionState(updateClientAction.bind(null, here.id, c.id), null);
  return (
    <KeepForm action={action} saved={!pending && Boolean(message?.startsWith("Saved"))} className="card space-y-4 p-5 sm:p-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Client">
          <input name="name" defaultValue={c.name} required maxLength={120} className="input" />
        </Field>
        <Field label="Stage">
          <Select name="stage" defaultValue={c.stage} className="input">
            {STAGES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Project" wide>
          <input name="project" defaultValue={c.project} maxLength={200} className="input" />
        </Field>
        <Field label="Contact">
          <input name="contactName" defaultValue={c.contactName} maxLength={120} className="input" />
        </Field>
        <Field label="Contact email">
          <input name="contactEmail" type="email" defaultValue={c.contactEmail} className="input" />
        </Field>
        <Field label="Quoted" hint="What you proposed. Counts as an estimate.">
          <input name="proposedValue" defaultValue={c.proposedValue ?? ""} inputMode="decimal" className="input" placeholder="2500" />
        </Field>
        <Field label="Confirmed" hint="What the client agreed to. Counts once the stage is Won.">
          <input name="confirmedValue" defaultValue={c.confirmedValue ?? ""} inputMode="decimal" className="input" />
        </Field>
        <Field label="Currency">
          <input name="currency" defaultValue={c.currency} maxLength={3} className="input uppercase" />
        </Field>
        <Field label="Remind me on">
          <input name="remindOn" type="date" defaultValue={c.remindOn ?? ""} className="input" />
        </Field>
        <Field label="Next step" wide>
          <input name="nextStep" defaultValue={c.nextStep} maxLength={300} className="input" placeholder="Send the estimate, call on Tuesday…" />
        </Field>
        <Field label="Link" wide>
          <input name="url" defaultValue={c.url} className="input" />
        </Field>
        <Field label="Tags" hint="Separated by commas." wide>
          <input name="tags" defaultValue={c.tags.join(", ")} className="input" />
        </Field>
        <Field label="Requirements" wide>
          <textarea name="requirements" defaultValue={c.requirements} rows={5} className="input" />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          Save
        </button>
        {message && <span className={`text-sm ${message === "Saved." ? "text-emerald-700" : "text-red-700"}`}>{message}</span>}
      </div>
    </KeepForm>
  );
}

/** A note on the client's timeline (a call, what they said, what you agreed). */
export function NoteForm({ id }: { id: number }) {
  const here = useHere();
  const [message, action, pending] = useActionState(addClientNoteAction.bind(null, here.id, id), null);
  return (
    <form action={action} className="space-y-2" key={message === "Added." ? Date.now() : "note"}>
      <textarea name="note" aria-label="Note" rows={3} maxLength={4000} className="input" placeholder="What happened: a call, what they asked, what you agreed…" />
      <div className="flex items-center gap-3">
        <button className="btn btn-sm" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          Add a note
        </button>
        {message && message !== "Added." && <span className="text-sm text-red-700">{message}</span>}
      </div>
    </form>
  );
}
