import crypto from "node:crypto";
import { getUser, homeDb, tenantOf } from "./accounts";
import { now, parseJson } from "./db";
import { noteSeen } from "./db-usage";
import { EXTENSION_ID } from "./extension-id";
import { PERMISSIONS, type Permission } from "./extension-permissions";
import { putSetting, setting } from "./settings";
import { currentTenant, multiUser, NoTenantError, runAs } from "./tenant";
import { openableWorkspace, tenantIn, workspacesOf } from "./workspaces";
import { Told } from "./told";

/**
 * How a browser is connected to ColdDoor. A signed-in page makes a code that works once, for ten
 * minutes; the extension swaps it for its own key, so the key itself is never on a page. A key opens
 * only the workspaces and actions you ticked, renews itself every week, and stops after three months
 * without use. Only SHA-256 hashes of codes and keys are stored: in the accounts database next to your
 * account (accounts mode), or in your own settings (single-user mode).
 *
 * Every call says which workspace it's for, and that is checked here each time against what this person
 * may open now: a removed workspace or a closed account stops the extension at once.
 */

export const KEY_PREFIX = "cdx_";
export const CODE_PREFIX = "cdc_";
const CODE_MS = 10 * 60_000;
const IDLE_DAYS = 90;
export const RENEW_AFTER_DAYS = 7;
/** the key before a renewal works a little longer, in case the browser never got the new one */
const GRACE_MS = 10 * 60_000;
const MAX_BROWSERS = 5;
const TOUCH_EVERY_MS = 10 * 60_000; // note "last used" at most every 10 minutes (each note is a write)

const hashKey = (key: string) => crypto.createHash("sha256").update(key).digest("hex");
const later = (ms: number) => new Date(Date.now() + ms).toISOString();
const secret = (prefix: string) => prefix + crypto.randomBytes(32).toString("base64url");

interface KeyRow {
  key_hash: string;
  user_id: number;
  created_at: string;
  last_used_at: string | null;
  /** JSON; null: a key from before permissions, which may do all of it, in Regular Jobs */
  scopes: string | null;
  workspaces: string | null;
  expires_at: string | null;
  name: string | null;
  renewed_at: string | null;
  previous_hash: string | null;
  previous_until: string | null;
}

export interface Grant {
  permissions: Permission[];
  /** workspace ids; 0 is Regular Jobs */
  workspaces: number[];
}

const ALL = Object.keys(PERMISSIONS) as Permission[];
const grantOf = (r: Pick<KeyRow, "scopes" | "workspaces">): Grant => ({
  permissions: r.scopes === null ? ALL : parseJson<string[]>(r.scopes, []).filter((p): p is Permission => (ALL as string[]).includes(p)),
  workspaces: r.workspaces === null ? [0] : parseJson<number[]>(r.workspaces, []).filter((n) => Number.isInteger(n) && n >= 0),
});

/** Whose browser this is, as a code both sides can compare without saying who: a page signed in as someone else is noticed. */
export const whoCode = (userId: number): string => crypto.createHash("sha256").update(`colddoor-person:${userId}`).digest("hex").slice(0, 16);
export const myWhoCode = (): string => whoCode(currentTenant()?.userId ?? 0);

// ---------------------------------------------------------------- where they're kept

const single = {
  list: (): KeyRow[] => {
    const list = parseJson<KeyRow[] | null>(setting("extension_keys"), null);
    if (list) return list;
    const old = parseJson<{ hash: string; created_at: string; last_used_at: string | null } | null>(setting("extension_key"), null); // the one key of before
    return old?.hash ? [{ key_hash: old.hash, user_id: 0, created_at: old.created_at, last_used_at: old.last_used_at, scopes: null, workspaces: null, expires_at: null, name: null, renewed_at: null, previous_hash: null, previous_until: null }] : [];
  },
  save: (rows: KeyRow[]) => putSetting("extension_keys", JSON.stringify(rows)),
};

function keysOf(userId: number): KeyRow[] {
  const rows = multiUser() ? (homeDb().prepare("SELECT * FROM extension_keys WHERE user_id = ? ORDER BY COALESCE(last_used_at, created_at) DESC").all(userId) as KeyRow[]) : single.list();
  return rows.filter((r) => !isOver(r));
}
/** Three months without use end a key. One from before 1.4.0 has no end written down: it's counted from its last use. */
const isOver = (r: KeyRow): boolean => (r.expires_at ?? new Date(Date.parse(r.last_used_at ?? r.created_at) + IDLE_DAYS * 86_400_000).toISOString()) <= now();

function addKey(userId: number, hash: string, grant: Grant, name: string | null): void {
  const row: KeyRow = { key_hash: hash, user_id: userId, created_at: now(), last_used_at: null, scopes: JSON.stringify(grant.permissions), workspaces: JSON.stringify(grant.workspaces), expires_at: later(IDLE_DAYS * 86_400_000), name, renewed_at: null, previous_hash: null, previous_until: null };
  const keep = keysOf(userId).slice(0, MAX_BROWSERS - 1); // the browser used longest ago makes room
  if (!multiUser()) return single.save([row, ...keep]);
  const home = homeDb();
  home
    .prepare("INSERT INTO extension_keys (key_hash, user_id, created_at, scopes, workspaces, expires_at, name) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(row.key_hash, userId, row.created_at, row.scopes, row.workspaces, row.expires_at, name);
  const hold = [hash, ...keep.map((k) => k.key_hash)];
  home.prepare(`DELETE FROM extension_keys WHERE user_id = ? AND key_hash NOT IN (${hold.map(() => "?").join(",")})`).run(userId, ...hold);
}

function findKey(hash: string): KeyRow | null {
  if (multiUser()) {
    return (homeDb().prepare("SELECT * FROM extension_keys WHERE key_hash = ? OR (previous_hash = ? AND previous_until > ?) LIMIT 1").get(hash, hash, now()) as KeyRow | undefined) ?? null;
  }
  const same = (a: string | null) => Boolean(a) && a!.length === hash.length && crypto.timingSafeEqual(Buffer.from(a!), Buffer.from(hash));
  return single.list().find((r) => same(r.key_hash) || (same(r.previous_hash) && (r.previous_until ?? "") > now())) ?? null;
}

function changeKey(row: KeyRow, set: Partial<Pick<KeyRow, "key_hash" | "last_used_at" | "expires_at" | "renewed_at" | "previous_hash" | "previous_until" | "scopes" | "workspaces" | "name">>): boolean {
  if (!multiUser()) {
    single.save(single.list().map((r) => (r.key_hash === row.key_hash ? { ...r, ...set } : r)));
    return true;
  }
  const names = Object.keys(set);
  return homeDb().prepare(`UPDATE extension_keys SET ${names.map((n) => `${n} = ?`).join(", ")} WHERE key_hash = ?`).run(...(Object.values(set) as string[]), row.key_hash).changes > 0;
}

// ---------------------------------------------------------------- connecting

export interface Browser {
  /** the start of the stored hash: enough to name it, no use to anyone */
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  grant: Grant;
}

const me = (): number => {
  if (!multiUser()) return 0;
  const t = currentTenant();
  if (!t) throw new NoTenantError();
  return t.userId;
};

/** The browsers connected to this account, the one used last first. */
export function connectedBrowsers(): Browser[] {
  if (multiUser() && !currentTenant()) return [];
  return keysOf(me()).map((r) => ({ id: r.key_hash.slice(0, 16), name: r.name || "Browser", created_at: r.created_at, last_used_at: r.last_used_at, expires_at: r.expires_at, grant: grantOf(r) }));
}

export interface ExtensionKeyInfo {
  created_at: string;
  last_used_at: string | null;
}
export function extensionKeyInfo(): ExtensionKeyInfo | null {
  const [b] = connectedBrowsers();
  return b ? { created_at: b.created_at, last_used_at: b.last_used_at } : null;
}

/** The workspaces this person can give the extension, Regular Jobs first. */
export function offeredWorkspaces(): { id: number; name: string; mode: string | null }[] {
  if (!multiUser()) return [{ id: 0, name: "Regular Jobs", mode: null }];
  return workspacesOf(me()).map((w) => ({ id: w.id, name: w.name, mode: w.mode }));
}

/** A code for the extension to swap for its key: for what's ticked, once, within ten minutes. */
export function newConnectCode(want: Partial<Grant> = {}): string {
  const userId = me();
  const mine = new Set(offeredWorkspaces().map((w) => w.id));
  const workspaces = [...new Set(want.workspaces ?? [0])].filter((id) => mine.has(id));
  const permissions = want.permissions ? ALL.filter((p) => want.permissions!.includes(p)) : ALL;
  if (!workspaces.length) throw new Told("Pick at least one workspace for the extension.");
  const code = secret(CODE_PREFIX);
  const grant = JSON.stringify({ permissions: [...new Set<Permission>(["fill", ...permissions])], workspaces } satisfies Grant);
  if (multiUser()) {
    const home = homeDb();
    home.prepare("DELETE FROM extension_codes WHERE user_id = ? OR expires_at < ?").run(userId, now()); // one at a time
    home.prepare("INSERT INTO extension_codes (code_hash, user_id, what, created_at, expires_at) VALUES (?, ?, ?, ?, ?)").run(hashKey(code), userId, grant, now(), later(CODE_MS));
  } else putSetting("extension_code", JSON.stringify({ hash: hashKey(code), what: grant, expires_at: later(CODE_MS) }));
  return code;
}

export interface Connection {
  key: string;
  who: string;
  permissions: Permission[];
  workspaces: { id: number; name: string; mode: string | null }[];
  renewAfterDays: number;
}

const connection = (key: string, userId: number, g: Grant): Connection => ({
  key,
  who: whoCode(userId),
  permissions: g.permissions,
  workspaces: workspacesIn(userId, g),
  renewAfterDays: RENEW_AFTER_DAYS,
});

/** The granted workspaces this person may still open. */
function workspacesIn(userId: number, g: Grant): Connection["workspaces"] {
  if (!multiUser()) return g.workspaces.includes(0) ? [{ id: 0, name: "Regular Jobs", mode: null }] : [];
  return workspacesOf(userId).filter((w) => g.workspaces.includes(w.id)).map((w) => ({ id: w.id, name: w.name, mode: w.mode }));
}

const bearer = (req: Request): string | null => /^Bearer\s+(cdx_[A-Za-z0-9_-]{20,100})\s*$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? null;

function dropKey(row: KeyRow): void {
  if (multiUser()) homeDb().prepare("DELETE FROM extension_keys WHERE key_hash = ?").run(row.key_hash);
  else {
    single.save(single.list().filter((r) => r.key_hash !== row.key_hash));
    putSetting("extension_key", "");
  }
}

/** The code for a key, once: a second try with the same code gets nothing. A browser connecting again (it sends its old key along) takes its old place. */
export function redeemCode(code: unknown, browser: unknown, req?: Request): Connection | null {
  if (typeof code !== "string" || !/^cdc_[A-Za-z0-9_-]{40,60}$/.test(code)) return null;
  const hash = hashKey(code);
  let userId = 0;
  let what = "";
  if (multiUser()) {
    const home = homeDb();
    const row = home.prepare("SELECT user_id, what, expires_at FROM extension_codes WHERE code_hash = ?").get(hash) as { user_id: number; what: string; expires_at: string } | undefined;
    if (!row) return null;
    const mine = home.prepare("DELETE FROM extension_codes WHERE code_hash = ?").run(hash).changes === 1;
    const user = getUser(row.user_id);
    if (!mine || row.expires_at < now() || !user || user.status !== "active") return null;
    userId = row.user_id;
    what = row.what;
  } else {
    const c = parseJson<{ hash: string; what: string; expires_at: string } | null>(setting("extension_code"), null);
    putSetting("extension_code", "");
    if (!c || c.hash !== hash || c.expires_at < now()) return null;
    what = c.what;
  }
  const grant = parseJson<Grant>(what, { permissions: [], workspaces: [] });
  const key = secret(KEY_PREFIX);
  const name = typeof browser === "string" ? browser.replace(/[^\p{L}\p{N} ._()-]/gu, "").trim().slice(0, 40) : "";
  const old = req ? bearer(req) : null;
  const was = old ? findKey(hashKey(old)) : null;
  if (was?.user_id === userId) dropKey(was);
  addKey(userId, hashKey(key), grant, name || null);
  return connection(key, userId, grant);
}

/** Changes what a connected browser may do. */
export function setBrowserGrant(id: string, g: Grant): boolean {
  const row = keysOf(me()).find((r) => r.key_hash.startsWith(id) && id.length === 16);
  if (!row) return false;
  const mine = new Set(offeredWorkspaces().map((w) => w.id));
  const workspaces = [...new Set(g.workspaces)].filter((n) => mine.has(n));
  if (!workspaces.length) throw new Told("Pick at least one workspace for the extension.");
  return changeKey(row, { scopes: JSON.stringify([...new Set<Permission>(["fill", ...ALL.filter((p) => g.permissions.includes(p))])]), workspaces: JSON.stringify(workspaces) });
}

/** Disconnects one browser, or all of them: their keys stop working at once. */
export function disconnectBrowser(id?: string): void {
  const userId = me();
  if (!multiUser()) {
    single.save(id ? single.list().filter((r) => !r.key_hash.startsWith(id)) : []);
    putSetting("extension_key", "");
    return;
  }
  const home = homeDb();
  if (!id) {
    home.prepare("DELETE FROM extension_keys WHERE user_id = ?").run(userId);
    home.prepare("DELETE FROM extension_codes WHERE user_id = ?").run(userId);
  } else if (/^[0-9a-f]{16}$/.test(id)) home.prepare("DELETE FROM extension_keys WHERE user_id = ? AND substr(key_hash, 1, 16) = ?").run(userId, id);
}

// ---------------------------------------------------------------- the API's door

const ORIGIN = `chrome-extension://${EXTENSION_ID}`;
/** Only the extension's own pages may read an answer in a browser. The key in the header is the way in (no cookies). */
const CORS = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, X-ColdDoor-Workspace, X-ColdDoor-Version",
  "Access-Control-Max-Age": "600",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS } });
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS });
}

export function withCors(res: Response): Response {
  for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v);
  return res;
}

/** Why a call was refused, in words for you and a code for the extension. */
const REFUSED = {
  "not-connected": [401, "Connect the extension first: ColdDoor → Settings → Browser extension → Connect."],
  "key-ended": [401, "This browser isn't connected any more. Connect it again in ColdDoor → Settings → Browser extension."],
  "account-closed": [401, "This ColdDoor account isn't open any more, so the extension stopped."],
  "workspace-gone": [410, "That workspace is gone, or you're no longer in it. Pick another in the ColdDoor popup."],
  "workspace-not-allowed": [403, "This browser isn't connected to that workspace. Add it in ColdDoor → Settings → Browser extension."],
} as const;
export type Refusal = keyof typeof REFUSED | "not-allowed";
const refuse = (code: keyof typeof REFUSED) => json({ error: REFUSED[code][1], code }, REFUSED[code][0]);

export interface Caller {
  userId: number;
  who: string;
  permissions: Permission[];
  workspaces: Connection["workspaces"];
  /** where this call runs; 0: Regular Jobs */
  workspace: number;
  /** the key is over a week old: time for a new one */
  renew: boolean;
  /** Swaps the key for a new one. */
  rotate: () => Connection;
  /** This browser leaves: its key stops working. */
  leave: () => void;
}

/** Runs fn as the person whose key came with the request, in the workspace it names, if that key may do this. */
export async function withExtensionKey(req: Request, need: Permission | null, fn: (c: Caller) => Promise<Response>): Promise<Response> {
  const sent = bearer(req);
  if (!sent) return refuse("not-connected");
  const row = findKey(hashKey(sent));
  if (!row || isOver(row)) return refuse("key-ended");
  const user = multiUser() ? getUser(row.user_id) : null;
  if (multiUser() && (!user || user.status !== "active")) return refuse("account-closed");
  const grant = grantOf(row);
  if (need && !grant.permissions.includes(need)) return json({ error: `This browser may not do that: “${PERMISSIONS[need].label}” is off for it. Change it in ColdDoor → Settings → Browser extension.`, code: "not-allowed" satisfies Refusal }, 403);
  const asked = req.headers.get("x-colddoor-workspace");
  const id = asked === null || asked.trim() === "" ? (grant.workspaces.includes(0) ? 0 : (grant.workspaces[0] ?? 0)) : Number(asked);
  if (!Number.isInteger(id) || id < 0 || !grant.workspaces.includes(id)) return refuse("workspace-not-allowed");
  const w = multiUser() ? openableWorkspace(user!.id, id) : null;
  if (multiUser() ? !w : id !== 0) return refuse("workspace-gone");

  if (!row.last_used_at || Date.now() - Date.parse(row.last_used_at) > TOUCH_EVERY_MS) changeKey(row, { last_used_at: now(), ...(row.expires_at && { expires_at: later(IDLE_DAYS * 86_400_000) }) });
  const caller: Caller = {
    userId: row.user_id,
    who: whoCode(row.user_id),
    permissions: grant.permissions,
    workspaces: workspacesIn(row.user_id, grant),
    workspace: id,
    renew: Date.now() - Date.parse(row.renewed_at ?? row.created_at) > RENEW_AFTER_DAYS * 86_400_000,
    rotate: () => {
      const key = secret(KEY_PREFIX);
      const t = now();
      changeKey(row, { key_hash: hashKey(key), previous_hash: hashKey(sent), previous_until: later(GRACE_MS), renewed_at: t, last_used_at: t, scopes: JSON.stringify(grant.permissions), workspaces: JSON.stringify(grant.workspaces), expires_at: later(IDLE_DAYS * 86_400_000) });
      return connection(key, row.user_id, grant);
    },
    leave: () => dropKey(row),
  };
  if (!multiUser()) return fn(caller);
  noteSeen(row.user_id);
  return runAs(w!.kind === "jobs" ? tenantOf(user!) : tenantIn(user!, w!), () => fn(caller));
}
