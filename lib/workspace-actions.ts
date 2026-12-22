import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AccountError } from "./accounts";
import { signedIn, WORKSPACE_AUTO_COOKIE, WORKSPACE_COOKIE } from "./session";
import { archiveWorkspace, createFreelanceWorkspace, openableWorkspace, updateWorkspace, type Workspace } from "./workspaces";

/**
 * Choosing, creating and switching workspaces (the chooser at /start and the switch in the menu).
 * The browser only remembers which workspace it's in; every request checks the person may open it
 * (lib/session.ts), so a changed cookie opens nothing new.
 */

const YEAR_S = 400 * 86_400;
const cookieOptions = () => ({ httpOnly: true, sameSite: "lax" as const, secure: Boolean(process.env.VERCEL) || process.env.NODE_ENV === "production", path: "/", maxAge: YEAR_S });

/** Where a workspace starts. */
export const homeOf = (w: Pick<Workspace, "kind">) => (w.kind === "freelance" ? "/f" : "/dashboard");

async function me() {
  const t = await signedIn();
  if (!t) redirect("/login");
  return t;
}

/** Opens a workspace this person may open (never another one), then goes to its start page. */
export async function openWorkspace(id: number): Promise<never> {
  const t = await me();
  const w = openableWorkspace(t.userId, Number(id));
  if (!w) redirect("/start?error=gone");
  const jar = await cookies();
  if (w.id === 0) jar.delete(WORKSPACE_COOKIE);
  else jar.set(WORKSPACE_COOKIE, String(w.id), cookieOptions());
  redirect(homeOf(w));
}

/** "Open my last workspace straight away after signing in" (this browser). */
export async function setAutoOpen(on: boolean): Promise<void> {
  await me();
  const jar = await cookies();
  if (on) jar.set(WORKSPACE_AUTO_COOKIE, "1", cookieOptions());
  else jar.delete(WORKSPACE_AUTO_COOKIE);
}

/** The chooser's "Set up Freelance & Contractor": a new workspace with its own database. */
export async function createFreelance(_prev: string | null, form: FormData): Promise<string> {
  const t = await me();
  let w: Workspace;
  try {
    w = await createFreelanceWorkspace(t.userId, { name: String(form.get("name") ?? ""), profileType: String(form.get("profileType") ?? "") });
  } catch (e) {
    if (e instanceof AccountError) return e.message;
    console.error("New workspace:", (e as Error).message);
    return "Couldn't set it up just now. Try again in a minute.";
  }
  (await cookies()).set(WORKSPACE_COOKIE, String(w.id), cookieOptions());
  redirect("/f");
}

/** Renames the current freelance workspace or changes its business type. */
export async function renameWorkspace(_prev: string | null, form: FormData): Promise<string> {
  const t = await me();
  const id = t.workspace?.id ?? 0;
  try {
    updateWorkspace(t.userId, id, { name: String(form.get("name") ?? ""), profileType: String(form.get("profileType") ?? "") });
  } catch (e) {
    if (e instanceof AccountError) return e.message;
    throw e;
  }
  return "Saved.";
}

/** Archives the current freelance workspace and goes back to the chooser. */
export async function archiveCurrentWorkspace(): Promise<never> {
  const t = await me();
  const id = t.workspace?.id ?? 0;
  archiveWorkspace(t.userId, id);
  (await cookies()).delete(WORKSPACE_COOKIE);
  redirect("/start?archived=1");
}
