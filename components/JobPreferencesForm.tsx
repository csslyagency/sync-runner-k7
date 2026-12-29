"use client";

import { saveWishesAction } from "@/app/actions";
import type { OpportunityPrefs } from "@/lib/relevance/prefs";
import type { JobWishes } from "@/lib/types";
import { Field, PillChecks } from "./Field";
import { KeepForm } from "./KeepForm";
import { AbroadFields, ExperienceFields, FitFields, LeaveOutFields, MatchingFields, SearchFields, Section, type PreferenceChoices } from "./PreferenceFields";
import { useAnswer } from "./press";
import { Select } from "./Select";
import { Spinner } from "./ui";

export interface WishChoices {
  presets: { title: string; presets: { id: string; label: string }[] }[];
  modes: { id: string; label: string }[];
  types: { id: string; label: string }[];
}

/** Opportunity preferences of Regular Jobs: what's for you, and what isn't. Every part is optional, and nothing here goes to a job site but the role names. */
export function JobPreferencesForm({ w, p, words, maxYears, choices, more, places, saved }: { w: JobWishes; p: OpportunityPrefs; words: string[]; maxYears: number | null; choices: WishChoices; more: PreferenceChoices; places: string; saved: boolean }) {
  const [message, action, pending] = useAnswer(saveWishesAction);
  const good = Boolean(message?.startsWith("Saved"));
  return (
    <KeepForm action={action} saved={!pending && good} className="space-y-6">
      <Section id="work" title="What you look for" says="The titles decide which listings are your kind of work. Another profession is left out, with the reason, however new it is or well it pays.">
        {choices.presets.map((g) => (
          <PillChecks key={g.title} legend={g.title} name="preset" options={g.presets} on={w.presets} />
        ))}
        <Field label="Other job titles" hint="One per line, for any profession: Solutions engineer, Android developer, Physiotherapist…">
          <textarea name="titles" rows={3} defaultValue={w.titles.join("\n")} className="input" />
        </Field>
        <MatchingFields p={p} c={more} />
      </Section>

      <Section id="where" title="Where you are and may work" says="Decides which listings are open to you. One that says it isn't never gets an email or an application; one that doesn't say waits under “Check first”.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="The country you live in" hint={more.read.home}>
            <input name="home" defaultValue={p.home} className="input" placeholder="India" />
          </Field>
          <Field label="Countries where you may work without a new visa" hint={places ? `Read as: ${places}.` : "Separated by commas. Where you live counts already."}>
            <input name="places" defaultValue={w.places.join(", ")} className="input" />
          </Field>
          <Field label="Would you move for a job?">
            <Select name="relocate" defaultValue={p.relocate} className="input">
              {more.relocate.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Your time zone" hint={more.read.zone}>
            <input name="homeZone" list="job-zones" defaultValue={p.zone} className="input" autoComplete="off" placeholder="Asia/Kolkata" />
            <datalist id="job-zones">
              {more.zones.map((z) => (
                <option key={z} value={z} />
              ))}
            </datalist>
          </Field>
          <Field label="Hours between your day and theirs, at most" hint="Empty: any. Compared only with listings that name their hours.">
            <input name="zoneApart" defaultValue={p.apart ?? ""} className="input" inputMode="decimal" />
          </Field>
        </div>
        <PillChecks legend="Where you'd work (none: any)" name="mode" options={choices.modes} on={w.modes} />
      </Section>

      <Section id="abroad" title="Companies in other countries" says="ColdDoor reads from each listing whether it takes people in other countries, and on what terms, and keeps the words that say so. Customers abroad don't count.">
        <AbroadFields p={p} c={more} />
      </Section>

      <Section id="experience" title="Experience and skills" says="Your own skills are in your profile.">
        <ExperienceFields p={p} c={more} years={{ max: maxYears, hint: "One that requires more isn't shown as yours. It's only a filter, not your own experience. Empty: 4, or a little over your own when you have more. 60: no limit." }} />
      </Section>

      <Section id="terms" title="Employment and pay">
        <PillChecks legend="Employment (none: any)" name="type" options={choices.types} on={w.types} />
        <div className="grid gap-4 sm:grid-cols-4">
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
      </Section>

      <Section id="leave-out" title="What you leave out" says="This holds whatever you picked above.">
        <Field label="Titles and companies" hint="One per line. A role with one of these in its title or company name is left out.">
          <textarea name="exclude" rows={2} defaultValue={w.exclude.join("\n")} className="input" />
        </Field>
        <LeaveOutFields p={p} c={more} words={words} />
      </Section>

      <Section id="searches" title="Searches" says="For the sites ColdDoor may not read: they make the links on Daily searches.">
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
        {message ? (
          <p role="status" className={`text-sm ${good ? "text-emerald-700" : "text-red-700"}`}>
            {message}
          </p>
        ) : (
          !saved && <p className="text-sm text-muted">Until you save this, ColdDoor goes by your profile.</p>
        )}
      </div>
    </KeepForm>
  );
}
