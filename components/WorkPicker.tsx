"use client";

import { useTransition } from "react";
import { setClientWorkAction, setOpportunityKindAction } from "@/app/actions";
import { WORK_CHIP, WORK_LABEL, type Belongs } from "@/lib/freelance/kinds";
import { Spinner } from "./ui";
import { useHere } from "./workspace-here";

/** Contractor or freelance work? You say; what the rules made of it stays beside it. */
export function WorkPicker({ what, id, belongs }: { what: "client" | "opportunity"; id: number; belongs: Belongs }) {
  const here = useHere();
  const [pending, start] = useTransition();
  const say = (work: "contractor" | "freelance" | "") =>
    start(() => (what === "client" ? setClientWorkAction(here.id, id, work) : setOpportunityKindAction(here.id, id, work === "contractor" ? "contract" : work)));
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5" role="group" aria-label="Which kind of work is this?">
      {(["contractor", "freelance"] as const).map((w) => (
        <button
          key={w}
          type="button"
          disabled={pending}
          aria-pressed={belongs.work === w}
          onClick={() => say(w)}
          className={`rounded-full border px-3 py-1 text-sm transition ${belongs.work === w ? `${WORK_CHIP[w]} font-medium` : "border-line bg-white text-muted hover:text-ink"}`}
        >
          {WORK_LABEL[w]}
        </button>
      ))}
      {belongs.by === "you" && (
        <button type="button" disabled={pending} onClick={() => say("")} className="px-1 text-xs text-muted underline underline-offset-4 hover:text-ink">
          Undo
        </button>
      )}
      {pending && <Spinner className="h-3.5 w-3.5" />}
    </span>
  );
}
