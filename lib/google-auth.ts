import crypto from "node:crypto";
import {
  AccountError,
  appSetting,
  createAccount,
  findUserByEmail,
  findUserByGoogle,
  getUser,
  linkGoogle,
  setAppSetting,
  proveEmail,
  type UserRow,
} from "./accounts";
import { verifySession } from "./auth";

/**
 * "Continue with Google" (accounts mode).
 *
 * The owner makes an OAuth client in Google Cloud (Web application, redirect URI
 * <site>/api/auth/google/callback) and pastes its Client ID and secret in Admin; or sets
 * GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in the environment, which win. The secret is kept
 * encrypted in the accounts database with a key made from FOUNDERLINE_SESSION_SECRET.
 *
 * The flow is OpenID Connect's code flow with PKCE, a state value and a nonce, all kept in a
 * signed cookie for 10 minutes. The ID token comes straight from Google's token endpoint over
 * HTTPS in exchange for the code and our client secret, so (as Google's guide says) its claims
 * can be trusted without checking the signature; issuer, audience, expiry and nonce are checked.
 *
 * Who it signs in: the account already connected to that Google account; else the account with
 * the same email, connected on the spot, but only when both sides are known to be the same person:
 * Google is the authority for that email (a gmail.com address, or a Google Workspace address whose
 * domain Google confirms), and whoever has the ColdDoor account has shown the address is theirs
 * (users.email_proved_at). Signing up with a password doesn't show that, so someone could have made
 * the account with your address first and would then share it with you. Else a new account, under the
 * usual sign-up rules (open, seats left). From the Account page a signed-in person can connect any
 * Google account they choose.
 */

const AUTH_URL = () => process.env.GOOGLE_AUTH_URL?.trim() || "https://accounts.google.com/o/oauth2/v2/auth"; // env only for local tests
const TOKEN_URL = () => process.env.GOOGLE_TOKEN_URL?.trim() || "https://oauth2.googleapis.com/token";

export const GOOGLE_STATE_COOKIE = "fl_google";
export const GOOGLE_COOKIE_PATH = "/api/auth/google";
const STATE_MINUTES = 10;

export type GoogleFrom = "login" | "signup" | "account";

/** What the sign-in, sign-up and Account pages can be told (shown by code, never text from the address bar). */
export const GOOGLE_MESSAGES = {
  google_denied: "Google sign-in was cancelled.",
  google_expired: "Google sign-in took too long or was started in another tab. Try again.",
  google_failed: "Google sign-in didn't work just now. Try again in a minute.",
  google_unverified: "Google hasn't verified that email address yet. Verify it with Google, or use your email and password.",
  google_link: "There's already a ColdDoor account with this email. Sign in with your password, or set a new one with Forgot password; then Google works too (or connect it on your Account page).",
  google_other: "This ColdDoor account is connected to a different Google account. Use that one, or your password.",
  google_taken: "That Google account is already connected to another ColdDoor account.",
  google_off: "Sign in with Google isn't set up yet: the owner turns it on in Admin.",
  google_disabled: "This account is switched off. Ask the owner.",
} as const;
export type GoogleCode = keyof typeof GOOGLE_MESSAGES;

// ---------------------------------------------------------------- the owner's Google client

export interface GoogleClient {
  clientId: string;
  clientSecret: string;
  source: "environment" | "admin";
}

type GlobalWithGoogle = typeof globalThis & { __flGoogle?: { at: number; client: GoogleClient | null } };
const g = globalThis as GlobalWithGoogle;

function secretKey(): Buffer {
  const secret = process.env.FOUNDERLINE_SESSION_SECRET ?? "";
  if (secret.length < 32) throw new Error("FOUNDERLINE_SESSION_SECRET is missing or too short");
  return Buffer.from(crypto.hkdfSync("sha256", secret, "colddoor", "google-client-secret-v1", 32));
}

function seal(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", secretKey(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1:${iv.toString("base64")}:${c.getAuthTag().toString("base64")}:${body.toString("base64")}`;
}

function unseal(stored: string): string | null {
  const [v, iv, tag, body] = stored.split(":");
  if (v !== "v1" || !iv || !tag || !body) return null;
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", secretKey(), Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(body, "base64")), d.final()]).toString("utf8");
  } catch {
    return null; // saved under another session secret: paste it again in Admin
  }
}

/** The Google client in use, or null (read at most once a minute per server). */
export function googleClient(): GoogleClient | null {
  const envId = process.env.GOOGLE_CLIENT_ID?.trim();
  const envSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (envId && envSecret) return { clientId: envId, clientSecret: envSecret, source: "environment" };
  if (g.__flGoogle && Date.now() - g.__flGoogle.at < 60_000) return g.__flGoogle.client;
  let client: GoogleClient | null = null;
  try {
    const id = appSetting("google_client_id", "");
    const sealed = appSetting("google_client_secret", "");
    const secret = sealed ? unseal(sealed) : null;
    if (id && secret) client = { clientId: id, clientSecret: secret, source: "admin" };
  } catch (e) {
    console.error("[google] reading the client failed:", (e as Error).message);
  }
  g.__flGoogle = { at: Date.now(), client };
  return client;
}

/** Whether the "Continue with Google" buttons should show. */
export const googleReady = (): boolean => googleClient() !== null;

const CLIENT_ID = /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/;

/** Saves the client the owner pasted in Admin, after asking Google whether it knows it. */
export async function saveGoogleClient(clientId: string, clientSecret: string, origin: string): Promise<string> {
  const id = clientId.trim();
  const secret = clientSecret.trim();
  if (!CLIENT_ID.test(id)) throw new AccountError("That doesn't look like a Client ID (it ends in .apps.googleusercontent.com).");
  if (!/^[\w.~-]{10,200}$/.test(secret)) throw new AccountError("That doesn't look like a client secret (it usually starts with GOCSPX-).");
  const check = await checkClient(id, secret, redirectUri(origin));
  if (check === "bad") throw new AccountError("Google says that Client ID and secret don't match a web client. Copy both again from the client's page.");
  setAppSetting("google_client_id", id);
  setAppSetting("google_client_secret", seal(secret));
  g.__flGoogle = undefined;
  return check === "ok"
    ? "Saved. Google recognised the client, and the Continue with Google buttons are on."
    : "Saved, but Google couldn't be reached to check it. Try signing in with Google to be sure.";
}

export function removeGoogleClient(): void {
  setAppSetting("google_client_id", "");
  setAppSetting("google_client_secret", "");
  g.__flGoogle = undefined;
}

/**
 * Trades a made-up code: a wrong client gets "invalid_client" (or "unauthorized_client"), a right
 * one gets "invalid_grant" for the code. Nothing is signed in or created.
 */
async function checkClient(clientId: string, clientSecret: string, redirect: string): Promise<"ok" | "bad" | "unknown"> {
  try {
    const r = await fetch(TOKEN_URL(), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code: "colddoor-setup-check", client_id: clientId, client_secret: clientSecret, redirect_uri: redirect, grant_type: "authorization_code" }),
      signal: AbortSignal.timeout(10_000),
    });
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    if (j.error === "invalid_client" || j.error === "unauthorized_client") return "bad";
    return j.error ? "ok" : "unknown";
  } catch {
    return "unknown";
  }
}

export const redirectUri = (origin: string) => `${origin}/api/auth/google/callback`;

// ---------------------------------------------------------------- the signed state cookie

interface Pending {
  s: string; // state
  v: string; // PKCE code verifier
  n: string; // nonce
  r: string; // redirect URI used (the callback must send the same one)
  f: GoogleFrom;
  x: string; // where to go after signing in
  e: number; // expiry (unix seconds)
}

const b64 = (b: Buffer) => b.toString("base64url");

function signState(p: Pending): string {
  const payload = b64(Buffer.from(JSON.stringify(p)));
  return `${payload}.${b64(crypto.createHmac("sha256", process.env.FOUNDERLINE_SESSION_SECRET ?? "").update(`google-state-v1.${payload}`).digest())}`;
}

function readState(cookie: string | undefined): Pending | null {
  if (!cookie || !cookie.includes(".")) return null;
  const [payload, sig] = cookie.split(".", 2);
  const want = b64(crypto.createHmac("sha256", process.env.FOUNDERLINE_SESSION_SECRET ?? "").update(`google-state-v1.${payload}`).digest());
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try {
    const p = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Pending;
    return p.e > Date.now() / 1000 ? p : null;
  } catch {
    return null;
  }
}

/** Step 1: the address to send the browser to at Google, and the cookie to set with it. */
export function googleStart(origin: string, from: GoogleFrom, next: string): { location: string; cookie: string } | null {
  const client = googleClient();
  if (!client) return null;
  const pending: Pending = {
    s: b64(crypto.randomBytes(24)),
    v: b64(crypto.randomBytes(48)),
    n: b64(crypto.randomBytes(24)),
    r: redirectUri(origin),
    f: from,
    x: next,
    e: Math.floor(Date.now() / 1000) + STATE_MINUTES * 60,
  };
  const q = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: pending.r,
    response_type: "code",
    scope: "openid email profile",
    state: pending.s,
    nonce: pending.n,
    code_challenge: b64(crypto.createHash("sha256").update(pending.v).digest()),
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return { location: `${AUTH_URL()}?${q}`, cookie: signState(pending) };
}

// ---------------------------------------------------------------- step 2: back from Google

interface GoogleProfile {
  sub: string;
  email: string;
  name: string;
  /** Google is the authority for this email (gmail.com, or a Workspace domain it confirms) */
  authoritative: boolean;
}

export type GoogleOutcome =
  | { ok: true; user: UserRow; created: boolean; from: GoogleFrom; next: string }
  | { ok: true; linked: true; from: "account"; next: string }
  | { ok: false; code: GoogleCode | string; from: GoogleFrom };

class Stop extends Error {
  constructor(readonly code: GoogleCode | string) {
    super(code);
  }
}

async function profileFrom(params: URLSearchParams, pending: Pending, client: GoogleClient): Promise<GoogleProfile> {
  const code = params.get("code");
  if (!code) throw new Stop("google_failed");
  const r = await fetch(TOKEN_URL(), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: client.clientId,
      client_secret: client.clientSecret,
      redirect_uri: pending.r,
      grant_type: "authorization_code",
      code_verifier: pending.v,
    }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const j = r ? ((await r.json().catch(() => ({}))) as { id_token?: string; error?: string; error_description?: string }) : {};
  if (!r?.ok || !j.id_token) {
    console.error("[google] token exchange failed:", r?.status ?? "no answer", j.error ?? "", (j.error_description ?? "").slice(0, 120));
    throw new Stop("google_failed");
  }
  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(Buffer.from(j.id_token.split(".")[1] ?? "", "base64url").toString("utf8"));
  } catch {
    throw new Stop("google_failed");
  }
  const now = Date.now() / 1000;
  const issOk = claims.iss === "https://accounts.google.com" || claims.iss === "accounts.google.com";
  const audOk = claims.aud === client.clientId || (Array.isArray(claims.aud) && claims.aud.includes(client.clientId));
  if (!issOk || !audOk || !(Number(claims.exp) > now) || claims.nonce !== pending.n || typeof claims.sub !== "string" || !claims.sub) {
    console.error("[google] ID token rejected:", { issOk, audOk, fresh: Number(claims.exp) > now, nonce: claims.nonce === pending.n });
    throw new Stop("google_failed");
  }
  const email = String(claims.email ?? "").trim().toLowerCase();
  if (!email || !(claims.email_verified === true || claims.email_verified === "true")) throw new Stop("google_unverified");
  const domain = email.split("@")[1] ?? "";
  const hd = typeof claims.hd === "string" ? claims.hd.toLowerCase() : "";
  const name = String(claims.name ?? claims.given_name ?? "").trim() || email.split("@")[0];
  return { sub: claims.sub, email, name, authoritative: domain === "gmail.com" || domain === "googlemail.com" || (Boolean(hd) && domain === hd) };
}

/** The account a Google profile signs in to: connected one, same verified email, or a new one. */
async function accountFor(p: GoogleProfile): Promise<{ user: UserRow; created: boolean }> {
  const known = findUserByGoogle(p.sub);
  if (known) {
    if (known.status !== "active") throw new Stop("google_disabled");
    if (known.google_email !== p.email) linkGoogle(known.id, p.sub, p.email); // their Google email changed
    if (!known.email_proved_at && p.authoritative && p.email === known.email.toLowerCase()) proveEmail(known.id);
    return { user: known, created: false };
  }
  const same = findUserByEmail(p.email);
  if (same) {
    if (same.google_sub && same.google_sub !== p.sub) throw new Stop("google_other");
    if (!p.authoritative || same.password_hash === "" || !same.email_proved_at) throw new Stop("google_link");
    if (same.status !== "active") throw new Stop("google_disabled");
    if (!linkGoogle(same.id, p.sub, p.email)) throw new Stop("google_taken");
    return { user: findUserByEmail(p.email) ?? same, created: false };
  }
  try {
    const user = await createAccount({ email: p.email, name: p.name, password: null, google: { sub: p.sub, email: p.email } });
    return { user, created: true };
  } catch (e) {
    if (e instanceof AccountError && e.code) throw new Stop(e.code); // closed, full, not_open… (the sign-up page explains)
    throw e;
  }
}

export async function googleFinish(params: URLSearchParams, stateCookie: string | undefined, sessionCookie: string | undefined): Promise<GoogleOutcome> {
  const pending = readState(stateCookie);
  const from: GoogleFrom = pending?.f ?? "login";
  try {
    if (params.get("error")) throw new Stop(params.get("error") === "access_denied" ? "google_denied" : "google_failed");
    const state = params.get("state") ?? "";
    if (!pending || state.length !== pending.s.length || !crypto.timingSafeEqual(Buffer.from(state), Buffer.from(pending.s))) throw new Stop("google_expired");
    const client = googleClient();
    if (!client) throw new Stop("google_off");
    const profile = await profileFrom(params, pending, client);

    if (pending.f === "account") {
      // connecting Google to the account that's signed in, whatever its email
      const claims = await verifySession(sessionCookie);
      const me = claims ? getUser(claims.u) : undefined;
      if (!me || me.status !== "active" || me.session_version !== claims!.v) throw new Stop("google_expired");
      if (!linkGoogle(me.id, profile.sub, profile.email)) throw new Stop("google_taken");
      if (profile.authoritative && profile.email === me.email.toLowerCase()) proveEmail(me.id);
      return { ok: true, linked: true, from: "account", next: "/account" };
    }
    const { user, created } = await accountFor(profile);
    return { ok: true, user, created, from: pending.f, next: pending.x };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, code: e.code, from };
    console.error("[google] sign-in failed:", (e as Error).message);
    return { ok: false, code: "google_failed", from };
  }
}
