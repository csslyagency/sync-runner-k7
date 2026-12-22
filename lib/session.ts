import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getUser, tenantOf } from "./accounts";
import { openableWorkspace, tenantIn } from "./workspaces";
import { AUTH_COOKIE, verifySession } from "./auth";
import { topUpAfterVisit } from "./freelance/wake";
import { afterFrame, currentTenant, holdForRequest, multiUser, runAs, type Tenant } from "./tenant";

/**
 * The signed-in person for this request (accounts mode). Pages and layouts call it first thing;
 * server actions and route handlers go through withUser(). Without a valid session it sends the
 * browser to sign in, so nothing below it ever runs without a person.
 */
export async function requireUser({ workspace = "jobs" }: { workspace?: "jobs" | "any" } = {}): Promise<Tenant | null> {
  const t = await signedIn();
  // Regular Jobs pages: inside a Freelance & Contractor workspace they'd read and change its data
  if (workspace === "jobs" && t?.workspace?.kind === "freelance") redirect("/f");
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

/**
 * The workspace this browser works in (lib/workspaces.ts): only its id, so it needs no signature.
 * It's opened only if the signed-in person may open it; otherwise their Regular Jobs workspace is.
 */
export const WORKSPACE_COOKIE = "cd_ws";
/** "Open my last workspace straight away" instead of the chooser after signing in. */
export const WORKSPACE_AUTO_COOKIE = "cd_ws_auto";

/** The person behind the request's cookie, in the workspace they chose, or null (no redirect). */
export async function sessionTenant(): Promise<Tenant | null> {
  const jar = await cookies();
  const claims = await verifySession(jar.get(AUTH_COOKIE)?.value);
  if (!claims) return null;
  const user = getUser(claims.u);
  if (!user || user.status !== "active" || user.session_version !== claims.v) return null;
  const asked = Number(jar.get(WORKSPACE_COOKIE)?.value ?? "0");
  const w = asked > 0 ? openableWorkspace(user.id, asked) : null;
  return w ? tenantIn(user, w) : tenantOf(user);
}

/** Freelance & Contractor pages (/f): anywhere else the chooser. */
export async function requireFreelance(): Promise<Tenant> {
  const t = await signedIn();
  if (!t || t.workspace?.kind !== "freelance") redirect("/start");
  if ((await headers()).get("sec-fetch-dest") === "document") await afterFrame();
  topUpAfterVisit(); // once the page is sent, and only when the scheduled run is late
  return t;
}

export class WrongWorkspaceError extends Error {
  constructor(kind: "jobs" | "freelance") {
    super(kind === "jobs" ? "That belongs to Regular Jobs. Switch to it first (the workspace switch in the menu)." : "That belongs to a Freelance & Contractor workspace. Switch to it first.");
  }
}

/**
 * Runs a server action or route handler as the signed-in person, in their current workspace.
 * Actions belong to one workspace kind (Regular Jobs unless said otherwise) and refuse to run in
 * the other, so nothing from the job search can run on a freelance workspace's data or the other
 * way round. Account-level ones (password, sign-in, the admin page) run anywhere.
 */
export async function withUser<T>(fn: () => Promise<T>, { workspace = "jobs" }: { workspace?: "jobs" | "freelance" | "any" } = {}): Promise<T> {
  if (!multiUser()) return fn();
  const t = await signedIn();
  if (workspace !== "any" && (t!.workspace?.kind ?? "jobs") !== workspace) throw new WrongWorkspaceError(workspace);
  return runAs(t!, fn);
}

/** Owner-only pages and actions. */
export async function requireAdmin(): Promise<Tenant | null> {
  const t = await requireUser({ workspace: "any" });
  if (multiUser() && t?.role !== "admin") redirect("/");
  return t;
}
