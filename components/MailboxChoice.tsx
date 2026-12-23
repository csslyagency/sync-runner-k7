"use client";

import { useState } from "react";
import { setMailboxAction } from "@/app/actions";
import { Spinner } from "./ui";
import { useHere } from "./workspace-here";
import { usePress } from "./press";

/** "Send from this": picks the personal Gmail or the business address for what this workspace sends. */
export function UseMailbox({ kind, chosen }: { kind: "personal" | "business"; chosen: boolean }) {
  const here = useHere();
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, press] = usePress(setProblem);
  if (chosen) return <span className="chip border-emerald-200 bg-emerald-50 text-emerald-700">{here.words.Pieces} are sent from here</span>;
  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        className="btn btn-sm w-fit"
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={() =>
          press(async () => {
            setProblem(await setMailboxAction(here.id, kind));
          })
        }
      >
        {pending && <Spinner />}
        Send {here.words.pieces} from this
      </button>
      {problem && <span className="text-xs text-red-700">{problem}</span>}
    </span>
  );
}
