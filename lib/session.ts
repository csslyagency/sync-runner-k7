import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { getUser, tenantOf, type UserRow } from "./accounts";
import { noteSeen, noteUsage } from "./db-usage";
import { AUTH_COOKIE, verifySession } from "./auth";
import { topUpAfterVisit } from "./freelance/wake";
import { afterFrame, currentTenant, holdForRequest, multiUser, runAs, type Tenant } from "./tenant";
import { areaOf, areaOfPath, homeOf, type Area } from "./workspace-types";
import { tenantIn, workspaceFor, workspacesOf, type Remembered } from "./workspaces";
import { Told } from "./told";

/**
 * The signed-in person for this request (accounts mode). Pages and layouts call it first thing;
 * server actions and route handlers go through withUser(). Without a valid session it sends the
 * browser to sign in, so nothing below it ever runs without a person.
 */
export async function requireUser({ workspace = "jobs" }: { workspace?: "jobs" | "any" } = {}): Promise<Tenant | null> {
  const t = await signedIn();
  // Regular Jobs pages: inside a workspace of client work they'd read and change its data
  if (workspace === "jobs" && t?.workspace) redirect(homeOf(t.workspace));
  // a page opened or reloaded (not a click inside the app, where the menu is already on screen)
  if ((await headers()).get("sec-fetch-dest") === "document") {
    if (t) after(() => seen(t.userId));
    await afterFrame();
  }
  return t;
}

/** After the page is sent: somebody is here (accounts nobody opens are updated less often), and how much of the database plan is used. */
async function seen(userId: number): Promise<void> {
  try {
    noteSeen(userId);
    await noteUsage();
  } catch {
    // a note, never a reason for a page to fail
  }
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

// ---------------------------------------------------------------- which workspace

/**
 * The page's address, put on every request by proxy.ts (a browser's own copy is thrown away). For a
 * button it's the page the button is on. It says which product this is (lib/workspace-types.ts,
 * areaOfPath), so a job search, a contractor and a freelance workspace can be open in three tabs.
 */
export const PATH_HEADER = "x-cd-path";
/**
 * The workspaces this browser works in (lib/workspaces.ts): only their ids, so they need no
 * signature. One is opened only if the signed-in person may open it.
 */
export const WORKSPACE_COOKIE = "cd_ws"; // the one opened last (none: Regular Jobs)
export const AREA_COOKIE = { contractor: "cd_ws_c", freelance: "cd_ws_f" } as const; // the last of each product
/** "Open my last workspace straight away" instead of the chooser after signing in. */
export const WORKSPACE_AUTO_COOKIE = "cd_ws_auto";

async function pageArea(): Promise<Area> {
  return areaOfPath((await headers()).get(PATH_HEADER));
}

async function remembered(): Promise<Remembered> {
  const jar = await cookies();
  const id = (name: string) => {
    const n = Number(jar.get(name)?.value ?? "0");
    return Number.isInteger(n) && n > 0 ? n : 0;
  };
  return { last: id(WORKSPACE_COOKIE), contractor: id(AREA_COOKIE.contractor), freelance: id(AREA_COOKIE.freelance) };
}

async function sessionUser(): Promise<UserRow | null> {
  const claims = await verifySession((await cookies()).get(AUTH_COOKIE)?.value);
  if (!claims) return null;
  const user = getUser(claims.u);
  return user && user.status === "active" && user.session_version === claims.v ? user : null;
}

/**
 * The person behind the request's cookie, in the workspace this page is for, or null (no redirect).
 * With no such workspace of theirs it's their Regular Jobs one: client work refuses to run there.
 */
export async function sessionTenant(): Promise<Tenant | null> {
  const user = await sessionUser();
  if (!user) return null;
  const w = workspaceFor(user.id, await pageArea(), await remembered());
  return w ? tenantIn(user, w) : tenantOf(user);
}

/** Is this the workspace the page's address asks for? Always yes for the account's own pages. */
const inItsArea = (t: Tenant, area: Area) => area === "account" || areaOf(t.workspace ?? { kind: "jobs", mode: null }) === area;

/** Pages of client work (/c and /f): anywhere else the chooser. */
export async function requireFreelance(): Promise<Tenant & { workspace: NonNullable<Tenant["workspace"]> }> {
  const t = await signedIn();
  if (!t) redirect("/start");
  if (!t.workspace) {
    // an address from before the workspace became a contractor (or a freelance) one: the same page over there
    const area = await pageArea();
    const other = area === "freelance" ? "contractor" : area === "contractor" ? "freelance" : null;
    const anyHere = workspacesOf(t.userId).some((w) => areaOf(w) === area); // several, and it's not said which: the chooser asks
    if (other && !anyHere && workspaceFor(t.userId, other, await remembered())) {
      const at = (await headers()).get(PATH_HEADER)!;
      redirect(area === "freelance" ? at.replace(/^\/f/, "/c") : at.replace(/^\/c/, "/f"));
    }
    redirect("/start?choose=1");
  }
  if ((await headers()).get("sec-fetch-dest") === "document") await afterFrame();
  topUpAfterVisit(); // once the page is sent, and only when the scheduled run is late
  return t as Tenant & { workspace: NonNullable<Tenant["workspace"]> };
}

export class WrongWorkspaceError extends Told {
  constructor(kind: "jobs" | "freelance") {
    super(kind === "jobs" ? "That belongs to Regular Jobs. Switch to it first (the workspace switch in the menu)." : "That belongs to a contractor or freelance workspace. Switch to it first.");
  }
}

/**
 * Runs a server action or route handler as the signed-in person, in the workspace of the page it was
 * pressed on. Actions belong to one kind of workspace (Regular Jobs unless said otherwise) and
 * refuse to run in the other, so nothing from the job search can run on client work's data or the
 * other way round. Account-level ones (password, sign-in, the admin page) run anywhere.
 *
 * `page` is the workspace the page was drawn for (components/workspace-here.tsx). If another one of
 * the same product was opened since, in another tab, the button would act on that one's records:
 * nothing is done, and the browser goes to the workspace it's really in, which says so.
 */
export async function withUser<T>(fn: () => Promise<T>, { workspace = "jobs", page }: { workspace?: "jobs" | "freelance" | "any"; page?: unknown } = {}): Promise<T> {
  if (!multiUser()) return fn();
  const t = (await signedIn())!;
  if (!inItsArea(t, await pageArea())) redirect("/start?error=gone");
  if (workspace !== "any" && (t.workspace?.kind ?? "jobs") !== workspace) throw new WrongWorkspaceError(workspace);
  if (page !== undefined && Number(page) !== (t.workspace?.id ?? 0)) redirect(`${homeOf(t.workspace ?? { kind: "jobs", mode: null })}?switched=1`);
  return runAs(t, fn);
}

/** Owner-only pages and actions. */
export async function requireAdmin(): Promise<Tenant | null> {
  const t = await requireUser({ workspace: "any" });
  if (multiUser() && t?.role !== "admin") redirect("/");
  return t;
}
