"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { NAV_EVENT } from "./Link";
import { Icon } from "./ui";

/**
 * Keyboard shortcuts: "/" goes to the page's search, "g" and a letter to a page, "?" shows them all.
 * Never while you type, never with Ctrl, Cmd or Alt, and they can be switched off (some people's
 * speech or switch software types letters by itself).
 */
export interface Jump {
  href: string;
  label: string;
  letter: string;
}

const KEEP = "colddoor-keys";
const LIST = "colddoor-shortcuts"; // the list's id, and the event that opens it
const typing = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || /^(?:TEXTAREA|SELECT)$/.test(t.tagName) || (t instanceof HTMLInputElement && !/^(?:checkbox|radio|button|submit)$/.test(t.type)));
const Key = ({ children }: { children: string }) => <kbd className="inline-grid h-6 min-w-6 place-items-center rounded-md border border-line bg-canvas px-1.5 font-mono text-xs text-ink">{children}</kbd>;

export function Shortcuts({ jumps }: { jumps: Jump[] }) {
  const router = useRouter();
  const box = useRef<HTMLDialogElement>(null);
  const g = useRef(0); // when "g" was pressed: the letter after it says where to
  const [on, setOn] = useState(true);
  const [filled, setFilled] = useState(false); // the list is made when it's first opened: every page carries this
  useEffect(() => {
    try {
      setOn(localStorage.getItem(KEEP) !== "off");
    } catch {}
    const open = () => {
      flushSync(() => setFilled(true));
      if (!box.current?.open) box.current?.showModal();
    };
    window.addEventListener(LIST, open);
    return () => window.removeEventListener(LIST, open);
  }, []);
  useEffect(() => {
    if (!on) return;
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || typing(e.target) || document.querySelector('dialog[open], [role="dialog"], [role="alertdialog"]')) return;
      const second = Date.now() - g.current < 1500;
      g.current = 0;
      if (second) {
        const to = jumps.find((j) => j.letter === e.key.toLowerCase());
        if (!to) return;
        e.preventDefault();
        window.dispatchEvent(new CustomEvent(NAV_EVENT, { detail: to.href }));
        router.push(to.href);
      } else if (e.key === "g") g.current = Date.now();
      else if (e.key === "/") {
        const fields = [...document.querySelectorAll<HTMLInputElement>('main input[type="search"], main input[name="q"]')];
        const folded = (f: HTMLInputElement) => f.closest<HTMLDetailsElement>("details:not([open])");
        const field = fields.find((f) => f.offsetParent !== null && !folded(f)) ?? fields.find(folded); // in a closed panel of filters: that opens
        if (!field) return;
        e.preventDefault();
        const panel = folded(field);
        if (panel) panel.open = true;
        field.focus();
        field.select();
      } else if (e.key === "?") {
        e.preventDefault();
        window.dispatchEvent(new Event(LIST));
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [on, jumps, router]);
  return (
    <dialog
      id={LIST}
      ref={box}
      aria-labelledby={filled ? "shortcuts" : undefined}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-line bg-white p-0 text-ink shadow-2xl backdrop:bg-black/40"
    >
      {filled && (
        <div className="p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id="shortcuts" className="font-semibold">
              Keyboard shortcuts
            </h2>
            <button type="button" aria-label="Close" onClick={() => box.current?.close()} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink">
              <Icon name="x" />
            </button>
          </div>
          <ul className={`mt-3 space-y-2 text-sm ${on ? "" : "opacity-50"}`}>
            <li className="flex items-center justify-between gap-3">
              Search on this page <Key>/</Key>
            </li>
            {jumps.map((j) => (
              <li key={j.href} className="flex items-center justify-between gap-3">
                {j.label}
                <span className="flex items-center gap-1.5 text-xs text-muted">
                  <Key>g</Key> then <Key>{j.letter}</Key>
                </span>
              </li>
            ))}
            <li className="flex items-center justify-between gap-3">
              This list <Key>?</Key>
            </li>
          </ul>
          <label className="mt-4 flex items-center gap-2.5 border-t border-line pt-4 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[#5b42f3]"
              checked={on}
              onChange={(e) => {
                setOn(e.target.checked);
                try {
                  localStorage.setItem(KEEP, e.target.checked ? "on" : "off");
                } catch {}
              }}
            />
            Use these on this device
          </label>
        </div>
      )}
    </dialog>
  );
}

/** Opens the list, for those who'd rather press a button (in the sidebar). */
export function ShortcutsButton() {
  return (
    <button
      type="button"
      title="Keyboard shortcuts"
      aria-label="Keyboard shortcuts"
      onClick={() => window.dispatchEvent(new Event(LIST))}
      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white/60 transition hover:bg-white/10 hover:text-white"
    >
      <Icon name="keyboard" className="h-4 w-4" />
    </button>
  );
}
