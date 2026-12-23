import { dropOldAnswers } from "./ai-cache";
import { db, now } from "./db";
import { putSetting, setting } from "./settings";
import { currentTenant } from "./tenant";
import { hideKeys } from "./text";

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
      dropOldAnswers();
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

export interface AiSpendView {
  /** the last 24 hours */
  day: AiSpend;
  /** this calendar month (UTC), and what it was for, the most used first */
  month: AiSpend;
  purposes: (AiSpend & { purpose: string })[];
}

/** Everything Settings shows about what the AI was used for, in one question (the checks before a call ask their own). */
export function aiSpendView(): Record<AiProvider, AiSpendView> {
  const month = `${new Date().toISOString().slice(0, 7)}-01`;
  const day = new Date(Date.now() - 86_400_000).toISOString();
  const empty = (): AiSpendView => ({ day: { ...NONE }, month: { ...NONE }, purposes: [] });
  const out: Record<AiProvider, AiSpendView> = { gemini: empty(), claude: empty() };
  try {
    const rows = db()
      .prepare(
        `SELECT provider, COALESCE(purpose, 'writing') AS purpose, created_at >= ? AS in_month, created_at > ? AS in_day, COUNT(*) AS calls, COALESCE(SUM(usd), 0) AS usd,
                COALESCE(SUM(input_tokens + output_tokens + cache_write_tokens + cache_read_tokens), 0) AS tokens
         FROM ai_usage WHERE created_at >= ? GROUP BY 1, 2, 3, 4`,
      )
      .all(month, day, month < day ? month : day) as { provider: AiProvider; purpose: string; in_month: number; in_day: number; calls: number; usd: number; tokens: number }[];
    const add = (to: AiSpend, r: { calls: number; usd: number; tokens: number }) => {
      to.calls += Number(r.calls);
      to.usd += Number(r.usd);
      to.tokens += Number(r.tokens);
    };
    for (const r of rows) {
      const v = out[r.provider];
      if (!v) continue;
      if (Number(r.in_day)) add(v.day, r);
      if (!Number(r.in_month)) continue;
      add(v.month, r);
      let p = v.purposes.find((x) => x.purpose === r.purpose);
      if (!p) v.purposes.push((p = { purpose: r.purpose, ...NONE }));
      add(p, r);
    }
    for (const v of Object.values(out)) v.purposes = v.purposes.sort((a, b) => b.calls - a.calls).slice(0, 20);
  } catch {
    // no usage table yet
  }
  return out;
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

// ---------------------------------------------------------------- who changed what

/**
 * Writes down a change to the AI's plan, models, limits, keys or paid backup: anything that can cost
 * money, or send your text somewhere else. Shown in Settings; never holds a key.
 */
export function noteAiChange(what: string): void {
  const t = currentTenant();
  try {
    db()
      .prepare("INSERT INTO ai_changes (by_user, by_name, what, created_at) VALUES (?, ?, ?, ?)")
      .run(t?.userId ?? null, t?.name || null, hideKeys(what).slice(0, 300), now());
  } catch (err) {
    console.error("[ai] couldn't note a change:", err instanceof Error ? err.message : err);
  }
}

export function recentAiChanges(limit = 8): { at: string; who: string | null; what: string }[] {
  try {
    return db().prepare("SELECT created_at AS at, by_name AS who, what FROM ai_changes ORDER BY id DESC LIMIT ?").all(limit) as { at: string; who: string | null; what: string }[];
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
    else putSetting(`ai_error:${provider}`, JSON.stringify({ at: now(), error: hideKeys(error ?? "error").replace(/\s+/g, " ").slice(0, 300) }));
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
