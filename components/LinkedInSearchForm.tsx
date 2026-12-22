"use client";

import { useActionState } from "react";
import { saveLinkedInSearchesAction } from "@/app/actions";
import type { LinkedInPrefs } from "@/lib/linkedin-searches";
import { Select } from "./Select";
import { Spinner } from "./ui";

/** Daily searches → your LinkedIn roles, hiring phrases and filters. */
export function LinkedInSearchForm({ prefs, groupsText }: { prefs: LinkedInPrefs; groupsText: string }) {
  const [message, action, pending] = useActionState(saveLinkedInSearchesAction, null);
  const box = (name: string, value: string, label: string, checked: boolean) => (
    <label key={value} className="flex items-center gap-2 text-sm">
      <input type="checkbox" name={name} value={value} defaultChecked={checked} className="h-4 w-4 accent-[#5b42f3]" />
      {label}
    </label>
  );
  return (
    <form action={action} className="space-y-4">
      <label className="block">
        <span className="label">Roles, one group per line (“Group: role, role, role”)</span>
        <textarea name="groups" rows={6} defaultValue={groupsText} className="input min-h-[9rem] font-mono text-xs" spellCheck={false} />
      </label>
      <label className="block">
        <span className="label">Hiring phrases a post must contain (any one), comma-separated</span>
        <textarea name="phrases" rows={2} defaultValue={prefs.phrases.join(", ")} className="input text-sm" />
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label>
          <span className="label">Job search location</span>
          <input name="location" defaultValue={prefs.location} className="input" placeholder="India" />
        </label>
        <label>
          <span className="label">Posts must also mention (optional)</span>
          <input name="postPlaces" defaultValue={prefs.postPlaces} className="input" placeholder="Bengaluru, Pune, Remote" />
        </label>
        <label>
          <span className="label">Tech stack (optional)</span>
          <input name="stack" defaultValue={prefs.stack} className="input" placeholder="React, Node.js, TypeScript" />
        </label>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <label>
          <span className="label">Posted</span>
          <Select name="posted" defaultValue={prefs.posted} className="input">
            <option value="past-24h">Last 24 hours</option>
            <option value="past-week">Last week</option>
            <option value="past-month">Last month</option>
          </Select>
        </label>
        <fieldset>
          <legend className="label">Workplace (jobs)</legend>
          <div className="flex flex-wrap gap-3">
            {box("workplace", "onsite", "On-site", prefs.workplace.includes("onsite"))}
            {box("workplace", "hybrid", "Hybrid", prefs.workplace.includes("hybrid"))}
            {box("workplace", "remote", "Remote", prefs.workplace.includes("remote"))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="label">Experience (jobs)</legend>
          <div className="flex flex-wrap gap-3">
            {box("experience", "internship", "Internship", prefs.experience.includes("internship"))}
            {box("experience", "entry", "Entry", prefs.experience.includes("entry"))}
            {box("experience", "associate", "Associate", prefs.experience.includes("associate"))}
            {box("experience", "mid", "Mid-senior", prefs.experience.includes("mid"))}
          </div>
        </fieldset>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          {pending ? "Saving…" : "Save searches"}
        </button>
        <button type="submit" name="reset" value="1" className="btn btn-ghost text-muted" disabled={pending}>
          Back to the suggested lists
        </button>
        {message && <p className={`text-sm ${message.startsWith("Saved") ? "text-emerald-700" : "text-red-700"}`}>{message}</p>}
      </div>
    </form>
  );
}
