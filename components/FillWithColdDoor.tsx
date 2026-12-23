"use client";

import Link from "@/components/Link";
import { useState } from "react";
import { mayDo, siteFor } from "@/extension/sites.js";
import { askExtension } from "./extension-bridge";
import { Icon, Spinner } from "./ui";
import { since, useExtension } from "./useExtension";
import { useHere, useWho } from "./workspace-here";

const allowed = (url: string): boolean => {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) && mayDo(siteFor(u.hostname), "press");
  } catch {
    return false;
  }
};

/**
 * Opens a listing's page and has the browser extension fill its form from this workspace's profile.
 * Only there when the extension is in this browser, and never for a site whose terms rule tools out.
 * Submit stays yours.
 */
export function FillWithColdDoor({ job, url }: { job: number; url: string | null }) {
  const here = useHere();
  const who = useWho();
  const ext = useExtension();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!url || !ext.ready || !since(ext.version, 4) || !allowed(url)) return null;
  if (!ext.workspaces.some((w) => w.id === here.id))
    return (
      <Link href={`${here.base}/settings#extension`} className="btn btn-sm btn-ghost text-muted">
        Fill forms from here
      </Link>
    );
  const go = async () => {
    setBusy(true);
    setProblem(null);
    const r = await askExtension<{ ok?: boolean; error?: string }>({ type: "colddoor-open", job, url, workspace: here.id, who }, 5000);
    if (!r?.ok) setProblem(r?.error ?? "The extension didn't answer. Is it switched on in this browser?");
    setBusy(false);
  };
  return (
    <>
      <button type="button" className="btn btn-sm" disabled={busy} aria-busy={busy || undefined} onClick={() => void go()} title="Opens the page and fills its form from this workspace's profile. You check it and press Submit.">
        {busy ? <Spinner /> : <Icon name="bolt" className="h-3.5 w-3.5" />}
        Open and fill
      </button>
      {problem && (
        <span role="alert" className="text-xs text-red-700">
          {problem}
        </span>
      )}
    </>
  );
}
