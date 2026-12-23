"use client";

import { useState } from "react";
import { saveAutomationAction, stopWorkAction, workNowAction } from "@/app/actions";
import { AUTO_MODES, MOST_DRAFTS, MOST_SENDS, type AutoMode } from "@/lib/freelance/auto-modes";
import { ServerButton } from "./Connections";
import { Field } from "./Field";
import { KeepForm } from "./KeepForm";
import { Select } from "./Select";
import { Spinner } from "./ui";
import { useHere } from "./workspace-here";
import { useAnswer } from "./press";

export interface AutomationShown {
  mode: AutoMode;
  drafts: number;
  sends: number;
  minScore: number;
  maxAgeHours: number;
  start: number;
  end: number;
  weekdays: boolean;
  /** the address sending by itself is allowed for */
  allowed: string | null;
}

const AGES = [
  { v: 24, label: "1 day" },
  { v: 48, label: "2 days" },
  { v: 72, label: "3 days" },
  { v: 168, label: "7 days" },
];
const hour = (h: number) => `${String(h).padStart(2, "0")}:00`;

/** How far this workspace may go by itself, and within which limits. */
export function AutomationForm({ a, box }: { a: AutomationShown; box: { address: string; mine: boolean } | null }) {
  const here = useHere();
  const [message, action, pending] = useAnswer(saveAutomationAction.bind(null, here.id));
  const [picked, setPicked] = useState<AutoMode | null>(null); // not saved yet
  const mode = picked ?? a.mode;
  const ok = Boolean(message && /: saved\./.test(message));
  const askLeave = mode === "auto" && box?.mine && a.allowed !== box.address;
  return (
    <KeepForm action={action} saved={ok && !pending} onReset={() => setPicked(null)} className="space-y-5">
      <fieldset className="space-y-2">
        <legend className="label">How far may it go?</legend>
        {(Object.keys(AUTO_MODES) as AutoMode[]).map((m) => (
          <label
            key={m}
            className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-white p-3.5 transition hover:border-brand-200 has-[:checked]:border-brand-200 has-[:checked]:bg-brand-50"
          >
            <input type="radio" name="mode" value={m} defaultChecked={a.mode === m} onChange={() => setPicked(m)} className="mt-1 accent-brand-600" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{AUTO_MODES[m].label}</span>
              <span className="block text-sm text-muted">{AUTO_MODES[m].says}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {mode !== "off" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Written a day, at most" hint="Each one uses this workspace's own AI key.">
            <input name="drafts" type="number" min={1} max={MOST_DRAFTS} defaultValue={a.drafts} className="input" required />
          </Field>
          <Field label="Only matches from" hint="Of 100, by your skills and what you look for.">
            <input name="minScore" type="number" min={30} max={95} step={5} defaultValue={a.minScore} className="input" required />
          </Field>
          <Field label="Only listings posted within" hint="One without a posting time is left for you.">
            <Select name="maxAgeHours" defaultValue={String(a.maxAgeHours)} className="input">
              {(AGES.some((x) => x.v === a.maxAgeHours) ? AGES : [...AGES, { v: a.maxAgeHours, label: `${a.maxAgeHours} hours` }]).map((x) => (
                <option key={x.v} value={x.v}>
                  {x.label}
                </option>
              ))}
            </Select>
          </Field>
          {(mode === "auto" || mode === "dryrun") && (
            <Field label="Sent a day, at most" hint="The mailbox's own limit (100 in any 24 hours, over everything that uses it) stays on top of this.">
              <input name="sends" type="number" min={1} max={MOST_SENDS} defaultValue={a.sends} className="input" required />
            </Field>
          )}
          {(mode === "auto" || mode === "dryrun") && (
            <fieldset className="sm:col-span-2">
              <legend className="label">Sending hours</legend>
              <input type="hidden" name="hours" value="1" />
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Select name="start" defaultValue={String(a.start)} className="input w-auto" aria-label="From">
                  {Array.from({ length: 23 }, (_, h) => (
                    <option key={h} value={h}>
                      {hour(h)}
                    </option>
                  ))}
                </Select>
                to
                <Select name="end" defaultValue={String(a.end)} className="input w-auto" aria-label="Until">
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h + 1} value={h + 1}>
                      {hour(h + 1)}
                    </option>
                  ))}
                </Select>
                <label className="inline-flex items-center gap-2 sm:ml-2">
                  <input type="checkbox" name="weekdays" defaultChecked={a.weekdays} className="accent-brand-600" /> Monday to Friday only
                </label>
              </div>
              <span className="mt-1 block text-xs text-muted">In the client&apos;s day when the listing says where they are; otherwise in yours, from What you look for.</span>
            </fieldset>
          )}
        </div>
      )}
      {mode === "auto" && !box && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Choose and connect the address it sends from first, in Settings → Sending email.</p>}
      {mode === "auto" && box && !box.mine && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{box.address} belongs to another member of this workspace. Only they can let it send by itself.</p>
      )}
      {askLeave && (
        <label className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
          <input type="checkbox" name="allow" value={box.address} className="mt-0.5 accent-brand-600" />
          <span>
            <strong>Yes, send from {box.address} without asking me each time.</strong> Only to an address a post gives for applications, one email per person, within the limits above. You can stop it at any moment, and another address needs a
            new yes.
          </span>
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          Save
        </button>
        {message && (
          <span role="status" className={`text-sm ${ok ? "text-emerald-700" : "text-red-700"}`}>
            {message}
          </span>
        )}
      </div>
    </KeepForm>
  );
}

/** Stop and go on, and a turn right away. */
export function AutomationButtons({ stopped, on }: { stopped: boolean; on: boolean }) {
  const here = useHere();
  return (
    <div className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
      {on && !stopped && <ServerButton action={() => workNowAction(here.id)} label="Do a turn now" busy="Working (up to two minutes)…" className="btn btn-sm" />}
      {stopped ? (
        <ServerButton action={() => stopWorkAction(here.id, false)} label="Let it go on" className="btn btn-sm btn-primary" />
      ) : (
        <ServerButton action={() => stopWorkAction(here.id, true)} label="Stop everything here" className="btn btn-sm btn-danger" />
      )}
    </div>
  );
}
