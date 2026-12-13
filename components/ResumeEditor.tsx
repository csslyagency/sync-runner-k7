"use client";

import { useActionState } from "react";
import { saveResumeJsonAction } from "@/app/actions";
import { Spinner } from "./ui";

export function ResumeEditor({ json }: { json: string }) {
  const [message, action, pending] = useActionState(saveResumeJsonAction, null);
  return (
    <form action={action} className="space-y-2">
      <textarea name="json" defaultValue={json} rows={18} spellCheck={false} className="input font-mono text-[12px] leading-snug" />
      <div className="flex items-center gap-3">
        <button className="btn" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          {pending ? "Saving…" : "Save resume data"}
        </button>
        {message && <span className="text-xs text-stone-600">{message}</span>}
      </div>
    </form>
  );
}
