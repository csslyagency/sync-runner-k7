import { AccountError, createPersonalDatabase, dropPersonalDatabase, getUser, homeDb, tenantOf, type UserRow } from "./accounts";
import type { Tenant } from "./tenant";
import { isProfileType, type ProfileType } from "./workspace-types";

export { PROFILE_TYPES, isProfileType, type ProfileType } from "./workspace-types";

/**
 * Workspaces (22 Dec 2026): one account, two separate products.
 *
 * - **Regular Jobs** is the account's own database, exactly as before (nothing moved): the job
 *   search, résumé, applications, email automation, extension and replies. It has no row here and
 *   the id 0.
 * - **Freelance & Contractor** workspaces each get a database of their own: their business profile,
 *   sender, AI keys, opportunities, proposals, clients, replies and limits never touch the job
 *   search, and the job search never touches them. A person may have a few (an agency and a
 *   personal freelance practice, say).
 *
 * Which workspace a request works in comes from a cookie (lib/session.ts), but the cookie only
 * names one: whether this person may open it is checked here, in the accounts database, on every
 * request. A workspace someone isn't a member of, or one that was archived, is never opened.
 */

export type WorkspaceKind = "jobs" | "freelance";


export interface Workspace {
  id: number;
  kind: WorkspaceKind;
  name: string;
  profile_type: ProfileType | null;
  owner_user_id: number;
  db_name: string;
  db_url: string;
  secret_material: string | null;
  created_at: string;
  archived_at: string | null;
  /** this person's role in it */
  role: "owner" | "member";
}

/** How many Freelance & Contractor workspaces one person may own (each is a database). */
export const MAX_FREELANCE_WORKSPACES = 3;

/** The account's own Regular Jobs workspace: its own database, id 0. */
export function jobsWorkspace(u: UserRow): Workspace {
  return {
    id: 0,
    kind: "jobs",
    name: "Regular Jobs",
    profile_type: null,
    owner_user_id: u.id,
    db_name: u.db_name,
    db_url: u.db_url,
    secret_material: u.secret_material,
    created_at: u.created_at,
    archived_at: null,
    role: "owner",
  };
}

// memberships are read on every request: kept for a few seconds per server
type GlobalWithWs = typeof globalThis & { __flWs?: Map<number, { at: number; rows: Workspace[] }> };
const g = globalThis as GlobalWithWs;
const TTL_MS = 5_000;
export function forgetWorkspaces(userId: number): void {
  g.__flWs?.delete(userId);
}

function rowsOf(userId: number): Workspace[] {
  const cache = (g.__flWs ??= new Map());
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.rows;
  const rows = homeDb()
    .prepare(
      `SELECT w.id, w.kind, w.name, w.profile_type, w.owner_user_id, w.db_name, w.db_url, w.secret_material, w.created_at, w.archived_at, m.role
       FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id
       WHERE m.user_id = ? AND w.archived_at IS NULL ORDER BY w.id`,
    )
    .all(userId) as Workspace[];
  cache.set(userId, { at: Date.now(), rows });
  return rows;
}

/** Every workspace this person may open: Regular Jobs first. */
export function workspacesOf(userId: number): Workspace[] {
  const u = getUser(userId);
  if (!u || u.status !== "active") return [];
  return [jobsWorkspace(u), ...rowsOf(userId)];
}

/** The workspace with this id if this person may open it, else null. Never open one without this. */
export function openableWorkspace(userId: number, id: number): Workspace | null {
  if (!Number.isInteger(id) || id < 0) return null;
  const u = getUser(userId);
  if (!u || u.status !== "active") return null;
  if (id === 0) return jobsWorkspace(u);
  return rowsOf(userId).find((w) => w.id === id) ?? null;
}

/** Who the work is for, in this workspace: its own database and its own encryption key material. */
export function tenantIn(u: UserRow, w: Workspace): Tenant {
  if (w.kind === "jobs") return tenantOf(u);
  return {
    ...tenantOf(u),
    dbUrl: w.db_url,
    secretMaterial: w.secret_material || w.db_name,
    workspace: { id: w.id, kind: "freelance", name: w.name, profileType: w.profile_type },
  };
}

/** A new Freelance & Contractor workspace: its own (empty) database, owned by this person. */
export async function createFreelanceWorkspace(userId: number, input: { name: string; profileType?: string }): Promise<Workspace> {
  const u = getUser(userId);
  if (!u || u.status !== "active") throw new AccountError("Sign in again.");
  const name = input.name.replace(/\s+/g, " ").trim().slice(0, 80);
  if (!name) throw new AccountError("Give the workspace a name (your name or your business's).");
  // the kind of business is optional (22 Dec: no longer asked when setting up)
  const kind = input.profileType ? input.profileType : null;
  if (kind !== null && !isProfileType(kind)) throw new AccountError("Pick what kind of business this is.");
  const owned = (homeDb().prepare("SELECT COUNT(*) AS n FROM workspaces WHERE owner_user_id = ? AND archived_at IS NULL").get(userId) as { n: number }).n;
  if (owned >= MAX_FREELANCE_WORKSPACES) throw new AccountError(`You have ${owned} freelance workspaces already, the most one account can have.`);
  const db = await createPersonalDatabase({ workspace: true });
  const at = new Date().toISOString();
  let id: number;
  try {
    id = (
      homeDb()
        .prepare("INSERT INTO workspaces (kind, name, profile_type, owner_user_id, db_name, db_url, secret_material, created_at) VALUES ('freelance', ?, ?, ?, ?, ?, NULL, ?) RETURNING id")
        .get(name, kind, userId, db.name, db.url, at) as { id: number }
    ).id;
    homeDb().prepare("INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)").run(id, userId, at);
  } catch (e) {
    await dropPersonalDatabase(db.name).catch(() => undefined); // nothing half-made is left behind
    throw e;
  }
  forgetWorkspaces(userId);
  return openableWorkspace(userId, id)!;
}

/** Renames a workspace or changes its business type (its owner only). */
export function updateWorkspace(userId: number, id: number, input: { name?: string; profileType?: string }): Workspace {
  const w = openableWorkspace(userId, id);
  if (!w || w.kind === "jobs" || w.role !== "owner") throw new AccountError("Only the workspace's owner can change it.");
  const name = input.name === undefined ? w.name : input.name.replace(/\s+/g, " ").trim().slice(0, 80);
  if (!name) throw new AccountError("Give the workspace a name.");
  const type = input.profileType === undefined ? w.profile_type : input.profileType || null;
  if (type !== null && !isProfileType(type)) throw new AccountError("Pick what kind of business this is.");
  homeDb().prepare("UPDATE workspaces SET name = ?, profile_type = ? WHERE id = ?").run(name, type, id);
  forgetWorkspaces(userId);
  return openableWorkspace(userId, id)!;
}

/**
 * Puts a workspace away (its owner only): it can't be opened, its automation stops, and its data
 * stays where it is, so it can be brought back by support. Deleting the account removes it for good.
 */
export function archiveWorkspace(userId: number, id: number): void {
  const w = openableWorkspace(userId, id);
  if (!w || w.kind === "jobs" || w.role !== "owner") throw new AccountError("Only the workspace's owner can archive it.");
  homeDb().prepare("UPDATE workspaces SET archived_at = ? WHERE id = ?").run(new Date().toISOString(), id);
  forgetWorkspaces(userId);
}

/** Every open Freelance & Contractor workspace, for the scheduled runs (each in its own database). */
export function allFreelanceWorkspaces(): (Workspace & { user: UserRow })[] {
  const rows = homeDb()
    .prepare(
      `SELECT w.id, w.kind, w.name, w.profile_type, w.owner_user_id, w.db_name, w.db_url, w.secret_material, w.created_at, w.archived_at, 'owner' AS role
       FROM workspaces w WHERE w.archived_at IS NULL ORDER BY w.id`,
    )
    .all() as Workspace[];
  return rows.flatMap((w) => {
    const user = getUser(w.owner_user_id);
    return user && user.status === "active" ? [{ ...w, user }] : [];
  });
}
