"use client";

import { useState, useTransition } from "react";
import { setCompanyStatusAction } from "@/app/actions";
import { useRefreshSoon } from "./refresh-soon";
import { Spinner } from "./ui";

/** Not for me / Restore. Flips at once; the list catches up a moment after your last tap. */
export function SkipButton({ id, skipped, className = "" }: { id: number; skipped: boolean; className?: string }) {
  const [off, setOff] = useState(skipped);
  const [was, setWas] = useState(skipped);
  const [pending, start] = useTransition();
  const refreshSoon = useRefreshSoon();
  if (was !== skipped) {
    setWas(skipped); // the page has caught up
    setOff(skipped);
  }
  return (
    <button
      type="button"
      className={`btn btn-ghost text-muted ${className}`}
      disabled={pending}
      aria-busy={pending || undefined}
      onClick={() => {
        const next = !off;
        setOff(next);
        start(async () => {
          try {
            await setCompanyStatusAction(id, next ? "skipped" : "new");
            refreshSoon();
          } catch {
            setOff(!next);
          }
        });
      }}
      title={off ? "Bring back into your matches" : "Hide this startup from your matches"}
    >
      {pending && <Spinner />}
      {off ? "Restore" : "Not for me"}
    </button>
  );
}
