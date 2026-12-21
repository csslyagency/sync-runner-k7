import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getUser, tenantOf } from "./accounts";
import { AUTH_COOKIE, verifySession } from "./auth";
import { afterFrame, currentTenant, holdForRequest, multiUser, runAs, type Tenant } from "./tenant";

/**
 * The signed-in person for this request (accounts mode). Pages and layouts call it first thing;
 * server actions and route handlers go through withUser(). Without a valid session it sends the
 * browser to sign in, so nothing below it ever runs without a person.
 */
export async function requireUser(): Promise<Tenant | null> {
  const t = await signedIn();
  // a page opened or reloaded (not a click inside the app, where the menu is already on screen)
  if ((await headers()).get("sec-fetch-dest") === "document") await afterFrame();
  return t;
}

/** The same, for the menu around the page and for buttons: nothing to wait for. */
export async function signedIn(): Promise<Tenant | null> {
  if (!multiUser()) return null;
  const held = currentTenant();
  if (held) return held;
  const t = await sessionTenant();
  if (!t) redirect("/login");
  holdForRequest(t);
  return t;
}

/** The person behind the request's cookie, or null (no redirect). */
export async function sessionTenant(): Promise<Tenant | null> {
  const claims = await verifySession((await cookies()).get(AUTH_COOKIE)?.value);
  if (!claims) return null;
  const user = getUser(claims.u);
  if (!user || user.status !== "active" || user.session_version !== claims.v) return null;
  return tenantOf(user);
}

/** Runs a server action or route handler as the signed-in person. */
export async function withUser<T>(fn: () => Promise<T>): Promise<T> {
  if (!multiUser()) return fn();
  const t = await signedIn();
  return runAs(t!, fn);
}

/** Owner-only pages and actions. */
export async function requireAdmin(): Promise<Tenant | null> {
  const t = await requireUser();
  if (multiUser() && t?.role !== "admin") redirect("/");
  return t;
}
