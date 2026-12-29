"use client";

import { useState, useTransition } from "react";
import { saveTailoringAction, tailorListingAction } from "@/app/actions";
import type { Base, State, TailorSettings } from "@/lib/tailored";
import { KeepForm } from "./KeepForm";
import { useAnswer } from "./press";
import { Select } from "./Select";
import { Spinner } from "./ui";
import { useHere } from "./workspace-here";
import { whyNot } from "./why-not";

const SAYS: Record<State["status"], string> = {
  none: "Not made yet. Claude reorders and rewords your own lines for this listing; nothing is added.",
  making: "It's being made. Look again in a minute.",
  ready: "Ready. Emails about this listing and the browser extension use this file.",
  failed: "It couldn't be made.",
  stale: "The one made before no longer counts.",
  needs: "",
};

/** The résumé made for one listing: what changed, on what grounds, and what the listing asks for that you don't show. */
export function TailoredPanel({ id, state: first }: { id: number; state: State }) {
  const here = useHere();
  const [state, setState] = useState(first);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const make = (again: boolean) =>
    start(async () => {
      setErr(null);
      try {
        setState(await tailorListingAction(here.id, id, again));
      } catch (e) {
        setErr(whyNot(e));
      }
    });
  const open = here.id ? `/api/tailored?work=${id}&w=${here.id}` : `/api/tailored?job=${id}`;
  const m = state.made;
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted">
        {SAYS[state.status]} {state.why}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {state.status === "ready" && (
          <>
            <a className="btn btn-sm" href={open} target="_blank" rel="noreferrer">
              Preview
            </a>
            <a className="btn btn-sm" href={`${open}&save=1`}>
              Download
            </a>
          </>
        )}
        {state.status !== "needs" && state.status !== "making" && (
          <button type="button" className={`btn btn-sm ${state.status === "ready" ? "btn-ghost" : "btn-primary"}`} disabled={pending} aria-busy={pending || undefined} onClick={() => make(state.status === "ready" || state.status === "failed")}>
            {pending && <Spinner />}
            {pending ? "Writing and checking… up to a minute" : state.status === "ready" ? "Make it again" : "Tailor my resume to this"}
          </button>
        )}
      </div>
      {err && (
        <p role="alert" className="text-red-700">
          {err}
        </p>
      )}
      {m && (
        <div className="space-y-3">
          {m.missing.length > 0 && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
              Asked for, and not in your resume (left out of it): {m.missing.map((x) => `${x.need}${x.required ? "" : " (a plus)"}`).join("; ")}.
            </p>
          )}
          <details className="rounded-xl border border-line p-3">
            <summary className="cursor-pointer font-medium">
              What changed ({m.changes.length}), {m.pages} {m.pages === 1 ? "page" : "pages"}
            </summary>
            <ul className="mt-2 space-y-3">
              {m.changes.map((c, i) => (
                <li key={i}>
                  <span className="font-medium">{c.where}</span>
                  <span className="mt-0.5 block text-muted">Yours: {c.before}</span>
                  <span className="mt-0.5 block">Now: {c.after}</span>
                </li>
              ))}
              {!m.changes.length && <li className="text-muted">Nothing: your resume fits as it is.</li>}
            </ul>
            {m.cut.length > 0 && <p className="mt-3 text-muted">Left out so it keeps to your page count: {m.cut.join(" · ")}</p>}
          </details>
          {m.matched.length > 0 && (
            <details className="rounded-xl border border-line p-3">
              <summary className="cursor-pointer font-medium">What it rests on ({m.matched.length})</summary>
              <ul className="mt-2 space-y-2">
                {m.matched.map((x, i) => (
                  <li key={i}>
                    <span className="font-medium">{x.need}</span>
                    <span className="block text-muted">{x.evidence.join(" · ")}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {m.kept.length > 0 && (
            <details className="rounded-xl border border-line p-3">
              <summary className="cursor-pointer font-medium">Turned down, your own words kept ({m.kept.length})</summary>
              <ul className="mt-2 space-y-2">
                {m.kept.map((x, i) => (
                  <li key={i}>
                    <span className="font-medium">{x.where}</span>: {x.why}.<span className="block text-muted">{x.wrote}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

/** When résumés are tailored by themselves, from which file, how many a day, and what happens when one can't be made. */
export function TailoringForm({ s, bases, connected, most }: { s: TailorSettings; bases: Base[]; connected: boolean; most: number }) {
  const here = useHere();
  const [message, action, pending] = useAnswer(saveTailoringAction.bind(null, here.id));
  const ok = Boolean(message?.startsWith("Saved"));
  return (
    <KeepForm action={action} saved={ok && !pending} className="space-y-4 text-sm">
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3.5">
        <input type="checkbox" name="auto" defaultChecked={s.auto} disabled={!connected && !s.auto} className="mt-0.5 h-4 w-4 accent-brand-600" />
        <span>
          <span className="block font-medium">Tailor my resume by itself for what I&apos;ve queued</span>
          <span className="mt-0.5 block text-xs text-muted">Only listings with a drafted email or proposal, or a form being filled. It uses your Claude key, within the limits above, about 5 to 10 US cents each with Opus.{!connected && " Connect Claude first."}</span>
        </span>
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="label">Start from</span>
          <Select name="base" defaultValue={s.base} className="input">
            {bases.length !== 1 && <option value="">{bases.length ? "Choose one" : "Upload a resume first"}</option>}
            {bases.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </Select>
        </label>
        <label className="block">
          <span className="label">At most, in 24 hours</span>
          <input name="perDay" defaultValue={s.perDay} inputMode="numeric" className="input" aria-describedby="tailor-most" />
          <span id="tailor-most" className="mt-1 block text-xs text-muted">Up to {most}. Every try counts.</span>
        </label>
        <label className="block sm:col-span-2">
          <span className="label">When it can&apos;t be made</span>
          <Select name="fallback" defaultValue={s.fallback} className="input">
            <option value="wait">Wait for me: nothing goes out by itself without it</option>
            <option value="original">Send my own resume as it is</option>
          </Select>
        </label>
      </div>
      <p className="text-xs leading-relaxed text-muted">
        Your own file is never changed. Claude sees the work in it and the listing, never your name, email, phone or links. A PDF is sorted into parts once, and every word is compared with your file. Employers, titles, dates and education can&apos;t be changed, and a line that says more than yours is turned down.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-sm btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Save tailoring"}
        </button>
        {message && (
          <span role="status" className={ok ? "text-emerald-700" : "text-red-700"}>
            {message}
          </span>
        )}
      </div>
    </KeepForm>
  );
}
