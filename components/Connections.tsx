"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { addSenderAction, connectBrevoAction, connectClaudeAction, connectGeminiAction, connectGmailAction, setDefaultSenderAction, verifySenderAction } from "@/app/actions";
import { PasswordInput } from "./PasswordInput";
import { Icon, Spinner } from "./ui";
import { useInBrowser } from "./useInBrowser";
import { useHere } from "./workspace-here";

/** Gmail address + app password; checked by signing in once before anything is saved. */
export function ConnectGmailForm({ defaultAddress, stacked = false }: { defaultAddress: string; /** one field under the other, for a narrow column */ stacked?: boolean }) {
  const here = useHere();
  const [message, action, pending] = useActionState(connectGmailAction.bind(null, here.id), null);
  const ok = message?.startsWith("Connected");
  return (
    <form action={action} className="space-y-2">
      <div className={`grid grid-cols-1 gap-2 ${stacked ? "" : "sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"}`}>
        <input name="address" type="email" required defaultValue={defaultAddress} placeholder="you@gmail.com" className="input" aria-label="Gmail address" autoComplete="off" />
        <PasswordInput name="password" required placeholder="16-letter app password" className="font-mono" ariaLabel="Gmail app password" />
        <button className="btn btn-primary shrink-0" disabled={pending} aria-busy={pending || undefined}>
          {pending ? <Spinner /> : <Icon name="link" />}
          {pending ? "Checking Gmail…" : "Connect"}
        </button>
      </div>
      {message && <p className={`text-xs ${ok ? "text-emerald-700" : "text-red-700"}`}>{message}</p>}
    </form>
  );
}

/** A time in your own time zone, written only in the browser (the server's clock is UTC). */
export function LocalTime({ iso, empty = "not yet" }: { iso: string | null; empty?: string }) {
  const ready = useInBrowser();
  if (!iso) return <>{empty}</>;
  if (!ready) return <span className="tabular-nums">…</span>;
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60_000);
  const ago = mins < 1 ? "just now" : mins < 60 ? `${mins} min ago` : mins < 48 * 60 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} days ago`;
  return (
    <time dateTime={iso} title={d.toLocaleString()} className="tabular-nums">
      {ago}
    </time>
  );
}

/** Paste-a-key form used to connect Gemini or Brevo. The key goes straight to the server and is stored encrypted. */
export function ConnectKeyForm({ service, placeholder }: { service: "gemini" | "claude" | "brevo"; placeholder: string }) {
  const here = useHere();
  const connect = service === "gemini" ? connectGeminiAction.bind(null, here.id) : service === "claude" ? connectClaudeAction.bind(null, here.id) : connectBrevoAction;
  const [message, action, pending] = useActionState(connect, null);
  const ok = message?.startsWith("Connected");
  return (
    <form action={action} className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <PasswordInput name="key" required placeholder={placeholder} className="font-mono" ariaLabel={service === "gemini" ? "Gemini API key" : service === "claude" ? "Claude API key" : "Brevo API key"} />
        <button className="btn btn-primary shrink-0" disabled={pending} aria-busy={pending || undefined}>
          {pending ? <Spinner /> : <Icon name="link" />}
          {pending ? "Checking…" : "Connect"}
        </button>
      </div>
      {message && <p className={`text-xs ${ok ? "text-emerald-700" : "text-red-700"}`}>{message}</p>}
    </form>
  );
}

/** A button that runs a server action, optionally after a confirm, and shows the outcome. */
export function ServerButton({
  action,
  label,
  busy = "Working…",
  confirmText,
  className = "btn",
}: {
  action: () => Promise<string | void>;
  label: string;
  busy?: string;
  confirmText?: string;
  className?: string;
}) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        className={className}
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={() => {
          if (confirmText && !window.confirm(confirmText)) return;
          start(async () => {
            try {
              const r = await action();
              setNote(typeof r === "string" ? r : null);
            } catch (e) {
              unstable_rethrow(e); // the button leads to another page
              setNote(e instanceof Error ? e.message : String(e));
            }
          });
        }}
      >
        {pending && <Spinner />}
        {pending ? busy : label}
      </button>
      {note && <span className="max-w-xs text-xs text-muted">{note}</span>}
    </span>
  );
}

export function AddSenderForm({ defaultName }: { defaultName: string }) {
  const [message, action, pending] = useActionState(addSenderAction, null);
  return (
    <form action={action} className="space-y-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
        <input name="name" defaultValue={defaultName} placeholder="Name shown to founders" className="input" aria-label="Sender name" />
        <input name="email" type="email" required placeholder="you@yourdomain.com" className="input" aria-label="Sender email" />
        <button className="btn" disabled={pending} aria-busy={pending || undefined}>
          {pending ? <Spinner /> : <Icon name="plus" />}
          {pending ? "Adding…" : "Add sender"}
        </button>
      </div>
      {message && <p className={`text-xs ${message.startsWith("Brevo sent") ? "text-emerald-700" : "text-red-700"}`}>{message}</p>}
    </form>
  );
}

export function VerifySenderForm({ id }: { id: number }) {
  const [message, action, pending] = useActionState(verifySenderAction, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input name="otp" inputMode="numeric" pattern="[0-9 ]{6,7}" maxLength={7} required placeholder="6-digit code" className="input w-36 py-1.5" aria-label="Verification code" />
      <button className="btn btn-sm" disabled={pending} aria-busy={pending || undefined}>
        {pending && <Spinner />}
        {pending ? "Checking…" : "Verify"}
      </button>
      {message && <span className={`text-xs ${message.includes("verified") || message.includes("accepted") ? "text-emerald-700" : "text-red-700"}`}>{message}</span>}
    </form>
  );
}

export function MakeDefaultButton({ email }: { email: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn btn-sm btn-ghost"
      disabled={pending}
      aria-busy={pending || undefined}
      onClick={() => start(() => setDefaultSenderAction(email))}
    >
      {pending && <Spinner />}
      {pending ? "Saving…" : "Make default"}
    </button>
  );
}
