"use client";

import { useActionState } from "react";
import { changeMyPasswordAction, setSeatLimitAction } from "@/app/actions";
import { PasswordInput } from "./PasswordInput";
import { Spinner } from "./ui";

export function SeatLimitForm({ seats }: { seats: number }) {
  const [message, action, pending] = useActionState(setSeatLimitAction, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <label>
        <span className="label">Seat limit (accounts)</span>
        <input name="seats" type="number" min={1} max={100} defaultValue={seats} className="input w-28" />
      </label>
      <button className="btn" disabled={pending} aria-busy={pending || undefined}>
        {pending && <Spinner />}
        {pending ? "Saving…" : "Save"}
      </button>
      {message && <p className="w-full text-xs text-muted">{message}</p>}
    </form>
  );
}

/** Change the password; an account made with Google (no password yet) sets its first one. */
export function ChangePasswordForm({ hasPassword = true }: { hasPassword?: boolean }) {
  const [message, action, pending] = useActionState(changeMyPasswordAction, null);
  const ok = message?.startsWith("Password changed");
  return (
    <form action={action} className="grid max-w-md grid-cols-1 gap-3">
      {hasPassword && (
        <label>
          <span className="label">Current password</span>
          <PasswordInput name="current" required autoComplete="current-password" ariaLabel="Current password" />
        </label>
      )}
      <label>
        <span className="label">New password (at least 10 characters)</span>
        <PasswordInput name="next" required autoComplete="new-password" ariaLabel="New password" />
      </label>
      <button className="btn btn-primary w-fit" disabled={pending} aria-busy={pending || undefined}>
        {pending && <Spinner />}
        {pending ? "Saving…" : hasPassword ? "Change password" : "Set password"}
      </button>
      {message && <p className={`text-sm ${ok ? "text-emerald-700" : "text-red-700"}`}>{message}</p>}
    </form>
  );
}
