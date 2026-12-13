"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

/** A GET form that applies itself as soon as a select or checkbox changes (text fields apply on Enter). */
export function FilterForm({ action, children, className }: { action: string; children: ReactNode; className?: string }) {
  const router = useRouter();
  return (
    <form
      action={action}
      className={className}
      onChange={(e) => {
        const t = e.target as HTMLElement;
        if (t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && t.type === "checkbox")) {
          const form = e.currentTarget;
          const params = new URLSearchParams();
          for (const [k, v] of new FormData(form).entries()) if (String(v) !== "") params.set(k, String(v));
          router.push(`${action}?${params.toString()}`);
        }
      }}
    >
      {children}
    </form>
  );
}
