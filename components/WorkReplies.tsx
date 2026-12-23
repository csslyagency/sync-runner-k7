"use client";

import { useId, useOptimistic, useState } from "react";
import { addAnswerAction, answerDoneAction, assignAnswerAction, dropAnswerAction, markAnswerSeenAction, setAnswerKindAction, setClientStageAction } from "@/app/actions";
import { isMachine, MATCHED_BY, OFFERS, replyKindLabel, WORK_REPLY_KINDS, type WorkReplyKind } from "@/lib/freelance/reply-kinds";
import type { WorkReply } from "@/lib/freelance/replies";
import { stageLabel, STAGES } from "@/lib/freelance/stages";
import { SOURCE_NAME } from "@/lib/freelance/source-names";
import { KeepForm } from "./KeepForm";
import Link from "./Link";
import { LocalWhen } from "./LocalWhen";
import { Select } from "./Select";
import { Icon, Spinner } from "./ui";
import { useHere } from "./workspace-here";
import { useAnswer, usePress } from "./press";

/** One you sent, to pick from: "React dashboard · Acme · 20 Dec". */
export interface LetterChoice {
  id: number;
  label: string;
}

/** This very message in Gmail, opened in the account it was found in. */
const gmailLink = (r: WorkReply): string | null =>
  r.messageId && r.foundIn ? `https://mail.google.com/mail/u/${encodeURIComponent(r.foundIn)}/#search/${encodeURIComponent(`rfc822msgid:${r.messageId.replace(/^<|>$/g, "")}`)}` : null;

export function WorkReplies({ rows, letters }: { rows: WorkReply[]; letters: LetterChoice[] }) {
  return <ul className="space-y-3">{rows.map((r) => (r.letter ? <Answer key={r.id} r={r} letters={letters} /> : <ToSort key={r.id} r={r} letters={letters} />))}</ul>;
}

const from = (r: WorkReply) => (r.fromName && r.from ? `${r.fromName} (${r.from})` : r.fromName || r.from || "Added by you");

function Answer({ r, letters }: { r: WorkReply; letters: LetterChoice[] }) {
  const here = useHere();
  const s = r.letter!;
  const [pending, press] = usePress();
  const [seen, setSeen] = useOptimistic(r.seen);
  const [kind, setKind] = useOptimistic<WorkReplyKind>(r.kind);
  const [open, setOpen] = useState(false);
  const [wrong, setWrong] = useState(false);
  const id = useId();
  const look = WORK_REPLY_KINDS.find((k) => k.id === kind)!;
  const read = (value: boolean) =>
    press(async () => {
      setSeen(value);
      await markAnswerSeenAction(here.id, r.id, value);
    });
  const offer = OFFERS[kind];
  const at = STAGES.findIndex((x) => x.id === s.stage);
  // only forward, and never from where the matter is closed
  const move = offer && s.clientId && s.stage && !["won", "lost", "archived"].includes(s.stage) && (offer === "lost" || STAGES.findIndex((x) => x.id === offer) > at) ? offer : null;
  const waits = r.newest && !isMachine(kind) && kind !== "declined" && !r.answeredAt;
  const mail = gmailLink(r);
  return (
    <li className={`rounded-2xl border p-4 transition-colors sm:p-5 ${seen ? "border-line bg-white" : "border-brand-200 bg-brand-50/40"}`} data-answer={r.id}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 basis-60">
          <h3 className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold">
            {!seen && <span className="h-2 w-2 rounded-full bg-brand-600" role="img" aria-label="Unread" />}
            {s.clientId ? (
              <Link href={`${here.base}/clients/${s.clientId}`} className="hover:text-brand-700">
                {s.client ?? s.to}
              </Link>
            ) : (
              (s.client ?? s.to)
            )}
            <span className="font-normal text-muted">
              ·{" "}
              <Link href={`${here.base}/proposals/${s.proposalId}`} className="hover:text-brand-700">
                {s.title}
              </Link>
            </span>
          </h3>
          <p className="mt-0.5 break-words text-xs text-muted">
            {from(r)} · <LocalWhen iso={r.at} /> · you wrote <LocalWhen iso={s.sentAt} />
            {s.source ? ` · ${SOURCE_NAME[s.source] ?? s.source}` : ""}
          </p>
        </div>
        <label className={`chip cursor-pointer ${look.chip}`} title={r.kindBy === "you" ? "You chose this kind" : r.kindBy === "ai" ? "Sorted by the AI. Change it if it's wrong" : "Sorted by its words. Change it if it's wrong"}>
          <select
            className="cursor-pointer appearance-none bg-transparent pr-1 text-[12px] font-medium outline-none"
            value={kind}
            aria-label="Kind of answer"
            onChange={(e) => {
              const next = e.target.value as WorkReplyKind;
              press(async () => {
                setKind(next);
                await setAnswerKindAction(here.id, r.id, next);
              });
            }}
          >
            {WORK_REPLY_KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {replyKindLabel(k.id, here.mode ?? "freelance")}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button
        type="button"
        className="mt-2 block w-full text-left"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setOpen((o) => !o);
          if (!seen) read(true); // opening it is reading it
        }}
      >
        <span className="block text-sm font-medium">{r.subject || (r.by === "you" && !r.from ? "What you wrote down" : "(no subject)")}</span>
        <span className={`mt-1 block whitespace-pre-line break-words text-sm text-muted ${open ? "" : "line-clamp-3"}`}>
          {r.snippet || (!r.foundIn ? (r.trimmed ? "What it said was deleted, like the other previews." : "Nothing written down.") : r.trimmed ? "Its preview was deleted. The email itself is still in your mailbox." : "No preview: open it in your mailbox to read it.")}
        </span>
      </button>
      <div id={id} hidden={!open} className="mt-3 space-y-1 rounded-xl bg-canvas p-3 text-xs text-muted">
        <p>
          {MATCHED_BY[r.by]}
          {r.foundIn ? `. Found in ${r.foundIn}.` : "."}
        </p>
        <p className="font-medium text-ink">What you sent: {s.subject}</p>
        <p className="whitespace-pre-line break-words">{r.letter!.body}</p>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {mail && (
          <a className="btn btn-sm" href={mail} target="_blank" rel="noreferrer">
            Open in Gmail <Icon name="external" className="h-3 w-3" />
          </a>
        )}
        {move && (
          <button type="button" className="btn btn-sm" disabled={pending} onClick={() => press(() => setClientStageAction(here.id, s.clientId!, move))}>
            Move the client to {stageLabel(move)}
          </button>
        )}
        {waits && (
          <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={() => press(() => answerDoneAction(here.id, r.id, !r.done))}>
            {r.done ? "It still needs an answer" : "Nothing to answer"}
          </button>
        )}
        <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={() => read(!seen)}>
          {seen ? "Mark unread" : "Mark read"}
        </button>
        <button type="button" className="btn btn-sm btn-ghost" aria-expanded={wrong} onClick={() => setWrong((w) => !w)}>
          Not about this?
        </button>
        {r.answeredAt && (
          <span className="chip">
            You answered <LocalWhen iso={r.answeredAt} dateOnly />
          </span>
        )}
        {s.stage && <span className="text-xs text-faint">Stage: {stageLabel(s.stage)}</span>}
        {pending && <Spinner />}
      </div>
      {wrong && (
        <div className="mt-3 border-t border-line pt-3">
          <Assign r={r} options={letters.filter((l) => l.id !== s.id)} drop={r.from ? "It isn't an answer: remove it" : "Remove it"} />
        </div>
      )}
    </li>
  );
}

/** It could be about one of several, so only who sent it is known here until you say. */
function ToSort({ r, letters }: { r: WorkReply; letters: LetterChoice[] }) {
  const likely = new Set(r.maybe.map((l) => l.id));
  const options = [...letters.filter((l) => likely.has(l.id)), ...letters.filter((l) => !likely.has(l.id))];
  const mail = gmailLink(r);
  return (
    <li className="rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5" data-answer={r.id}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 basis-60">
          <h3 className="break-words text-sm font-semibold">{r.subject || "(no subject)"}</h3>
          <p className="mt-0.5 break-words text-xs text-muted">
            {from(r)} · <LocalWhen iso={r.at} />
          </p>
        </div>
        <span className="chip border-amber-200 bg-white text-amber-800">To sort</span>
      </div>
      <p className="mt-2 text-sm text-muted">
        You wrote to {r.maybe.length > 1 ? "this company more than once" : "them"} from here, but this may be about something else. Its text wasn&apos;t read. Which one does it answer?
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Assign r={r} options={options} first={r.maybe[0]?.id} drop="None of them: remove it" />
        {mail && (
          <a className="btn btn-sm" href={mail} target="_blank" rel="noreferrer">
            Read it in Gmail <Icon name="external" className="h-3 w-3" />
          </a>
        )}
      </div>
    </li>
  );
}

function Assign({ r, options, first, drop }: { r: WorkReply; options: LetterChoice[]; first?: number; drop: string }) {
  const here = useHere();
  const [pick, setPick] = useState(String(first ?? options[0]?.id ?? ""));
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, press] = usePress(setProblem);
  return (
    <span className="flex min-w-0 flex-1 basis-72 flex-wrap items-center gap-2">
      {options.length > 0 && (
        <>
          <select className="input h-9 w-auto min-w-0 max-w-full flex-1 basis-56 py-1 text-sm" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Which one it answers">
            {options.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-sm" disabled={pending} aria-busy={pending || undefined} onClick={() => press(async () => setProblem(await assignAnswerAction(here.id, r.id, Number(pick))))}>
            {pending && <Spinner />}
            It answers this
          </button>
        </>
      )}
      <button
        type="button"
        className="btn btn-sm btn-ghost"
        disabled={pending}
        onClick={() => {
          if (window.confirm(r.foundIn ? "Remove it here? It isn't taken in again. The email itself stays in your mailbox." : "Remove what you wrote down?")) press(() => dropAnswerAction(here.id, r.id));
        }}
      >
        {drop}
      </button>
      {problem && (
        <span role="alert" className="text-sm text-red-700">
          {problem}
        </span>
      )}
    </span>
  );
}

/** An answer that came some other way: in a mailbox that isn't read, on the project's page, on the phone. */
export function AddAnswer({ letters, today }: { letters: LetterChoice[]; today: string }) {
  const here = useHere();
  const [message, action, pending] = useAnswer(addAnswerAction.bind(null, here.id));
  const ok = message === "Added.";
  return (
    <details className="card p-4 sm:p-5">
      <summary className="cursor-pointer text-sm font-semibold">Add an answer yourself</summary>
      <p className="mt-1 text-sm text-muted">For one that came by phone, on the project&apos;s page, or in a mailbox ColdDoor doesn&apos;t read.</p>
      <KeepForm action={action} saved={ok && !pending} className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="label">Which one it answers</span>
          <Select name="letter" defaultValue={String(letters[0]?.id ?? "")} className="input" required>
            {letters.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </Select>
        </label>
        <label className="block">
          <span className="label">What kind of answer</span>
          <Select name="kind" defaultValue="interested" className="input">
            {WORK_REPLY_KINDS.filter((k) => !isMachine(k.id)).map((k) => (
              <option key={k.id} value={k.id}>
                {replyKindLabel(k.id, here.mode ?? "freelance")}
              </option>
            ))}
          </Select>
        </label>
        <label className="block">
          <span className="label">The day it came</span>
          <input name="day" type="date" defaultValue={today} required className="input" />
        </label>
        <label className="block sm:col-span-2">
          <span className="label">Who it was from (if you like)</span>
          <input name="from" maxLength={120} className="input" autoComplete="off" />
        </label>
        <label className="block sm:col-span-2">
          <span className="label">What they said (if you like)</span>
          <textarea name="text" rows={3} maxLength={3000} className="input" />
          <span className="mt-1 block text-xs text-muted">The first 1,200 characters are kept, as long as every other preview.</span>
        </label>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button className="btn" disabled={pending} aria-busy={pending || undefined}>
            {pending && <Spinner />}
            Add it
          </button>
          {message && (
            <span role="status" className={`text-sm ${ok ? "text-emerald-700" : "text-red-700"}`}>
              {message}
            </span>
          )}
        </div>
      </KeepForm>
    </details>
  );
}
