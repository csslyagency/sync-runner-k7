"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { baseOf, MODES, type ModeWords, type WorkspaceMode } from "@/lib/workspace-types";

/**
 * The workspace the page on screen was drawn for. Every button of client work sends its id along,
 * and the server does nothing if this browser has moved on to another workspace since, in another
 * tab (lib/session.ts, withUser). It comes from the page itself, never from the menu around it: the
 * two can have been drawn at different times.
 */
export interface Here {
  /** 0: Regular Jobs */
  id: number;
  /** null: Regular Jobs */
  mode: WorkspaceMode | null;
}

const HereContext = createContext<Here>({ id: 0, mode: null });

/** The page's workspace: its id (for buttons), where its pages are ("/c" or "/f") and its words. */
export function useHere(): Here & { base: "/c" | "/f"; words: ModeWords } {
  const here = useContext(HereContext);
  const mode = here.mode ?? "combined";
  return { ...here, base: baseOf(mode), words: MODES[mode] };
}

/** The workspace the menu was drawn for (null: no accounts, so no workspaces). */
export const MenuContext = createContext<number | null>(null);

/**
 * Whose page this is, as a code (lib/extension-keys.ts, whoCode). Pages send it to the browser
 * extension, which does nothing for a page signed in as somebody else than it's connected to.
 */
export const WhoContext = createContext<string | null>(null);
export const useWho = (): string | null => useContext(WhoContext);

/** Around every page of client work (components/WorkspacePage.tsx). */
export function HereProvider({ here, children }: { here: Here; children: ReactNode }) {
  const menu = useContext(MenuContext);
  const router = useRouter();
  const asked = useRef("");
  useEffect(() => {
    // the menu still names the workspace that was open before: draw everything again, once
    const mismatch = menu === null || menu === here.id ? "" : `${menu}>${here.id}`;
    if (mismatch && asked.current !== mismatch) router.refresh();
    asked.current = mismatch;
  }, [menu, here.id, router]);
  return <HereContext.Provider value={here}>{children}</HereContext.Provider>;
}
