"use client";

import type { ReactNode } from "react";
import { askExtension } from "./extension-bridge";
import { useExtension } from "./useExtension";
import { useWho } from "./workspace-here";

/**
 * A role's application page. With the extension in this browser it opens the page, fills the form, and
 * closes the page again once the application is confirmed. Without it, or when it doesn't answer, a plain link.
 */
export function ApplyLink({ job, url, className, children }: { job: number; url: string; className: string; children: ReactNode }) {
  const ext = useExtension();
  const who = useWho();
  const ready = ext.ready && ext.workspaces.some((w) => w.id === 0);
  return (
    <a
      className={className}
      href={url}
      target="_blank"
      rel="noreferrer"
      title={ready ? "Opens their application page; the ColdDoor extension fills it (you press Submit)" : undefined}
      onClick={(e) => {
        if (!ready || e.metaKey || e.ctrlKey || e.shiftKey) return; // a plain link
        e.preventDefault();
        void askExtension<{ ok?: boolean }>({ type: "colddoor-open", job, url, who }, 3000).then((r) => {
          if (!r?.ok) window.open(url, "_blank", "noopener");
        });
      }}
    >
      {children}
    </a>
  );
}
