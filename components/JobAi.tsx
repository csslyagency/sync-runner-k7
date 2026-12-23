"use client";

import Link from "@/components/Link";
import { useState, useTransition } from "react";
import { applyKitAction, interviewPrepAction } from "@/app/actions";
import type { ApplyKit, InterviewPrep } from "@/lib/ai";
import { CopyBlock } from "./CopyBlock";
import { Icon, Spinner } from "./ui";

/** Written with what your profile said then: it may not be true any more. */
function Before() {
  return (
    <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900" role="note">
      Your profile has changed since this was written. Write it again before you use it.
    </p>
  );
}

function NeedsGemini() {
  return (
    <p className="rounded-xl bg-canvas p-3 text-sm text-muted">
      <Link href="/settings#connections" className="font-medium text-brand-600 hover:underline">
        Connect Gemini
      </Link>{" "}
      (free) to write these.
    </p>
  );
}

export function ApplyKitPanel({ jobId, ready, initial }: { jobId: number; ready: boolean; initial: { kit: ApplyKit; model: string | null; before?: boolean } | null }) {
  const [data, setData] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fresh: boolean) =>
    start(async () => {
      setErr(null);
      try {
        setData(await applyKitAction(jobId, fresh));
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      }
    });
  if (!ready && !data) return <NeedsGemini />;
  return (
    <div className="space-y-4">
      {!data ? (
        <button className="btn btn-primary" disabled={pending} aria-busy={pending || undefined} onClick={() => run(false)}>
          {pending ? <Spinner /> : <Icon name="sparkles" />}
          {pending ? "Gemini is writing…" : "Write my cover letter and answers"}
        </button>
      ) : (
        <>
          {data.before && <Before />}
          <CopyBlock label="One-line pitch (summary field)" text={data.kit.pitch} rows={2} />
          <CopyBlock label="Why do you want to work here?" text={data.kit.why_company} rows={4} />
          <CopyBlock label="Cover letter" text={data.kit.cover_letter} rows={12} />
          <div className="flex flex-wrap items-center gap-3 text-xs text-faint">
            <span>Written by Gemini{data.model ? ` (${data.model})` : ""} from your profile. Read it before you use it.</span>
            <button className="inline-flex items-center gap-1.5 font-medium text-brand-600 hover:underline" disabled={pending} aria-busy={pending || undefined} onClick={() => run(true)}>
              {pending && <Spinner />}
              {pending ? "Rewriting…" : "Rewrite"}
            </button>
          </div>
        </>
      )}
      {err && <p className="text-sm text-red-700">{err}</p>}
    </div>
  );
}

export function PrepPanel({ jobId, ready, initial }: { jobId: number; ready: boolean; initial: { prep: InterviewPrep; model: string | null; before?: boolean } | null }) {
  const [data, setData] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fresh: boolean) =>
    start(async () => {
      setErr(null);
      try {
        setData(await interviewPrepAction(jobId, fresh));
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      }
    });
  if (!ready && !data) return <NeedsGemini />;
  return (
    <div className="space-y-4">
      {!data ? (
        <button className="btn" disabled={pending} aria-busy={pending || undefined} onClick={() => run(false)}>
          {pending ? <Spinner /> : <Icon name="target" />}
          {pending ? "Preparing…" : "Prepare me for the interview"}
        </button>
      ) : (
        <>
          {data.before && <Before />}
          <div className="divide-y divide-line rounded-2xl border border-line">
            {data.prep.questions.map((q) => (
              <details key={q.question} className="group p-3.5">
                <summary className="flex cursor-pointer list-none items-start justify-between gap-3 text-sm font-medium">
                  {q.question}
                  <Icon name="chevron" className="mt-0.5 h-4 w-4 shrink-0 text-faint transition group-open:rotate-90" />
                </summary>
                <p className="mt-2 text-sm leading-relaxed text-ink/85">{q.answer}</p>
              </details>
            ))}
          </div>
          {data.prep.ask_them.length > 0 && (
            <div>
              <p className="label">Ask them</p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-ink/85">
                {data.prep.ask_them.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          )}
          {data.prep.gaps.length > 0 && (
            <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-medium">Gaps to be ready for</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {data.prep.gaps.map((g) => (
                  <li key={g}>{g}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 text-xs text-faint">
            <span>Gemini{data.model ? ` (${data.model})` : ""}, from your profile and this post.</span>
            <button className="inline-flex items-center gap-1.5 font-medium text-brand-600 hover:underline" disabled={pending} aria-busy={pending || undefined} onClick={() => run(true)}>
              {pending && <Spinner />}
              {pending ? "Redoing…" : "Redo"}
            </button>
          </div>
        </>
      )}
      {err && <p className="text-sm text-red-700">{err}</p>}
    </div>
  );
}

export function CopyLine({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-start justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <p className="text-xs text-muted">{label}</p>
        <p className={`break-words text-sm ${value ? "text-ink" : "text-faint"}`}>{value || "Not filled in yet"}</p>
      </div>
      {value && (
        <button
          type="button"
          className="btn btn-sm btn-ghost shrink-0"
          onClick={() => void navigator.clipboard.writeText(value).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1200)))}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      )}
    </div>
  );
}
