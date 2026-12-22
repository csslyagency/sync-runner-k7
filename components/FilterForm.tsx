"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { NAV_EVENT } from "./Link";

/**
 * A search or filter form that stays inside the app: a select or checkbox applies as soon as it
 * changes, text on Enter, and only the results are fetched, not the whole page again. `now` is what
 * the page is showing, by field name.
 */
export function FilterForm({ action, children, className, now }: { action: string; children: ReactNode; className?: string; now?: Record<string, string | undefined> }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  // the page moved on by another way ("Clear", Back): the fields follow, without losing the one you're in
  const said = now ? JSON.stringify(now) : "";
  useEffect(() => {
    if (!said || !form.current) return;
    for (const [k, v] of Object.entries(JSON.parse(said) as Record<string, string>)) {
      const field = form.current.elements.namedItem(k);
      if ((field instanceof HTMLInputElement && (field.type === "text" || field.type === "search")) || field instanceof HTMLSelectElement) {
        if (field.value !== v && field !== document.activeElement) field.value = v;
      }
    }
  }, [said]);
  const apply = (form: HTMLFormElement) => {
    const params = new URLSearchParams();
    for (const [k, v] of new FormData(form).entries()) if (String(v) !== "") params.set(k, String(v));
    const query = params.toString();
    const url = query ? `${action}?${query}` : action;
    window.dispatchEvent(new CustomEvent(NAV_EVENT, { detail: url }));
    router.push(url);
  };
  return (
    <form
      ref={form}
      action={action}
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        apply(e.currentTarget);
      }}
      onChange={(e) => {
        const t = e.target as HTMLElement;
        if (t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && t.type === "checkbox")) apply(e.currentTarget);
      }}
    >
      {children}
    </form>
  );
}
