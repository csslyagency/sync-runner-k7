"use client";

import { useActionState } from "react";
import { addListingAction } from "@/app/actions";
import { CLASS_LABEL, FREELANCE_CLASSES } from "@/lib/freelance/classify";
import { KeepForm } from "./KeepForm";
import { Select } from "./Select";
import { Spinner } from "./ui";
import { useHere } from "./workspace-here";

/**
 * A listing you found yourself (on LinkedIn, Upwork, in an email…), pasted in. ColdDoor doesn't open
 * its link: many of those sites don't allow it. What you paste is sorted and compared like the rest.
 */
export function AddListingForm() {
  const here = useHere();
  const [message, action, pending] = useActionState(addListingAction.bind(null, here.id), null);
  return (
    <KeepForm action={action} className="grid gap-4 sm:grid-cols-2">
      <label className="block sm:col-span-2">
        <span className="label">Title</span>
        <input name="title" required maxLength={200} className="input" placeholder="React developer for a 3-month contract" />
      </label>
      <label className="block">
        <span className="label">Link (optional)</span>
        <input name="url" className="input" placeholder="https://…" inputMode="url" />
        <span className="mt-1 block text-xs text-muted">Kept so you can go back to it. ColdDoor doesn&apos;t open it.</span>
      </label>
      <label className="block">
        <span className="label">Client or company (optional)</span>
        <input name="client" maxLength={120} className="input" />
      </label>
      <label className="block sm:col-span-2">
        <span className="label">What it says</span>
        <textarea name="text" rows={6} maxLength={12000} className="input" placeholder="Paste the post here: what's needed, pay, length, where." />
      </label>
      <label className="block">
        <span className="label">Kind of work</span>
        <Select name="kind" defaultValue="" className="input">
          <option value="">Work it out from the text</option>
          {FREELANCE_CLASSES.map((c) => (
            <option key={c} value={c}>
              {CLASS_LABEL[c]}
            </option>
          ))}
        </Select>
      </label>
      <label className="block">
        <span className="label">Posted on (optional)</span>
        <input name="posted" type="date" className="input" />
        <span className="mt-1 block text-xs text-muted">Left empty, it&apos;s marked as not known.</span>
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button className="btn btn-primary" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          {pending ? "Adding…" : "Add it to Saved"}
        </button>
        {message && (
          <p role="status" className="text-sm text-red-700">
            {message}
          </p>
        )}
      </div>
    </KeepForm>
  );
}
