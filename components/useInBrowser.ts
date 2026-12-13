"use client";

import { useEffect, useState } from "react";

/**
 * False on the server and in the browser's first render, true right after. Dates and times are
 * written only once it's true: the server (UTC on Vercel) and the browser format them differently,
 * and React would otherwise throw the part away and draw it again.
 */
export function useInBrowser(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready;
}
