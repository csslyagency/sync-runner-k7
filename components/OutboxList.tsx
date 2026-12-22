"use client";

import { useState, useTransition } from "react";
import { bulkDraftAction } from "@/app/actions";
import { DraftCard, type DraftView } from "./DraftCard";
import { Spinner } from "./ui";

type BulkAction = "approve" | "unapprove" | "skip" | "restore" | "delete";

export function OutboxList({
  drafts,
  senders,
  defaultSender,
  onlySender = false,
  tab,
  canCancel,
  aiOn = false,
}: {
  drafts: DraftView[];
  senders: string[];
  defaultSender: string;
  onlySender?: boolean;
  tab: string;
  canCancel: boolean;
  aiOn?: boolean;
}) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  // the bulk action that was clicked: only its button shows the wheel, while all of them stay disabled
  const [busyAction, setBusyAction] = useState<BulkAction | null>(null);
  if (!pending && busyAction !== null) setBusyAction(null); // the transition has ended: forget it
  const busy = (action: BulkAction) => pending && busyAction === action;
  const ids = [...sel];
  const bulk = (action: BulkAction) => {
    // deleting is permanent: ask first
    if (action === "delete" && !window.confirm(`Delete ${ids.length} skipped email${ids.length === 1 ? "" : "s"} for good? This can't be undone.`)) return;
    setBusyAction(action);
    start(async () => {
      try {
        const n = await bulkDraftAction(ids, action);
        setNote(`${n} updated`);
        setSel(new Set());
      } catch (e) {
        setNote(e instanceof Error ? e.message : "That didn't work. Try again.");
      }
    });
  };
  const selectable = !["sent", "scheduled"].includes(tab);
  // one being sent, or one nobody knows about yet, isn't ticked: it has its own buttons
  const pick = drafts.filter((d) => d.status !== "sending");
  const allOn = pick.length > 0 && pick.every((d) => sel.has(d.id));

  return (
    <div>
      {selectable && drafts.length > 0 && (
        <div className="sticky top-[57px] z-20 -mx-4 mb-3 flex flex-wrap items-center gap-2 border-y border-line bg-white/90 px-4 py-2.5 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border lg:top-3">
          <label className="flex items-center gap-2 text-sm text-muted">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[#5b42f3]"
              checked={allOn}
              onChange={(e) => setSel(e.target.checked ? new Set(pick.map((d) => d.id)) : new Set())}
            />
            {sel.size ? `${sel.size} selected` : "Select all"}
          </label>
          {(tab === "drafts" || tab === "followups") && (
            <button className="btn btn-primary btn-sm" disabled={!sel.size || pending} aria-busy={busy("approve") || undefined} onClick={() => bulk("approve")}>
              {busy("approve") && <Spinner />}
              Approve
            </button>
          )}
          {tab === "approved" && (
            <button className="btn btn-sm" disabled={!sel.size || pending} aria-busy={busy("unapprove") || undefined} onClick={() => bulk("unapprove")}>
              {busy("unapprove") && <Spinner />}
              Back to review
            </button>
          )}
          {tab === "skipped" ? (
            <>
              <button className="btn btn-sm" disabled={!sel.size || pending} aria-busy={busy("restore") || undefined} onClick={() => bulk("restore")}>
                {busy("restore") && <Spinner />}
                Restore
              </button>
              <button className="btn btn-sm btn-danger" disabled={!sel.size || pending} aria-busy={busy("delete") || undefined} onClick={() => bulk("delete")}>
                {busy("delete") && <Spinner />}
                Delete
              </button>
            </>
          ) : (
            <button className="btn btn-ghost btn-sm btn-danger" disabled={!sel.size || pending} aria-busy={busy("skip") || undefined} onClick={() => bulk("skip")}>
              {busy("skip") && <Spinner />}
              Skip
            </button>
          )}
          {note && <span className="text-xs text-muted">{note}</span>}
        </div>
      )}
      <div className="grid grid-cols-1 gap-3">
        {drafts.map((d) => (
          <DraftCard
            key={d.id}
            draft={d}
            senders={senders}
            defaultSender={defaultSender}
            onlySender={onlySender}
            canCancel={canCancel}
            aiOn={aiOn}
            selectable={selectable}
            selected={sel.has(d.id)}
            onSelect={(on) =>
              setSel((s) => {
                const n = new Set(s);
                if (on) n.add(d.id);
                else n.delete(d.id);
                return n;
              })
            }
          />
        ))}
      </div>
    </div>
  );
}
