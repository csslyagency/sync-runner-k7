"use client";

import { useTransition } from "react";
import { setMailboxAction } from "@/app/actions";
import { Spinner } from "./ui";

/** "Send from this": picks the personal Gmail or the business address for this workspace's proposals. */
export function UseMailbox({ kind, chosen }: { kind: "personal" | "business"; chosen: boolean }) {
  const [pending, start] = useTransition();
  if (chosen) return <span className="chip border-emerald-200 bg-emerald-50 text-emerald-700">Proposals are sent from here</span>;
  return (
    <button type="button" className="btn btn-sm" disabled={pending} aria-busy={pending || undefined} onClick={() => start(() => setMailboxAction(kind))}>
      {pending && <Spinner />}
      Send proposals from this
    </button>
  );
}
