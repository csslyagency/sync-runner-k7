"use client";

import { useEffect } from "react";

const ready = (b: Element) => Object.keys(b).some((k) => k.startsWith("__reactProps"));

/** Carries out the taps made before the page's scripts were here (lib/early-taps.ts), once each. */
export function EarlyTaps() {
  useEffect(() => {
    const taps = (window as unknown as { __earlyTaps?: () => HTMLButtonElement[] }).__earlyTaps?.() ?? [];
    for (const b of taps) {
      let tries = 0;
      const go = () => {
        if (!b.isConnected || tries++ > 200) return b.removeAttribute("data-early");
        if (!ready(b)) return void setTimeout(go, 50); // its part of the page is still being set up
        b.removeAttribute("data-early");
        b.click();
      };
      go();
    }
  }, []);
  return null;
}
