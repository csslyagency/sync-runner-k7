import { appSetting, setAppSetting } from "./accounts";
import { db } from "./db";
import type { Settings } from "./types";
import { multiUser, tenantBag } from "./tenant";

export const DEFAULT_SETTINGS: Settings = {
  sender_name: "",
  sender_email: "",
  signature: "",
  daily_cap: 300,
  delay_min_s: 75,
  delay_max_s: 180,
  allow_guessed: false,
  followup_days: 5,
  auto_followups: true,
  send_via: "brevo",
  min_score: 45,
  hn_threads: 3,
  yc_max_age_days: 60,
  yc_max_companies: 2000,
  board_max_age_days: 30,
  resume_path: "",
  attach_resume: true,
  bcc_me: true,
  automation_paused: false,
  automation_note: "",
  tailor_resume: true,
  resume_mode: "versions",
  gemini_model: "gemini-4-hydrogen",
  gemini_fallback_model: "gemini-3.5-flash-lite",
  gemini_tier: "free",
  gemini_monthly_usd: 5,
  gemini_daily_usd: 0,
  claude_backup: true,
  claude_model: "claude-opus-5-5",
  claude_daily_usd: 1,
  claude_monthly_usd: 10,
  auto_submit: false,
  auto_consent: false,
  ai_form_answers: true,
  forms_by_claude: false,
  apply_daily: false,
  apply_daily_hour: 10,
  job_max_age_days: 7,
  ai_classify_replies: false,
  fetch_minutes: 20,
  linkedin_alert_emails: false,
  send_timing: "smart",
  warmup: true,
  send_mode: "review",
  auto_drafts_per_day: 30,
  send_window_start: 9,
  send_window_end: 17,
  weekdays_only: true,
};

// Settings, saved keys and small caches all live in the settings table. A page reads the whole
// (small) table once and every part of the page uses that copy; writes clear it at once.
type GlobalWithSettings = { __flSettings?: { at: number; value: Settings }; __flRows?: { at: number; map: Map<string, string> } };
const ROWS_TTL_MS = 2000;

export function settingRows(): Map<string, string> {
  const g = tenantBag<GlobalWithSettings>(); // each person's own settings
  if (g.__flRows && Date.now() - g.__flRows.at < ROWS_TTL_MS) return g.__flRows.map;
  const rows = db().prepare('SELECT "key", value FROM settings').all() as { key: string; value: string }[];
  g.__flRows = { at: Date.now(), map: new Map(rows.map((r) => [r.key, r.value])) };
  return g.__flRows.map;
}

export function setting(key: string): string | null {
  return settingRows().get(key) ?? null;
}

export function invalidateSettings() {
  const g = tenantBag<GlobalWithSettings>(); // each person's own settings
  g.__flRows = undefined;
  g.__flSettings = undefined;
}

export function putSetting(key: string, value: string) {
  db().prepare('INSERT INTO settings ("key", value) VALUES (?, ?) ON CONFLICT("key") DO UPDATE SET value = excluded.value').run(key, value);
  invalidateSettings();
}

export function deleteSetting(key: string) {
  db().prepare('DELETE FROM settings WHERE "key" = ?').run(key);
  invalidateSettings();
}

export function getSettings(): Settings {
  const g = tenantBag<GlobalWithSettings>(); // each person's own settings
  if (g.__flSettings && Date.now() - g.__flSettings.at < 2000) return g.__flSettings.value;
  const s: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const [key, value] of settingRows()) {
    if (!(key in DEFAULT_SETTINGS)) continue;
    const def = DEFAULT_SETTINGS[key as keyof Settings];
    s[key] = typeof def === "number" ? Number(value) : typeof def === "boolean" ? value === "true" : value;
  }
  g.__flSettings = { at: Date.now(), value: s as unknown as Settings };
  return g.__flSettings.value;
}

export function saveSettings(patch: Partial<Settings>): Settings {
  invalidateSettings();
  const stmt = db().prepare('INSERT INTO settings ("key", value) VALUES (?, ?) ON CONFLICT("key") DO UPDATE SET value = excluded.value');
  for (const [key, value] of Object.entries(patch)) {
    if (!(key in DEFAULT_SETTINGS) || value === undefined || value === null) continue;
    stmt.run(key, String(value));
  }
  invalidateSettings();
  return getSettings();
}

/** Where email goes out from. Read from env so the password never lands in the database. */
export function smtpConfig() {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  if (!host || !user || !pass) return null;
  const port = Number(process.env.SMTP_PORT || 465);
  const secure = (process.env.SMTP_SECURE ?? (port === 465 ? "true" : "false")) === "true";
  return { host, port, secure, user, pass };
}

const domainsIn = (list: string | undefined | null) =>
  (list ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);

type GlobalWithBlocked = typeof globalThis & { __flBlocked?: { at: number; list: string[] } };

/**
 * The employer domains no mail may leave from. They're set on the website's server; its daily run
 * copies them to the accounts database (keepBlockedDomains), because the scheduled runs on GitHub
 * send mail too and don't have that setting.
 */
function blockedDomains(): string[] {
  const own = domainsIn(process.env.FOUNDERLINE_BLOCKED_SENDER_DOMAINS);
  if (!multiUser()) return own;
  const g = globalThis as GlobalWithBlocked;
  if (!g.__flBlocked || Date.now() - g.__flBlocked.at > 5 * 60_000) g.__flBlocked = { at: Date.now(), list: domainsIn(appSetting("blocked_sender_domains", "")) };
  return [...own, ...g.__flBlocked.list];
}

/** Job-search mail never leaves from the current employer's domain, nor from a part of it (mail.employer.com). */
export function isWorkAddress(email: string): boolean {
  const domain = email.split("@")[1]?.trim().toLowerCase() ?? "";
  return Boolean(domain) && blockedDomains().some((d) => domain === d || domain.endsWith(`.${d}`));
}

export function keepBlockedDomains(): void {
  const list = domainsIn(process.env.FOUNDERLINE_BLOCKED_SENDER_DOMAINS).join(",");
  if (list && appSetting("blocked_sender_domains", "") !== list) setAppSetting("blocked_sender_domains", list);
}
