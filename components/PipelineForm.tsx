"use client";

import { useActionState } from "react";
import { savePipelineAction } from "@/app/actions";
import type { PipelinePrefs } from "@/lib/pipeline";
import { KeepForm } from "./KeepForm";
import { Select } from "./Select";
import { Spinner } from "./ui";

const TIERS = ["Critical", "High", "Normal", "Low", "Optional"];

/** Settings → Latest jobs first: freshness bands, an optional hour limit, and email checks. */
export function PipelineForm({ prefs, minScore, maxDays }: { prefs: PipelinePrefs; minScore: number; maxDays: number }) {
  const [message, action, pending] = useActionState(savePipelineAction, null);
  return (
    <KeepForm action={action} saved={!pending && Boolean(message?.startsWith("Saved"))} className="space-y-5">
      <div>
        <span className="label">Freshness bands (hours since the role was posted)</span>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {TIERS.map((t, i) => (
            <label key={t} className="text-xs text-muted">
              {t} within
              <input name={`tier${i}`} type="number" min={1} max={720} defaultValue={prefs.tiers[i]} className="input mt-1" aria-label={`${t} band, hours`} />
            </label>
          ))}
        </div>
        <span className="mt-1 block text-xs text-muted">
          Emails are written and sent for the freshest band first, then older ones day by day; a role without a posting time comes last. Within a band the better
          match (at least {minScore}, your match score) goes first.
        </span>
      </div>
      <label className="block max-w-md">
        <span className="label">The Jobs page opens with</span>
        <Select name="listBy" defaultValue={prefs.listBy} className="input w-64">
          <option value="new">The newest posted first</option>
          <option value="match">The best match first</option>
        </Select>
        <span className="mt-1 block text-xs text-muted">By when a role was posted, never by when ColdDoor found it. You can change the order on the page at any time.</span>
      </label>
      <label className="block max-w-md">
        <span className="label">Hide jobs posted more than (days) ago</span>
        <input name="jobMaxAgeDays" type="number" min={0} max={365} defaultValue={maxDays} className="input w-32" />
        <span className="mt-1 block text-xs text-muted">
          Older ones leave the Jobs list and today&apos;s apply list, and no new email is written about them. Saved and applied jobs stay, follow-ups in a running
          thread still go, and nothing is deleted: raise the number and they come back. 0 shows every age.
        </span>
      </label>
      <label className="block max-w-md">
        <span className="label">Only roles posted within (hours)</span>
        <input name="maxAgeHours" type="number" min={0} max={2160} defaultValue={prefs.maxAgeHours} className="input w-32" />
        <span className="mt-1 block text-xs text-muted">
          0 keeps the standard rule (3 weeks for Hacker News, YC and job boards; 45 days for a company&apos;s own careers page), within the days above. 72 sends only
          the newest roles, which is far fewer emails.
        </span>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex items-start gap-2.5 text-sm">
          <input type="checkbox" name="verifyEmails" defaultChecked={prefs.verifyEmails} className="mt-0.5 h-4 w-4 shrink-0 accent-[#5b42f3]" />
          <span>
            Check addresses before sending
            <span className="block text-xs text-muted">Well-formed, a domain that takes email, not a throwaway inbox. Bad ones go back to To review.</span>
          </span>
        </label>
        <label className="text-sm">
          <span className="label">Automatic sending needs a confidence of at least</span>
          <input name="minConfidence" type="number" min={0} max={100} defaultValue={prefs.minConfidence} className="input w-24" />
          <span className="mt-1 block text-xs text-muted">Published in the post 90, on the company site 85, confirmed by you 95, guessed 35.</span>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          {pending ? "Saving…" : "Save"}
        </button>
        {message && <p className={`text-sm ${message.startsWith("Saved") ? "text-emerald-700" : "text-red-700"}`}>{message}</p>}
      </div>
    </KeepForm>
  );
}
