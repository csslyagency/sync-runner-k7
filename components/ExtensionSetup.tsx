"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { createExtensionKeyAction, removeExtensionKeyAction, setApplyPerDayAction } from "@/app/actions";
import { EXTENSION_ID } from "@/lib/extension-id";
import { LocalTime } from "./Connections";
import { PendingButton } from "./PendingButton";
import { Icon, Spinner } from "./ui";

type Runtime = { sendMessage?: (id: string, msg: unknown, cb: (res: unknown) => void) => void; lastError?: unknown };
type Ping = { installed: boolean; connected: boolean; version?: string };

/** Asks the extension in this browser (if it's installed) whether it's there and connected. */
function ask<T>(msg: unknown): Promise<T | null> {
  return new Promise((resolve) => {
    const rt = (globalThis as { chrome?: { runtime?: Runtime } }).chrome?.runtime;
    if (!rt?.sendMessage) return resolve(null);
    const timer = setTimeout(() => resolve(null), 4000);
    try {
      rt.sendMessage(EXTENSION_ID, msg, (res) => {
        clearTimeout(timer);
        void rt.lastError; // reading it keeps "no extension" out of the console
        resolve((res as T) ?? null);
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

export function ExtensionSetup({ keyInfo, perDay }: { keyInfo: { created_at: string; last_used_at: string | null } | null; perDay: number }) {
  const [ext, setExt] = useState<Ping | null | "checking">("checking");
  const [shown, setShown] = useState<string | null>(null); // a key to paste, shown once
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<"connect" | "show" | "off" | null>(null);
  const [pending, start] = useTransition();
  const [copied, setCopied] = useState(false);
  const [perDayMsg, perDayAction] = useActionState(setApplyPerDayAction, null);

  useEffect(() => {
    let live = true;
    void ask<Ping>({ type: "colddoor-ping" }).then((p) => live && setExt(p));
    return () => {
      live = false;
    };
  }, []);

  const connect = () => {
    setBusy("connect");
    setNote(null);
    start(async () => {
      try {
        const key = await createExtensionKeyAction();
        const res = await ask<{ ok?: boolean; name?: string; error?: string }>({ type: "colddoor-connect", key });
        if (res?.ok) {
          setShown(null);
          setExt({ installed: true, connected: true });
          setNote({ ok: true, text: "Connected. Open any job application and click the ColdDoor icon." });
        } else {
          setShown(key);
          setNote({
            ok: false,
            text: res?.error
              ? `The extension answered: ${res.error}`
              : "The extension isn't in this browser yet (or is turned off). Install it with steps 1 and 2, then click Connect again, or paste this key in its settings.",
          });
        }
      } catch (e) {
        setNote({ ok: false, text: (e as Error).message });
      }
    });
  };

  const showKey = () => {
    setBusy("show");
    setNote(null);
    start(async () => {
      try {
        setShown(await createExtensionKeyAction());
      } catch (e) {
        setNote({ ok: false, text: (e as Error).message });
      }
    });
  };

  const turnOff = () => {
    if (!confirm("Turn off the extension's key? The extension stops working until you connect it again.")) return;
    setBusy("off");
    start(async () => {
      await removeExtensionKeyAction();
      setShown(null);
      setNote({ ok: true, text: "Turned off. The old key no longer works." });
    });
  };

  const isBusy = (k: typeof busy) => pending && busy === k;
  const status =
    ext === "checking" ? (
      <span className="inline-flex items-center gap-2 text-muted">
        <Spinner /> Looking for the extension in this browser…
      </span>
    ) : ext?.installed ? (
      ext.connected ? (
        <span className="inline-flex items-center gap-2 font-medium text-emerald-700">
          <span className="h-2 w-2 rounded-full bg-emerald-500" /> Installed and connected in this browser
        </span>
      ) : (
        <span className="inline-flex items-center gap-2 font-medium text-amber-700">
          <span className="h-2 w-2 rounded-full bg-amber-500" /> Installed, not connected yet
        </span>
      )
    ) : (
      <span className="inline-flex items-center gap-2 text-muted">
        <span className="h-2 w-2 rounded-full bg-stone-300" /> Not installed in this browser
      </span>
    );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-canvas/70 px-3.5 py-2.5 text-sm">
        {status}
        {keyInfo && (
          <span className="text-xs text-muted">
            Key made <LocalTime iso={keyInfo.created_at} /> · last used <LocalTime iso={keyInfo.last_used_at} empty="not yet" />
          </span>
        )}
      </div>

      <ol className="space-y-3">
        <li className="flex gap-3 text-sm leading-relaxed">
          <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-canvas text-xs font-semibold">1</span>
          <div className="min-w-0 flex-1">
            <p>Download the extension and unzip it (double-click the file).</p>
            <a className="btn btn-sm mt-2" href="/colddoor-extension.zip" download>
              <Icon name="file" className="h-3.5 w-3.5" /> Download the extension (.zip)
            </a>
          </div>
        </li>
        <li className="flex gap-3 text-sm leading-relaxed">
          <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-canvas text-xs font-semibold">2</span>
          <div className="min-w-0 flex-1">
            <p>
              Open <strong>brave://extensions</strong> (or <strong>chrome://extensions</strong>) in a new tab, switch on <strong>Developer mode</strong> (top right),
              click <strong>Load unpacked</strong> and choose the <strong>colddoor-extension</strong> folder. Then pin it from the puzzle-piece menu.
            </p>
            <button
              type="button"
              className="mt-2 text-xs font-medium text-brand-600 hover:underline"
              onClick={() => void navigator.clipboard.writeText("brave://extensions").then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))}
            >
              {copied ? "Copied" : "Copy brave://extensions"}
            </button>
          </div>
        </li>
        <li className="flex gap-3 text-sm leading-relaxed">
          <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-canvas text-xs font-semibold">3</span>
          <div className="min-w-0 flex-1">
            <p>Connect it to your ColdDoor account (making a new key turns off the old one).</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="btn btn-sm btn-primary" disabled={pending} aria-busy={isBusy("connect") || undefined} onClick={connect}>
                {isBusy("connect") && <Spinner />}
                Connect the extension
              </button>
              <button type="button" className="btn btn-sm" disabled={pending} aria-busy={isBusy("show") || undefined} onClick={showKey}>
                {isBusy("show") && <Spinner />}
                Show a key to paste
              </button>
              {keyInfo && (
                <button type="button" className="btn btn-sm btn-ghost text-muted" disabled={pending} aria-busy={isBusy("off") || undefined} onClick={turnOff}>
                  {isBusy("off") && <Spinner />}
                  Turn off
                </button>
              )}
            </div>
          </div>
        </li>
        <li className="flex gap-3 text-sm leading-relaxed">
          <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-canvas text-xs font-semibold">4</span>
          <p className="min-w-0 flex-1">
            On a job&apos;s application page, click the ColdDoor icon (or press <strong>Alt+Shift+F</strong>) and choose <strong>Fill this form</strong>. Check every
            field, answer the ones marked amber, press Submit yourself, then click <strong>I submitted it</strong>.
          </p>
        </li>
      </ol>

      {note && (
        <p className={`rounded-xl px-3.5 py-2.5 text-sm ${note.ok ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`} role="status">
          {note.text}
        </p>
      )}
      {shown && (
        <div className="rounded-xl border border-brand-200 bg-brand-50/60 p-3.5">
          <p className="text-sm font-medium">Your extension key (shown once)</p>
          <p className="mt-0.5 text-xs text-muted">Right-click the ColdDoor icon → Options, paste it there and click Connect. Keep it private: it lets the extension fill forms with your details.</p>
          <div className="mt-2 flex gap-2">
            <input readOnly value={shown} className="input min-w-0 flex-1 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn btn-sm" onClick={() => void navigator.clipboard.writeText(shown)}>
              Copy
            </button>
          </div>
        </div>
      )}

      <form action={perDayAction} className="border-t border-line pt-4">
        <label htmlFor="apply_per_day" className="label">
          Roles on the Dashboard&apos;s apply list each day
        </label>
        <div className="flex items-center gap-2">
          <input id="apply_per_day" name="apply_per_day" type="number" min={0} max={40} defaultValue={perDay} className="input w-28" />
          <PendingButton className="btn btn-sm" pendingText="Saving…">
            Save
          </PendingButton>
        </div>
        {perDayMsg && <p className="mt-2 text-xs text-muted">{perDayMsg}</p>}
      </form>
    </div>
  );
}
