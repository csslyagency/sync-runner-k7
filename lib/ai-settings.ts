import { revalidatePath } from "next/cache";
import { explainKeyError, FREE_MODELS, forgetQuotas, geminiTier, listModelsFor, quotaState, testClaude, testGemini } from "./ai";
import { GEMINI_DAY_MAX, GEMINI_DAY_START, GEMINI_MONTH_MAX, geminiMoney, type GeminiMoney } from "./ai-budget";
import { answersReused } from "./ai-cache";
import { aiHealth, aiSpend, monthByPurpose, monthSpend, noteAiChange, recentAiChanges, type AiHealth, type AiSpend } from "./ai-usage";
import { checkClaudeKey, CLAUDE_LIMIT_MAX, CLAUDE_MODELS, CLAUDE_MONTHLY_MAX, claudeKeyModels, claudeLimit, claudeMonthlyLimit, claudeSpend, recentClaudeUse, type ClaudeUse } from "./claude";
import { parseJson } from "./db";
import { centsAnEmail, geminiChoices, geminiModel, isLite, type GeminiModel } from "./gemini-models";
import { secretHint, secretSource, setSecret } from "./secrets";
import { getSettings, putSetting, saveSettings, setting } from "./settings";
import type { Settings } from "./types";

/**
 * The AI of the account or workspace you're in, as Settings shows and changes it: Gemini's plan, models
 * and spending limits, and Claude as its paid backup. Every account and every workspace has its own
 * key, limits and log, in its own database.
 *
 * Anything that can cost money, or send your text somewhere else, needs a tick on the form and is
 * written down (noteAiChange). A key is checked with Google or Anthropic before it's saved, encrypted,
 * and never leaves the server again.
 *
 * The actions here are wrapped in app/actions.ts, which runs them as the signed-in person in the
 * workspace the page was drawn for.
 */

const usd = (n: number) => `$${n.toFixed(2)}`;
const refreshAll = () => revalidatePath("/", "layout");
const listed = () => parseJson<string[]>(setting("gemini_models"), []);

/** An amount in dollars from a form; null when it isn't one, or is out of range. */
function amount(raw: FormDataEntryValue | null, max: number, min = 0): number | null {
  const text = String(raw ?? "").trim().replace(/^\$\s*/, "").replace(",", ".");
  const n = Number(text);
  return text && Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : null;
}

const upTo = (day: number, month: number): string => [day && `${usd(day)} in any 24 hours`, month && `${usd(month)} a month`].filter(Boolean).join(" and ") || "with no limit";

// ---------------------------------------------------------------- Gemini

/** The plan, its limits, and the two models. Switching to the paid plan needs its own tick. */
export async function saveGeminiAction(_prev: string | null, form: FormData): Promise<string> {
  const s = getSettings();
  const paid = form.get("plan") === "paid";
  const was = geminiTier() === "paid";
  if (paid && !was && form.get("agree") !== "on") return "Tick the box to say your paid Gemini project may be used. Nothing was changed.";
  const patch: Partial<Settings> = { gemini_tier: paid ? "paid" : "free" };
  const changes: string[] = [];
  if (paid) {
    const day = amount(form.get("day"), GEMINI_DAY_MAX);
    const month = amount(form.get("month"), GEMINI_MONTH_MAX);
    if (day === null) return `The limit for 24 hours is an amount from 0 to ${GEMINI_DAY_MAX} US dollars (0: no limit). Nothing was changed.`;
    if (month === null) return `The monthly limit is an amount from 0 to ${GEMINI_MONTH_MAX} US dollars (0: no limit). Nothing was changed.`;
    patch.gemini_daily_usd = day;
    patch.gemini_monthly_usd = month;
    if (!was) changes.push(`Gemini: paid plan switched on, ${upTo(day, month)}`);
    else if (day !== Number(s.gemini_daily_usd) || month !== Number(s.gemini_monthly_usd)) changes.push(`Gemini: spending limits now ${upTo(day, month)}`);
  } else if (was) changes.push("Gemini: back on the free plan");

  const choices = geminiChoices(listed());
  for (const [field, name] of [["gemini_model", "main"], ["gemini_fallback_model", "second"]] as const) {
    const id = String(form.get(field) ?? s[field]);
    if (id !== s[field] && !choices.some((m) => m.id === id)) return "Pick a model from the list. Nothing was changed.";
    const m = geminiModel(id);
    if (!paid && !m.free) return `${m.name} is only on Google's paid plan. Pick another ${name} model for the free plan. Nothing was changed.`;
    patch[field] = id;
    if (id !== s[field]) changes.push(`Gemini: ${name} model is ${m.name}`);
  }
  saveSettings(patch);
  if (paid !== was) forgetQuotas(); // the other plan has its own allowance
  for (const c of changes) noteAiChange(c);
  refreshAll();
  const limits = paid ? upTo(patch.gemini_daily_usd!, patch.gemini_monthly_usd!) : "";
  return `Saved. ${paid ? (limits === "with no limit" ? "Gemini has no spending limit here." : `Gemini stops at ${limits}.`) : "On the free plan Gemini costs nothing."}`;
}

export async function connectGeminiAction(_prev: string | null, form: FormData): Promise<string> {
  const key = String(form.get("key") ?? "").trim();
  if (key.length < 20) return "Paste the whole key from Google AI Studio.";
  let models: string[];
  try {
    models = await listModelsFor(key);
  } catch (err) {
    return explainKeyError(err);
  }
  const had = secretSource("gemini_api_key");
  setSecret("gemini_api_key", key);
  putSetting("gemini_models", JSON.stringify(models));
  // Use the best models this key can see.
  const s = getSettings();
  const has = (m: string) => models.includes(m);
  const patch: Partial<Settings> = {};
  if (!has(s.gemini_model)) {
    const best = FREE_MODELS.find((m) => !isLite(m.id) && has(m.id)) ?? FREE_MODELS.find((m) => has(m.id));
    if (best) patch.gemini_model = best.id;
  }
  if (!has(s.gemini_fallback_model)) {
    const lite = FREE_MODELS.find((m) => isLite(m.id) && has(m.id));
    if (lite) patch.gemini_fallback_model = lite.id;
  }
  if (Object.keys(patch).length) saveSettings(patch);
  forgetQuotas(); // a quota belongs to a key's project
  noteAiChange(had ? "Gemini: another key" : "Gemini: key connected");
  refreshAll();
  return `Connected. ${models.length} Gemini models available to this key.`;
}

// ---------------------------------------------------------------- Claude, the paid backup

/**
 * Saves a Claude key after checking it with Anthropic (listing models costs nothing). A first key is
 * only used once you say so, on this form or later; a new key for one that was already here keeps that choice.
 */
export async function connectClaudeAction(_prev: string | null, form: FormData): Promise<string> {
  const key = String(form.get("key") ?? "").trim();
  if (!/^sk-ant-/.test(key) || key.length < 40) return "Paste the whole API key from console.anthropic.com → API keys (it starts with sk-ant-).";
  if (/^sk-ant-admin/.test(key)) return "That's an Admin key. Paste a normal API key instead (console.anthropic.com → API keys).";
  let models: string[];
  try {
    models = await checkClaudeKey(key);
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  const had = secretSource("anthropic_api_key");
  setSecret("anthropic_api_key", key);
  putSetting("claude_models", JSON.stringify(models.filter((m) => /^claude-/.test(m))));
  const usable = CLAUDE_MODELS.filter((m) => models.includes(m.id));
  const patch: Partial<Settings> = {};
  if (usable.length && !usable.some((m) => m.id === getSettings().claude_model)) patch.claude_model = usable[0].id;
  if (!had) patch.claude_backup = form.get("backup") === "on";
  if (Object.keys(patch).length) saveSettings(patch);
  const s = getSettings();
  const limits = upTo(claudeLimit(), claudeMonthlyLimit());
  noteAiChange(had ? "Claude: another key" : `Claude: key connected, ${s.claude_backup ? `backup on, up to ${limits}` : "backup off"}`);
  refreshAll();
  const unusual = usable.length ? "" : " (This key didn't list the usual models: check its workspace in the Anthropic Console.)";
  return s.claude_backup
    ? `Connected. Claude steps in when Gemini can't write, up to ${limits}.${unusual}`
    : `Connected, and not used yet: switch on “Write with Claude when Gemini can't” when you want it.${unusual}`;
}

/** Whether Claude may step in, its model, and its limits. */
export async function saveClaudeAction(_prev: string | null, form: FormData): Promise<string> {
  const s = getSettings();
  const backup = form.get("backup") === "on";
  const day = amount(form.get("day"), CLAUDE_LIMIT_MAX, 0.05);
  const month = amount(form.get("month"), CLAUDE_MONTHLY_MAX);
  const model = String(form.get("model") ?? s.claude_model);
  if (day === null) return `The limit for 24 hours is an amount from 0.05 to ${CLAUDE_LIMIT_MAX} US dollars. Nothing was changed.`;
  if (month === null) return `The monthly limit is an amount from 0 to ${CLAUDE_MONTHLY_MAX} US dollars (0: only the limit for 24 hours). Nothing was changed.`;
  if (model !== s.claude_model && !CLAUDE_MODELS.some((m) => m.id === model) && !claudeKeyModels().includes(model)) return "Pick a model from the list. Nothing was changed.";
  const changes = [
    backup !== s.claude_backup && (backup ? `Claude: backup switched on, up to ${upTo(day, month)}` : "Claude: backup switched off"),
    (day !== Number(s.claude_daily_usd) || month !== Number(s.claude_monthly_usd)) && backup === s.claude_backup && `Claude: spending limits now ${upTo(day, month)}`,
    model !== s.claude_model && `Claude: model is ${model}`,
  ].filter((c): c is string => Boolean(c));
  saveSettings({ claude_backup: backup, claude_daily_usd: day, claude_monthly_usd: month, claude_model: model });
  for (const c of changes) noteAiChange(c);
  refreshAll();
  return backup ? `Saved. Claude steps in when Gemini can't write, up to ${upTo(day, month)}.` : "Saved. Claude isn't used, even with its key here.";
}

// ---------------------------------------------------------------- both

/** One small call to the provider, and what came back. */
export async function testAiAction(provider: "gemini" | "claude"): Promise<string> {
  const r = provider === "claude" ? await testClaude() : await testGemini();
  refreshAll();
  return r.ok ? r.message : `Didn't work: ${r.message}`;
}

export async function disconnectAiAction(provider: "gemini" | "claude"): Promise<void> {
  setSecret(provider === "claude" ? "anthropic_api_key" : "gemini_api_key", null);
  noteAiChange(provider === "claude" ? "Claude: key taken out" : "Gemini: key taken out");
  refreshAll();
}

// ---------------------------------------------------------------- what Settings shows

type Source = ReturnType<typeof secretSource>;
const usable = (source: Source) => source === "app" || source === "environment";

export interface GeminiView {
  on: boolean;
  source: Source;
  hint: string | null;
  paid: boolean;
  models: (GeminiModel & { cents: number })[];
  main: string;
  second: string;
  money: GeminiMoney;
  /** what the form's 24-hour limit starts at: yours, or a small one for someone who's never had the paid plan */
  dayStart: number;
  day: AiSpend;
  month: AiSpend;
  purposes: (AiSpend & { purpose: string })[];
  reused: number;
  health: AiHealth;
  quota: { model: string; until: string }[];
}

export function geminiView(): GeminiView {
  const s = getSettings();
  const source = secretSource("gemini_api_key");
  const on = usable(source);
  const models = geminiChoices(listed());
  // one you picked earlier stays in the list, also when the key doesn't show it any more
  for (const id of [s.gemini_fallback_model, s.gemini_model]) if (!models.some((m) => m.id === id)) models.unshift(geminiModel(id));
  const paid = geminiTier() === "paid";
  return {
    on,
    source,
    hint: secretHint("gemini_api_key"),
    paid,
    models: models.map((m) => ({ ...m, cents: centsAnEmail(m.id) })),
    main: s.gemini_model,
    second: s.gemini_fallback_model,
    money: geminiMoney(),
    dayStart: paid || Number(s.gemini_daily_usd) > 0 ? Number(s.gemini_daily_usd) : GEMINI_DAY_START,
    day: aiSpend("gemini", 1),
    month: monthSpend("gemini"),
    purposes: monthByPurpose("gemini"),
    reused: answersReused(),
    health: aiHealth("gemini"),
    quota: on ? quotaState().flatMap((q) => (q.until ? [{ model: geminiModel(q.model).name, until: q.until }] : [])) : [],
  };
}

export interface ClaudeView {
  on: boolean;
  source: Source;
  hint: string | null;
  backup: boolean;
  model: string;
  models: { id: string; label: string }[];
  dayLimit: number;
  monthLimit: number;
  day: { usd: number; calls: number };
  month: AiSpend;
  recent: ClaudeUse[];
  health: AiHealth;
}

export function claudeView(): ClaudeView {
  const s = getSettings();
  const source = secretSource("anthropic_api_key");
  const on = usable(source);
  const extra = claudeKeyModels().filter((m) => !CLAUDE_MODELS.some((k) => k.id === m));
  return {
    on,
    source,
    hint: secretHint("anthropic_api_key"),
    backup: s.claude_backup,
    model: s.claude_model,
    models: [...CLAUDE_MODELS.map((m) => ({ id: m.id, label: m.label })), ...extra.map((id) => ({ id, label: `${id} (another model your key can use; its cost is estimated high)` }))],
    dayLimit: claudeLimit(),
    monthLimit: claudeMonthlyLimit(),
    day: on ? claudeSpend(1) : { usd: 0, calls: 0 },
    month: monthSpend("claude"),
    recent: on ? recentClaudeUse(5) : [],
    health: aiHealth("claude"),
  };
}

export const aiChanges = recentAiChanges;
