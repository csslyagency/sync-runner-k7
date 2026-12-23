import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AccountError, getUser } from "./accounts";
import { setCollectedKinds } from "./freelance/store";
import { AREA_COOKIE, signedIn, WORKSPACE_AUTO_COOKIE, WORKSPACE_COOKIE } from "./session";
import { runAs } from "./tenant";
import { areaOf, homeOf } from "./workspace-types";
import { archiveWorkspace, createFreelanceWorkspace, openableWorkspace, setWorkspaceMode, tenantIn, updateWorkspace, type Workspace } from "./workspaces";

/**
 * Choosing, creating and switching workspaces (the chooser at /start and the switch in the menu).
 * The browser only remembers which workspaces it works in; every request checks the person may open
 * them (lib/session.ts), so a changed cookie opens nothing new. Actions on one workspace say which:
 * they never act on "the current one", which another tab may have changed.
 */

const YEAR_S = 400 * 86_400;
const cookieOptions = () => ({ httpOnly: true, sameSite: "lax" as const, secure: Boolean(process.env.VERCEL) || process.env.NODE_ENV === "production", path: "/", maxAge: YEAR_S });

async function me() {
  const t = await signedIn();
  if (!t) redirect("/login");
  return t;
}

/** The workspace this browser opened last, and the last one of its product. */
async function remember(w: Pick<Workspace, "id" | "kind" | "mode">) {
  const jar = await cookies();
  if (w.id === 0) return void jar.delete(WORKSPACE_COOKIE);
  jar.set(WORKSPACE_COOKIE, String(w.id), cookieOptions());
  jar.set(AREA_COOKIE[areaOf(w) === "contractor" ? "contractor" : "freelance"], String(w.id), cookieOptions());
}

const PLACES = ["settings", "review"] as const;

/** Opens a workspace this person may open (never another one): its start page, or one of a few others. */
export async function openWorkspace(id: number, place?: (typeof PLACES)[number]): Promise<never> {
  const t = await me();
  const w = openableWorkspace(t.userId, Number(id));
  if (!w) redirect("/start?error=gone");
  await remember(w);
  redirect(w.kind === "freelance" && PLACES.includes(place!) ? `${homeOf(w)}/${place}` : homeOf(w));
}

/** "Open my last workspace straight away after signing in" (this browser). */
export async function setAutoOpen(on: boolean): Promise<void> {
  await me();
  const jar = await cookies();
  if (on) jar.set(WORKSPACE_AUTO_COOKIE, "1", cookieOptions());
  else jar.delete(WORKSPACE_AUTO_COOKIE);
}

/** The chooser's "Set up Contractor" and "Set up Freelance": a new workspace with its own database. */
export async function createWorkspace(mode: "contractor" | "freelance", _prev: string | null, form: FormData): Promise<string> {
  const t = await me();
  let w: Workspace;
  try {
    w = await createFreelanceWorkspace(t.userId, { name: String(form.get("name") ?? ""), mode: mode === "contractor" ? "contractor" : "freelance" });
  } catch (e) {
    if (e instanceof AccountError) return e.message;
    console.error("New workspace:", (e as Error).message);
    return "Couldn't set it up just now. Try again in a minute.";
  }
  await remember(w);
  redirect(homeOf(w));
}

/** Its owner renames a workspace. */
export async function renameWorkspace(id: number, _prev: string | null, form: FormData): Promise<string> {
  const t = await me();
  try {
    updateWorkspace(t.userId, Number(id), { name: String(form.get("name") ?? "") });
  } catch (e) {
    if (e instanceof AccountError) return e.message;
    throw e;
  }
  return "Saved.";
}

/**
 * Its owner changes what a workspace is for: contractor work, freelance work, or both. What's in it
 * stays in it; it now looks for the usual kinds of what it's for, and its pages move to that address.
 */
export async function changeMode(id: number, _prev: string | null, form: FormData): Promise<string> {
  const t = await me();
  let w: Workspace;
  try {
    const before = openableWorkspace(t.userId, Number(id));
    const mode = String(form.get("mode") ?? "");
    if (before?.mode === mode) return "It's for that already.";
    w = setWorkspaceMode(t.userId, Number(id), mode);
  } catch (e) {
    if (e instanceof AccountError) return e.message;
    throw e;
  }
  runAs(tenantIn(getUser(t.userId)!, w), () => setCollectedKinds([]));
  await remember(w);
  redirect(`${homeOf(w)}/settings?saved=mode#purpose`);
}

/** Its owner archives a workspace; back to the chooser. */
export async function archive(id: number): Promise<never> {
  const t = await me();
  archiveWorkspace(t.userId, Number(id));
  const jar = await cookies();
  for (const name of [WORKSPACE_COOKIE, AREA_COOKIE.contractor, AREA_COOKIE.freelance]) if (Number(jar.get(name)?.value) === Number(id)) jar.delete(name);
  redirect("/start?archived=1");
}
