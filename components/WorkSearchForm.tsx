"use client";

import { useActionState, useRef } from "react";
import { saveWorkSearchAction } from "@/app/actions";
import type { WorkSearch } from "@/lib/freelance/search";
import { KeepForm } from "./KeepForm";
import { Spinner } from "./ui";
import { useInBrowser } from "./useInBrowser";
import { useHere } from "./workspace-here";

function Field({ label, hint, children, className = "" }: { label: string; hint?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

/** This browser's own time zone, one press away. */
function MyZone({ field }: { field: React.RefObject<HTMLInputElement | null> }) {
  const ready = useInBrowser();
  const zone = ready ? Intl.DateTimeFormat().resolvedOptions().timeZone : "";
  if (!zone) return <>For example Asia/Kolkata. Compared with the hours a post asks for.</>;
  return (
    <>
      Compared with the hours a post asks for.{" "}
      <button
        type="button"
        className="font-medium text-brand-700 underline underline-offset-2"
        onClick={() => {
          if (field.current) field.current.value = zone;
        }}
      >
        Use {zone}
      </button>
    </>
  );
}

/** What a workspace of client work looks for: everything optional, and nothing here is ever sent to a job site except the role names. */
export function WorkSearchForm({ s, groups, zones, currency, places }: { s: WorkSearch; groups: { title: string; presets: { id: string; label: string }[] }[]; zones: string[]; currency: string; places: { from: string; allowed: string } }) {
  const here = useHere();
  const one = here.mode === "contractor";
  const [message, action, pending] = useActionState(saveWorkSearchAction.bind(null, here.id), null);
  const zone = useRef<HTMLInputElement>(null);
  return (
    <KeepForm action={action} saved={!pending && Boolean(message?.startsWith("Saved"))} className="space-y-6">
      <input type="hidden" name="presetsShown" value="1" />
      <section className="card space-y-5 p-5 sm:p-6">
        <div>
          <h2 className="font-semibold">{one ? "Roles" : "Projects and roles"}</h2>
          <p className="mt-1 text-sm text-muted">Listings that match come first when two were posted at the same time, and score higher. Nothing is hidden for not matching.</p>
        </div>
        {groups.map((g) => (
          <fieldset key={g.title}>
            <legend className="label">{g.title}</legend>
            <div className="flex flex-wrap gap-2">
              {g.presets.map((p) => (
                <label
                  key={p.id}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-sm transition hover:border-brand-200 has-[:checked]:border-brand-200 has-[:checked]:bg-brand-50 has-[:checked]:text-brand-700"
                >
                  <input type="checkbox" name="preset" value={p.id} defaultChecked={s.presets.includes(p.id)} className="accent-brand-600" />
                  {p.label}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Other titles, for any profession" hint="One per line: Physiotherapist, Arabic translator, Solidity developer…">
            <textarea name="titles" rows={3} defaultValue={s.titles.join("\n")} className="input" />
          </Field>
          <Field label="Leave out" hint="One per line. A listing with one of these in its title or tags isn't shown.">
            <textarea name="exclude" rows={3} defaultValue={s.exclude.join("\n")} className="input" />
          </Field>
        </div>
      </section>

      <section className="card space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="font-semibold">Where and when you work</h2>
          <p className="mt-1 text-sm text-muted">Used to tell which listings are open to you. When a post doesn&apos;t say, it isn&apos;t ruled out.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Countries you work from" hint={places.from ? `Read as: ${places.from}.` : "Separated by commas: India, United Kingdom, Europe…"}>
            <input name="places" defaultValue={s.places.join(", ")} className="input" />
          </Field>
          <Field label="Where you may work for a local employer" hint={places.allowed ? `Read as: ${places.allowed}.` : "Countries whose citizenship, residence or work visa you already have."}>
            <input name="allowed" defaultValue={s.allowed.join(", ")} className="input" />
          </Field>
          <Field label="Your time zone" hint={<MyZone field={zone} />}>
            <input ref={zone} name="zone" list="work-zones" defaultValue={s.zone} className="input" autoComplete="off" />
            <datalist id="work-zones">
              {zones.map((z) => (
                <option key={z} value={z} />
              ))}
            </datalist>
          </Field>
          <Field label="Hours between your day and theirs, at most" hint="Empty: any. 4 means a client whose day starts up to 4 hours before or after yours.">
            <input name="apart" defaultValue={s.apart ?? ""} className="input" inputMode="decimal" />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="remoteOnly" defaultChecked={s.remoteOnly} className="h-4 w-4 accent-brand-600" />
          Remote work only
        </label>
      </section>

      <section className="card space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="font-semibold">Pay, hours and terms</h2>
          <p className="mt-1 text-sm text-muted">Compared only with listings that name their pay in the same currency. Amounts are never converted, and these limits are never shown to a client.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="The least you'd take">
            <input name="least" defaultValue={s.least ?? ""} className="input" inputMode="decimal" placeholder="35" />
          </Field>
          <Field label="For each">
            <select name="leastPer" defaultValue={s.leastPer} className="input">
              <option value="hour">Hour</option>
              <option value="day">Day</option>
              <option value="month">Month</option>
            </select>
          </Field>
          <Field label="Currency">
            <input name="currency" defaultValue={s.currency || currency} maxLength={3} className="input uppercase" />
          </Field>
          {!one && (
            <Field label="Smallest project" hint="In the same currency.">
              <input name="leastProject" defaultValue={s.leastProject ?? ""} className="input" inputMode="decimal" placeholder="1500" />
            </Field>
          )}
          <Field label="Hours a week, at most">
            <input name="hours" defaultValue={s.hours ?? ""} className="input" inputMode="decimal" placeholder="40" />
          </Field>
          <Field label="Shortest contract, in months">
            <input name="shortest" defaultValue={s.shortest ?? ""} className="input" inputMode="decimal" />
          </Field>
          <Field label="Longest contract, in months">
            <input name="longest" defaultValue={s.longest ?? ""} className="input" inputMode="decimal" />
          </Field>
          <Field label="Your years of experience" hint="More asked for lowers the fit; it doesn't rule a listing out.">
            <input name="years" defaultValue={s.years ?? ""} className="input" inputMode="decimal" />
          </Field>
          <Field label="You take on work as">
            <select name="as" defaultValue={s.as} className="input">
              <option value="both">Either</option>
              <option value="individual">One person</option>
              <option value="company">A business or team</option>
            </select>
          </Field>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          {pending ? "Saving and comparing…" : "Save what you look for"}
        </button>
        {message && (
          <p role="status" className={`text-sm ${message.startsWith("Saved") ? "text-emerald-700" : "text-red-700"}`}>
            {message}
          </p>
        )}
      </div>
    </KeepForm>
  );
}
