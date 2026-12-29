"use client";

import { USUAL_MOST_YEARS } from "@/lib/relevance/years";
import type { ReactNode } from "react";
import type { OpportunityPrefs } from "@/lib/relevance/prefs";
import type { Part, Weights } from "@/lib/relevance/weights";
import { Field, PillChecks } from "./Field";
import { Select } from "./Select";

/**
 * The parts of Opportunity preferences every workspace has (lib/relevance/prefs.ts), for the forms of
 * Regular Jobs and of client work. The words and lists come from the page, so the browser doesn't
 * load the rules behind them.
 */
export interface PreferenceChoices {
  fields: { id: string; label: string }[];
  modes: { id: string; label: string; says: string }[];
  levels: { id: string; label: string }[];
  industries: { id: string; label: string }[];
  hq: { id: string; label: string }[];
  relocate: { id: string; label: string }[];
  zones: string[];
  parts: { id: Part; label: string; says: string }[];
  usual: Weights;
  /** the words titles are searched with while there are none of your own, and what whole searches look like */
  phrases: string[];
  searches: string[];
  /** what it goes by now, in words: "Software and AI engineering, from the titles you look for" */
  read: { field: string; home: string; zone: string; years: string };
}

export function Section({ id, title, says, children }: { id?: string; title: string; says?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="card scroll-mt-24 space-y-5 p-5 sm:p-6">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {says && <p className="mt-1 max-w-3xl text-sm text-muted">{says}</p>}
      </div>
      {children}
    </section>
  );
}

/** One of several, each with what it means. */
function Choice({ name, options, on }: { name: string; options: { id: string; label: string; says?: string }[]; on: string }) {
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      {options.map((o) => (
        <label key={o.id} className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 transition hover:border-brand-200 has-[:checked]:border-brand-200 has-[:checked]:bg-brand-50">
          <input type="radio" name={name} value={o.id} defaultChecked={on === o.id} className="mt-0.5 accent-brand-600" />
          <span>
            <span className="block text-sm font-medium">{o.label}</span>
            {o.says && <span className="mt-0.5 block text-xs text-muted">{o.says}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}

function Tick({ name, on, label, says }: { name: string; on: boolean; label: string; says: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3">
      <input type="checkbox" name={name} defaultChecked={on} className="mt-0.5 h-4 w-4 accent-brand-600" />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="mt-0.5 block text-xs text-muted">{says}</span>
      </span>
    </label>
  );
}

/** How close a listing's work must be to yours. */
export function MatchingFields({ p, c }: { p: OpportunityPrefs; c: PreferenceChoices }) {
  return (
    <>
      <input type="hidden" name="prefsShown" value="1" />
      <div>
        <span className="label">How close it must be</span>
        <Choice name="mode_match" options={c.modes} on={p.mode} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Your field" hint={c.read.field}>
          <Select name="field" defaultValue={p.field} className="input">
            <option value="">From what you look for and your profile</option>
            {c.fields.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Related titles that are fine too" hint="One per line. They count as yours, after the ones above.">
          <textarea name="related" rows={2} defaultValue={p.related.join("\n")} className="input" />
        </Field>
      </div>
      <details className="group" open={p.also.length > 0}>
        <summary className="cursor-pointer text-sm font-medium text-brand-700">Other fields you also want{p.also.length ? ` (${p.also.length} on)` : ""}</summary>
        <div className="mt-3">
          <PillChecks legend="Listings of these fields count as your kind of work" name="also" options={c.fields.filter((f) => f.id !== p.field)} on={p.also} />
        </div>
      </details>
    </>
  );
}

/** Years, level and skills. */
export function ExperienceFields({ p, c, years }: { p: OpportunityPrefs; c: PreferenceChoices; years: { max: number | null; hint: string } }) {
  return (
    <>
      <PillChecks legend="Levels you want (none: by the years below)" name="level" options={c.levels} on={p.levels} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Years of experience asked for, at least" hint="A listing asking for fewer counts a little less. Empty: any.">
          <input name="minYears" defaultValue={p.minYears ?? ""} className="input" inputMode="decimal" />
        </Field>
        <Field label="…and at most" hint={years.hint}>
          <input name="maxYears" defaultValue={years.max ?? ""} className="input" inputMode="decimal" placeholder={String(USUAL_MOST_YEARS)} />
        </Field>
        <div className="sm:col-span-2">
          <Tick
            name="unsaidYears"
            on={p.unsaidYears}
            label="Also write and apply by itself when a listing doesn't say how many years it needs"
            says="Off: those wait for you. One that requires more years than you have never goes by itself, whatever this says."
          />
        </div>
        <Field label="Skills a listing must name" hint="One per line. One that names none of these is put under “Check first”.">
          <textarea name="required" rows={2} defaultValue={p.required.join("\n")} className="input" />
        </Field>
        <Field label="Skills that raise a listing" hint="One per line: the ones you'd most like to use.">
          <textarea name="preferred" rows={2} defaultValue={p.preferred.join("\n")} className="input" />
        </Field>
      </div>
    </>
  );
}

/** Words and industries to stay away from. These hold in every mode. */
export function LeaveOutFields({ p, c, words }: { p: OpportunityPrefs; c: PreferenceChoices; words: string[] }) {
  return (
    <>
      <Field label="Leave out listings that say" hint="One per line. A listing with one of these anywhere in it isn't for you: unpaid trial, night shift, equity only…">
        <textarea name="leaveWords" rows={2} defaultValue={words.join("\n")} className="input" />
      </Field>
      <details open={p.leaveIndustries.length > 0 || p.industries.length > 0}>
        <summary className="cursor-pointer text-sm font-medium text-brand-700">Industries to leave out or prefer</summary>
        <div className="mt-3 space-y-4">
          <PillChecks legend="Leave these out" name="leaveIndustry" options={c.industries} on={p.leaveIndustries} />
          <PillChecks legend="Prefer these" name="industry" options={c.industries} on={p.industries} />
        </div>
      </details>
    </>
  );
}

/** Companies in other countries, and what to do with a listing that doesn't say who may apply. */
export function AbroadFields({ p, c, children }: { p: OpportunityPrefs; c: PreferenceChoices; children?: ReactNode }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        {children}
        <Field label="Countries whose companies you'd like to work for" hint="Separated by commas: United States, Germany… They come first; it says nothing about where you'd live.">
          <input name="countries" defaultValue={p.countries.join(", ")} className="input" />
        </Field>
        <Field label="Where the company is from">
          <Select name="hq" defaultValue={p.hq} className="input">
            {c.hq.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Tick
        name="unsure"
        on={p.unsure}
        label="Also write by itself when a listing doesn't say who may apply"
        says="Off: a remote listing that names no country, and a company that lists no role, wait under “Check first” or for your review. One that says it's closed to you is never written to, whatever this says."
      />
    </>
  );
}

/** What the searches on other sites, and Google for Jobs, are asked with. */
export function SearchFields({ p, c }: { p: OpportunityPrefs; c: PreferenceChoices }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Words your titles are searched with" hint="One per line. Empty: the ones shown.">
        <textarea name="searchWords" rows={4} defaultValue={p.phrases.join("\n")} placeholder={c.phrases.slice(0, 4).join("\n")} className="input" />
      </Field>
      <Field label="Whole searches of your own" hint="One per line. They're asked first. Titles, places and plain words only: nothing about you.">
        <textarea name="ownSearches" rows={4} defaultValue={p.searches.join("\n")} placeholder={(c.searches.length ? c.searches : ["worldwide remote …"]).join("\n")} className="input" />
      </Field>
    </div>
  );
}

/** What the fit is made of. */
export function FitFields({ p, c }: { p: OpportunityPrefs; c: PreferenceChoices }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="High fit starts at" hint="From this fit on, a listing is on the High-fit page. 0 to 100.">
          <input name="highFit" defaultValue={p.highFit} className="input" inputMode="numeric" />
        </Field>
        <Field label="Leave out everything under" hint="Empty: nothing is left out for its fit alone.">
          <input name="leastFit" defaultValue={p.least ?? ""} className="input" inputMode="numeric" />
        </Field>
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-medium text-brand-700">What each part of the fit weighs</summary>
        <input type="hidden" name="weightsShown" value="1" />
        <p className="mt-2 text-xs text-muted">The fit says how well a listing suits you, out of 100. It&apos;s no chance of being hired. 0 takes a part out.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {c.parts.map((x) => (
            <label key={x.id} className="flex items-center gap-3">
              <input type="hidden" name={`usual_${x.id}`} value={c.usual[x.id]} />
              <input name={`weight_${x.id}`} defaultValue={p.weights[x.id] ?? c.usual[x.id]} className="input w-20 shrink-0" inputMode="numeric" aria-label={`${x.label}: how much it weighs`} />
              <span className="text-sm">
                {x.label}
                <span className="block text-xs text-muted">
                  {x.says} (usually {c.usual[x.id]})
                </span>
              </span>
            </label>
          ))}
        </div>
      </details>
      <div className="grid gap-3 sm:grid-cols-2">
        <Tick name="learn" on={p.learn} label="Let my own results move the fit" says="By at most 5 points, and only once there are enough answers of a kind. The Numbers page shows what was learned. Only from this workspace." />
        <Tick name="askAi" on={p.ai} label="Ask my Gemini about unclear listings" says="Up to 12 a day, only ones the rules can't place, each once. An answer counts only with the listing's own words behind it. Your Gemini key is used, and Claude only if you made it your paid backup. What's sent: the listing, the titles you look for and your country." />
      </div>
    </>
  );
}
