"use client";

import { EXTENSION_ID } from "@/lib/extension-id";

type Runtime = { sendMessage?: (id: string, msg: unknown, cb: (res: unknown) => void) => void; lastError?: unknown };

/** Talks to the ColdDoor extension in this browser, if it's installed: its answer, or null. */
export function askExtension<T>(msg: unknown, timeoutMs = 4000): Promise<T | null> {
  return new Promise((resolve) => {
    const rt = (globalThis as { chrome?: { runtime?: Runtime } }).chrome?.runtime;
    if (!rt?.sendMessage) return resolve(null);
    const timer = setTimeout(() => resolve(null), timeoutMs);
    try {
      rt.sendMessage(EXTENSION_ID, msg, (res) => {
        clearTimeout(timer);
        void rt.lastError; // reading it keeps "no extension" out of the console
        resolve((res as T) ?? null);
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}
