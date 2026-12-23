/**
 * One-password login for the hosted app. The session cookie is an HMAC of a fixed
 * label keyed with APP_PASSWORD, so changing the password signs everyone out.
 * Works in the proxy (Web Crypto) and in route handlers.
 */
export const AUTH_COOKIE = "fl_session";

export function authEnabled(): boolean {
  return Boolean(process.env.APP_PASSWORD) || Boolean(process.env.VERCEL);
}

export async function sessionToken(password: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(password), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode("founderline-session-v1"));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * A page of this app, or the fallback: never another site, however the address is dressed up. It's read
 * the way a browser reads it, to which "/\t/evil.example", "/\\evil.example" and "/.//evil.example" are other sites.
 */
export function safePath(next: string | null | undefined, fallback: string): string {
  if (!next?.startsWith("/")) return fallback;
  try {
    const here = "https://here.invalid";
    const u = new URL(next, here);
    const path = `${u.pathname}${u.search}${u.hash}`;
    return u.origin === here && !path.startsWith("//") ? path : fallback;
  } catch {
    return fallback;
  }
}

/**
 * A form sent from somebody else's page (a browser says where a POST comes from). The forms used before
 * signing in have no session to protect them: without this, a stranger's page could quietly sign you in
 * to an account of theirs, or have codes emailed to you.
 */
export function fromElsewhere(headers: Pick<Headers, "get">): boolean {
  const origin = headers.get("origin");
  if (!origin) return headers.get("sec-fetch-site") === "cross-site";
  try {
    return new URL(origin).host !== (headers.get("x-forwarded-host") ?? headers.get("host"));
  } catch {
    return true; // "null": a page that hides where it is
  }
}

// ---------------------------------------------------------------- accounts (FOUNDERLINE_MULTI_USER=1)

/**
 * With accounts, the cookie names the person: base64url({u: user id, v: session version,
 * e: expiry}) + "." + an HMAC of it with FOUNDERLINE_SESSION_SECRET. The proxy checks the
 * signature and expiry (no database); the app then checks the version against the account, so a
 * password reset or a disabled account ends every session at once.
 */
export interface SessionClaims {
  u: number;
  v: number;
  e: number;
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function hmac(data: string): Promise<string> {
  const secret = process.env.FOUNDERLINE_SESSION_SECRET ?? "";
  if (secret.length < 32) throw new Error("FOUNDERLINE_SESSION_SECRET is missing or too short");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data))));
}

export const SESSION_DAYS = 30;

export async function signSession(userId: number, version: number): Promise<string> {
  const payload = b64url(new TextEncoder().encode(JSON.stringify({ u: userId, v: version, e: Math.floor(Date.now() / 1000) + SESSION_DAYS * 86_400 })));
  return `${payload}.${await hmac(payload)}`;
}

export async function verifySession(cookie: string | undefined | null): Promise<SessionClaims | null> {
  if (!cookie || !cookie.includes(".")) return null;
  const [payload, sig] = cookie.split(".", 2);
  try {
    if (!safeEqual(sig, await hmac(payload))) return null;
    const c = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as SessionClaims;
    if (!Number.isInteger(c.u) || !Number.isInteger(c.v) || !(c.e > Date.now() / 1000)) return null;
    return c;
  } catch {
    return null;
  }
}
