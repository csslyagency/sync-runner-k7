"use client";

import { useActionState, useState, useTransition } from "react";
import { connectGasAction, gasScriptAction } from "@/app/actions";
import { LocalTime } from "./Connections";
import { Icon, Spinner } from "./ui";

/** Setting up (or checking) the Google-side sender: the script to paste, and its web app address. */
export function GasSetup({
  connected,
  syncedAt,
  waiting,
  error,
  outdated = false,
  accounts = false,
}: {
  connected: boolean;
  syncedAt: string | null;
  waiting: number;
  error: string | null;
  /** the script in your Google account is an older version */
  outdated?: boolean;
  /** several people use this ColdDoor: there's no Mac, the scheduled refreshes do the work */
  accounts?: boolean;
}) {
  const [script, setScript] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, start] = useTransition();
  const [message, action, pending] = useActionState(connectGasAction, null);
  const ok = message?.startsWith("Connected");

  const show = () =>
    start(async () => {
      setScript(await gasScriptAction());
      setCopied(false);
    });
  const copy = async () => {
    if (!script) return;
    await navigator.clipboard.writeText(script);
    setCopied(true);
  };

  return (
    <div className="space-y-3 rounded-2xl border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{accounts ? "Send at the planned time (recommended)" : "Send even when your Mac is off"}</h3>
        <span className={`chip ${connected ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
          {connected ? "On: Google sends" : accounts ? "Off: sent at refresh times" : "Off: your Mac sends"}
        </span>
      </div>
      {connected ? (
        <p className="text-xs leading-relaxed text-muted">
          A small script in your Google account sends each email from your Gmail at its planned time, on Google&apos;s servers. ColdDoor uploads the next three days
          whenever it runs ({accounts ? "with every scheduled run" : "your Mac\u2019s hourly job"}, or you opening this website, even on your phone). {waiting} waiting at Google · last in step{" "}
          <LocalTime iso={syncedAt} />.
        </p>
      ) : (
        <p className="text-xs leading-relaxed text-muted">
          {accounts
            ? "Right now emails go out only when a scheduled run comes by, not at each founder's exact best minute."
            : "Right now your Mac sends, so nothing goes out while it\u2019s closed or asleep."}{" "}
          Set this up once (about 5 minutes) and Google sends each email at its planned time instead, while you&apos;re signed in as the Gmail above.
        </p>
      )}
      {error && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">{error}</p>}
      {connected && outdated && (
        <div className="space-y-1.5 rounded-xl bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900">
          <p>
            <strong>Update your Google sender (about 2 minutes).</strong> The new version looks in your Sent mail right before each email, so nobody gets an email
            twice, even when Google reports a send as failed that went out after all.
          </p>
          <ol className="list-decimal space-y-0.5 pl-4">
            <li>
              Press <em>Show the setup script</em> below, then <em>Copy script</em>.
            </li>
            <li>
              Open your ColdDoor script at{" "}
              <a className="font-medium underline" href="https://script.google.com/home" target="_blank" rel="noreferrer">
                script.google.com
              </a>
              , select everything, paste, and Save.
            </li>
            <li>
              <em>Deploy → Manage deployments</em> → the pencil → Version: <em>New version</em> → <em>Deploy</em>.
            </li>
          </ol>
          <p>The web app address stays the same, so there&apos;s nothing to change here. This note goes away after the next sync.</p>
        </div>
      )}

      {!connected && (
        <p className="text-xs">
          <a className="font-medium text-brand-600 hover:underline" href="/guides#google-sender">
            Step-by-step guide, with fixes for common snags
          </a>
        </p>
      )}
      {!connected && (
        <ol className="space-y-1.5 text-xs leading-relaxed text-ink">
          <li>
            <strong>1.</strong> Open{" "}
            <a className="font-medium text-brand-600 hover:underline" href="https://script.google.com/home/projects/create" target="_blank" rel="noreferrer">
              a new Apps Script project
            </a>
            , delete what&apos;s there, and paste the script (button below). Save.
          </li>
          <li>
            <strong>2.</strong> Left bar → <em>Services</em> (+) → <em>Gmail API</em> → <em>Add</em>.
          </li>
          <li>
            <strong>3.</strong> In the toolbar choose <em>setup</em> → <em>Run</em> → allow access. Google warns it isn&apos;t verified because it&apos;s your own script:{" "}
            <em>Advanced → Go to … (unsafe)</em>.
          </li>
          <li>
            <strong>4.</strong> <em>Deploy → New deployment</em> → type <em>Web app</em>; Execute as <em>Me</em>; Who has access <em>Anyone</em> → <em>Deploy</em>. Copy the
            Web app URL.
          </li>
          <li>
            <strong>5.</strong> Paste the URL below and press Connect.
          </li>
        </ol>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-sm" onClick={show} disabled={loading} aria-busy={loading || undefined}>
          {loading && <Spinner />}
          {loading ? "Preparing…" : script ? "Show the script again" : connected ? "Show the setup script" : "Show the script to paste"}
        </button>
        {script && (
          <button type="button" className="btn btn-sm btn-primary" onClick={copy}>
            <Icon name={copied ? "check" : "file"} /> {copied ? "Copied" : "Copy script"}
          </button>
        )}
      </div>
      {script && (
        <textarea
          readOnly
          value={script}
          className="input h-40 w-full font-mono text-[12px] leading-snug"
          aria-label="Apps Script to paste into script.google.com"
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
      {script && <p className="text-[12px] text-muted">The script holds a private token so only ColdDoor can use it. Don&apos;t share it.</p>}

      {!connected && (
        <form action={action} className="space-y-2">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input name="url" required placeholder="https://script.google.com/macros/s/…/exec" className="input font-mono text-[13px]" aria-label="Web app URL" />
            <button className="btn btn-primary shrink-0" disabled={pending} aria-busy={pending || undefined}>
              {pending ? <Spinner /> : <Icon name="link" />}
              {pending ? "Checking…" : "Connect"}
            </button>
          </div>
          {message && <p className={`text-xs ${ok ? "text-emerald-700" : "text-red-700"}`}>{message}</p>}
        </form>
      )}
    </div>
  );
}
