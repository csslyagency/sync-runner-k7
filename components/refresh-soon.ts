"use client";

import { useRouter } from "next/navigation";
import { startTransition, useCallback } from "react";

let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * For small taps that already show their result (Save, Hide, Mark read): the page and the counts in
 * the menu catch up once, a moment after the last tap, instead of the whole page being sent back
 * after every one of them.
 */
export function useRefreshSoon() {
  const router = useRouter();
  return useCallback(() => {
    clearTimeout(timer);
    timer = setTimeout(() => startTransition(() => router.refresh()), 1500);
  }, [router]);
}
