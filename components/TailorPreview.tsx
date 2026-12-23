"use client";

import { useState, useTransition } from "react";
import { previewTailoredAction } from "@/app/actions";
import { Spinner } from "./ui";
import { whyNot } from "./why-not";

export function TailorPreview({ jobId, label = "Preview tailored for your top match" }: { jobId?: number; label?: string }) {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<{ name: string; variant: string; company: string; title: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        className="btn"
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={() =>
          start(async () => {
            setErr(null);
            try {
              setRes(await previewTailoredAction(jobId));
            } catch (e) {
              setErr(whyNot(e));
            }
          })
        }
      >
        {pending && <Spinner />}
        {pending ? "Printing…" : label}
      </button>
      {res && (
        <a className="text-sm text-brand-600 hover:underline" href={`/api/resume-file?name=${res.name}&t=${Date.now()}`} target="_blank" rel="noreferrer">
          {jobId ? `Open your resume for this role (${res.variant} version) ↗` : `Open: ${res.company}, ${res.title} (${res.variant} version) ↗`}
        </a>
      )}
      {err && <span role="alert" className="text-xs text-red-700">{err}</span>}
    </div>
  );
}
