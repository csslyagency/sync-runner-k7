import { db, now } from "./db";
import { putSetting, setting } from "./settings";

/**
 * What the AI has done and cost, per person (their own database): every Gemini and Claude call is
 * one row in ai_usage (tokens, estimated US dollars, what it was for, why Claude stepped in), and
 * each provider's last good answer and last error are kept so Settings can say how it's doing.
 * Gemini on the free tier costs nothing; its rows still count tokens.
 */

export type AiProvider = "gemini" | "claude";

export interface AiUse {
  provider: AiProvider;
  model: string;
  purpose: string;
  reason?: string | null;
  input: number;
  output: number;
  cacheWrite?: number;
  cacheRead?: number;
  usd: number;
}

const KEEP_DAYS = 120;

/** Logs one call. Never throws: a lost log line must not lose an answer. */
export function logAiUse(u: AiUse): void {
  try {
    const conn = db();
    conn
      .prepare(
        `INSERT INTO ai_usage (provider, model, purpose, reason, input_tokens, cache_write_tokens, cache_read_tokens, output_tokens, usd, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(u.provider, u.model, u.purpose, u.reason ? u.reason.slice(0, 300) : null, u.input, u.cacheWrite ?? 0, u.cacheRead ?? 0, u.output, u.usd, now());
    // old rows go once a day
    const today = new Date().toISOString().slice(0, 10);
    if (setting("ai_usage_pruned") !== today) {
      conn.prepare("DELETE FROM ai_usage WHERE julianday(created_at) < julianday('now', ?)").run(`-${KEEP_DAYS} days`);
      putSetting("ai_usage_pruned", today);
    }
  } catch (err) {
    console.error("[ai] couldn't log a call:", err instanceof Error ? err.message : err);
  }
}

export interface AiSpend {
  usd: number;
  calls: number;
  tokens: number;
}

const NONE: AiSpend = { usd: 0, calls: 0, tokens: 0 };

function spendWhere(provider: AiProvider, where: string, arg: string): AiSpend {
  try {
    const r = db()
      .prepare(
        `SELECT COUNT(*) AS calls, COALESCE(SUM(usd), 0) AS usd,
                COALESCE(SUM(input_tokens + output_tokens + cache_write_tokens + cache_read_tokens), 0) AS tokens
         FROM ai_usage WHERE provider = ? AND ${where}`,
      )
      .get(provider, arg) as { calls: number; usd: number; tokens: number };
    return { calls: Number(r.calls), usd: Number(r.usd), tokens: Number(r.tokens) };
  } catch {
    return NONE; // no usage table yet
  }
}

/** A provider's calls, tokens and cost over the last `days` days. */
export function aiSpend(provider: AiProvider, days = 1): AiSpend {
  return spendWhere(provider, "julianday(created_at) > julianday('now', ?)", `-${days} days`);
}

/** A provider's calls, tokens and cost this calendar month (UTC), for the monthly budget. */
export function monthSpend(provider: AiProvider): AiSpend {
  return spendWhere(provider, "created_at >= ?", `${new Date().toISOString().slice(0, 7)}-01`);
}

export interface AiUseRow {
  at: string;
  model: string;
  purpose: string | null;
  reason: string | null;
  usd: number;
}

/** A provider's latest calls, newest first. */
export function recentAiUse(provider: AiProvider, limit = 5): AiUseRow[] {
  try {
    return db()
      .prepare("SELECT created_at AS at, model, purpose, reason, usd FROM ai_usage WHERE provider = ? ORDER BY id DESC LIMIT ?")
      .all(provider, limit) as AiUseRow[];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- health

export interface AiHealth {
  okAt: string | null;
  errorAt: string | null;
  error: string | null;
}

/** Notes a provider's latest good answer, or its latest error (one small write per call). */
export function markAiHealth(provider: AiProvider, ok: boolean, error?: string): void {
  try {
    if (ok) putSetting(`ai_ok_at:${provider}`, now());
    else putSetting(`ai_error:${provider}`, JSON.stringify({ at: now(), error: (error ?? "error").replace(/\s+/g, " ").slice(0, 300) }));
  } catch {
    // health is a hint, never a reason to fail
  }
}

export function aiHealth(provider: AiProvider): AiHealth {
  const okAt = setting(`ai_ok_at:${provider}`);
  let err: { at?: string; error?: string } = {};
  try {
    err = JSON.parse(setting(`ai_error:${provider}`) ?? "{}");
  } catch {
    err = {};
  }
  return { okAt, errorAt: err.at ?? null, error: err.error ?? null };
}

/** True when the provider's latest result was an error (no good answer since). */
export function aiFailing(h: AiHealth): boolean {
  return Boolean(h.errorAt && (!h.okAt || Date.parse(h.errorAt) > Date.parse(h.okAt)));
}
