"use client";

import { useActionState, useState, useTransition } from "react";
import { allowReadingAction, forgetPreviewsAction, saveAnswerSettingsAction, stopReadingAction } from "@/app/actions";
import type { ReadBox } from "@/lib/freelance/reply-settings";
import { ServerButton } from "./Connections";
import { KeepForm } from "./KeepForm";
import { LocalWhen } from "./LocalWhen";
import { Select } from "./Select";
import { Dot, Spinner } from "./ui";
import { useHere } from "./workspace-here";

/** One mailbox answers can arrive in: may this workspace look there? Off until you say so. */
export function ReadMailbox({ box }: { box: ReadBox }) {
  const here = useHere();
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const stop = (forget: boolean) => {
    if (forget && !window.confirm(`Stop looking in ${box.address}, and delete every answer found there from this workspace? The emails themselves stay in your mailbox, and your clients' cards stay as they are.`)) return;
    start(async () => {
      setProblem(null);
      await stopReadingAction(here.id, box.address, forget);
    });
  };
  return (
    <div className="space-y-2 rounded-xl border border-line bg-white p-4" data-mailbox={box.address}>
      <Dot ok={box.on && !box.error} label={`${box.address}${box.kind === "personal" ? (box.theirs ? " (another member's Gmail)" : " (your personal Gmail)") : ""}`} />
      {box.on ? (
        <>
          <p className="text-xs text-muted">
            Answers are looked for here.{" "}
            {box.okAt ? (
              <>
                Last looked <LocalWhen iso={box.okAt} />.
              </>
            ) : (
              "The first look comes with the next run, or press Check now on Replies."
            )}
          </p>
          {box.error && <p className="break-words text-xs text-red-700">The last try didn&apos;t work: {box.error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-sm" disabled={pending} aria-busy={pending || undefined} onClick={() => stop(false)}>
              {pending && <Spinner />}
              Stop looking here
            </button>
            <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={() => stop(true)}>
              Stop and delete what was found
            </button>
          </div>
        </>
      ) : (
        <button type="button" className="btn btn-sm" disabled={pending} aria-busy={pending || undefined} onClick={() => start(async () => setProblem(await allowReadingAction(here.id, box.kind)))}>
          {pending && <Spinner />}
          Look for answers here
        </button>
      )}
      {problem && (
        <p role="alert" className="text-xs text-red-700">
          {problem}
        </p>
      )}
    </div>
  );
}

/** What "look for answers here" means, said before anyone presses it. */
export function ReadingWords({ keep }: { keep: number }) {
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
      <li>Only messages from the people and companies this workspace wrote to, your own answers to them, and Gmail&apos;s notices about emails that came back. No other message is read.</li>
      <li>Nothing in your mailbox is marked, moved or deleted.</li>
      <li>The sender, subject, date and a short preview are kept here, the preview for {keep} days. Everyone in this workspace can see them.</li>
      <li>Signing in with Google, or sending from an address, never gives this permission. It&apos;s for this workspace only, and you can take it back.</li>
    </ul>
  );
}

/** How long previews are kept, and who sorts what the rules can't. */
export function AnswerSettings({ keep, choices, ai, previews }: { keep: number; choices: readonly number[]; ai: boolean; previews: boolean }) {
  const here = useHere();
  const [message, action, pending] = useActionState(saveAnswerSettingsAction.bind(null, here.id), null);
  const [deleted, setDeleted] = useState<string | null>(null); // said here: the button goes with the last preview
  const ok = message === "Saved.";
  return (
    <div className="space-y-3">
      <KeepForm action={action} saved={ok && !pending} className="space-y-3">
        <label className="block max-w-xs">
          <span className="label">Keep previews for</span>
          <Select name="keep" defaultValue={String(keep)} className="input">
            {choices.map((d) => (
              <option key={d} value={d}>
                {d === 365 ? "a year" : `${d} days`}
              </option>
            ))}
          </Select>
          <span className="mt-1 block text-xs text-muted">Then they&apos;re deleted by themselves. Who answered, and what kind of answer it was, stays: your numbers are made of that.</span>
        </label>
        <label className="flex items-start gap-2.5 text-sm">
          <input type="checkbox" name="ai" defaultChecked={ai} className="mt-1 accent-brand-600" />
          <span>
            Let the AI sort the ones ColdDoor can&apos;t
            <span className="block text-xs text-muted">Only those, at most 10 a look, with this workspace&apos;s own AI key and within its limits. It sees the answer&apos;s words, without email addresses, phone numbers and links.</span>
          </span>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn" disabled={pending} aria-busy={pending || undefined}>
            {pending && <Spinner />}
            Save
          </button>
          {message && (
            <span role="status" className={`text-sm ${ok ? "text-emerald-700" : "text-red-700"}`}>
              {message}
            </span>
          )}
        </div>
      </KeepForm>
      {previews && <ServerButton action={async () => setDeleted(await forgetPreviewsAction(here.id))} label="Delete every preview now" busy="Deleting…" className="btn btn-sm btn-ghost" confirmText="Delete the preview of every answer in this workspace? The emails themselves stay in your mailbox." />}
      {deleted && (
        <p role="status" className="text-sm text-emerald-700">
          {deleted}
        </p>
      )}
    </div>
  );
}
