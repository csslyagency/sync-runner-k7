// The Anthropic SDK is loaded on first use, like Gemini's, so pages that only ask "is Claude set up?" stay light.
import type Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";
import { holdBack, onItsWay } from "./ai-budget";
import { SpendLimitError } from "./ai-errors";
import { aiSpend, logAiUse, markAiHealth, monthSpend, recentAiUse } from "./ai-usage";
import { parseJson } from "./db";
import { getSecret } from "./secrets";
import { getSettings, setting } from "./settings";
import { tenantBag } from "./tenant";
import { Told } from "./told";

/**
 * Claude (Anthropic) is ColdDoor's paid backup writer. Gemini stays the main, free writer; Claude
 * only steps in when Gemini can't answer (no key, free quota used up, Google refusing the key,
 * errors), so the hourly emails and the extension's answers keep coming.
 * - Key: the person's own, pasted in Settings and stored encrypted (COLDDOOR_ANTHROPIC_API_KEY in
 *   the environment for a single-user setup). A developer's own ANTHROPIC_API_KEY is never picked up.
 * - Credits are used with care: a spending limit for any 24 hours (Settings), low effort (short
 *   writing doesn't need deep thinking), and the long, unchanging instructions and profile are
 *   sent as a cached prefix, so a run of emails pays full price for them once.
 * - Every call is logged in ai_usage with its tokens, cost and why Claude was needed (Settings shows it).
 * - A claude.ai plan and the API are billed separately: this uses the credits of the Anthropic Console
 *   organization the key belongs to.
 */

export interface ClaudeModel {
  id: string;
  label: string;
  /** USD per million tokens */
  input: number;
  output: number;
  cacheRead: number;
}

/** The models you can pick in Settings, with Anthropic's list prices (cache writes cost 1.25× input). */
export const CLAUDE_MODELS: ClaudeModel[] = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 · best writing · about 2–3 US cents an email", input: 4, output: 20, cacheRead: 0.2 },
  { id: "claude-opus-5-6", label: "Claude Opus 5.6 · newer, at the same price", input: 4, output: 20, cacheRead: 0.2 },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 · about 1 cent an email", input: 2, output: 10, cacheRead: 0.1 },
  { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6 · newer, at the same price", input: 2, output: 10, cacheRead: 0.1 },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 · cheapest · about 0.1 cent an email", input: 0.1, output: 0.5, cacheRead: 0.01 },
];
export const DEFAULT_CLAUDE_MODEL = CLAUDE_MODELS[0].id;

// models a refused request can be handed to (server-side fallback), so their cost is logged right
const OTHER_PRICES: ClaudeModel[] = [
  { id: "claude-opus-5", label: "", input: 5, output: 25, cacheRead: 0.5 },
  { id: "claude-opus-4-8", label: "", input: 5, output: 25, cacheRead: 0.5 },
  { id: "claude-sonnet-5", label: "", input: 2, output: 10, cacheRead: 0.2 },
];
const UNKNOWN_PRICE: ClaudeModel = { id: "", label: "", input: 5, output: 25, cacheRead: 0.5 }; // priced high, never under-counted

const priceOf = (model: string): ClaudeModel =>
  [...CLAUDE_MODELS, ...OTHER_PRICES].find((m) => model === m.id || model.startsWith(`${m.id}-`)) ?? UNKNOWN_PRICE;

/** What one call cost in US dollars. */
export function costOf(
  model: string,
  u: { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null },
): number {
  const p = priceOf(model);
  return (u.input_tokens * p.input + (u.cache_creation_input_tokens ?? 0) * p.input * 1.25 + (u.cache_read_input_tokens ?? 0) * p.cacheRead + u.output_tokens * p.output) / 1e6;
}

export const CLAUDE_LIMIT_DEFAULT = 1; // US dollars in any 24 hours
export const CLAUDE_LIMIT_MAX = 50;
export const CLAUDE_MONTHLY_MAX = 500;

/** The models the saved key listed when it was connected (so a newer model can be picked too). */
export function claudeKeyModels(): string[] {
  return parseJson<string[]>(setting("claude_models"), []).filter((m) => /^claude-/.test(m));
}

export function claudeModel(): ClaudeModel {
  const id = getSettings().claude_model;
  const known = CLAUDE_MODELS.find((m) => m.id === id);
  if (known) return known;
  if (claudeKeyModels().includes(id)) return { ...priceOf(id), id, label: id }; // unknown prices count high
  return CLAUDE_MODELS[0];
}

/** The monthly budget in US dollars (0: no monthly budget, only the 24-hour limit). */
export function claudeMonthlyLimit(): number {
  const n = Number(getSettings().claude_monthly_usd);
  return Number.isFinite(n) && n > 0 ? Math.min(CLAUDE_MONTHLY_MAX, n) : 0;
}

/** The spending limit for any 24 hours, in US dollars. */
export function claudeLimit(): number {
  const n = Number(getSettings().claude_daily_usd);
  return Number.isFinite(n) && n > 0 ? Math.min(CLAUDE_LIMIT_MAX, n) : CLAUDE_LIMIT_DEFAULT;
}

/** A Claude key is saved (no network call). */
export function claudeConnected(): boolean {
  return Boolean(getSecret("anthropic_api_key"));
}

/** Claude may step in when Gemini can't: a key is saved and the backup is switched on. */
export function claudeReady(): boolean {
  return getSettings().claude_backup && claudeConnected();
}

// ---------------------------------------------------------------- what it has cost

export interface ClaudeSpend {
  usd: number;
  calls: number;
}

/** Claude's calls and cost over the last `days` days. */
export function claudeSpend(days = 1): ClaudeSpend {
  const { usd, calls } = aiSpend("claude", days);
  return { usd, calls };
}

export interface ClaudeUse {
  at: string;
  model: string;
  purpose: string | null;
  reason: string | null;
  usd: number;
}

/** The latest times Claude stepped in, newest first (Settings shows why). */
export function recentClaudeUse(limit = 5): ClaudeUse[] {
  return recentAiUse("claude", limit) as ClaudeUse[];
}

function record(model: string, usage: Parameters<typeof costOf>[1], purpose: string, reason: string): void {
  logAiUse({
    provider: "claude",
    model,
    purpose,
    reason,
    input: usage.input_tokens,
    cacheWrite: usage.cache_creation_input_tokens ?? 0,
    cacheRead: usage.cache_read_input_tokens ?? 0,
    output: usage.output_tokens,
    usd: costOf(model, usage),
  });
}

// ---------------------------------------------------------------- the client

type Sdk = typeof import("@anthropic-ai/sdk");
type GlobalWithClaude = { __flClaude?: { key: string; client: Anthropic } };

// COLDDOOR_ANTHROPIC_BASE_URL points at a local stand-in for tests; normally unset. The address is
// always set here, so an ANTHROPIC_BASE_URL or ANTHROPIC_AUTH_TOKEN in the environment is never used.
const baseURL = () => process.env.COLDDOOR_ANTHROPIC_BASE_URL?.trim() || "https://api.anthropic.com";

async function sdk(): Promise<Sdk> {
  return import("@anthropic-ai/sdk");
}

async function newClient(key: string): Promise<Anthropic> {
  const { default: AnthropicClient } = await sdk();
  return new AnthropicClient({ apiKey: key, authToken: null, baseURL: baseURL() });
}

async function client(key: string): Promise<Anthropic> {
  const b = tenantBag<GlobalWithClaude>(); // each person's own key
  if (b.__flClaude?.key !== key) b.__flClaude = { key, client: await newClient(key) };
  return b.__flClaude.client;
}

/** A Claude error in plain words. */
export async function explainClaudeError(err: unknown, model = claudeModel().id): Promise<string> {
  const { default: A } = await sdk();
  if (err instanceof A.AuthenticationError) return "Anthropic didn't accept the Claude key. Paste a new one in Settings.";
  if (err instanceof A.PaymentRequiredError) return "Your Anthropic account needs credits: add them at console.anthropic.com → Billing.";
  if (err instanceof A.PermissionDeniedError) return `Anthropic refused this key: ${err.message}`;
  if (err instanceof A.NotFoundError) return `${model} isn't available to this key. Pick another Claude model in Settings.`;
  if (err instanceof A.RateLimitError)
    return err.errorCode === "enforced_spend_limit_reached" ? "Your Anthropic account's monthly spend limit is reached." : "Claude is busy with too many requests. Try again in a minute.";
  if (err instanceof A.InternalServerError) return "Claude is overloaded or down right now. Try again shortly."; // also 529 overloaded, 504
  if (err instanceof A.APIConnectionTimeoutError) return "Claude took too long to answer.";
  if (err instanceof A.APIConnectionError) return "Couldn't reach Claude.";
  if (err instanceof A.BadRequestError) return `Claude couldn't take this request: ${err.message}`;
  if (err instanceof A.APIError) return `Claude answered with an error${err.status ? ` (${err.status})` : ""}: ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}

/** Checks a key without spending credits (lists the models it can use). Throws a plain-words error. */
export async function checkClaudeKey(key: string): Promise<string[]> {
  const c = await newClient(key);
  const ids: string[] = [];
  try {
    for await (const m of c.models.list()) ids.push(m.id);
  } catch (err) {
    throw new Told(await explainClaudeError(err));
  }
  return ids;
}

// ---------------------------------------------------------------- one call

export interface ClaudeRequest {
  system?: string;
  prompt: string;
  /** an answer in this JSON shape (structured outputs) instead of free text */
  schema?: z.ZodType;
  /** what it's for, for the log: "email", "apply kit", "form answers"… */
  purpose: string;
  /** why Claude is answering instead of Gemini, for the log */
  reason: string;
  /** someone is waiting (the browser extension): a shorter timeout and one retry */
  urgent?: boolean;
  /** how hard it thinks; short writing needs little */
  effort?: "low" | "medium";
}

/**
 * The prompt as content blocks: a leading <candidate>…</candidate> block (the same for every email
 * in a run) gets its own cache breakpoint, so later calls read it from the cache.
 */
function userContent(prompt: string): string | Anthropic.Beta.BetaTextBlockParam[] {
  const m = /^<candidate>[\s\S]*?<\/candidate>\s*/.exec(prompt);
  if (!m || m[0].length === prompt.length) return prompt;
  return [
    { type: "text", text: m[0], cache_control: { type: "ephemeral" } },
    { type: "text", text: prompt.slice(m[0].length) },
  ];
}

/** Rough cost of a call before it's made: its text, and a typical answer. */
function estimate(model: ClaudeModel, req: ClaudeRequest): number {
  const inputTokens = ((req.system?.length ?? 0) + req.prompt.length) / 3.5;
  return (inputTokens * model.input + 1500 * model.output) / 1e6;
}

/**
 * Asks Claude. Refuses (SpendLimitError) when this call would go past the 24-hour spending limit,
 * and throws a plain-words error when Claude can't answer. Every answered call is logged with its cost.
 */
export async function claudeWrite(req: ClaudeRequest): Promise<{ text: string; parsed: unknown; model: string }> {
  const key = getSecret("anthropic_api_key");
  if (!key) throw new Told("Claude isn't connected.");
  const model = claudeModel();
  const limit = claudeLimit();
  const spent = claudeSpend(1).usd;
  // calls on their way right now aren't in the log yet: they count too
  const cost = onItsWay("claude") + estimate(model, req);
  if (spent + cost > limit) {
    throw new SpendLimitError(`Claude's spending limit ($${limit.toFixed(2)} in 24 hours) is used up ($${spent.toFixed(2)} spent).`);
  }
  const monthly = claudeMonthlyLimit();
  if (monthly > 0) {
    const month = monthSpend("claude").usd;
    if (month + cost > monthly) throw new SpendLimitError(`Claude's monthly budget ($${monthly.toFixed(2)}) is used up ($${month.toFixed(2)} spent this month).`);
  }
  const giveBack = holdBack("claude", estimate(model, req));
  try {
    return await ask(await client(key), model, req);
  } finally {
    giveBack();
  }
}

/** The call itself, once it's within the limits. */
async function ask(c: Anthropic, model: ClaudeModel, req: ClaudeRequest): Promise<{ text: string; parsed: unknown; model: string }> {
  const format = req.schema ? (await import("@anthropic-ai/sdk/helpers/zod")).zodOutputFormat(req.schema) : undefined;
  let res;
  try {
    // create(), not parse(): parse() throws away an answer that doesn't fit the shape, and its cost with it
    res = await c.beta.messages.create(
      {
        model: model.id,
        max_tokens: 16000, // a ceiling, not a cost: only the tokens written are billed
        ...(req.system ? { system: [{ type: "text" as const, text: req.system, cache_control: { type: "ephemeral" as const } }] } : {}),
        messages: [{ role: "user", content: userContent(req.prompt) }],
        // short emails and answers don't need deep thinking: low effort keeps the thinking (billed as output) small
        output_config: { effort: req.effort ?? "low", ...(format ? { format: { type: format.type, schema: format.schema } } : {}) },
        // a request declined by a safety check is retried on Anthropic's default fallback model (Haiku has none)
        ...(/haiku/.test(model.id) ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
      },
      { timeout: req.urgent ? 40_000 : 120_000, maxRetries: req.urgent ? 1 : 2 },
    );
  } catch (err) {
    const why = await explainClaudeError(err, model.id);
    markAiHealth("claude", false, why);
    throw new Told(why);
  }
  const served = res.model || model.id;
  record(served, res.usage, req.purpose, req.reason); // billed even when the answer is no use
  if (res.stop_reason === "refusal") {
    markAiHealth("claude", false, "Claude declined to write this one.");
    throw new Told("Claude declined to write this one.");
  }
  if (res.stop_reason === "max_tokens") {
    markAiHealth("claude", false, "Claude's answer was cut off.");
    throw new Told("Claude's answer was cut off.");
  }
  const WRONG_SHAPE = "Claude's answer wasn't in the expected shape.";
  // the 5.6 models can end this way (a 200): what came back is of no use. The SDK's types don't name it yet
  if ((res.stop_reason as string) === "schema_enforcement_failed") {
    markAiHealth("claude", false, WRONG_SHAPE);
    throw new Told(WRONG_SHAPE);
  }
  // House style: "resume", never the accented spelling.
  const text = res.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("")
    .trim()
    .replace(/Résumé/g, "Resume")
    .replace(/résumé/g, "resume");
  let parsed: unknown = null;
  if (req.schema) {
    try {
      parsed = req.schema.parse(JSON.parse(text));
    } catch {
      markAiHealth("claude", false, WRONG_SHAPE);
      throw new Told(WRONG_SHAPE);
    }
  } else if (!text) throw new Told("Claude returned nothing.");
  markAiHealth("claude", true);
  return { text, parsed, model: served };
}
