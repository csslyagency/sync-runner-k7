"use client";

import { useRef } from "react";
import { saveWorkSearchAction } from "@/app/actions";
import type { WorkSearch } from "@/lib/freelance/search";
import type { OpportunityPrefs } from "@/lib/relevance/prefs";
import { Field, PillChecks } from "./Field";
import { KeepForm } from "./KeepForm";
import { AbroadFields, ExperienceFields, FitFields, LeaveOutFields, MatchingFields, SearchFields, Section, type PreferenceChoices } from "./PreferenceFields";
import { Select } from "./Select";
import { Spinner } from "./ui";
import { useInBrowser } from "./useInBrowser";
import { useHere } from "./workspace-here";
import { useAnswer } from "./press";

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

/** Opportunity preferences of a workspace of client work: everything optional, and nothing here is ever sent to a job site except the role names. */
export function WorkSearchForm({ s, p, more, groups, zones, currency, places }: { s: WorkSearch; p: OpportunityPrefs; more: PreferenceChoices; groups: { title: string; presets: { id: string; label: string }[] }[]; zones: string[]; currency: string; places: { from: string; allowed: string } }) {
  const here = useHere();
  const one = here.mode === "contractor";
  const [message, action, pending] = useAnswer(saveWorkSearchAction.bind(null, here.id));
  const zone = useRef<HTMLInputElement>(null);
  return (
    <KeepForm action={action} saved={!pending && Boolean(message?.startsWith("Saved"))} className="space-y-6">
      <input type="hidden" name="presetsShown" value="1" />
      <Section id="work" title={one ? "What you look for: roles" : "What you look for: projects and roles"} says="These decide which listings are your kind of work. Another profession is left out, with the reason, however new it is or well it pays.">
        {groups.map((g) => (
          <PillChecks key={g.title} legend={g.title} name="preset" options={g.presets} on={s.presets} />
        ))}
        <Field label="Other titles, for any profession" hint="One per line: Physiotherapist, Arabic translator, Solidity developer…">
          <textarea name="titles" rows={3} defaultValue={s.titles.join("\n")} className="input" />
        </Field>
        <MatchingFields p={p} c={more} />
      </Section>

      <section className="card space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="font-semibold">Where and when you work</h2>
          <p className="mt-1 text-sm text-muted">Decides which listings are open to you. One that says it isn&apos;t is never written to; one that doesn&apos;t say waits under “Check first”.</p>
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

      <Section id="abroad" title="Clients in other countries" says="ColdDoor reads from each listing whether it works with people in other countries, and on what terms, and keeps the words that say so.">
        <AbroadFields p={p} c={more}>
          <Field label="Would you move for a contract?">
            <Select name="relocate" defaultValue={p.relocate || "no"} className="input">
              {more.relocate.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
        </AbroadFields>
      </Section>

      <Section id="experience" title="Experience and skills" says="Your own skills and services are in your profile.">
        <ExperienceFields p={p} c={more} years={{ max: p.maxYears, hint: "One that requires more isn't shown as yours. It's only a filter: your own years are below. Empty: 4, or a little over your own when you have more. 60: no limit." }} />
      </Section>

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
            <Select name="leastPer" defaultValue={s.leastPer} className="input">
              <option value="hour">Hour</option>
              <option value="day">Day</option>
              <option value="month">Month</option>
            </Select>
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
            <Select name="as" defaultValue={s.as} className="input">
              <option value="both">Either</option>
              <option value="individual">One person</option>
              <option value="company">A business or team</option>
            </Select>
          </Field>
        </div>
      </section>

      <Section id="leave-out" title="What you leave out" says="This holds whatever you picked above.">
        <Field label="Titles, tags and clients" hint="One per line. A listing with one of these in its title, its tags or its client's name is left out.">
          <textarea name="exclude" rows={2} defaultValue={s.exclude.join("\n")} className="input" />
        </Field>
        <LeaveOutFields p={p} c={more} words={p.leaveWords} />
      </Section>

      <Section id="searches" title="Searches" says="For the sites ColdDoor may not read (the links below), and for Google for Jobs when you have a key.">
        <SearchFields p={p} c={more} />
      </Section>

      <Section id="fit" title="The fit">
        <FitFields p={p} c={more} />
      </Section>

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
