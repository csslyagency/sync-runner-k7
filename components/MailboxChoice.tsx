"use client";

import { useTransition } from "react";
import { setMailboxAction } from "@/app/actions";
import { Spinner } from "./ui";
import { useHere } from "./workspace-here";

/** "Send from this": picks the personal Gmail or the business address for what this workspace sends. */
export function UseMailbox({ kind, chosen }: { kind: "personal" | "business"; chosen: boolean }) {
  const here = useHere();
  const [pending, start] = useTransition();
  if (chosen) return <span className="chip border-emerald-200 bg-emerald-50 text-emerald-700">{here.words.Pieces} are sent from here</span>;
  return (
    <button type="button" className="btn btn-sm" disabled={pending} aria-busy={pending || undefined} onClick={() => start(() => setMailboxAction(here.id, kind))}>
      {pending && <Spinner />}
      Send {here.words.pieces} from this
    </button>
  );
}
