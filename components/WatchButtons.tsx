"use client";

import { addWatchListAction, markCompanyNewsSeenAction, removeWatchListAction, unwatchCompanyAction, watchCompanyAction } from "@/app/actions";
import { ServerButton } from "./Connections";
import { useAnswer } from "./press";
import { Spinner } from "./ui";
import { useHere } from "./workspace-here";

/** The company directory's buttons. Each sends the workspace its page was drawn for along. */

export function WatchButton({ company, name, on }: { company: string; name: string; on: boolean }) {
  const { id } = useHere();
  return (
    <span className="shrink-0" title={on ? `You watch ${name}` : `Tell me what's new at ${name}`}>
      <ServerButton key={String(on)} action={on ? unwatchCompanyAction.bind(null, id, company) : watchCompanyAction.bind(null, id, company)} label={on ? "Watching ✓" : "Watch"} busy={on ? "Stopping…" : "Adding…"} className={`btn btn-sm ${on ? "border-brand-200 bg-brand-50 text-brand-700" : ""}`} />
    </span>
  );
}

export function RemoveList({ list }: { list: number }) {
  const { id } = useHere();
  return <ServerButton action={removeWatchListAction.bind(null, id, list)} label="Remove" busy="Removing…" className="btn btn-sm" />;
}

export function NewsRead() {
  const { id } = useHere();
  return <ServerButton action={markCompanyNewsSeenAction.bind(null, id)} label="Mark as read" busy="…" className="btn btn-sm" />;
}

/** Keeps the filter on screen as a list that fills itself. */
export function WatchThis({ filter }: { filter: Record<string, string> }) {
  const { id } = useHere();
  const [message, action, pending] = useAnswer(addWatchListAction.bind(null, id));
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      {Object.entries(filter).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <button className="btn btn-sm" disabled={pending} aria-busy={pending || undefined}>
        {pending && <Spinner />}
        {pending ? "Saving…" : "Watch this list"}
      </button>
      <span className="text-xs text-muted" role={message ? "status" : undefined}>
        {message ?? "You're told when another company joins it, and about its new roles for you."}
      </span>
    </form>
  );
}
