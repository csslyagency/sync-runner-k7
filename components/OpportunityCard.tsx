"use client";

import { useState, useTransition } from "react";
import { setOpportunityStatusAction, writeProposalAction } from "@/app/actions";
import { CLASS_LABEL, FRESHNESS_LABEL } from "@/lib/freelance/classify";
import type { Opportunity } from "@/lib/freelance/store";
import { Icon, Spinner } from "./ui";

const SOURCE_NAME: Record<string, string> = { jsearch: "Google for Jobs", opentrain: "OpenTrain", aitrainer: "aitrainer.work", remotejobs: "RemoteJobs.org", fourdayweek: "4 Day Week", boards: "the company's careers page", himalayas: "Himalayas", jobicy: "Jobicy", remoteok: "Remote OK", weworkremotely: "We Work Remotely", hn: "Hacker News" };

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

function money(b: Opportunity["budget"]): string | null {
  if (!b) return null;
  const n = (v: number) => v.toLocaleString("en", { maximumFractionDigits: 0 });
  const range = b.min && b.max && b.min !== b.max ? `${n(b.min)}–${n(b.max)}` : n((b.min ?? b.max)!);
  return `${b.currency ?? ""} ${range}${b.period ? ` / ${b.period}` : ""}`.trim();
}

const TONE: Record<string, string> = {
  critical: "bg-emerald-50 text-emerald-700 border-emerald-200",
  very_high: "bg-emerald-50 text-emerald-700 border-emerald-200",
  high: "bg-sky-50 text-sky-700 border-sky-200",
  normal: "bg-sky-50 text-sky-700 border-sky-200",
};

/** One listing: the source's own link (each source asks for it), what kind of work, why it fits. */
export function OpportunityCard({ o }: { o: Opportunity }) {
  const [pending, start] = useTransition();
  const [writing, startWriting] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const set = (status: string) => start(() => setOpportunityStatusAction(o.id, status));
  const write = () =>
    startWriting(async () => {
      setProblem(null);
      const why = await writeProposalAction(o.id); // opens the editor when it's written
      if (why) setProblem(why);
    });
  const source = SOURCE_NAME[o.source] ?? o.source;
  const postedOn = o.source === "jsearch" ? siteName(o.applyUrl) : null;
  const pay = money(o.budget);
  return (
    <li className={`card p-4 transition sm:p-5 ${pending ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="chip border-brand-100 bg-brand-50 text-brand-700">{CLASS_LABEL[o.cls]}</span>
            <span className={`chip ${TONE[o.freshness] ?? "border-line bg-stone-50 text-muted"}`} title={FRESHNESS_LABEL[o.freshness]}>
              {age(o.postedAt)}
            </span>
            {o.score !== null && <span className="chip border-line bg-white text-ink">{o.score}% fit</span>}
            {o.flags.map((f) => (
              <span key={f} className="chip border-amber-200 bg-amber-50 text-amber-800" title="A warning sign: check before you reply">
                ⚠ {f}
              </span>
            ))}
          </div>
          <h3 className="mt-2 text-[16px] font-semibold leading-snug">{o.title}</h3>
          <p className="mt-0.5 text-sm text-muted">
            {[o.client, o.location, pay].filter(Boolean).join(" · ")}
          </p>
          {o.description && <p className="mt-2 line-clamp-3 whitespace-pre-line text-sm text-ink/80">{o.description}</p>}
          <p className="mt-2 text-xs text-faint">
            {o.reason} {o.scoreWhy.length ? `Fit: ${o.scoreWhy.join("; ")}.` : ""}
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {/* each source asks that listings link back to it: the button goes to its own page */}
        <a href={o.applyUrl ?? o.url} target="_blank" rel="noopener" className="btn btn-sm btn-primary">
          {o.source === "hn" ? "Read the post" : "Open and apply"}
          <Icon name="external" className="h-3.5 w-3.5" />
        </a>
        {o.status !== "applied" && o.status !== "dismissed" && (
          <button type="button" className="btn btn-sm" disabled={writing} aria-busy={writing || undefined} onClick={write}>
            {writing ? <Spinner /> : <Icon name="sparkles" className="h-3.5 w-3.5" />}
            {writing ? "Writing a proposal (about 15 s)…" : "Write a proposal"}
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
          via{" "}
          <a href={o.url} target="_blank" rel="noopener" className="font-medium text-muted underline decoration-line underline-offset-2 hover:text-ink">
            {source}
          </a>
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
