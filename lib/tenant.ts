import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";
import type { WorkspaceMode } from "./workspace-types";
import { Told } from "./told";

/**
 * Who the current work is for, when several people use one ColdDoor (FOUNDERLINE_MULTI_USER=1).
 *
 * Every person has a database of their own; the database layer (lib/db.ts) opens the one for the
 * person here and refuses to run with nobody, so one person's request can never read another's
 * data. Background work (a run started from a button, the daily jobs) carries the person along
 * through AsyncLocalStorage; a page render keeps it in React's per-request cache, set by
 * requireUser() at the top of the layout and the page.
 */

export interface Tenant {
  userId: number;
  email: string;
  name: string;
  role: "admin" | "member";
  /** libsql://… of this person's own database */
  dbUrl: string;
  /** what their saved keys are encrypted with (the database's name unless it was moved) */
  secretMaterial: string;
  /** a local working copy of their database (refreshes on the Mac / GitHub), instead of dbUrl */
  localPath?: string;
  /**
   * The workspace this is (lib/workspaces.ts). Absent: the person's Regular Jobs workspace, their own
   * database, as before workspaces existed. A workspace of client work (contractor, freelance, or
   * both) has a database of its own (dbUrl and secretMaterial above are that one's), so nothing is
   * shared between any two.
   */
  workspace?: { id: number; kind: "freelance"; mode: WorkspaceMode; name: string; profileType: string | null };
}

/** Which product the current work belongs to. */
export const workspaceKind = (t: Tenant | null = currentTenant()): "jobs" | "freelance" => t?.workspace?.kind ?? "jobs";

export const multiUser = (): boolean => process.env.FOUNDERLINE_MULTI_USER === "1";

const als = new AsyncLocalStorage<Tenant>();
interface Render {
  tenant: Tenant | null;
  reads: Map<string, unknown>;
  /** settles when the menu around the page is ready to be sent */
  frame: Promise<void>;
  frameReady: () => void;
}
const requestHolder = cache((): Render => {
  let frameReady = () => {};
  const frame = new Promise<void>((r) => (frameReady = r));
  return { tenant: null, reads: new Map(), frame, frameReady };
});

/** The menu's own data is read: the page may start on its (often longer) queries. */
export function frameReady(): void {
  try {
    requestHolder().frameReady();
  } catch {
    // not in a page render
  }
}

/**
 * On a full page load, lets the menu and the page's placeholder reach the browser before the page's
 * queries start (they hold the server until they're done). The browser then loads its styles and
 * scripts meanwhile, instead of waiting for the data first.
 */
export async function afterFrame(): Promise<void> {
  let r: Render;
  try {
    r = requestHolder();
  } catch {
    return;
  }
  await Promise.race([r.frame, new Promise<void>((done) => setTimeout(done, 250))]);
  for (let i = 0; i < 4; i++) await new Promise((done) => setTimeout(done, 2)); // the frame goes out in these gaps
}

/**
 * What this page render has already read from the database, so the menu, the page and its parts
 * don't ask for the same thing twice. Outside a page render (buttons, scripts, the hourly run) React
 * hands out a new, empty one every time, so nothing is ever remembered there.
 */
export function readsThisRender(): Map<string, unknown> | null {
  try {
    return requestHolder().reads;
  } catch {
    return null;
  }
}

function heldForRequest(): Tenant | null {
  try {
    return requestHolder().tenant;
  } catch {
    return null; // outside a React request (scripts)
  }
}

export function currentTenant(): Tenant | null {
  return als.getStore() ?? heldForRequest();
}

/** Runs fn (and everything it starts) as this person. */
export function runAs<T>(t: Tenant, fn: () => T): T {
  return als.run(t, fn);
}

/** Remembers the person for the rest of this page render. */
export function holdForRequest(t: Tenant): void {
  try {
    requestHolder().tenant = t;
  } catch {
    // not in a React request: callers use runAs instead
  }
}

export class NoTenantError extends Told {
  constructor() {
    super("No signed-in account for this request. Sign in again.");
  }
}

/** Per-person storage for small in-memory caches (settings, counts, quota state…). */
type Bag = Record<string, unknown>;
type GlobalWithBags = typeof globalThis & { __flBags?: Map<string, Bag> };
export function tenantBag<T extends Bag = Bag>(): T {
  const g = globalThis as GlobalWithBags;
  const bags = (g.__flBags ??= new Map());
  const t = currentTenant();
  const key = t ? (t.localPath ?? t.dbUrl) : "single";
  let b = bags.get(key);
  if (!b) {
    b = {};
    bags.set(key, b);
  }
  return b as T;
}
