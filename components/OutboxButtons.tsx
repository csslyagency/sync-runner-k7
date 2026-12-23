"use client";

import { useState } from "react";
import { approveReadyAction, checkAnswersAction, lookInSentAction } from "@/app/actions";
import { Icon, Spinner } from "./ui";
import { useHere } from "./workspace-here";
import { usePress } from "./press";

/** One press, and what came of it beside the button. */
function Press({ label, icon, primary = false, confirm, task }: { label: string; icon: "search" | "check"; primary?: boolean; confirm?: string; task: () => Promise<string> }) {
  const [note, setNote] = useState<string | null>(null);
  const [pending, press] = usePress(setNote);
  return (
    <span className="inline-flex max-w-sm flex-col items-start gap-1">
      <button
        type="button"
        className={`btn btn-sm ${primary ? "btn-primary" : ""}`}
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={() => {
          if (confirm && !window.confirm(confirm)) return;
          press(async () => setNote(await task()));
        }}
      >
        {pending ? <Spinner /> : <Icon name={icon} className="h-4 w-4" />} {label}
      </button>
      {note && (
        <span role="status" className="text-xs text-muted">
          {note}
        </span>
      )}
    </span>
  );
}

/** Approves everything that passed its checks. */
export function ApproveReady({ count }: { count: number }) {
  const here = useHere();
  return <Press label={count === 1 ? "Approve it" : `Approve all ${count}`} icon="check" primary confirm={`Approve ${count === 1 ? "it" : `these ${count}`}? Each is sent at a good time, from your chosen address.`} task={() => approveReadyAction(here.id)} />;
}

/** Looks for answers in the mailboxes this workspace may read. */
export function CheckAnswers() {
  const here = useHere();
  return <Press label="Check now" icon="search" task={() => checkAnswersAction(here.id)} />;
}

/** Asks the mailbox's Sent mail what became of the ones that aren't sure or confirmed. */
export function LookInSent() {
  const here = useHere();
  return <Press label="Look in Sent mail now" icon="search" task={() => lookInSentAction(here.id)} />;
}
