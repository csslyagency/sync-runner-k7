"use client";

import { useTransition } from "react";
import { setCompanyStatusAction } from "@/app/actions";
import { Spinner } from "./ui";

export function SkipButton({ id, skipped, className = "" }: { id: number; skipped: boolean; className?: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className={`btn btn-ghost text-muted ${className}`}
      disabled={pending}
      aria-busy={pending || undefined}
      onClick={() => start(() => setCompanyStatusAction(id, skipped ? "new" : "skipped"))}
      title={skipped ? "Bring back into your matches" : "Hide this startup from your matches"}
    >
      {pending && <Spinner />}
      {skipped ? "Restore" : "Not for me"}
    </button>
  );
}
