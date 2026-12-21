"use client";

import NextLink from "next/link";
import { useRef, useState, type ComponentProps } from "react";

type Props = ComponentProps<typeof NextLink> & {
  /** fetch it now, in the background (the menu's main pages, one at a time) */
  warm?: boolean;
};

/** Tells the app's frame (AppChrome) that a page is on its way, so it can react at once. */
export const NAV_EVENT = "colddoor:nav";

type Net = { saveData?: boolean; effectiveType?: string };
/** Is there internet to spare? (not on data saver or a 2G connection) */
export const spare = () => {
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
 */
export default function Link({ warm = false, onPointerEnter, onPointerLeave, onNavigate, prefetch, ...props }: Props) {
  const [near, setNear] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  return (
    <NextLink
      {...props}
      prefetch={prefetch ?? (near || warm ? true : false)}
      onPointerEnter={(e) => {
        onPointerEnter?.(e);
        if (e.pointerType === "mouse" && !near) timer.current = setTimeout(() => spare() && quick() && setNear(true), 70); // not for a pointer just passing by
      }}
      onPointerLeave={(e) => {
        onPointerLeave?.(e);
        clearTimeout(timer.current);
      }}
      onNavigate={(e) => {
        onNavigate?.(e);
        const url = typeof props.href === "string" ? props.href : (props.href.pathname ?? "");
        window.dispatchEvent(new CustomEvent(NAV_EVENT, { detail: url }));
      }}
    />
  );
}
