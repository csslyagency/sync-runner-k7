"use client";

import { useActionState } from "react";
import { uploadPdfAction } from "@/app/actions";
import { Spinner } from "./ui";

export function UploadPdf({ kind, label, hint }: { kind: string; label: string; hint: string }) {
  const [message, action, pending] = useActionState(uploadPdfAction, null);
  return (
    <form action={action} className="rounded-xl border border-stone-200 p-4">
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
      {message && <p className="mt-2 text-xs text-stone-600">{message}</p>}
    </form>
  );
}
