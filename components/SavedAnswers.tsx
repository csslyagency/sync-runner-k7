"use client";

import { useState, useTransition } from "react";
import { deleteSavedAnswerAction, updateSavedAnswerAction } from "@/app/actions";
import { Spinner } from "./ui";

export interface SavedAnswerRow {
  id: number;
  question: string;
  value: string;
  personal: 0 | 1;
}

function Row({ item, onGone }: { item: SavedAnswerRow; onGone: () => void }) {
  const [value, setValue] = useState(item.value);
  const [saved, setSaved] = useState(item.value);
  const [pending, start] = useTransition();
  const long = item.value.length > 80 || item.value.includes("\n");
  const save = () =>
    start(async () => {
      if (!value.trim()) {
        onGone();
        await deleteSavedAnswerAction(item.id);
        return;
      }
      await updateSavedAnswerAction(item.id, value);
      setSaved(value);
    });
  return (
    <li className="grid gap-2 py-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] sm:items-start">
      <p className="text-sm leading-snug">
        {item.question}
        {item.personal === 1 && <span className="ml-1.5 text-[11px] text-faint">personal: filled only from this, never sent to the AI</span>}
      </p>
      {long ? (
        <textarea className="input min-h-[4rem]" value={value} onChange={(e) => setValue(e.target.value)} aria-label={`Answer to: ${item.question}`} />
      ) : (
        <input className="input" value={value} onChange={(e) => setValue(e.target.value)} aria-label={`Answer to: ${item.question}`} />
      )}
      <div className="flex gap-2">
        <button type="button" className="btn btn-sm" disabled={pending || value === saved} aria-busy={pending || undefined} onClick={save}>
          {pending && <Spinner />}
          {value === saved ? "Saved" : "Save"}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-ghost text-muted"
          disabled={pending}
          onClick={() =>
            start(async () => {
              onGone();
              await deleteSavedAnswerAction(item.id);
            })
          }
        >
          Remove
        </button>
      </div>
    </li>
  );
}

/** Answers typed once on application forms and reused on the next ones (lib/saved-answers.ts). */
export function SavedAnswers({ items }: { items: SavedAnswerRow[] }) {
  const [gone, setGone] = useState<Set<number>>(new Set());
  const shown = items.filter((i) => !gone.has(i.id));
  return (
    <div className="mt-6 border-t border-line pt-5">
      <h3 className="text-sm font-semibold">Answers saved from application forms</h3>
      <p className="mt-0.5 text-xs text-muted">
        When a form asks something ColdDoor doesn&apos;t know, type it once in the extension&apos;s box: it&apos;s kept here and filled in on every form that asks the same
        thing. The AI uses them for similar questions too.
      </p>
      {shown.length ? (
        <ul className="mt-2 divide-y divide-line">
          {shown.map((i) => (
            <Row key={i.id} item={i} onGone={() => setGone((g) => new Set(g).add(i.id))} />
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-faint">Nothing saved yet.</p>
      )}
    </div>
  );
}
