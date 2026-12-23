"use client";

import { useCallback, useEffect, useState } from "react";
import { askExtension } from "./extension-bridge";
import { useWho } from "./workspace-here";

export interface Ping {
  installed: boolean;
  connected: boolean;
  version?: string;
  /** whose account it's connected to (from 1.4 on) */
  who?: string | null;
  workspaces?: { id: number; name: string }[];
  /** why it isn't connected any more */
  ended?: string | null;
}

/** The extension is at least 1.<minor>: 1.2 fills lists in the background, 1.3 starts by itself each day, 1.4 works in every workspace. */
export const since = (version: string | undefined, minor: number): boolean => {
  const [a = 0, b = 0] = (version ?? "").split(".").map(Number);
  return a > 1 || (a === 1 && b >= minor);
};

let asked: Promise<Ping | null> | null = null;
/** Asked once per page load, however many buttons want to know. */
const ask = (): Promise<Ping | null> => (asked ??= askExtension<Ping>({ type: "colddoor-ping" }, 2500));

export interface Extension {
  /** not known yet */
  checking: boolean;
  installed: boolean;
  version?: string;
  /** connected to the account this page is signed in to */
  ready: boolean;
  /** connected, but to somebody else's account */
  other: boolean;
  ended: string | null;
  workspaces: { id: number; name: string }[];
  again: () => Promise<void>;
}

/** The ColdDoor extension in this browser, as this page may use it. */
export function useExtension(): Extension {
  const who = useWho();
  const [ping, setPing] = useState<Ping | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void ask().then((p) => live && setPing(p));
    return () => {
      live = false;
    };
  }, []);
  const again = useCallback(async () => {
    asked = null;
    setPing(await ask());
  }, []);
  const other = Boolean(ping?.connected && ping.who && who && ping.who !== who);
  return {
    checking: ping === undefined,
    installed: Boolean(ping?.installed),
    version: ping?.version,
    ready: Boolean(ping?.connected) && !other,
    other,
    ended: ping?.ended ?? null,
    workspaces: ping?.workspaces ?? [],
    again,
  };
}
