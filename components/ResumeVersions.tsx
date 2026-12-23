"use client";

import { useTransition } from "react";
import { removeResumeVersionAction, uploadPdfAction } from "@/app/actions";
import type { Variant } from "@/lib/resume";
import { Icon, Spinner } from "./ui";
import { useInBrowser } from "./useInBrowser";
import { useUpload } from "./useUpload";

export interface VersionCard {
  variant: Variant;
  label: string;
  hint: string;
  filename: string | null;
  pages: number | null;
  uploaded: string | null;
}

function Slot({ v, maxMb }: { v: VersionCard; maxMb: number }) {
  const { message, action, pending, onSubmit } = useUpload(uploadPdfAction, maxMb);
  const inBrowser = useInBrowser();
  const [removing, start] = useTransition();
  const has = Boolean(v.filename);
  return (
    <div className={`flex h-full flex-col rounded-2xl border p-4 ${has ? "border-line bg-white" : "border-dashed border-[#d9d5e8] bg-canvas/40"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold">{v.label}</p>
          <p className="mt-0.5 text-xs text-muted">{v.hint}</p>
        </div>
        {has ? (
          <span className="chip shrink-0 border-emerald-200 bg-emerald-50 text-emerald-700">Ready</span>
        ) : (
          <span className="chip shrink-0">Not added</span>
        )}
      </div>
      {has && (
        <div className="mt-3 flex items-center gap-2.5 rounded-xl bg-canvas px-3 py-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white text-brand-600 shadow-sm ring-1 ring-line">
            <Icon name="file" className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-medium">{v.filename}</span>
            <span className="block text-[12px] text-faint">
              {v.pages} page{v.pages === 1 ? "" : "s"}
              {v.uploaded && inBrowser ? ` · added ${new Date(v.uploaded).toLocaleDateString()}` : ""}
            </span>
          </span>
          <a className="btn btn-sm" href={`/api/resume-file?version=${v.variant}&t=${encodeURIComponent(v.uploaded ?? "")}`} target="_blank" rel="noreferrer">
            Open
          </a>
        </div>
      )}
      <form action={action} onSubmit={onSubmit} className="mt-auto space-y-2 pt-3">
        <input type="hidden" name="kind" value={`version-${v.variant}`} />
        <input
          type="file"
          name="file"
          accept="application/pdf"
          required
          aria-label={`${v.label} resume PDF`}
          className="block w-full text-xs text-muted file:mr-3 file:h-8 file:rounded-lg file:border file:border-line file:bg-white file:px-3 file:text-xs file:font-semibold file:text-ink"
        />
        <div className="flex flex-wrap items-center gap-2">
        <button className="btn btn-sm btn-primary" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          {pending ? "Reading…" : has ? "Replace" : "Add"}
        </button>
        {has && (
          <button
            type="button"
            className="btn btn-sm btn-ghost btn-danger"
            disabled={removing}
            aria-busy={removing || undefined}
            onClick={() => {
              if (window.confirm(`Remove the ${v.label} version? Those roles then get your full-stack version.`)) start(() => removeResumeVersionAction(v.variant));
            }}
          >
            {removing && <Spinner />}
            Remove
          </button>
        )}
        </div>
      </form>
      {message && (
        <p className={`mt-2 text-xs ${/saved/.test(message) ? "text-emerald-700" : "text-red-700"}`} role="status">
          {message}
        </p>
      )}
    </div>
  );
}

export function ResumeVersions({ cards, maxMb }: { cards: VersionCard[]; maxMb: number }) {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {cards.map((c) => (
        <Slot key={c.variant} v={c} maxMb={maxMb} />
      ))}
    </div>
  );
}
