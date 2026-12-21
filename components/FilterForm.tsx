"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { NAV_EVENT } from "./Link";

/**
 * A search or filter form that stays inside the app: a select or checkbox applies as soon as it
 * changes, text on Enter, and only the results are fetched, not the whole page again.
 */
export function FilterForm({ action, children, className }: { action: string; children: ReactNode; className?: string }) {
  const router = useRouter();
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
