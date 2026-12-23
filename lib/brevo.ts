import { now, parseJson } from "./db";
import { deleteSetting, putSetting, setting } from "./settings";
import { getSecret } from "./secrets";
import { Told } from "./told";

/**
 * Brevo (free plan: 300 emails a day) through its REST API, with the API key you connect
 * in Settings. Account and sender lists are cached in the database because Brevo allows
 * only 100 of those calls an hour; sending has a far higher limit.
 *
 * Notes from Brevo's docs (Dec 2026):
 * - A @gmail.com (or other free webmail) sender is replaced by a Brevo address; the display
 *   name is kept and replies go to the reply-to address, which we set to your own.
 * - scheduledAt may be up to 72 hours ahead; a scheduled email can be cancelled.
 * - Only custom X- style headers are allowed, so follow-ups can't thread with In-Reply-To.
 */

const BASE = process.env.BREVO_API_BASE?.trim() || "https://api.brevo.com/v3";

export class BrevoError extends Told {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

const IP_FIX =
  "In Brevo, click your name → Security → Authorized IPs and turn off \"Block unknown IP addresses\" (this website's servers change address all the time), then try again.";

/** Brevo answers 401 both for a wrong key and for a call from an IP address it hasn't seen (blocked by default on accounts made since May 2024). */
export function explain401(said: string): string {
  const quote = said.replace(/\s+/g, " ").trim().slice(0, 160);
  if (/key not found/i.test(said))
    return `Brevo doesn't know this key (Brevo: ${quote}). Copy the whole API key again from SMTP & API → API keys (it starts with xkeysib-), or generate a new one there.`;
  if (/\bIP\b|unrecogni[sz]ed|authori[sz]ed[_ ]ips/i.test(said)) return `Brevo blocked this because it came from an IP address it doesn't know, not because of your key. ${IP_FIX} (Brevo: ${quote})`;
  return `Brevo refused this (${quote}). If you pasted the whole API key (it starts with xkeysib-), Brevo is probably blocking unknown IP addresses. ${IP_FIX}`;
}

async function brevo<T>(path: string, init: { method?: string; body?: unknown } = {}, key?: string): Promise<T> {
  const apiKey = key ?? getSecret("brevo_api_key");
  if (!apiKey) throw new BrevoError("Brevo isn't connected. Add your API key in Settings → Connections.", 401);
  const res = await fetch(`${BASE}${path}`, {
    method: init.method ?? "GET",
    headers: { "api-key": apiKey, accept: "application/json", ...(init.body ? { "content-type": "application/json" } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  let body: Record<string, unknown> | null = null;
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const msg = String(body?.message ?? (text.slice(0, 200) || `HTTP ${res.status}`));
    if (res.status === 401) throw new BrevoError(explain401(msg), 401, String(body?.code ?? ""));
    if (res.status === 429) throw new BrevoError("Brevo's rate limit was hit; try again in a few minutes.", 429);
    throw new BrevoError(`Brevo: ${msg}`, res.status, String(body?.code ?? ""));
  }
  return body as T;
}

// ---------------------------------------------------------------- account and senders

export interface BrevoAccountSummary {
  email: string;
  name: string;
  plan: string; // e.g. "free"
  credits: number | null; // emails left in the current period, as Brevo reports it
  checked_at: string;
}

export interface BrevoSender {
  id: number;
  name: string;
  email: string;
  active: boolean;
}

interface RawAccount {
  email: string;
  firstName?: string;
  lastName?: string;
  companyName?: string;
  plan?: { type?: string; creditsType?: string; credits?: number | string }[];
}

function summarize(a: RawAccount): BrevoAccountSummary {
  const emailPlan = (a.plan ?? []).find((p) => p.type !== "sms") ?? a.plan?.[0];
  const credits = emailPlan?.credits === undefined ? null : Number(emailPlan.credits);
  return {
    email: a.email,
    name: [a.firstName, a.lastName].filter(Boolean).join(" ") || a.companyName || a.email,
    plan: emailPlan?.type ?? "unknown",
    credits: Number.isFinite(credits) ? credits : null,
    checked_at: now(),
  };
}

function saveCache(key: string, value: unknown) {
  putSetting(key, JSON.stringify(value));
}

function readCache<T>(key: string, fallback: T): T {
  return parseJson<T>(setting(key), fallback);
}

/** Checks a key against Brevo and returns the account (used when connecting). */
export async function checkKey(key: string): Promise<BrevoAccountSummary> {
  return summarize(await brevo<RawAccount>("/account", {}, key));
}

/** Re-reads account and senders from Brevo and caches them (2 of the 100 hourly calls). */
export async function refreshBrevo(): Promise<{ account: BrevoAccountSummary; senders: BrevoSender[] }> {
  const [acct, snd] = await Promise.all([brevo<RawAccount>("/account"), brevo<{ senders?: BrevoSender[] }>("/senders")]);
  const account = summarize(acct);
  const senders = (snd.senders ?? []).map((s) => ({ id: s.id, name: s.name, email: s.email.toLowerCase(), active: Boolean(s.active) }));
  saveCache("brevo_account", account);
  saveCache("brevo_senders", senders);
  return { account, senders };
}

export function cachedAccount(): BrevoAccountSummary | null {
  return readCache<BrevoAccountSummary | null>("brevo_account", null);
}

export function cachedSenders(): BrevoSender[] {
  return readCache<BrevoSender[]>("brevo_senders", []);
}

export function clearBrevoCache() {
  deleteSetting("brevo_account");
  deleteSetting("brevo_senders");
}

/** Adds a sender; Brevo emails a 6-digit code to that address. */
export async function createSender(name: string, email: string): Promise<number> {
  const r = await brevo<{ id: number }>("/senders", { method: "POST", body: { name, email } });
  return r.id;
}

export async function validateSender(id: number, otp: number): Promise<void> {
  await brevo<null>(`/senders/${id}/validate`, { method: "PUT", body: { otp } });
}

export async function deleteSender(id: number): Promise<void> {
  await brevo<null>(`/senders/${id}`, { method: "DELETE" });
}

// ---------------------------------------------------------------- sending

export interface BrevoMessage {
  sender: { name: string; email: string };
  to: { email: string; name?: string };
  replyTo?: { email: string; name?: string };
  bcc?: { email: string; name?: string } | null; // a hidden copy, e.g. to your own inbox
  subject: string;
  text: string;
  attachment?: { name: string; content: Buffer } | null;
  scheduledAt?: string; // ISO time, at most 72 hours ahead
  batchId?: string; // our UUID, so a scheduled email can be cancelled
  tags?: string[];
  idempotencyKey?: string;
}

function textToHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const linked = (s: string) => esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>');
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111">${text
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px">${linked(p).replace(/\n/g, "<br>")}</p>`)
    .join("")}</div>`;
}

/** Sends (or schedules) one email. Plain text first; if Brevo insists on HTML, sends both. */
export type BrevoEvent = { messageId: string; event: string; date: string; reason?: string; email?: string };

/** What happened to the account's emails over the last `days` days (newest first), in at most a few calls. */
export async function brevoEvents(days: number): Promise<BrevoEvent[]> {
  const out: BrevoEvent[] = [];
  const limit = 2500;
  for (let offset = 0; offset < limit * 4; offset += limit) {
    const page = await brevo<{ events?: BrevoEvent[] }>(`/smtp/statistics/events?limit=${limit}&offset=${offset}&days=${Math.max(1, Math.min(90, days))}&sort=desc`);
    const events = page.events ?? [];
    out.push(...events);
    if (events.length < limit) break;
  }
  return out;
}

export async function sendBrevo(m: BrevoMessage): Promise<{ messageId: string | null }> {
  const base: Record<string, unknown> = {
    sender: m.sender,
    to: [m.to.name ? m.to : { email: m.to.email }],
    subject: m.subject,
    textContent: m.text,
    ...(m.replyTo ? { replyTo: m.replyTo } : {}),
    ...(m.bcc ? { bcc: [m.bcc] } : {}),
    ...(m.attachment ? { attachment: [{ name: m.attachment.name, content: m.attachment.content.toString("base64") }] } : {}),
    ...(m.scheduledAt ? { scheduledAt: m.scheduledAt } : {}),
    ...(m.batchId ? { batchId: m.batchId } : {}),
    ...(m.tags?.length ? { tags: m.tags } : {}),
    ...(m.idempotencyKey ? { headers: { IdempotencyKey: m.idempotencyKey } } : {}),
  };
  let r: { messageId?: string; messageIds?: string[] };
  try {
    r = await brevo("/smtp/email", { method: "POST", body: base });
  } catch (err) {
    if (err instanceof BrevoError && err.status === 400 && /htmlContent/i.test(err.message)) {
      r = await brevo("/smtp/email", { method: "POST", body: { ...base, htmlContent: textToHtml(m.text) } });
    } else throw err;
  }
  return { messageId: r?.messageId ?? r?.messageIds?.[0] ?? null };
}

/**
 * Does Brevo have the email handed over under this batch id (or message id)? Null: it couldn't say.
 * For a hand-over whose answer never came (developers.brevo.com: GET /smtp/emailStatus/{identifier}).
 */
export async function brevoHas(id: string): Promise<boolean | null> {
  try {
    const r = await brevo<{ count?: number; batches?: unknown[]; status?: string } | null>(`/smtp/emailStatus/${encodeURIComponent(id)}`);
    if (r?.status) return true;
    const n = r?.count ?? r?.batches?.length;
    return typeof n === "number" ? n > 0 : null;
  } catch (err) {
    if (err instanceof BrevoError && (err.status === 404 || (err.status === 400 && /not found/i.test(err.message)))) return false;
    return null;
  }
}

/** Cancels a scheduled email (by our batch id or Brevo's message id). */
export async function cancelBrevo(id: string): Promise<void> {
  await brevo<null>(`/smtp/email/${encodeURIComponent(id)}`, { method: "DELETE" });
}
