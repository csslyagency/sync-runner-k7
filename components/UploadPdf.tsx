"use client";

import { uploadPdfAction } from "@/app/actions";
import { Spinner } from "./ui";
import { useUpload } from "./useUpload";

export function UploadPdf({ kind, label, hint, maxMb }: { kind: string; label: string; hint: string; maxMb: number }) {
  const { message, action, pending, onSubmit } = useUpload(uploadPdfAction, maxMb);
  return (
    <form action={action} onSubmit={onSubmit} className="rounded-xl border border-stone-200 p-4">
      <input type="hidden" name="kind" value={kind} />
      <div className="text-sm font-semibold">{label}</div>
      <p className="mt-0.5 text-xs text-stone-500">{hint}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input type="file" name="file" accept="application/pdf" aria-label={label} className="text-xs file:mr-2 file:rounded-lg file:border file:border-stone-300 file:bg-white file:px-3 file:py-1.5" required />
        <button className="btn btn-primary" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          {pending ? "Reading…" : "Upload"}
        </button>
      </div>
      {message && (
        <p className="mt-2 text-xs text-stone-600" role="status">
          {message}
        </p>
      )}
    </form>
  );
}
