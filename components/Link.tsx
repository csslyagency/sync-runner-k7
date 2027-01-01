"use client";

import NextLink from "next/link";
import { useRef, useState, type ComponentProps } from "react";

type Props = ComponentProps<typeof NextLink>;

/** Tells the app's frame (AppChrome) that a page is on its way, so it can react at once. */
export const NAV_EVENT = "colddoor:nav";

type Net = { saveData?: boolean; effectiveType?: string };
/** Is there internet to spare? (not on data saver or a 2G connection) */
const spare = () => {
  const c = (navigator as unknown as { connection?: Net }).connection;
  return !c || (!c.saveData && !/2g/.test(c.effectiveType ?? ""));
};

/**
 * Have the last pages been answered quickly? Fetching on hover takes two small requests one after the
 * other, so it only helps when both are back before the click. On a slow line the click is better
 * off alone: Next asks again rather than waiting for a fetch that's still on its way.
 */
const quick = () => {
  const last = (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).filter((e) => e.name.includes("_rsc=") && e.encodedBodySize > 0);
  return last.slice(-4).some((e) => e.responseEnd - e.startTime < 140);
};

/**
 * Every link in the app. Next's own link loads each page it can see in the background: 37 of them on
 * the Dashboard, which on a slow connection were in the way of the one you tapped. This one waits
 * until the mouse rests on a link, and then fetches just that page. Never on touch: a tap is over
 * before any answer could be here.
 *
 * Only while the mouse is there. Every button clears what the browser remembers, and Next then fetches
 * again each link that still says "load me ahead": links that kept saying so made every press in the
 * Outbox load seven whole pages again (1 Jan 2027: some 300 page loads in ten minutes, and with them a
 * third of the month's database reads). For the same reason no page is loaded ahead by itself any more.
 */
export default function Link({ onPointerEnter, onPointerLeave, onNavigate, prefetch, ...props }: Props) {
  const [near, setNear] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  return (
    <NextLink
      {...props}
      prefetch={prefetch ?? near}
      onPointerEnter={(e) => {
        onPointerEnter?.(e);
        if (e.pointerType === "mouse" && !near) timer.current = setTimeout(() => spare() && quick() && setNear(true), 90); // not for a pointer just passing by
      }}
      onPointerLeave={(e) => {
        onPointerLeave?.(e);
        clearTimeout(timer.current);
        setNear(false); // what has arrived is kept (next.config.ts, staleTimes); it just isn't asked for again
      }}
      onNavigate={(e) => {
        onNavigate?.(e);
        const url = typeof props.href === "string" ? props.href : (props.href.pathname ?? "");
        window.dispatchEvent(new CustomEvent(NAV_EVENT, { detail: url }));
      }}
    />
  );
}
