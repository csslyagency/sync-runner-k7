"use client";

import { useActionState, useState } from "react";
import { copyResumeAction, removeWorkFileAction, saveIdentityAction, saveWorkFileAction } from "@/app/actions";
import { FILE_MAX_MB } from "@/lib/freelance/file-limit";
import { ServerButton } from "./Connections";
import { Field } from "./Field";
import { KeepForm } from "./KeepForm";
import { Icon, Spinner } from "./ui";
import { useHere } from "./workspace-here";

/** The name emails come from, and where answers go when that isn't the sending address. */
export function IdentityForm({ name, replyTo, from }: { name: string; replyTo: string; from: string | null }) {
  const here = useHere();
  const [message, action, pending] = useActionState(saveIdentityAction.bind(null, here.id), null);
  const ok = Boolean(message?.startsWith("Saved."));
  return (
    <KeepForm action={action} saved={ok && !pending} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name they see" hint="Empty: the one in your profile.">
          <input name="name" defaultValue={name} maxLength={80} className="input" autoComplete="off" />
        </Field>
        <Field label="Answers go to" hint={from ? `Empty: ${from}. ColdDoor finds them there once you allow it, under Looking for answers.` : "Empty: the address it's sent from."}>
          <input name="replyTo" type="email" defaultValue={replyTo} maxLength={254} className="input" autoComplete="off" />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          Save
        </button>
        {message && (
          <span role="status" className={`text-sm ${ok ? "text-emerald-700" : "text-red-700"}`}>
            {message}
          </span>
        )}
      </div>
    </KeepForm>
  );
}

/** The PDF that goes along with this workspace's emails. */
export function WorkFileForm({ file, hasResume }: { file: { name: string; kb: number } | null; hasResume: boolean }) {
  const here = useHere();
  const [message, action, pending] = useActionState(saveWorkFileAction.bind(null, here.id), null);
  const [problem, setProblem] = useState<string | null>(null);
  const said = problem ?? message;
  return (
    <div className="space-y-3">
      {file && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line px-3.5 py-2.5 text-sm">
          <Icon name="file" className="h-4 w-4 text-muted" />
          <span className="min-w-0 flex-1 break-all font-medium">{file.name}</span>
          <span className="text-xs text-muted">{file.kb.toLocaleString("en")} KB</span>
          <ServerButton action={() => removeWorkFileAction(here.id)} label="Remove" className="btn btn-sm btn-ghost" confirmText={`Remove ${file.name}? Emails go without a file from then on.`} />
        </div>
      )}
      <form
        action={action}
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          const f = new FormData(e.currentTarget).get("file");
          const big = f instanceof File && f.size > FILE_MAX_MB * 1024 * 1024;
          setProblem(big ? `That PDF is over ${FILE_MAX_MB} MB. Use a smaller one: large files are what mail filters stop first.` : null);
          if (big) e.preventDefault();
        }}
      >
        <input name="file" type="file" accept="application/pdf,.pdf" required className="input w-auto min-w-0 flex-1 basis-60 py-1.5 text-sm" aria-label="PDF to send along" />
        <button className="btn" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          {file ? "Replace" : "Upload"}
        </button>
      </form>
      {hasResume && !file && <ServerButton action={() => copyResumeAction(here.id)} label="Copy my résumé from Regular Jobs" busy="Copying…" className="btn btn-sm" />}
      {said && (
        <p role="status" className={`text-sm ${said.startsWith("Saved") ? "text-emerald-700" : "text-red-700"}`}>
          {said}
        </p>
      )}
    </div>
  );
}
