import crypto from "node:crypto";
import { aiFailing, aiHealth } from "./ai-usage";
import { db } from "./db";
import { draftSql } from "./draft-sql";
import { deleteSetting, putSetting, setting, settingRows } from "./settings";
import { stoppedForAll } from "./stop";
import { currentTenant, multiUser, NoTenantError } from "./tenant";

/**
 * API keys you connect in Settings (Gemini, Claude, Brevo, job APIs) are saved once in the shared
 * database, encrypted with AES-256-GCM, so the website, your Mac and the daily refresh all
 * use them until you press Disconnect.
 * The encryption key is derived from the shared database's own name, which only lives in the
 * environment, so a copy of the data alone doesn't reveal your keys. Only the name counts, not
 * how the address is written (Vercel's integration and a pasted .env.local can differ in
 * scheme, region part, slash or capitals). Without a shared database: APP_PASSWORD, else a
 * local constant. An environment variable with the same name always wins (GEMINI_API_KEY…).
 *
 * With accounts, the names of the databases are in the accounts database. So that copies of both don't
 * open anyone's keys either, a second secret that is in no database can be asked for as well:
 * COLDDOOR_KEY_SECRET (32 characters or more). It's off until it is set, and has to be the same wherever
 * ColdDoor runs (Vercel and the GitHub runs), or the other side can't read keys saved after that. Keys
 * saved before keep opening as they did; saving one again locks it with both.
 */

export type SecretName =
  | "gemini_api_key"
  | "brevo_api_key"
  | "adzuna_app_id"
  | "adzuna_app_key"
  | "jooble_api_key"
  | "gmail_app_password"
  | "gas_token"
  | "telegram_bot_token"
  | "anthropic_api_key"
  | "jsearch_api_key";

const ENV: Record<SecretName, string> = {
  gemini_api_key: "GEMINI_API_KEY",
  brevo_api_key: "BREVO_API_KEY",
  adzuna_app_id: "ADZUNA_APP_ID",
  adzuna_app_key: "ADZUNA_APP_KEY",
  jooble_api_key: "JOOBLE_API_KEY",
  gmail_app_password: "GMAIL_APP_PASSWORD",
  gas_token: "FOUNDERLINE_GAS_TOKEN",
  telegram_bot_token: "TELEGRAM_BOT_TOKEN",
  // not ANTHROPIC_API_KEY: a developer's own key in the shell must never be picked up and billed
  anthropic_api_key: "COLDDOOR_ANTHROPIC_API_KEY",
  jsearch_api_key: "COLDDOOR_JSEARCH_API_KEY",
};

/** "libsql://My-DB-me.aws-ap-south-1.turso.io/" → "my-db-me.aws-ap-south-1.turso.io". */
function hostOf(url: string | undefined): string {
  return (url ?? "").trim().replace(/^[a-z]+:\/\//i, "").replace(/[/?#].*$/, "").toLowerCase();
}

/** The database's own name: "libsql://my-db-me.aws-ap-south-1.turso.io" and "https://MY-DB-ME.turso.io/" both → "my-db-me". */
export function secretMaterialFromUrl(url: string | undefined): string {
  return hostOf(url).split(".")[0] ?? "";
}

/** This process's shared database (the daily refresh passes it on after switching to its working copy). */
const sharedAddress = () =>
  process.env.FOUNDERLINE_SECRET_ADDRESS?.trim() || process.env.FOUNDERLINE_DB_URL?.trim() || process.env.TURSO_DATABASE_URL?.trim() || "";

/** What new keys are locked with, first; then what earlier versions used (the whole host), so older saves still open. */
function materials(): string[] {
  if (multiUser()) {
    // each person's keys are locked with their own database's name: unreadable in anyone else's
    const t = currentTenant();
    if (!t) throw new NoTenantError();
    return [...new Set([t.secretMaterial, secretMaterialFromUrl(t.dbUrl), hostOf(t.dbUrl)].filter(Boolean))];
  }
  const address = sharedAddress();
  const current =
    process.env.FOUNDERLINE_SECRET_MATERIAL?.trim() ||
    secretMaterialFromUrl(address) ||
    process.env.APP_PASSWORD?.trim() ||
    "founderline-local-only";
  return [...new Set([current, hostOf(address)].filter(Boolean))];
}

const keyFor = (material: string) => Buffer.from(crypto.hkdfSync("sha256", material, "founderline", "secrets-v1", 32));

/** The second secret, or empty when it isn't in use (one that's too short counts as a mistake, not as none). */
function second(): string {
  const s = process.env.COLDDOOR_KEY_SECRET?.trim() ?? "";
  if (s && s.length < 32) throw new Error("COLDDOOR_KEY_SECRET is too short: use 32 characters or more, the same everywhere ColdDoor runs.");
  return s;
}
const keyWith = (secret: string, material: string) => Buffer.from(crypto.hkdfSync("sha256", secret, material, "secrets-v2", 32));

function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const both = second();
  const c = crypto.createCipheriv("aes-256-gcm", both ? keyWith(both, materials()[0]) : keyFor(materials()[0]), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `${both ? "v2" : "v1"}:${iv.toString("base64")}:${c.getAuthTag().toString("base64")}:${body.toString("base64")}`;
}

function decrypt(stored: string): string | null {
  const [v, iv, tag, body] = stored.split(":");
  if ((v !== "v1" && v !== "v2") || !iv || !tag || !body) return null;
  const both = v === "v2" ? process.env.COLDDOOR_KEY_SECRET?.trim() : "";
  if (v === "v2" && !both) return null; // locked with a second secret this server doesn't have
  for (const material of materials()) {
    try {
      const d = crypto.createDecipheriv("aes-256-gcm", both ? keyWith(both, material) : keyFor(material), Buffer.from(iv, "base64"));
      d.setAuthTag(Buffer.from(tag, "base64"));
      return Buffer.concat([d.update(Buffer.from(body, "base64")), d.final()]).toString("utf8");
    } catch {
      // locked with another material: try the next one
    }
  }
  return null; // saved for a different database: connect again in Settings
}

/** With accounts, a key in the server's environment is nobody's: only the shared job refresh (user 0) may use one. */
const envAllowed = () => !multiUser() || currentTenant()?.userId === 0;

export function getSecret(name: SecretName): string | null {
  const fromEnv = envAllowed() ? process.env[ENV[name]]?.trim() : undefined;
  if (fromEnv) return fromEnv;
  const stored = setting(`secret:${name}`);
  return stored ? decrypt(stored) : null;
}

export function setSecret(name: SecretName, value: string | null): void {
  if (!value) {
    deleteSetting(`secret:${name}`);
    return;
  }
  putSetting(`secret:${name}`, encrypt(value.trim()));
}

/** Where a key comes from, for Settings ("environment" keys can't be changed from the app). */
export function secretSource(name: SecretName): "environment" | "app" | "unreadable" | null {
  if (envAllowed() && process.env[ENV[name]]?.trim()) return "environment";
  const stored = setting(`secret:${name}`);
  if (!stored) return null;
  return decrypt(stored) ? "app" : "unreadable";
}

/** "AIza…7Qx" style hint so you can tell which key is connected without showing it. */
export function secretHint(name: SecretName): string | null {
  const v = getSecret(name);
  return v ? `${v.slice(0, 4)}…${v.slice(-4)}` : null;
}

/**
 * Gemini keeps failing (its latest result an error for 30 minutes or more, not a daily quota that
 * resets on its own) and Claude isn't set up to step in: the reason, for a notice on every page.
 */
function aiProblem(rows: Map<string, string>): string | null {
  const gemini = (envAllowed() && Boolean(process.env.GEMINI_API_KEY?.trim())) || rows.has("secret:gemini_api_key");
  if (!gemini) return null;
  const claude = ((envAllowed() && Boolean(process.env.COLDDOOR_ANTHROPIC_API_KEY?.trim())) || rows.has("secret:anthropic_api_key")) && rows.get("claude_backup") !== "false";
  if (claude) return null;
  const h = aiHealth("gemini");
  if (!aiFailing(h) || !h.errorAt || !h.error) return null;
  if (/quota is used up|resets at midnight|monthly budget|limit for 24 hours/i.test(h.error)) return null; // your own limits, or one that ends by itself
  const since = h.okAt ? Date.parse(h.errorAt) - Date.parse(h.okAt) : Infinity;
  return since >= 30 * 60_000 ? h.error : null;
}

/** Layout data in one round trip: which services are connected, and how many drafts wait for review. */
export function chromeStatus(): {
  gemini: boolean;
  brevo: boolean;
  /** "Gmail" or "Brevo": what sends, and whether it's connected */
  sender: { via: "gmail" | "brevo"; ok: boolean };
  toReview: number;
  /** stopped: by ColdDoor's owner, for everyone (lib/stop.ts) */
  autopilot: { auto: boolean; paused: boolean; stopped: boolean; note: string; scheduled: number };
  /** Gemini has been failing for half an hour or more and Claude isn't covering for it: why */
  aiProblem: string | null;
  unreadReplies: number;
} {
  const rows = settingRows();
  // the job search's own counts; client work has none of these emails, and its menu counts its own answers
  const n = currentTenant()?.workspace
    ? { review: 0, scheduled: 0, unread: 0 }
    : (db()
        .prepare(
          `SELECT COALESCE(SUM(${draftSql().toReview}), 0) AS review, COALESCE(SUM(status = 'scheduled'), 0) AS scheduled,
             COALESCE(SUM(reply_at IS NOT NULL AND reply_seen_at IS NULL), 0) AS unread FROM drafts`,
        )
        .get() as { review: number; scheduled: number; unread: number });
  return {
    gemini: (envAllowed() && Boolean(process.env.GEMINI_API_KEY?.trim())) || rows.has("secret:gemini_api_key"),
    brevo: (envAllowed() && Boolean(process.env.BREVO_API_KEY?.trim())) || rows.has("secret:brevo_api_key"),
    sender:
      rows.get("send_via") === "gmail"
        ? { via: "gmail", ok: Boolean(rows.get("gmail_address")) && ((envAllowed() && Boolean(process.env.GMAIL_APP_PASSWORD?.trim())) || rows.has("secret:gmail_app_password")) }
        : { via: "brevo", ok: (envAllowed() && Boolean(process.env.BREVO_API_KEY?.trim())) || rows.has("secret:brevo_api_key") },
    toReview: Number(n.review),
    aiProblem: aiProblem(rows),
    unreadReplies: Number(n.unread),
    autopilot: {
      auto: rows.get("send_mode") === "auto",
      paused: rows.get("automation_paused") === "true",
      stopped: Boolean(stoppedForAll()),
      note: rows.get("automation_note") ?? "",
      scheduled: Number(n.scheduled),
    },
  };
}
