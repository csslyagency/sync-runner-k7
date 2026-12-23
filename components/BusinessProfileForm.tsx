"use client";

import { useRef, useState } from "react";
import { fillProfileFromResumeAction, saveBusinessProfileAction } from "@/app/actions";
import type { BusinessProfile, PortfolioItem } from "@/lib/freelance/profile";
import { KeepForm } from "./KeepForm";
import { Select } from "./Select";
import { Icon, Spinner } from "./ui";
import { useHere } from "./workspace-here";
import { useAnswer, usePress } from "./press";

const asLines = (xs: string[]) => xs.join("\n");
const asItems = (xs: PortfolioItem[]) => xs.map((x) => [x.title, x.url, x.summary].filter((v, i) => v || i === 0).join(" | ")).join("\n");
/** A field's text, as it's typed in the form. */
const asText = (v: BusinessProfile[keyof BusinessProfile]) => (Array.isArray(v) ? (typeof v[0] === "object" ? asItems(v as PortfolioItem[]) : asLines(v as string[])) : v);

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

/** The words for one person applying for contracts, and for a freelancer or business writing to clients. */
const WORDS = {
  contractor: {
    who: "You",
    name: ["Your name", ""],
    email: ["Email", "Shown in applications. Sending from it is set up in Settings."],
    about: ["About you, in a few lines", "What you do and what you're good at, in your own words."],
    offer: "What you do",
    services: ["Work you take on", "One per line: React contracts, API work, technical consulting…"],
    countries: ["Countries you can work in", "Where you already have the right to work. Mentioned only when a post asks."],
    experience: ["Experience", "Roles, companies, dates, what you did. Only what's true: applications quote it."],
    portfolio: ["Projects", "One per line: Title | link | what it was. Real work only."],
    availability: "For example: from 6 January, 40 hours a week, two weeks' notice.",
    signature: "Ends every application and email from this workspace.",
    terms: "Applications mention a rate or start date only if it's written here.",
  },
  freelance: {
    who: "Who clients deal with",
    name: ["Name clients see", "Your own name, or your business's."],
    email: ["Business email", "Shown in proposals. Sending from it is set up in Settings."],
    about: ["What you do, in a few lines", "Plain words, the way you'd say it to a client."],
    offer: "What you offer",
    services: ["Services", "One per line: MVP builds, AI automation, dashboards…"],
    countries: ["Countries you work with", "Optional. Empty means anywhere."],
    experience: ["Experience", "Years, kinds of projects, who you've worked for. Only what's true: proposals quote it."],
    portfolio: ["Portfolio", "One per line: Title | link | what it was. Real work only."],
    availability: "For example: 20 hours a week from 6 January.",
    signature: "Ends every proposal and email from this workspace.",
    terms: "Proposals mention a rate, budget or start date only if it's written here.",
  },
} as const;

/** The workspace's profile: what its proposals and applications are written from, and nothing else. */
export function BusinessProfileForm({ p }: { p: BusinessProfile }) {
  const here = useHere();
  const one = here.mode === "contractor";
  const w = WORDS[one ? "contractor" : "freelance"];
  const [message, action, pending] = useAnswer(saveBusinessProfileAction.bind(null, here.id));
  const form = useRef<HTMLFormElement>(null);
  const [filled, setFilled] = useState<{ ok: boolean; text: string } | null>(null);
  const [filling, press] = usePress((text) => setFilled(text ? { ok: false, text } : null));
  /** Copies your résumé into the empty fields, for you to check. Nothing is saved until you press Save. */
  const fill = () =>
    press(async () => {
      const r = await fillProfileFromResumeAction(here.id);
      if ("problem" in r) return setFilled({ ok: false, text: r.problem });
      let n = 0;
      let kept = 0;
      for (const [k, v] of Object.entries(r.fields)) {
        const field = form.current?.elements.namedItem(k) as HTMLInputElement | HTMLTextAreaElement | null;
        if (!field || !("value" in field)) continue;
        if (field.value.trim()) kept++;
        else {
          field.value = asText(v);
          n++;
        }
      }
      setFilled({
        ok: true,
        text: `${n ? `Filled in ${n} empty ${n === 1 ? "field" : "fields"} from your résumé.` : "Nothing was empty."}${kept ? ` ${kept} you'd already filled in ${kept === 1 ? "was" : "were"} left alone.` : ""}${n ? " Check them, then press Save profile." : ""}`,
      });
    });
  return (
    <KeepForm ref={form} action={action} saved={!pending && Boolean(message?.startsWith("Saved"))} className="space-y-8">
      {one && (
        <section className="card flex flex-wrap items-center gap-x-4 gap-y-3 p-5 sm:p-6">
          <div className="min-w-0 flex-1 basis-72">
            <h2 className="font-semibold">Start from your résumé</h2>
            <p className="mt-1 text-sm text-muted">
              Copies your name, links, skills, experience and projects from Regular Jobs into the empty fields below, word for word. You check them; nothing is saved until you press Save.
            </p>
            {filled && (
              <p role="status" className={`mt-2 text-sm ${filled.ok ? "text-emerald-700" : "text-amber-800"}`}>
                {filled.text}
              </p>
            )}
          </div>
          <button type="button" className="btn" disabled={filling} aria-busy={filling || undefined} onClick={fill}>
            {filling ? <Spinner /> : <Icon name="file" className="h-4 w-4" />}
            {filling ? "Reading it…" : "Fill in from my résumé"}
          </button>
        </section>
      )}

      <section className="card space-y-4 p-5 sm:p-6">
        <h2 className="font-semibold">{w.who}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={w.name[0]} hint={w.name[1]}>
            <input name="displayName" defaultValue={p.displayName} maxLength={100} className="input" />
          </Field>
          <Field label={w.email[0]} hint={w.email[1]}>
            <input name="email" type="email" defaultValue={p.email} className="input" placeholder={one ? "you@example.com" : "hello@yourstudio.com"} />
          </Field>
          <Field label="Website">
            <input name="website" defaultValue={p.website} className="input" placeholder={one ? "yourname.dev" : "yourstudio.com"} />
          </Field>
          <Field label="LinkedIn">
            <input name="linkedin" defaultValue={p.linkedin} className="input" />
          </Field>
          <Field label="GitHub">
            <input name="github" defaultValue={p.github} className="input" />
          </Field>
        </div>
        <Field label={w.about[0]} hint={w.about[1]}>
          <textarea name="description" defaultValue={p.description} rows={4} maxLength={2000} className="input" />
        </Field>
      </section>

      <section className="card space-y-4 p-5 sm:p-6">
        <h2 className="font-semibold">{w.offer}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={w.services[0]} hint={w.services[1]}>
            <textarea name="services" defaultValue={asLines(p.services)} rows={5} className="input" />
          </Field>
          <Field label="Skills and technologies" hint="One per line or separated by commas.">
            <textarea name="skills" defaultValue={asLines(p.skills)} rows={5} className="input" />
          </Field>
          <Field label="Industries" hint="Optional. One per line.">
            <textarea name="industries" defaultValue={asLines(p.industries)} rows={3} className="input" />
          </Field>
          <Field label={w.countries[0]} hint={w.countries[1]}>
            <textarea name="countries" defaultValue={asLines(p.countries)} rows={3} className="input" />
          </Field>
        </div>
        <Field label={w.experience[0]} hint={w.experience[1]}>
          <textarea name="experience" defaultValue={p.experience} rows={one ? 8 : 4} maxLength={3000} className="input" />
        </Field>
        {!one && (
          <Field label="Team" hint="For agencies and teams: who does what. Leave empty if it's just you.">
            <textarea name="team" defaultValue={p.team} rows={3} maxLength={2000} className="input" />
          </Field>
        )}
      </section>

      <section className="card space-y-4 p-5 sm:p-6">
        <h2 className="font-semibold">Proof</h2>
        <Field label={w.portfolio[0]} hint={w.portfolio[1]}>
          <textarea name="portfolio" defaultValue={asItems(p.portfolio)} rows={5} className="input font-mono text-[13px]" placeholder="Booking app for a clinic | https://… | Next.js, Stripe, 3 months" />
        </Field>
        {!one && (
          <Field label="Case studies" hint="Same format. Name a client only if you may.">
            <textarea name="caseStudies" defaultValue={asItems(p.caseStudies)} rows={4} className="input font-mono text-[13px]" />
          </Field>
        )}
        <Field label="Certifications" hint="Optional. One per line.">
          <textarea name="certifications" defaultValue={asLines(p.certifications)} rows={2} className="input" />
        </Field>
      </section>

      <section className="card space-y-4 p-5 sm:p-6">
        <h2 className="font-semibold">Terms</h2>
        <p className="text-sm text-muted">{w.terms}</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Rate">
            <input name="hourlyRate" defaultValue={p.hourlyRate} className="input" placeholder="40" inputMode="decimal" />
          </Field>
          <Field label="For each">
            <Select name="ratePer" defaultValue={p.ratePer} className="input">
              <option value="hour">Hour</option>
              <option value="day">Day</option>
              <option value="month">Month</option>
            </Select>
          </Field>
          <Field label="Currency">
            <input name="currency" defaultValue={p.currency} maxLength={3} className="input uppercase" />
          </Field>
          {!one && (
            <Field label="Smallest project you take">
              <input name="minimumBudget" defaultValue={p.minimumBudget} className="input" placeholder="2000" inputMode="decimal" />
            </Field>
          )}
        </div>
        <Field label="Availability" hint={w.availability}>
          <input name="availability" defaultValue={p.availability} maxLength={300} className="input" />
        </Field>
        <Field label="Signature" hint={w.signature}>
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
    </KeepForm>
  );
}
