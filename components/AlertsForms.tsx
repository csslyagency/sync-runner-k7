"use client";

import { useActionState } from "react";
import { addWatchAction, connectTelegramAction, disconnectTelegramAction, findTelegramChatAction, saveAlertPrefsAction, testTelegramAction } from "@/app/actions";
import type { AlertPrefs } from "@/lib/alerts";
import { ServerButton } from "./Connections";
import { PasswordInput } from "./PasswordInput";
import { KeepForm } from "./KeepForm";
import { Spinner } from "./ui";

const note = (message: string | null, good: (m: string) => boolean) =>
  message && <p className={`text-sm ${good(message) ? "text-emerald-700" : "text-red-700"}`}>{message}</p>;

/** Telegram: your own bot (from @BotFather), then the chat it should write to. */
export function TelegramConnect({ connected, bot }: { connected: boolean; bot: string | null }) {
  const [message, action, pending] = useActionState(connectTelegramAction, null);
  if (connected)
    return (
      <div className="space-y-3">
        <p className="inline-flex items-center gap-2 rounded-xl bg-canvas/70 px-3.5 py-2.5 text-sm font-medium text-emerald-700">
          <span className="h-2 w-2 rounded-full bg-emerald-500" /> Connected: alerts go to your chat with @{bot}
        </p>
        <div className="flex flex-wrap gap-2">
          <ServerButton action={testTelegramAction} label="Send a test" className="btn btn-sm" busy="Sending…" />
          <ServerButton
            action={disconnectTelegramAction}
            label="Disconnect"
            className="btn btn-sm btn-ghost text-muted"
            confirmText="Disconnect Telegram? No alerts are sent until you connect it again."
          />
        </div>
      </div>
    );
  return (
    <div className="space-y-4">
      <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed">
        <li>
          In Telegram, open <strong>@BotFather</strong>, send <code className="rounded bg-canvas px-1">/newbot</code> and pick a name and a username ending in
          &ldquo;bot&rdquo;. It replies with a <strong>token</strong>.
        </li>
        <li>Paste the token here and press Connect.</li>
        <li>
          Open your new bot in Telegram and send it any message (&ldquo;hi&rdquo;), then press <strong>Find my chat</strong>. A test alert arrives.
        </li>
      </ol>
      <form action={action} className="grid max-w-xl grid-cols-1 gap-3">
        <label>
          <span className="label">Bot token {bot && <span className="font-normal text-muted">(saved for @{bot}; paste again to change)</span>}</span>
          <PasswordInput name="token" required autoComplete="off" ariaLabel="Bot token" placeholder="123456789:AA…" />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn btn-primary" disabled={pending} aria-busy={pending || undefined}>
            {pending && <Spinner />}
            {pending ? "Checking with Telegram…" : "Connect"}
          </button>
          {bot && <ServerButton action={findTelegramChatAction} label="Find my chat" className="btn" busy="Looking…" />}
        </div>
        {note(message, (m) => m.startsWith("Connected") || m.startsWith("Bot @"))}
        <p className="text-xs text-muted">The token is stored encrypted, like your other keys. Anyone with it can send messages as your bot, so keep it private.</p>
      </form>
    </div>
  );
}

/** Add a company to watch: a careers-page or job-board link, or just its name. */
export function WatchAdd() {
  const [message, action, pending] = useActionState(addWatchAction, null);
  return (
    <form action={action} className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          name="company"
          required
          maxLength={300}
          autoComplete="off"
          className="input min-w-0 flex-1"
          aria-label="Company to watch"
          placeholder="Careers page or job board link (jobs.lever.co/acme), or a company name"
        />
        <button className="btn btn-primary shrink-0" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          {pending ? "Finding its job board…" : "Watch"}
        </button>
      </div>
      {note(message, (m) => m.startsWith("Watching") || m.startsWith("You already"))}
    </form>
  );
}

function Check({ name, label, hint, defaultChecked }: { name: string; label: string; hint?: string; defaultChecked: boolean }) {
  return (
    <label className="flex items-start gap-2.5 text-sm">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-0.5 h-4 w-4 shrink-0 accent-[#5b42f3]" />
      <span>
        {label}
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

/** Which new roles become alerts. */
export function AlertFilters({ prefs }: { prefs: AlertPrefs }) {
  const [message, action, pending] = useActionState(saveAlertPrefsAction, null);
  return (
    <KeepForm action={action} saved={!pending && Boolean(message?.startsWith("Saved"))} className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Check name="on" label="Send job alerts" defaultChecked={prefs.on} />
        <Check name="watched" label="New roles at companies I watch" defaultChecked={prefs.watched} />
        <Check
          name="everywhere"
          label="New roles from everywhere ColdDoor looks"
          hint="Hacker News, YC, job boards and thousands of careers pages; from the moment you switch it on"
          defaultChecked={prefs.everywhere}
        />
        <Check name="backfill" label="When I add a company, also send its matching roles that are already open" defaultChecked={prefs.backfill} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label>
          <span className="label">Title has any of these words</span>
          <input name="include" defaultValue={prefs.include} className="input" placeholder="e.g. full stack, frontend, backend, react, node" />
          <span className="mt-1 block text-xs text-muted">Empty: any software role ColdDoor keeps. Separate with commas.</span>
        </label>
        <label>
          <span className="label">Title has none of these words</span>
          <input name="exclude" defaultValue={prefs.exclude} className="input" placeholder="e.g. android, ios, java, salesforce" />
        </label>
        <label>
          <span className="label">Places</span>
          <input name="places" defaultValue={prefs.places} className="input" placeholder="India, Remote" />
          <span className="mt-1 block text-xs text-muted">
            &ldquo;India&rdquo; means any Indian city; &ldquo;Remote&rdquo; means remote work you can do from India (not US- or Europe-only). Empty: anywhere.
          </span>
        </label>
        <div>
          <span className="label">Years of experience the post asks for</span>
          <div className="flex items-center gap-2">
            <input name="minYears" type="number" min={0} max={30} defaultValue={prefs.minYears} className="input w-24" aria-label="Fewest years" />
            <span className="text-sm text-muted">to</span>
            <input name="maxYears" type="number" min={0} max={40} defaultValue={prefs.maxYears} className="input w-24" aria-label="Most years" />
          </div>
          <span className="mt-1 block text-xs text-muted">Read from the post (&ldquo;2–4 years&rdquo;, &ldquo;3+ years&rdquo;); mentions marked preferred or nice to have don&apos;t count.</span>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Check name="allowUnknown" label="Also when the post doesn't say how many years" defaultChecked={prefs.allowUnknown} />
        <Check name="skipJunior" label="Skip intern, trainee and junior titles" defaultChecked={prefs.skipJunior} />
        <Check name="skipSenior" label="Skip senior, lead, staff, principal and manager titles" defaultChecked={prefs.skipSenior} />
        <label className="flex items-center gap-2.5 text-sm">
          <span className="whitespace-nowrap">At most</span>
          <input name="perRun" type="number" min={1} max={50} defaultValue={prefs.perRun} className="input w-20" aria-label="Alerts per check" />
          <span>alerts per check (the rest come next time)</span>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner />}
          {pending ? "Saving…" : "Save filters"}
        </button>
        {note(message, (m) => m.startsWith("Saved"))}
      </div>
    </KeepForm>
  );
}
