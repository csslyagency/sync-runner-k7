"use client";

import { useActionState } from "react";
import { saveAnswersAction } from "@/app/actions";
import type { ApplyAnswers } from "@/lib/jobs";
import { KeepForm } from "./KeepForm";
import { Spinner } from "./ui";

const FIELDS: { key: keyof ApplyAnswers; label: string; placeholder: string; wide?: boolean }[] = [
  { key: "phone", label: "Phone", placeholder: "+91 …" },
  { key: "years_experience", label: "Years of experience", placeholder: "2.5" },
  { key: "notice_period", label: "Notice period", placeholder: "30 days / immediate" },
  { key: "earliest_start", label: "Earliest start date", placeholder: "January 2027" },
  { key: "current_ctc", label: "Current CTC", placeholder: "₹ … LPA" },
  { key: "expected_ctc", label: "Expected CTC", placeholder: "₹ … LPA" },
  { key: "relocate", label: "Open to relocating?", placeholder: "Yes, within India or abroad with a visa" },
  { key: "work_authorization", label: "Work authorisation / visa", placeholder: "Indian citizen; needs sponsorship abroad" },
  { key: "why_looking", label: "Why you're looking", placeholder: "One or two honest lines", wide: true },
];

export function AnswersForm({ answers }: { answers: ApplyAnswers }) {
  const [message, action, pending] = useActionState(saveAnswersAction, null);
  return (
    <KeepForm action={action} saved={!pending && Boolean(message?.startsWith("Saved"))} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <label key={f.key} className={f.wide ? "sm:col-span-2" : ""}>
            <span className="label">{f.label}</span>
            {f.wide ? (
              <textarea name={f.key} defaultValue={answers[f.key]} placeholder={f.placeholder} className="input min-h-[4rem]" />
            ) : (
              <input name={f.key} defaultValue={answers[f.key]} placeholder={f.placeholder} className="input" />
            )}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          {pending ? "Saving…" : "Save answers"}
        </button>
        {message && <span className="text-xs text-emerald-700">{message}</span>}
      </div>
    </KeepForm>
  );
}
