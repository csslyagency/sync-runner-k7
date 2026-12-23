"use client";

import { useState, useTransition } from "react";
import { rewriteLinkedInAction } from "@/app/actions";
import type { LinkedInRewrite as Rewrite } from "@/lib/ai";
import { CopyBlock } from "./CopyBlock";
import { Spinner } from "./ui";
import { whyNot } from "./why-not";

export function LinkedInRewrite({ enabled, why }: { enabled: boolean; why: string }) {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<Rewrite | null>(null);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <button
        className="btn btn-primary"
        disabled={!enabled || pending}
        aria-busy={pending || undefined}
        title={enabled ? "Gemini polishes the text above using only your resume facts" : why}
        onClick={() =>
          start(async () => {
            setErr(null);
            try {
              setRes(await rewriteLinkedInAction());
            } catch (e) {
              setErr(whyNot(e));
            }
          })
        }
      >
        {pending && <Spinner />}
        {pending ? "Gemini is writing…" : "Polish with Gemini"}
      </button>
      {!enabled && <p className="text-xs text-stone-500">{why}</p>}
      {err && <p role="alert" className="text-xs text-red-700">{err}</p>}
      {res && (
        <div className="space-y-3 rounded-xl bg-indigo-50/50 p-3">
          <CopyBlock label="Headline (Gemini)" text={res.headline} rows={2} />
          <CopyBlock label="About (Gemini)" text={res.about} rows={9} />
          <CopyBlock label={`${res.current_role.title}: description (Gemini)`} text={res.current_role.bullets.map((b) => `• ${b}`).join("\n")} rows={6} />
          <CopyBlock label="Skills, in order (Gemini)" text={res.skills.join(", ")} rows={2} />
        </div>
      )}
    </div>
  );
}
