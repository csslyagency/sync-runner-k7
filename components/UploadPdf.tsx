"use client";

import { uploadPdfAction } from "@/app/actions";
import { Spinner } from "./ui";
import { useUpload } from "./useUpload";

export function UploadPdf({ kind, label, hint, maxMb }: { kind: string; label: string; hint: string; maxMb: number }) {
  const { message, action, pending, onSubmit } = useUpload(uploadPdfAction, maxMb);
  return (
    <form action={action} onSubmit={onSubmit} className="card p-5">
      <input type="hidden" name="kind" value={kind} />
      <div className="text-sm font-semibold">{label}</div>
      <p className="mt-0.5 text-xs text-muted">{hint}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input type="file" name="file" accept="application/pdf" aria-label={label} className="min-w-0 max-w-full text-xs text-muted" required />
        <button className="btn btn-primary" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          {pending ? "Reading…" : "Upload"}
        </button>
      </div>
      {message && (
        <p className="mt-2 text-xs text-muted" role="status">
          {message}
        </p>
      )}
    </form>
  );
}
