import crypto from "node:crypto";
import { safeEqual } from "./auth";

/**
 * Only the app itself may use the printing route (/api/print): every request carries a signature of
 * its own HTML, made with a server secret and good for two minutes. Without that secret nothing prints.
 */
export const PRINT_PATH = "/api/print";
export const PRINT_HEADER = "x-colddoor-print";
const GOOD_FOR_S = 120;
const CLOCKS_DIFFER_S = 30; // two servers' clocks are never exactly equal

const secret = () => process.env.FOUNDERLINE_SESSION_SECRET?.trim() || process.env.APP_PASSWORD || "";
const seconds = () => Math.floor(Date.now() / 1000);
const signature = (html: string, until: number) => crypto.createHmac("sha256", secret()).update(`print-v1.${until}.`).update(html).digest("base64url");

export function printKey(html: string): string {
  if (!secret()) throw new Error("The server has no secret to sign the PDF request with");
  const until = seconds() + GOOD_FOR_S;
  return `${until}.${signature(html, until)}`;
}

/** The key's time, when it could still be good; checked before the request's body is read. */
export function printKeyTime(key: string | null): number | null {
  const until = /^(\d{10})\.[\w-]{43}$/.exec(key ?? "")?.[1];
  if (!until || !secret()) return null;
  const left = Number(until) - seconds();
  return left > 0 && left <= GOOD_FOR_S + CLOCKS_DIFFER_S ? Number(until) : null;
}

export function printKeyFits(key: string | null, html: string): boolean {
  const until = printKeyTime(key);
  return until !== null && safeEqual(key!.slice(key!.indexOf(".") + 1), signature(html, until));
}
