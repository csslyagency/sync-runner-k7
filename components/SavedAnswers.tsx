"use client";

import { useState, useTransition } from "react";
import { confirmSavedAnswerAction, deleteSavedAnswerAction, updateSavedAnswerAction } from "@/app/actions";
import { Spinner } from "./ui";
import { useHere } from "./workspace-here";
import { whyNot } from "./why-not";

export interface SavedAnswerRow {
  id: number;
  question: string;
  value: string;
  personal: 0 | 1;
  /** the only company it's used for */
  company: string | null;
  /** why it isn't filled in by itself any more */
  stale: string | null;
  /** your standard answer to the same thing, when it says something else */
  standard: string | null;
}

function Row({ item, onGone }: { item: SavedAnswerRow; onGone: () => void }) {
  const here = useHere();
  const [value, setValue] = useState(item.value);
  const [saved, setSaved] = useState(item.value);
  const [fresh, setFresh] = useState(false); // confirmed or changed just now
  const [doing, setDoing] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const long = item.value.length > 80 || item.value.includes("\n");
  const run = (what: string, task: () => Promise<void>) => {
    setDoing(what);
    setProblem(null);
    start(async () => {
      try {
        await task();
      } catch (e) {
        setProblem(whyNot(e));
      }
    });
  };
  const wheel = (what: string) => pending && doing === what && <Spinner />;
  const remove = () =>
    run("remove", async () => {
      await deleteSavedAnswerAction(here.id, item.id);
      onGone();
    });
  const save = (v: string) =>
    v.trim()
      ? run("save", async () => {
          await updateSavedAnswerAction(here.id, item.id, v);
          setValue(v);
          setSaved(v);
          setFresh(true);
        })
      : remove();
  const stale = item.stale && !fresh ? item.stale : null;
  return (
    <li className="grid gap-2 py-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] sm:items-start">
      <div className="text-sm leading-snug">
        <p>{item.question}</p>
        {item.company && <p className="mt-0.5 text-xs text-muted">Only for {item.company}</p>}
        {item.personal === 1 && <p className="mt-0.5 text-xs text-faint">Personal: filled only from this, never sent to the AI</p>}
      </div>
      <div className="min-w-0">
        {long ? (
          <textarea className="input min-h-[4rem]" value={value} onChange={(e) => setValue(e.target.value)} aria-label={`Answer to: ${item.question}`} />
        ) : (
          <input className="input" value={value} onChange={(e) => setValue(e.target.value)} aria-label={`Answer to: ${item.question}`} />
        )}
        {stale && <p className="mt-1 text-xs text-amber-800">{stale} Until you say so, it&apos;s only offered, not filled in.</p>}
        {item.standard && !fresh && (
          <p className="mt-1 text-xs text-amber-800">
            Your standard answer says &ldquo;{item.standard}&rdquo;.{" "}
            <button type="button" className="font-medium text-brand-700 hover:underline" disabled={pending} onClick={() => save(item.standard!)}>
              Use that here too
            </button>
          </p>
        )}
        {problem && (
          <p role="alert" className="mt-1 text-xs text-red-700">
            {problem}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {stale && value === saved && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={pending}
            aria-busy={(pending && doing === "right") || undefined}
            onClick={() =>
              run("right", async () => {
                await confirmSavedAnswerAction(here.id, item.id);
                setFresh(true);
              })
            }
          >
            {wheel("right")}Still right
          </button>
        )}
        {(!stale || value !== saved) && (
          <button type="button" className="btn btn-sm" disabled={pending || value === saved} aria-busy={(pending && doing === "save") || undefined} onClick={() => save(value)}>
            {wheel("save")}
            {value === saved ? "Saved" : "Save"}
          </button>
        )}
        <button type="button" className="btn btn-sm btn-ghost text-muted" disabled={pending} aria-busy={(pending && doing === "remove") || undefined} onClick={remove}>
          {wheel("remove")}Remove
        </button>
      </div>
    </li>
  );
}

/** Answers typed once on application forms and reused on the next ones (lib/saved-answers.ts). */
export function SavedAnswers({ items }: { items: SavedAnswerRow[] }) {
  const [gone, setGone] = useState<Set<number>>(new Set());
  // the ones to look at come first
  const shown = items.filter((i) => !gone.has(i.id)).sort((a, b) => Number(Boolean(b.stale)) - Number(Boolean(a.stale)));
  const look = shown.filter((i) => i.stale).length;
  return (
    <>
      <p className="mt-1 max-w-3xl text-sm text-muted">
        When a form asks something ColdDoor doesn&apos;t know, type it once: it&apos;s kept here and filled in on every form that asks the same thing. An answer about one company is used for that company only, and one that can go out of date (your notice
        period, your pay) is offered for you to confirm once your profile has changed. Consent and legal statements are never kept.
      </p>
      {look > 0 && <p className="mt-2 text-sm text-amber-800">{look === 1 ? "One of them needs a look." : `${look} of them need a look.`}</p>}
      {shown.length ? (
        <ul className="mt-2 divide-y divide-line">
          {shown.map((i) => (
            <Row key={i.id} item={i} onGone={() => setGone((g) => new Set(g).add(i.id))} />
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-faint">Nothing saved yet.</p>
      )}
    </>
  );
}
