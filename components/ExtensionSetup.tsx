"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { connectExtensionAction, disconnectBrowserAction, setApplyPerDayAction, setBrowserGrantAction } from "@/app/actions";
import type { Browser, Grant } from "@/lib/extension-keys";
import { PERMISSIONS, type Permission } from "@/lib/extension-permissions";
import { askExtension } from "./extension-bridge";
import { LocalTime } from "./Connections";
import { PendingButton } from "./PendingButton";
import { Icon, Spinner } from "./ui";
import { since, useExtension, type Extension } from "./useExtension";
import { whyNot } from "./why-not";
import { useAnswer, usePress } from "./press";

type Room = { id: number; name: string };
const ALL = Object.keys(PERMISSIONS) as Permission[];

/** What a browser may do, and where. */
function Ticks({ grant, onChange, workspaces, disabled }: { grant: Grant; onChange: (g: Grant) => void; workspaces: Room[]; disabled?: boolean }) {
  const flip = <T,>(list: T[], x: T, on: boolean) => (on ? [...list.filter((y) => y !== x), x] : list.filter((y) => y !== x));
  return (
    <div className="space-y-3">
      {workspaces.length > 1 && (
        <fieldset disabled={disabled}>
          <legend className="label">In these workspaces</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-1.5">
            {workspaces.map((w) => (
              <label key={w.id} className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" className="accent-brand-600" checked={grant.workspaces.includes(w.id)} onChange={(e) => onChange({ ...grant, workspaces: flip(grant.workspaces, w.id, e.target.checked) })} />
                {w.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <fieldset disabled={disabled}>
        <legend className="label">It may</legend>
        <div className="grid gap-x-5 gap-y-2 sm:grid-cols-2">
          {ALL.map((p) => (
            <label key={p} className="flex cursor-pointer items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1 accent-brand-600"
                checked={p === "fill" || grant.permissions.includes(p)}
                disabled={p === "fill"}
                onChange={(e) => onChange({ ...grant, permissions: flip(grant.permissions, p, e.target.checked) })}
              />
              <span>
                <span className="font-medium">{PERMISSIONS[p].label}</span>
                <span className="block text-xs leading-relaxed text-muted">{PERMISSIONS[p].about}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3 text-sm leading-relaxed">
      <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-canvas text-xs font-semibold">{n}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

/** One connected browser: what it may do, changed or ended here. */
function BrowserRow({ b, workspaces, only }: { b: Browser; workspaces: Room[]; only: boolean }) {
  const [grant, setGrant] = useState<Grant>(b.grant);
  const [open, setOpen] = useState(false);
  const [doing, setDoing] = useState<"save" | "end" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, press] = usePress(setProblem);
  const rooms = workspaces.filter((w) => b.grant.workspaces.includes(w.id)).map((w) => w.name);
  const may = ALL.filter((p) => b.grant.permissions.includes(p)).map((p) => PERMISSIONS[p].label.toLowerCase());
  const save = () => {
    setDoing("save");
    press(async () => {
      const wrong = await setBrowserGrantAction(b.id, grant);
      setProblem(wrong);
      if (!wrong) setOpen(false);
    });
  };
  const end = () => {
    if (!confirm(`Disconnect ${b.name}? The extension there stops working until you connect it again.`)) return;
    setDoing("end");
    press(() => disconnectBrowserAction(b.id));
  };
  return (
    <li className="py-3.5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-sm font-semibold">{b.name}</p>
          <p className="mt-0.5 text-xs text-muted">
            Connected <LocalTime iso={b.created_at} /> · last used <LocalTime iso={b.last_used_at} empty="not yet" />
          </p>
          <p className="mt-0.5 text-xs text-muted">
            {workspaces.length > 1 && <>In {rooms.length ? rooms.join(", ") : "no workspace you can still open"}. </>}
            May {may.join(", ")}.
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn btn-sm" aria-expanded={open} disabled={pending} onClick={() => (setOpen((o) => !o), setGrant(b.grant), setProblem(null))}>
            {open ? "Close" : "Change"}
          </button>
          <button type="button" className="btn btn-sm btn-ghost text-muted" disabled={pending} aria-busy={(pending && doing === "end") || undefined} onClick={end}>
            {pending && doing === "end" && <Spinner />}
            {only ? "Turn off" : "Disconnect"}
          </button>
        </div>
      </div>
      {open && (
        <div className="mt-3 space-y-3 rounded-xl border border-line bg-canvas/60 p-3.5">
          <Ticks grant={grant} onChange={setGrant} workspaces={workspaces} disabled={pending} />
          <button type="button" className="btn btn-sm btn-primary" disabled={pending} aria-busy={(pending && doing === "save") || undefined} onClick={save}>
            {pending && doing === "save" && <Spinner />}
            Save
          </button>
        </div>
      )}
      {problem && (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {problem}
        </p>
      )}
    </li>
  );
}

function Status({ ext, latest }: { ext: Extension; latest: string }) {
  const dot = (tone: string) => <span className={`h-2 w-2 shrink-0 rounded-full ${tone}`} />;
  if (ext.checking)
    return (
      <span className="inline-flex items-center gap-2 text-muted">
        <Spinner /> Looking for the extension in this browser…
      </span>
    );
  if (!ext.installed)
    return (
      <span className="inline-flex items-center gap-2 text-muted">
        {dot("bg-stone-300")} Not installed in this browser
      </span>
    );
  const amber = "inline-flex items-center gap-2 font-medium text-amber-700";
  if (ext.other)
    return (
      <span className={amber}>
        {dot("bg-amber-500")} Connected to another ColdDoor account. Press Connect to use it with this one.
      </span>
    );
  if (!ext.ready)
    return (
      <span className={amber}>
        {dot("bg-amber-500")} {ext.ended ?? "Installed, not connected yet"}
      </span>
    );
  return (
    <span className="inline-flex items-center gap-2 font-medium text-emerald-700">
      {dot("bg-emerald-500")} Installed and connected in this browser{ext.version && ext.version !== latest ? ` (version ${ext.version})` : ""}
    </span>
  );
}

/**
 * Settings → Browser extension: install it, say what it may do, connect it. The page only ever holds a
 * code that works once (lib/extension-keys.ts); the extension swaps it for its own key.
 */
export function ExtensionSetup({ browsers, workspaces, here = 0, latest, perDay = null }: { browsers: Browser[]; workspaces: Room[]; /** the workspace this page is of: ticked to begin with */ here?: number; latest: string; /** Regular Jobs: how many roles the Dashboard's list has */ perDay?: number | null }) {
  const router = useRouter();
  const ext = useExtension();
  const [grant, setGrant] = useState<Grant>(browsers[0]?.grant ?? { permissions: ALL, workspaces: [here] });
  const [shown, setShown] = useState<string | null>(null); // a code to paste, shown once
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<"connect" | "show" | null>(null);
  const [pending, start] = useTransition();
  const [copied, setCopied] = useState<string | null>(null);
  const [perDayMsg, perDayAction] = useAnswer(setApplyPerDayAction);
  const old = ext.installed && !since(ext.version, 4); // it knows keys, not codes: update it first
  const rooms = workspaces.length === 1 ? [workspaces[0].id] : grant.workspaces.filter((id) => workspaces.some((w) => w.id === id));

  const copy = (text: string) =>
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(text);
      setTimeout(() => setCopied(null), 1500);
    });

  const makeCode = (what: "connect" | "show") => {
    setBusy(what);
    setNote(null);
    setShown(null);
    start(async () => {
      const made = await connectExtensionAction({ permissions: grant.permissions, workspaces: rooms }).catch((e: unknown) => ({ error: whyNot(e) }));
      if ("error" in made) return setNote({ ok: false, text: made.error });
      if (what === "show") return setShown(made.code);
      const res = await askExtension<{ ok?: boolean; error?: string }>({ type: "colddoor-connect", code: made.code }, 15_000);
      if (res?.ok) {
        await ext.again();
        setNote({ ok: true, text: "Connected. Open any job application and click the ColdDoor icon." });
        router.refresh();
      } else if (res?.error) setNote({ ok: false, text: `The extension answered: ${res.error}` });
      else {
        setShown(made.code);
        setNote({ ok: false, text: "The extension isn't in this browser yet (or is turned off). Install it with steps 1 and 2, then press Connect again, or paste this code in its settings." });
      }
    });
  };
  const isBusy = (k: typeof busy) => pending && busy === k;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-canvas/70 px-3.5 py-2.5 text-sm" role="status">
        <Status ext={ext} latest={latest} />
        <span className="text-xs text-muted">Newest version: {latest}</span>
      </div>

      {ext.installed && ext.version !== latest && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-medium">
            Update it: this browser has version {ext.version ?? "1.0"}, and {latest} is ready.
          </p>
          <p className="mt-1">
            Download it (step 1), unzip it, put the new <strong>colddoor-extension</strong> folder in the place of the old one, and press the round arrow on ColdDoor&apos;s card at brave://extensions or chrome://extensions. Then reload this page. It stays connected.
          </p>
        </div>
      )}

      <ol className="space-y-4">
        <Step n={1}>
          <p>Download the extension and unzip it (double-click the file).</p>
          <a className="btn btn-sm mt-2" href="/colddoor-extension.zip" download>
            <Icon name="file" className="h-3.5 w-3.5" /> Download the extension (.zip)
          </a>
        </Step>
        <Step n={2}>
          <p>
            Open <strong>brave://extensions</strong> (or <strong>chrome://extensions</strong>) in a new tab, switch on <strong>Developer mode</strong> (top right), click <strong>Load unpacked</strong> and choose the <strong>colddoor-extension</strong> folder. Then pin it
            from the puzzle-piece menu.
          </p>
          <button type="button" className="mt-1 py-1 text-xs font-medium text-brand-600 hover:underline" onClick={() => copy("brave://extensions")}>
            {copied === "brave://extensions" ? "Copied" : "Copy brave://extensions"}
          </button>
        </Step>
        <Step n={3}>
          <p>Choose what it may do in this browser, and connect it.</p>
          <div className="mt-3">
            <Ticks grant={grant} onChange={setGrant} workspaces={workspaces} disabled={pending} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-sm btn-primary" disabled={pending || old || !rooms.length} aria-busy={isBusy("connect") || undefined} onClick={() => makeCode("connect")}>
              {isBusy("connect") && <Spinner />}
              {ext.ready ? "Connect again with these" : "Connect"}
            </button>
            <button type="button" className="btn btn-sm" disabled={pending || !rooms.length} aria-busy={isBusy("show") || undefined} onClick={() => makeCode("show")}>
              {isBusy("show") && <Spinner />}
              Show a code to paste
            </button>
            {old && <span className="text-xs text-amber-800">Update the extension first.</span>}
            {!rooms.length && <span className="text-xs text-amber-800">Tick a workspace.</span>}
          </div>
        </Step>
        <Step n={4}>
          <p>
            On a job&apos;s application page, click the ColdDoor icon (or press <strong>Alt+Shift+F</strong>) and choose <strong>Fill this form</strong>. Read what it filled, answer what&apos;s marked amber, and press Submit. When the site says it got your
            application, the job is marked applied; if it doesn&apos;t say, ColdDoor asks you.
          </p>
        </Step>
      </ol>

      {note && (
        <p className={`rounded-xl px-3.5 py-2.5 text-sm ${note.ok ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`} role="status">
          {note.text}
        </p>
      )}
      {shown && (
        <div className="rounded-xl border border-brand-200 bg-brand-50/60 p-3.5">
          <p className="text-sm font-medium">A code for the extension</p>
          <p className="mt-0.5 text-xs text-muted">Right-click the ColdDoor icon → Options, paste it there and press Connect. It works once, for ten minutes.</p>
          <div className="mt-2 flex gap-2">
            <input readOnly value={shown} aria-label="Code for the extension" className="input min-w-0 flex-1 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn btn-sm" onClick={() => copy(shown)}>
              {copied === shown ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}

      {browsers.length > 0 && (
        <div className="border-t border-line pt-4">
          <h3 className="text-sm font-semibold">Connected browsers</h3>
          <p className="mt-0.5 text-xs text-muted">Each has its own key. One that isn&apos;t used for three months ends by itself, and so do all of them when you change your password.</p>
          <ul className="mt-1 divide-y divide-line">
            {browsers.map((b) => (
              <BrowserRow key={`${b.id}${JSON.stringify(b.grant)}`} b={b} workspaces={workspaces} only={browsers.length === 1} />
            ))}
          </ul>
        </div>
      )}

      {perDay !== null && (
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
      )}
    </div>
  );
}
