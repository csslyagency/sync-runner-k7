"use client";

import { useActionState } from "react";
import { saveBusinessProfileAction } from "@/app/actions";
import type { BusinessProfile, PortfolioItem } from "@/lib/freelance/profile";
import { Spinner } from "./ui";

const asLines = (xs: string[]) => xs.join("\n");
const asItems = (xs: PortfolioItem[]) => xs.map((x) => [x.title, x.url, x.summary].filter((v, i) => v || i === 0).join(" | ")).join("\n");

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

/** Business profile (Freelance & Contractor): what proposals are written from, and nothing else. */
export function BusinessProfileForm({ p }: { p: BusinessProfile }) {
  const [message, action, pending] = useActionState(saveBusinessProfileAction, null);
  return (
    <form action={action} className="space-y-8">
      <section className="card space-y-4 p-5 sm:p-6">
        <h2 className="font-semibold">Who clients deal with</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name clients see" hint="Your own name, or your business's.">
            <input name="displayName" defaultValue={p.displayName} maxLength={100} className="input" />
          </Field>
          <Field label="Business email" hint="Shown in proposals. Sending from it is set up in Settings.">
            <input name="email" type="email" defaultValue={p.email} className="input" placeholder="hello@yourstudio.com" />
          </Field>
          <Field label="Website">
            <input name="website" defaultValue={p.website} className="input" placeholder="yourstudio.com" />
          </Field>
          <Field label="LinkedIn">
            <input name="linkedin" defaultValue={p.linkedin} className="input" />
          </Field>
          <Field label="GitHub">
            <input name="github" defaultValue={p.github} className="input" />
          </Field>
        </div>
        <Field label="What you do, in a few lines" hint="Plain words, the way you'd say it to a client.">
          <textarea name="description" defaultValue={p.description} rows={4} maxLength={2000} className="input" />
        </Field>
      </section>

      <section className="card space-y-4 p-5 sm:p-6">
        <h2 className="font-semibold">What you offer</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Services" hint="One per line: MVP builds, AI automation, dashboards…">
            <textarea name="services" defaultValue={asLines(p.services)} rows={5} className="input" />
          </Field>
          <Field label="Skills and technologies" hint="One per line or separated by commas.">
            <textarea name="skills" defaultValue={asLines(p.skills)} rows={5} className="input" />
          </Field>
          <Field label="Industries" hint="Optional. One per line.">
            <textarea name="industries" defaultValue={asLines(p.industries)} rows={3} className="input" />
          </Field>
          <Field label="Countries you work with" hint="Optional. Empty means anywhere.">
            <textarea name="countries" defaultValue={asLines(p.countries)} rows={3} className="input" />
          </Field>
        </div>
        <Field label="Experience" hint="Years, kinds of projects, who you've worked for. Only what's true: proposals quote it.">
          <textarea name="experience" defaultValue={p.experience} rows={4} maxLength={3000} className="input" />
        </Field>
        <Field label="Team" hint="For agencies and teams: who does what. Leave empty if it's just you.">
          <textarea name="team" defaultValue={p.team} rows={3} maxLength={2000} className="input" />
        </Field>
      </section>

      <section className="card space-y-4 p-5 sm:p-6">
        <h2 className="font-semibold">Proof</h2>
        <Field label="Portfolio" hint="One per line: Title | link | what it was. Real work only.">
          <textarea name="portfolio" defaultValue={asItems(p.portfolio)} rows={5} className="input font-mono text-[13px]" placeholder="Booking app for a clinic | https://… | Next.js, Stripe, 3 months" />
        </Field>
        <Field label="Case studies" hint="Same format. Name a client only if you may.">
          <textarea name="caseStudies" defaultValue={asItems(p.caseStudies)} rows={4} className="input font-mono text-[13px]" />
        </Field>
        <Field label="Certifications" hint="Optional. One per line.">
          <textarea name="certifications" defaultValue={asLines(p.certifications)} rows={2} className="input" />
        </Field>
      </section>

      <section className="card space-y-4 p-5 sm:p-6">
        <h2 className="font-semibold">Terms</h2>
        <p className="text-sm text-muted">Proposals mention a rate, budget or start date only if it&apos;s written here.</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Hourly rate">
            <input name="hourlyRate" defaultValue={p.hourlyRate} className="input" placeholder="40" inputMode="decimal" />
          </Field>
          <Field label="Smallest project you take">
            <input name="minimumBudget" defaultValue={p.minimumBudget} className="input" placeholder="2000" inputMode="decimal" />
          </Field>
          <Field label="Currency">
            <input name="currency" defaultValue={p.currency} maxLength={3} className="input uppercase" />
          </Field>
        </div>
        <Field label="Availability" hint="For example: 20 hours a week from 6 January.">
          <input name="availability" defaultValue={p.availability} maxLength={300} className="input" />
        </Field>
        <Field label="Signature" hint="Ends every proposal and email from this workspace.">
          <textarea name="signature" defaultValue={p.signature} rows={3} maxLength={600} className="input" />
        </Field>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          {pending ? "Saving…" : "Save profile"}
        </button>
        {message && <p className={`text-sm ${message.startsWith("Saved") ? "text-emerald-700" : "text-red-700"}`}>{message}</p>}
      </div>
    </form>
  );
}
