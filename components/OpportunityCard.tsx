"use client";

import { useState } from "react";
import { setOpportunityKindAction, setOpportunityStatusAction, writeProposalAction } from "@/app/actions";
import { CLASS_LABEL, FREELANCE_CLASSES, FRESHNESS_LABEL } from "@/lib/freelance/classify";
import { WORK_CHIP, WORK_LABEL } from "@/lib/freelance/kinds";
import { sayFacts, sayPay } from "@/lib/freelance/say";
import { SOURCE_NAME } from "@/lib/freelance/source-names";
import type { Opportunity } from "@/lib/freelance/store";
import type { FitView } from "@/lib/relevance/fit-facts";
import { FillWithColdDoor } from "./FillWithColdDoor";
import { Badges, FitFacts, Verdict, WhyFit } from "./Fit";
import { Icon, Spinner } from "./ui";
import { tellApplied } from "./tell-extension";
import { useHere, useWho } from "./workspace-here";
import { usePress } from "./press";

/** Said once by the server and kept: a minute later the browser would say something else (suppressHydrationWarning where it's shown). */
function age(iso: string | null): string {
  const t = Date.parse(iso ?? "");
  if (!Number.isFinite(t)) return "posting time unknown";
  const m = Math.max(0, Math.round((Date.now() - t) / 60_000));
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

const SITES: Record<string, string> = { "linkedin.com": "LinkedIn", "naukri.com": "Naukri", "indeed.com": "Indeed", "glassdoor.com": "Glassdoor", "glassdoor.co.in": "Glassdoor", "foundit.in": "foundit", "instahyre.com": "Instahyre", "wellfound.com": "Wellfound", "shine.com": "Shine", "timesjobs.com": "TimesJobs", "cutshort.io": "Cutshort", "upwork.com": "Upwork", "ziprecruiter.com": "ZipRecruiter" };

/** "https://in.linkedin.com/jobs/view/…" → "LinkedIn"; another site → its own address. */
function siteName(url: string | null): string | null {
  try {
    const host = new URL(url ?? "").hostname.replace(/^www\./, "");
    const known = Object.keys(SITES).find((d) => host === d || host.endsWith(`.${d}`));
    return known ? SITES[known] : host || null;
  } catch {
    return null;
  }
}

const TONE: Record<string, string> = {
  critical: "bg-emerald-50 text-emerald-700 border-emerald-200",
  very_high: "bg-emerald-50 text-emerald-700 border-emerald-200",
  high: "bg-sky-50 text-sky-700 border-sky-200",
  normal: "bg-sky-50 text-sky-700 border-sky-200",
};

/** What kind of work it is, as a chip you can change when the rules got it wrong. */
function KindChip({ o }: { o: Opportunity }) {
  const here = useHere();
  const [pending, press] = usePress();
  return (
    <span className={`chip relative border-brand-100 bg-brand-50 pr-5 text-brand-700 ${pending ? "opacity-60" : ""}`} title={o.kindSet ? "You said what kind this is" : "Not right? Pick the kind yourself"}>
      <select
        aria-label={`Kind of work: ${o.title}`}
        value={o.kindSet ?? o.cls}
        disabled={pending}
        onChange={(e) => press(() => setOpportunityKindAction(here.id, o.id, e.target.value))}
        className="-my-1 cursor-pointer appearance-none bg-transparent py-1 text-inherit outline-none [field-sizing:content] focus-visible:underline"
      >
        {FREELANCE_CLASSES.map((c) => (
          <option key={c} value={c}>
            {CLASS_LABEL[c]}
          </option>
        ))}
        {o.kindSet && <option value="">Undo: as it was sorted</option>}
      </select>
      <Icon name="chevron" className="pointer-events-none absolute right-1.5 h-2.5 w-2.5 rotate-90" />
    </span>
  );
}

/** One listing: the source's own link (each source asks for it), what kind of work, whether it's for you and why it fits (`view`, lib/relevance/fit-facts.ts). `description` is only its beginning (lib/freelance/say.ts, opening). */
export function OpportunityCard({ o, view, detailed = false }: { o: Opportunity; view: FitView; detailed?: boolean }) {
  const here = useHere();
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, press] = usePress(setProblem);
  const [writing, pressWrite] = usePress(setProblem);
  const who = useWho();
  const set = (status: string) =>
    press(async () => {
      await setOpportunityStatusAction(here.id, o.id, status);
      if (status === "applied") tellApplied(o.id, here.id, true, who);
    });
  const write = () =>
    pressWrite(async () => {
      const why = await writeProposalAction(here.id, o.id); // opens the editor when it's written
      if (why) setProblem(why);
    });
  const source = SOURCE_NAME[o.source] ?? o.source;
  const postedOn = o.source === "jsearch" ? siteName(o.applyUrl) : null;
  // its own words for the deal; before it's been read by the present rules, only the pay its source gives
  const deal = o.facts ? sayFacts(o.facts) : [o.budget ? sayPay({ min: o.budget.min, max: o.budget.max, currency: o.budget.currency, per: null }) : null].filter((x) => x !== null);
  return (
    <li className={`card p-4 transition sm:p-5 ${pending ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <KindChip o={o} />
            {here.mode === "combined" && o.belongs.work === "unclear" && (
              <span className={`chip ${WORK_CHIP.unclear}`} title={o.belongs.why}>
                {WORK_LABEL.unclear}: contractor or freelance?
              </span>
            )}
            <span className={`chip ${TONE[o.freshness] ?? "border-line bg-stone-50 text-muted"}`} title={FRESHNESS_LABEL[o.freshness]} suppressHydrationWarning>
              {age(o.postedAt)}
            </span>
            {o.score !== null && (
              <span className="chip border-line bg-white text-ink" title={o.sure ? { high: "The post says enough to judge by", medium: "The post says some of what's needed to judge by", low: "The post says little to judge by" }[o.sure] : undefined}>
                {o.score}% fit{o.sure === "low" ? ", little to go on" : ""}
              </span>
            )}
            {o.flags.map((f) => (
              <span key={f} className="chip border-amber-200 bg-amber-50 text-amber-800" title="A warning sign: check before you reply">
                ⚠ {f}
              </span>
            ))}
          </div>
          <h3 className="mt-2 text-[16px] font-semibold leading-snug">{o.title}</h3>
          <p className="mt-0.5 text-sm text-muted">{[o.client, o.location].filter(Boolean).join(" · ")}</p>
          {!detailed && deal.length > 0 && <p className="mt-1 text-sm font-medium text-ink/90">{deal.join(" · ")}</p>}
          {o.description && <p className="mt-2 line-clamp-3 text-sm text-ink/80">{o.description}</p>}
          <Badges list={view.badges} />
          <Verdict verdict={view.verdict} why={view.why} />
          <p className="mt-2 text-xs text-faint">
            {o.kindSet ? o.belongs.why : o.reason} {!detailed && o.scoreWhy.length && view.verdict !== "out" ? `Fit: ${o.scoreWhy.join("; ")}.` : ""}
            {o.missing.length > 0 && ` Asks for, and not in your profile: ${o.missing.join(", ")}.`}
          </p>
          {detailed && <FitFacts facts={view.facts} />}
          {view.verdict !== "out" && <WhyFit score={o.score} parts={view.parts} badges={view.badges} />}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {/* each source asks that listings link back to it: the button goes to its own page */}
        {(o.applyUrl || o.url) && (
          <a href={o.applyUrl ?? o.url} target="_blank" rel="noopener" className="btn btn-sm btn-primary">
            {o.source === "hn" ? "Read the post" : "Open and apply"}
            <Icon name="external" className="h-3.5 w-3.5" />
          </a>
        )}
        {o.source !== "hn" && o.status !== "applied" && o.status !== "dismissed" && <FillWithColdDoor job={o.id} url={o.applyUrl ?? o.url} />}
        {o.status !== "applied" && o.status !== "dismissed" && (
          <button type="button" className="btn btn-sm" disabled={writing} aria-busy={writing || undefined} onClick={write}>
            {writing ? <Spinner /> : <Icon name="sparkles" className="h-3.5 w-3.5" />}
            {writing ? `Writing the ${here.words.piece} (about 15 s)…` : `Write ${here.words.piece === "application" ? "an application" : "a proposal"}`}
          </button>
        )}
        {o.status !== "saved" && (
          <button type="button" className="btn btn-sm" disabled={pending} onClick={() => set("saved")}>
            {pending && <Spinner />}
            Save
          </button>
        )}
        {o.status !== "applied" && (
          <button type="button" className="btn btn-sm" disabled={pending} onClick={() => set("applied")}>
            I applied
          </button>
        )}
        {o.status === "new" ? (
          <button type="button" className="btn btn-sm btn-ghost text-muted" disabled={pending} onClick={() => set("dismissed")}>
            Not for me
          </button>
        ) : (
          <button type="button" className="btn btn-sm btn-ghost text-muted" disabled={pending} onClick={() => set("new")}>
            Back to the list
          </button>
        )}
        <span className="ml-auto text-xs text-faint">
          {o.source === "manual" ? (
            "added by you"
          ) : (
            <>
              via{" "}
              <a href={o.url} target="_blank" rel="noopener" className="font-medium text-muted underline decoration-line underline-offset-2 hover:text-ink">
                {source}
              </a>
            </>
          )}
          {postedOn && ` (posted on ${postedOn})`}
          {o.alsoOn.length > 0 && (
            <>
              {" "}
              (also on{" "}
              {o.alsoOn.map((a, i) => (
                <span key={a.url}>
                  {i > 0 && ", "}
                  <a href={a.url} target="_blank" rel="noopener" className="underline decoration-line underline-offset-2 hover:text-ink">
                    {SOURCE_NAME[a.source] ?? a.source}
                  </a>
                </span>
              ))}
              )
            </>
          )}
        </span>
      </div>
      {problem && <p className="mt-2 text-sm text-red-700">{problem}</p>}
    </li>
  );
}
