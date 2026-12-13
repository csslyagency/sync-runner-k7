"use client";

import { useFormStatus } from "react-dom";
import { Spinner } from "./ui";

export function SubmitButton({
  label,
  pendingLabel = "Saving…",
  className = "btn btn-primary",
}: {
  label: string;
  pendingLabel?: string;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} aria-busy={pending || undefined}>
      {pending && <Spinner />}
      {pending ? pendingLabel : label}
    </button>
  );
}
