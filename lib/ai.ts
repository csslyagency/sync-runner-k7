// The Gemini SDK is loaded on first use, so pages that only ask "is Gemini connected?" stay light.
import { aiReadingOf, withAi } from "./relevance/ai-reading";
import { unpackReading } from "./relevance/read";
import { getPrefs, readJob } from "./relevance/regular";
import { OLD_DEFAULTS, ownWords, regularSeeker } from "./relevance/seeker";
import { NO_STANDS, standing, standingBlock } from "./relevance/stand";
import type { GenerateContentConfig, GoogleGenAI } from "@google/genai";
import { asData, checkNotes, humanize, POST_IS_DATA, postAsks, scrubTraps } from "./post-asks";
import { z } from "zod";
import { estimate, geminiStop, geminiTier, holdBack } from "./ai-budget";
import { aiKey, countReuse, keepAnswer, keptAnswer, keptAnswers } from "./ai-cache";
import { QuotaError, SpendLimitError } from "./ai-errors";
import { logAiUse, markAiHealth } from "./ai-usage";
import { claudeConnected, claudeReady, claudeWrite } from "./claude";
import { db } from "./db";
import { aboutMe, concerns, myFacts, type MyFacts } from "./evidence";
import { GEMINI_MODELS, geminiCost, geminiModel, isLite } from "./gemini-models";
import { getJson, getText } from "./http";
import { getAnswers } from "./jobs";
import { countryName, placesIn } from "./places";
import { profileBrief } from "./profile";
import { formAnswersTemplate, FUNDING_NEWS, matchTemplate, PERSONAL_APPLICATION, PERSONAL_FOLLOW_UP, REPLY_KIND, WORK_REPLY_KIND, writeChecked, type Seeker, type Template } from "./prompts";
import { getSecret } from "./secrets";
import { getSettings, putSetting, setting } from "./settings";
import type { CompanyRow, JobRow, PersonRow, Profile, ProfileAnalysis, Settings } from "./types";
import { firstName, hideContacts, hideKeys, truncate } from "./text";
import { tenantBag } from "./tenant";
import { wishesOf, wishRoles } from "./wishes";
import { sentenceOf, Told } from "./told";

export { QuotaError, SpendLimitError } from "./ai-errors";
export { geminiTier } from "./ai-budget";
export { geminiCost } from "./gemini-models";

/**
 * Every AI call in the app goes to Google Gemini on the free tier first.
 * - Key: connected in Settings (stored encrypted), or GEMINI_API_KEY in the environment.
 * - Free-tier limits are small and per model (requests per minute and per day), so calls
 *   are spaced out, a per-minute 429 waits and retries, and when a model's daily quota
 *   runs out the fallback model (a Flash-Lite with a much larger daily allowance) takes over
 *   until Google resets quotas at midnight Pacific. The browser extension can't wait for any of
 *   that: another model answers it instead (geminiSoon).
 * - Free-tier prompts may be used by Google to improve its products.
 * - Paid plan (Settings → Gemini → Paid, when billing is on in Google AI Studio): calls aren't
 *   spaced out for the free limits, each call's cost is estimated from Google's list prices
 *   (lib/gemini-models.ts), and one that would pass your limit for 24 hours or for the month isn't
 *   made (lib/ai-budget.ts).
 * - What each kind of text is told is in lib/prompts.ts; an answer already given to the very same
 *   question is used again (lib/ai-cache.ts); and what comes back is checked against the profile
 *   without any AI (lib/evidence.ts).
 * - Every call's tokens are logged (lib/ai-usage.ts), and the latest good answer or error is kept.
 * - When Gemini can't answer at all (no key, both models' quota used up, Google refusing the key,
 *   errors), Claude writes instead if you connected it as the paid backup (lib/claude.ts), within
 *   its spending limit. Without Claude, Gemini's error goes to the caller as before.
 */

/** The models the free plan can use, the best writer first. */
export const FREE_MODELS = GEMINI_MODELS.filter((m) => m.free);

export const MODEL = () => getSettings().gemini_model;
const FALLBACK = () => getSettings().gemini_fallback_model;

/** "gemini:gemini-4-hydrogen" or "claude:claude-opus-5-5": who wrote a draft, for its label. */
export const writerTag = (model: string) => (model.startsWith("claude") ? `claude:${model}` : `gemini:${model}`);

/** The model's name without its writer: "gemini:gemini-4-hydrogen" → "gemini-4-hydrogen". */
export const writerModel = (tag: string) => tag.replace(/^(gemini|claude):/, "");

type GlobalWithAi = {
  __flGemini?: { key: string; client: GoogleGenAI };
  __flLastCall?: Map<string, number>;
  __flExhausted?: Map<string, number>;
};
/** each person's Gemini client, quota state and pacing (their own key) */
const bag = () => tenantBag<GlobalWithAi>();

/** True when a Gemini key is connected (no network call). */
export function geminiReady(): boolean {
  return Boolean(getSecret("gemini_api_key"));
}

/** True when some AI can write: Gemini, or Claude as the backup (no network call). */
export function aiReady(): boolean {
  return geminiReady() || claudeReady();
}

/** Kept for the pages and actions that ask "can AI run?". */
export async function aiStatus(): Promise<{ ok: boolean; detail: string }> {
  if (geminiReady()) return { ok: true, detail: `Gemini (${MODEL()})${claudeReady() ? ", Claude as backup" : ""}` };
  if (claudeReady()) return { ok: true, detail: "Claude (Gemini isn't connected)" };
  return { ok: false, detail: "Connect Gemini in Settings (free key from Google AI Studio)" };
}

async function client(): Promise<GoogleGenAI> {
  const key = getSecret("gemini_api_key");
  if (!key) throw new Told("Gemini isn't connected. Add your free key in Settings → Connections.");
  const b = bag();
  if (b.__flGemini?.key !== key) b.__flGemini = { key, client: await newClient(key) };
  return b.__flGemini!.client;
}

// GEMINI_API_BASE points the SDK at a local stand-in for tests; normally unset.
const newClient = async (key: string): Promise<GoogleGenAI> => {
  const { GoogleGenAI } = await import("@google/genai");
  return new GoogleGenAI({ apiKey: key, ...(process.env.GEMINI_API_BASE ? { httpOptions: { baseUrl: process.env.GEMINI_API_BASE } } : {}) });
};

/** What to tell someone whose Gemini key was refused, from the reason Google gives. */
export function explainKeyError(err: unknown): string {
  const text = hideKeys(err instanceof Error ? err.message : String(err));
  const reason = /"reason"\s*:\s*"([A-Z_]+)"/.exec(text)?.[1] ?? "";
  const said = (/"message"\s*:\s*"([^"]{1,300})/.exec(text)?.[1] ?? text).replace(/\s+/g, " ").trim().slice(0, 160);
  const google = ` (Google: ${reason || said})`;
  const NEW_KEY = "aistudio.google.com/apikey";
  if (reason === "ACCESS_TOKEN_TYPE_UNSUPPORTED")
    return `Google didn't accept this key. For new-style keys (they start with AQ.) that's Google's answer to a key that is incomplete, deleted or mistyped: copy the whole key again from ${NEW_KEY}, or create a new one there.${google}`;
  if (reason === "API_KEY_INVALID" || /API key not valid/i.test(said)) return `Google says this key isn't valid. Copy the whole key again from ${NEW_KEY}.${google}`;
  if (reason === "API_KEY_EXPIRED" || /expired/i.test(said)) return `This key has expired. Create a new one at ${NEW_KEY}.${google}`;
  if (reason === "API_KEY_SERVICE_BLOCKED") return `This key isn't allowed to use the Gemini API. Create a new key at ${NEW_KEY}.${google}`;
  if (reason === "SERVICE_DISABLED" || /has not been used in project|is disabled/i.test(said))
    return `The Gemini API is switched off for this key's Google Cloud project. Create the key at ${NEW_KEY}, or turn on "Generative Language API" for that project.${google}`;
  if (/\b(400|401|403)\b|PERMISSION_DENIED|UNAUTHENTICATED|INVALID_ARGUMENT/.test(text)) return `Google refused this key: ${said}`;
  return `Couldn't reach Gemini: ${said}`;
}

/** Checks a key and lists the models it can use for text (used by Settings → Connect). */
export async function listModelsFor(key: string): Promise<string[]> {
  const ai = await newClient(key);
  const pager = await ai.models.list({ config: { pageSize: 200 } });
  const out: string[] = [];
  for await (const m of pager) {
    const id = (m.name ?? "").replace(/^models\//, "");
    if (/^gemini-/.test(id) && (!m.supportedActions || m.supportedActions.includes("generateContent"))) out.push(id);
  }
  return out;
}

// ---------------------------------------------------------------- quota handling

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Next midnight in Pacific time, when Google resets daily free quotas. (Exported for tests.) */
export function nextPacificMidnight(nowMs = Date.now()): number {
  for (let h = 1; h <= 26; h++) {
    const t = nowMs + h * 3_600_000;
    const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hourCycle: "h23" }).format(t));
    if (hour === 0) return t - (new Date(t).getUTCMinutes() * 60_000 + new Date(t).getUTCSeconds() * 1000);
  }
  return nowMs + 86_400_000;
}

function exhaustedUntil(model: string): number {
  const mem = (bag().__flExhausted ??= new Map());
  const cached = mem.get(model);
  if (cached && cached > Date.now()) return cached;
  const stored = setting(`gemini_exhausted:${model}`);
  const t = stored ? Date.parse(stored) : 0;
  if (t > Date.now()) mem.set(model, t);
  return t > Date.now() ? t : 0;
}

function markExhausted(model: string) {
  const until = nextPacificMidnight();
  (bag().__flExhausted ??= new Map()).set(model, until);
  putSetting(`gemini_exhausted:${model}`, new Date(until).toISOString());
}

/** Forgets which models had used up their day: after a change of plan or key, that was another quota. */
export function forgetQuotas(): void {
  bag().__flExhausted?.clear();
  for (const { key } of db().prepare(`SELECT "key" FROM settings WHERE "key" LIKE 'gemini_exhausted:%' AND value != ''`).all() as { key: string }[]) putSetting(key, "");
}

/** Which models still have free quota today (for Settings). */
export function quotaState(): { model: string; until: string | null }[] {
  return [MODEL(), FALLBACK()].filter((m, i, a) => a.indexOf(m) === i).map((m) => {
    const t = exhaustedUntil(m);
    return { model: m, until: t ? new Date(t).toISOString() : null };
  });
}

async function pace(model: string) {
  const rpm = geminiModel(model).rpm;
  // the paid tier allows hundreds of requests a minute: a short gap is enough
  const gap = geminiTier() === "paid" ? 300 : Math.ceil(60_000 / rpm) + 400;
  const last = (bag().__flLastCall ??= new Map());
  const wait = (last.get(model) ?? 0) + gap - Date.now();
  last.set(model, Math.max(Date.now(), (last.get(model) ?? 0) + gap));
  if (wait > 0) await sleep(wait);
}

function errInfo(err: unknown): { status: number; message: string } {
  const e = err as { status?: number; message?: string };
  return { status: Number(e?.status) || 0, message: String(e?.message ?? err) };
}

function retryDelayMs(message: string): number {
  const m = /retry in ([\d.]+)\s*s/i.exec(message) ?? /"retryDelay":\s*"(\d+(?:\.\d+)?)s"/.exec(message);
  return m ? Math.min(65_000, Math.ceil(Number(m[1]) * 1000) + 500) : 20_000;
}

interface CallOptions {
  system?: string;
  prompt: string;
  model?: string; // default: the main model
  json?: z.ZodType;
  /** what the call is for, for Claude's cost log: "email", "apply kit"… */
  purpose?: string;
  /** someone is waiting for the answer (the browser extension, a button): when Gemini asks to
   *  wait a minute, Claude (if set up) answers now instead of the wait */
  urgent?: boolean;
  /** an answer later than this many milliseconds is no use (the browser extension): another model
   *  answers instead of any wait */
  within?: number;
  /** false: never paid for with Claude (background work that can wait for Gemini, so Claude's
   *  limit goes to your emails and applications) */
  backup?: boolean;
  /** the template this was written from: with one, the answer is kept and the same question isn't asked twice */
  template?: Template;
  /** another version is wanted: asked again even when an answer is kept (the new one takes its place) */
  fresh?: boolean;
}

/** Google's library has no time limit of its own: a request without an answer for this long is given up. */
const CALL_MS = 120_000;
/** How long the browser extension can wait for the AI (its reply goes out after 26 s at the latest: app/api/ext). */
export const EXTENSION_WAIT_MS = 23_000;
/** Without an answer by now, the small, fast model starts alongside the main one. */
const SLOW_MS = 13_000;
/** A request for the extension runs no longer than this; past its wait, the answer is saved for the next try. */
const SOON_CALL_MS = 45_000;

const PER_DAY = /per ?day|PerDay|daily/i;
const BAD_KEY = /api key|API_KEY_INVALID|PERMISSION/i;
const KEY_REJECTED = "Gemini rejected the key. Reconnect it in Settings.";
/** Both plans have a limit of requests a day; the paid one's is much higher. */
const quotaGone = () => `Gemini's ${geminiTier() === "paid" ? "" : "free "}daily quota is used up for today. It resets at midnight Pacific time.`;

/** One request to one Gemini model. */
async function askGemini(m: string, { system, prompt, json, purpose }: CallOptions, signal: AbortSignal): Promise<{ text: string; model: string }> {
  const config: GenerateContentConfig = { abortSignal: signal };
  if (system) config.systemInstruction = system;
  if (!isLite(m)) config.thinkingConfig = { thinkingLevel: "LOW" as NonNullable<GenerateContentConfig["thinkingConfig"]>["thinkingLevel"] };
  if (json) {
    config.responseMimeType = "application/json";
    config.responseJsonSchema = jsonSchema(json);
  }
  const res = await (await client()).models.generateContent({ model: m, contents: prompt, config });
  const u = res.usageMetadata;
  const input = u?.promptTokenCount ?? 0;
  const output = (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0);
  logAiUse({ provider: "gemini", model: m, purpose: purpose ?? "writing", input, output, usd: geminiTier() === "paid" ? geminiCost(m, input, output) : 0 });
  // House style: "resume", never the accented spelling.
  const text = (res.text ?? "").trim().replace(/Résumé/g, "Resume").replace(/résumé/g, "resume");
  if (!text) throw new Told(`Gemini returned nothing (${res.candidates?.[0]?.finishReason ?? "no candidates"})`);
  return { text, model: m };
}

/** One Gemini call: the main model, then the fallback. Returns the text and the model that answered. */
async function geminiCall(opts: CallOptions): Promise<{ text: string; model: string }> {
  const chain = chainOf(opts);
  const chars = (opts.system?.length ?? 0) + opts.prompt.length;
  // for the extension, the small model may be asked alongside the main one
  const cost = estimate(chain[0], chars) + (opts.within && chain[1] ? estimate(chain[1], chars) : 0);
  const stop = geminiStop(cost); // a hard stop: the call isn't made
  if (stop) throw new QuotaError(stop);
  const giveBack = holdBack("gemini", cost);
  try {
    return await (opts.within ? geminiSoon(chain, opts, opts.within) : geminiPatient(chain, opts));
  } finally {
    giveBack();
  }
}

/** The models asked, in order. */
const chainOf = (opts: Pick<CallOptions, "model">): string[] => [opts.model ?? MODEL(), FALLBACK()].filter((m, i, a) => m && a.indexOf(m) === i);

/** What an answer is kept under: the template and its version, the models, and everything sent. Null: not kept. */
const keyOf = (opts: CallOptions): string | null => (opts.template ? aiKey([opts.template.id, opts.template.version, chainOf(opts), opts.system ?? opts.template.system, opts.prompt]) : null);

/** Calls are spaced out for the free limits, and a busy minute is waited out (unless Claude can answer someone who waits). */
async function geminiPatient(chain: string[], opts: CallOptions): Promise<{ text: string; model: string }> {
  let lastErr: unknown = null;
  for (const m of chain) {
    if (exhaustedUntil(m)) continue;
    for (let attempt = 0; attempt < 4; attempt++) {
      await pace(m);
      const limit = AbortSignal.timeout(CALL_MS);
      try {
        return await askGemini(m, opts, limit);
      } catch (e) {
        const err = limit.aborted ? new Told("Gemini didn't answer within two minutes") : e;
        lastErr = err;
        const { status, message } = errInfo(err);
        if (status === 429) {
          if (PER_DAY.test(message)) {
            markExhausted(m);
            break; // next model in the chain
          }
          if (opts.urgent && claudeReady()) throw new Told("Gemini is busy for a minute"); // Claude answers now
          await sleep(retryDelayMs(message));
          continue;
        }
        if (status === 400 && BAD_KEY.test(message)) throw new Told(KEY_REJECTED);
        if (status === 404) break; // model not available to this key: try the fallback
        if ((status >= 500 || limit.aborted) && attempt < 2) {
          await sleep(3000 * (attempt + 1));
          continue;
        }
        throw err;
      }
    }
  }
  const { message } = errInfo(lastErr);
  if (chain.every((m) => exhaustedUntil(m))) throw new QuotaError(quotaGone());
  throw new Error(message || "Gemini call failed");
}

/** Why Gemini can't answer the extension, in plain words. */
function soonWhy(err: unknown, timedOut: boolean): unknown {
  const { status, message } = errInfo(err);
  if (timedOut) return new Error("Gemini didn't answer in time. Try again in a minute");
  if (status === 429) return new Error(`Gemini's limit per minute is used up. Try again in ${Math.ceil(retryDelayMs(message) / 1000)} seconds`);
  if (status >= 500) return new Error("Gemini is overloaded just now. Try again in a minute");
  if (status === 400 && BAD_KEY.test(message)) return new Error(KEY_REJECTED);
  return err;
}

/**
 * For the browser extension: nothing is waited out. When the main model is busy or fails, the small
 * one is asked at once (or Claude, when it's connected and Gemini asks to wait a minute). When the
 * main model is only slow, the small one starts alongside it, and its answer is used if the better
 * one still isn't there after `wait` ms.
 */
function geminiSoon(chain: string[], opts: CallOptions, wait: number): Promise<{ text: string; model: string }> {
  const models = chain.filter((m) => !exhaustedUntil(m));
  if (!models.length) return Promise.reject(new QuotaError(quotaGone()));
  const began = Date.now();
  const when = () => `after ${((Date.now() - began) / 1000).toFixed(1)} s`;
  const story: string[] = []; // models, codes and seconds only, for the server's log
  return new Promise((resolve, reject) => {
    const stop = new AbortController();
    const running = new Set<number>();
    let next = 0;
    let spare: { text: string; model: string } | null = null;
    let late = false; // the wait is over: the first answer goes
    let done = false;
    const end = (finish: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(slow);
      clearTimeout(hold);
      stop.abort();
      for (const i of running) story.push(`${models[i]} no answer ${when()}`);
      if (story.length > 1 || !/ answered /.test(story[0] ?? "") || Date.now() - began > SLOW_MS) console.warn(`AI for ${opts.purpose ?? "writing"}: ${story.join("; ")}`);
      finish();
    };
    const start = () => {
      if (done || next >= models.length) return;
      const i = next++;
      const m = models[i];
      running.add(i);
      (bag().__flLastCall ??= new Map()).set(m, Date.now()); // the spaced-out calls keep their distance from this one
      const limit = AbortSignal.timeout(SOON_CALL_MS);
      askGemini(m, opts, AbortSignal.any([stop.signal, limit])).then(
        (out) => {
          running.delete(i);
          if (done) return;
          story.push(`${m} answered ${when()}`);
          if (!late && [...running].some((k) => k < i)) spare = out; // the better model may still make it
          else end(() => resolve(out));
        },
        (err) => {
          running.delete(i);
          if (done) return;
          const { status, message } = errInfo(err);
          const daily = status === 429 && PER_DAY.test(message);
          story.push(`${m} ${limit.aborted ? "gave no answer" : daily ? "daily quota used up" : status ? `error ${status}` : "failed"} ${when()}`);
          if (daily) markExhausted(m);
          if (running.size) return; // the other model is still at it
          if (spare) return end(() => resolve(spare!));
          const refused = status === 400 || status === 401 || status === 403; // the other model would be refused too
          const claudeNow = status === 429 && !daily && claudeReady();
          if (!refused && !claudeNow) start();
          if (!running.size) end(() => reject(models.every((x) => exhaustedUntil(x)) ? new QuotaError(quotaGone()) : soonWhy(err, limit.aborted)));
        },
      );
    };
    const slow = setTimeout(start, SLOW_MS);
    const hold = setTimeout(() => {
      late = true;
      if (spare) end(() => resolve(spare!));
      else if (claudeReady()) end(() => reject(new Error("Gemini is slow just now")));
    }, wait);
    start();
  });
}

/** Zod → the JSON Schema subset Gemini accepts (no $schema, no additionalProperties). */
function jsonSchema(schema: z.ZodType): unknown {
  const strip = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(strip);
    if (node && typeof node === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node)) {
        if (k === "$schema" || k === "additionalProperties" || k === "~standard") continue;
        out[k] = strip(v);
      }
      return out;
    }
    return node;
  };
  return strip(z.toJSONSchema(schema));
}

/** Said on Settings and Health as it is: plain words there, and what exactly was wrong with it goes into the cause. */
const WRONG_SHAPE = "Gemini's answer wasn't in the expected shape";

function parseGeminiJson<T>(schema: z.ZodType<T>, text: string): T {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (cause) {
    const m = /\{[\s\S]*\}/.exec(text);
    try {
      raw = JSON.parse(m?.[0] ?? "");
    } catch {
      throw new Told(WRONG_SHAPE, { cause });
    }
  }
  const read = schema.safeParse(raw);
  if (!read.success) throw new Told(WRONG_SHAPE, { cause: read.error });
  return read.data;
}

/** For one button: an AI's failure as a sentence. (What asks many times in a row needs the error itself: its kind says whether to go on.) */
export async function inPlainWords<T>(asked: Promise<T>): Promise<T> {
  try {
    return await asked;
  } catch (e) {
    if (sentenceOf(e)) throw e;
    const { status, message } = errInfo(e);
    if (status === 429) throw new Told("Gemini's limit per minute is used up. Try again in a minute.", { cause: e });
    if (status >= 500) throw new Told("Gemini is overloaded just now. Try again in a minute.", { cause: e });
    if (status) throw new Told(geminiWhy(e), { cause: e });
    if (/fetch failed|network|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN/i.test(message)) throw new Told("Gemini couldn't be reached. Try again in a minute.", { cause: e });
    throw e;
  }
}

const errText = (err: unknown) => hideKeys(err instanceof Error ? err.message : String(err)).replace(/\s+/g, " ").trim().slice(0, 240);

/** A Gemini failure in plain words: Google's own reason without its JSON wrapping. */
const geminiWhy = (err: unknown) => (err instanceof QuotaError || !(err as { status?: number })?.status ? errText(err) : explainKeyError(err).slice(0, 240));

/**
 * Claude answers when Gemini couldn't. Without Claude (no key, switched off), Gemini's own error
 * goes to the caller unchanged. Within Claude's limit it writes; past it, a SpendLimitError (a
 * QuotaError, so a batch of emails stops for now instead of failing one by one).
 */
async function viaClaude(geminiErr: unknown, opts: CallOptions): Promise<{ text: string; parsed: unknown; model: string }> {
  if (opts.backup === false || !claudeReady()) throw geminiErr;
  const reason = geminiWhy(geminiErr);
  try {
    return await claudeWrite({ system: opts.system, prompt: opts.prompt, schema: opts.json, purpose: opts.purpose ?? "writing", reason, urgent: opts.urgent });
  } catch (err) {
    if (err instanceof SpendLimitError) throw new SpendLimitError(`${reason}. ${err.message}`);
    throw new Told(`${reason}. Claude couldn't write it either: ${errText(err)}`);
  }
}

/** Gemini first; Claude when Gemini can't answer. Returns the text and the model that wrote it. */
async function call(options: CallOptions): Promise<{ text: string; model: string }> {
  const opts = { ...options, system: options.system ?? options.template?.system };
  const key = keyOf(opts);
  const kept = key && !opts.fresh ? keptAnswer(key) : null;
  if (key && kept) {
    countReuse([key]);
    return { text: kept.answer, model: kept.model };
  }
  let geminiErr: unknown = new Error("Gemini isn't connected");
  if (geminiReady()) {
    try {
      const out = await geminiCall(opts);
      markAiHealth("gemini", true);
      if (key) keepAnswer(key, opts.purpose ?? "writing", out.model, out.text);
      return out;
    } catch (err) {
      geminiErr = err;
      markAiHealth("gemini", false, geminiWhy(err));
    }
  }
  const { text, model } = await viaClaude(geminiErr, opts);
  if (key) keepAnswer(key, opts.purpose ?? "writing", model, text);
  return { text, model };
}

/** Structured output from the current account's or workspace's own AI: Gemini, with Claude as its backup when set up. */
export async function aiJson<T>(schema: z.ZodType<T>, opts: Omit<CallOptions, "json">): Promise<{ data: T; model: string }> {
  return callJson(schema, opts);
}

/** Like call(), for an answer in a JSON shape. A Gemini answer that doesn't fit the shape also goes to Claude, and is never kept. */
async function callJson<T>(schema: z.ZodType<T>, options: Omit<CallOptions, "json">): Promise<{ data: T; model: string }> {
  const opts = { ...options, system: options.system ?? options.template?.system };
  const key = keyOf(opts);
  const kept = key && !opts.fresh ? keptAnswer(key) : null;
  if (key && kept) {
    try {
      const data = parseGeminiJson(schema, kept.answer);
      countReuse([key]);
      return { data, model: kept.model };
    } catch {
      // the shape has changed since: asked again
    }
  }
  let geminiErr: unknown = new Error("Gemini isn't connected");
  if (geminiReady()) {
    try {
      const { text, model } = await geminiCall({ ...opts, json: schema });
      const data = parseGeminiJson(schema, text);
      markAiHealth("gemini", true);
      if (key) keepAnswer(key, opts.purpose ?? "writing", model, JSON.stringify(data));
      return { data, model };
    } catch (err) {
      geminiErr = err;
      markAiHealth("gemini", false, geminiWhy(err));
    }
  }
  const { parsed, model } = await viaClaude(geminiErr, { ...opts, json: schema });
  const data = schema.parse(parsed);
  if (key) keepAnswer(key, opts.purpose ?? "writing", model, JSON.stringify(data));
  return { data, model };
}

// ---------------------------------------------------------------- profile

const AnalysisSchema = z.object({
  strengths: z.array(z.string()).describe("4-6 bullets: what the person does well, each with a concrete fact"),
  found_online: z.array(z.string()).describe("3-6 bullets: public work found online, each naming the source; include gaps worth fixing"),
  summary: z.string().describe("'In short' paragraph, 3-4 sentences, using the person's name, no gendered pronouns"),
  skills: z.array(z.string()),
  target_roles: z.array(z.string()),
  years_experience: z.number().describe("years of professional experience; 0 if unknown"),
  seniority: z.string(),
  sources: z.array(z.string()).describe("URLs or source names actually used"),
});

/** Public facts we can read without a search engine: GitHub repositories and the portfolio site. */
async function publicFootprint(p: Profile, log: (s: string) => void): Promise<string> {
  const notes: string[] = [];
  const gh = /github\.com\/([A-Za-z0-9-]+)/i.exec(p.github || "")?.[1];
  if (gh) {
    try {
      const repos = (await getJson(`https://api.github.com/users/${gh}/repos?per_page=100&sort=updated`)) as {
        name: string;
        description: string | null;
        language: string | null;
        stargazers_count: number;
        fork: boolean;
        html_url: string;
        pushed_at: string;
        homepage: string | null;
      }[];
      const own = repos.filter((r) => !r.fork).slice(0, 25);
      notes.push(
        `GitHub (${own.length} public repositories, most recently updated first):\n` +
          own
            .map((r) => `- ${r.name}${r.language ? ` [${r.language}]` : ""}${r.stargazers_count ? ` ★${r.stargazers_count}` : ""}: ${r.description ?? "no description"} (${r.html_url}, last push ${r.pushed_at.slice(0, 10)})${r.homepage ? ` live: ${r.homepage}` : ""}`)
            .join("\n"),
      );
      log(`Read ${own.length} public GitHub repositories`);
    } catch {
      notes.push("GitHub: couldn't be read.");
    }
  }
  if (p.website) {
    try {
      const page = await getText(p.website);
      if (!page.ok) throw new Error(`HTTP ${page.status}`);
      const text = page.text
        .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      notes.push(`Portfolio site ${p.website}:\n${truncate(text, 6000)}`);
      log("Read your portfolio site");
    } catch {
      notes.push(`Portfolio site ${p.website}: couldn't be read.`);
    }
  }
  return notes.join("\n\n") || "(no public links to read)";
}

export async function analyzeProfile(p: Profile, log: (s: string) => void = () => {}): Promise<ProfileAnalysis> {
  const footprint = await publicFootprint(p, log);
  log("Gemini is writing your read-out…");
  const { data } = await callJson(AnalysisSchema, {
    purpose: "profile read-out",
    system: "You write accurate, specific profile read-outs for a job seeker. Only use facts present in the material given. Never invent numbers, titles or dates.",
    prompt: `Write the profile read-out a job seeker sees before being matched with startups.
Sections: "What you do well" (strengths, second person, each bullet anchored on a concrete fact), "Your work we found online" (found_online, each bullet names its source, such as a GitHub repository or the portfolio site; finish with gaps a founder would notice, e.g. stale LinkedIn dates or private-only code), and "In short" (summary).
Rules: only facts present in the material below; never invent numbers; no gendered pronouns (use "you" or the person's name); plain, specific language.

Name: ${p.name}
Location: ${p.location}
Links: ${[p.linkedin_url, p.github, p.website].filter(Boolean).join(" · ") || "none"}
<pasted_profile>
${truncate(p.raw_text || p.resume_text || "(none)", 12000)}
</pasted_profile>
<public_footprint>
${footprint}
</public_footprint>`,
  });
  return { ...data, years_experience: data.years_experience || null };
}

// ---------------------------------------------------------------- LinkedIn rewrite

const LinkedInSchema = z.object({
  headline: z.string().describe("max 220 characters"),
  about: z.string().describe("first person, 120-220 words, short paragraphs, no emojis"),
  current_role: z.object({ title: z.string(), bullets: z.array(z.string()).describe("3-6 bullets, each one concrete result from the resume") }),
  skills: z.array(z.string()).describe("up to 20, most in-demand first, only skills the resume shows"),
});
export type LinkedInRewrite = z.infer<typeof LinkedInSchema>;

export async function rewriteLinkedIn(p: Profile, resume: unknown, demanded: string[]): Promise<LinkedInRewrite> {
  const { data } = await callJson(LinkedInSchema, {
    purpose: "LinkedIn rewrite",
    system: "You rewrite LinkedIn profiles using only facts from the resume given. Never add a skill, number, title or employer that isn't there.",
    prompt: `Rewrite this developer's LinkedIn headline, About section and current-role entry so founders hiring for the roles below see the fit at a glance.

Rules: use only facts from the resume and profile below; first person; plain, specific; no buzzwords ("passionate", "rockstar", "synergy"); no emojis.

Skills the best-matching openings ask for that the candidate really has (most in demand first): ${demanded.join(", ")}

<resume_json>
${truncate(JSON.stringify(resume), 12000)}
</resume_json>

<profile>
${aboutMe(p)}
</profile>

<current_linkedin_text>
${truncate(p.linkedin_text || "(not uploaded)", 6000)}
</current_linkedin_text>`,
  });
  return data;
}

// ---------------------------------------------------------------- matching

const ScoreSchema = z.object({
  results: z.array(
    z.object({
      company_id: z.number(),
      score: z.number().describe("0-100 realistic chance this founder would want to talk to the candidate"),
      reason: z.string().describe("one sentence, max 30 words, why it fits or not"),
      angle: z.string().describe("the single most relevant overlap to open the email with, max 25 words"),
    }),
  ),
});

export interface ScoreInput {
  company: CompanyRow;
  jobs: JobRow[];
}

const scoreBlock = ({ company, jobs }: ScoreInput): string => {
  const roles = jobs
    .slice(0, 3)
    .map(
      (j) =>
        `  - ${j.title ?? "Role"} | ${[j.location, j.remote, j.visa, j.experience && `exp: ${j.experience}`, j.salary].filter(Boolean).join(" | ")}\n    ${truncate((j.text ?? "").replace(/\s+/g, " "), 1200)}`,
    )
    .join("\n");
  return `<company id="${company.id}">
${asData(`${company.name}${company.batch ? ` (YC ${company.batch})` : ""} — ${company.one_liner ?? ""}
${company.location ? `Based: ${company.location}` : ""}${company.team_size ? ` · team ${company.team_size}` : ""}
Roles:
${roles}`)}
</company>`;
};

/** What the ranking goes by, from this person's own profile. */
function seekerOf(p: Profile): Seeker {
  const w = wishesOf(p.preferences.wishes);
  const home = placesIn(p.location).countries[0];
  return {
    years: p.analysis?.years_experience || null,
    country: home ? countryName(home) : "",
    remote: p.preferences.remote_ok,
    relocate: p.preferences.relocate_ok,
    skills: p.analysis?.skills?.length ? p.analysis.skills : ownWords(p.preferences.skills, OLD_DEFAULTS.skills), // never the list everybody once began with
    roles: wishRoles(w),
    exclude: w.exclude,
  };
}

type Score = z.infer<typeof ScoreSchema>["results"][number];
const scoreKey = (p: Profile, t: Template, block: string) => aiKey([t.id, t.version, FALLBACK(), t.system, profileBrief(p), block]);

/** The scores that still stand: neither your profile nor the company's posts changed since it was ranked, so there's nothing to ask. */
export function keptScores(p: Profile, all: ScoreInput[]): Map<number, Score> {
  const t = matchTemplate(seekerOf(p));
  const keys = new Map(all.map((c) => [scoreKey(p, t, scoreBlock(c)), c.company.id]));
  const kept = keptAnswers([...keys.keys()]);
  const out = new Map<number, Score>();
  for (const [key, k] of kept) {
    try {
      out.set(keys.get(key)!, ScoreSchema.shape.results.element.parse(JSON.parse(k.answer)));
    } catch {
      // ranked again
    }
  }
  countReuse([...kept.keys()]);
  return out;
}

/** Ranks a batch of companies in one call. Uses the light model, which has the larger daily allowance. */
export async function scoreBatch(p: Profile, batch: ScoreInput[]): Promise<Score[]> {
  const t = matchTemplate(seekerOf(p));
  const blocks = new Map(batch.map((c) => [c.company.id, scoreBlock(c)]));
  const { data, model } = await callJson(ScoreSchema, {
    model: FALLBACK(),
    purpose: "match scores",
    backup: false, // rule scores stand in until Gemini is back
    system: t.system,
    prompt: `<candidate>
${profileBrief(p)}
</candidate>

${[...blocks.values()].join("\n\n")}

Return one result per company id above.`,
  });
  for (const r of data.results) {
    const block = blocks.get(r.company_id);
    if (block) keepAnswer(scoreKey(p, t, block), "match scores", model, JSON.stringify(r));
  }
  return data.results;
}

// ---------------------------------------------------------------- drafting

const DraftSchema = z.object({
  subject: z.string().describe("3-7 plain words a person would type, e.g. 'Full-stack role at Lumen' or 'Your HN post about the backend role'. No keyword lists, no colons, no brackets"),
  body: z.string().describe("plain text email body, no subject line, no markdown"),
});


const RoundsSchema = z.object({
  rounds: z.array(
    z.object({
      i: z.number().describe("the headline's number"),
      company: z.string().describe("the company that raised the money, as named in the headline"),
      startup: z.boolean().describe("true only when a company raised money for itself; false for VC or investment funds, acquisitions, IPOs, public companies, or anything else"),
      round: z.string().describe("pre-seed, seed, Series A, Series B, … or empty if not stated"),
      amount: z.string().describe("the amount with currency as written, e.g. $5M or ₹40 Cr, or empty"),
      software: z
        .boolean()
        .describe("true only if the company builds software, internet, SaaS, fintech, AI, developer or other tech products and would hire software engineers; false for food, retail, energy, manufacturing, biotech, real estate and the like"),
    }),
  ),
});

/** Which funding headlines are startups raising money, and who: one call to the light model for a whole batch. */
export async function fundingRounds(headlines: string[]): Promise<z.infer<typeof RoundsSchema>["rounds"]> {
  if (!headlines.length) return [];
  const { data } = await callJson(RoundsSchema, {
    model: FALLBACK(),
    purpose: "funding news",
    backup: false, // simple patterns stand in until Gemini is back
    template: FUNDING_NEWS,
    prompt: `For each headline, say which company raised money, the round and the amount. Skip nothing; mark non-startup news as startup=false.\n\n${headlines.map((h, i) => `${i}. ${asData(h)}`).join("\n")}`,
  });
  return data.rounds;
}

export interface DraftInput {
  company: CompanyRow;
  job: JobRow | null;
  person: PersonRow | null;
}

/** What's true about you, as the writers get it: your proof points, or the resume itself while there are none. */
function candidateBlock(p: Profile): string {
  const notice = getAnswers().notice_period.trim();
  return `<candidate>
${aboutMe(p)}${!p.proof_points.trim() && (p.resume_text || p.raw_text) ? `\n\nResume:\n${truncate(p.resume_text || p.raw_text, 4000)}` : ""}${notice ? `\nCan start: after a notice period of ${notice}` : ""}
</candidate>`;
}

export interface WriteOptions {
  /** what's known about you, when the caller has it already (it's the same for a whole run) */
  me?: MyFacts;
  /** another version is wanted, not the one from last time */
  fresh?: boolean;
}

export interface Written {
  body: string;
  model: string;
  /** what in it nothing backs up, after it was written again once; empty: all of it holds */
  concerns: string[];
}

/** One personal email. Returns the model that wrote it (the fallback model once the main one's daily quota is used). */
export async function draftEmail(p: Profile, s: Settings, { company, job, person }: DraftInput, { me = myFacts(p, s), fresh = false }: WriteOptions = {}): Promise<Written & { subject: string }> {
  const greetingName = person && !/inbox|\(HN\)/i.test(person.full_name) ? firstName(person.full_name) : `${company.name} team`;
  // which country they work from, whether the post takes people there, how far apart the hours are: by rules, never guessed
  const stands = job ? standing(withAi(unpackReading(job.reading) ?? readJob(job), aiReadingOf(job.ai_reading)), regularSeeker({ profile: p, prefs: getPrefs() }), "candidate") : NO_STANDS;
  const prompt = `${candidateBlock(p)}

<company>
${asData(`${company.name}${company.batch ? ` (YC ${company.batch})` : ""}
${company.one_liner ?? ""}
${company.description ? truncate(company.description, 1500) : ""}
${company.ai_angle ? `Suggested angle: ${company.ai_angle}` : ""}
${company.funding || company.funded_at ? `Recently raised: ${company.funding ?? "a round"}${company.funded_at ? ` (reported ${company.funded_at.slice(0, 10)})` : ""}. You may mention it once, briefly and naturally.` : ""}`)}
</company>

<recipient>
Greet as: ${asData(greetingName)}
${person ? asData(`${person.full_name}, ${person.title ?? ""}\n${person.bio ? truncate(person.bio, 500) : ""}`) : "Unknown"}
</recipient>

<job_post>
${
  job
    ? asData(`${job.title ?? ""}\n${[job.location, job.remote, job.visa, job.experience].filter(Boolean).join(" | ")}\n${truncate(job.text ?? "", 5000)}`)
    : company.funded_at
      ? "No job post yet. They just raised money and will likely grow the engineering team: ask whether they're hiring engineers, without assuming a specific role."
      : "No specific post; the company is hiring engineers."
}
</job_post>

${standingBlock(stands)}

Signature to end with:
${s.signature || p.name}`;
  // a safety net under POST_IS_DATA: no planted AI-trap phrase reaches the email, and checks
  // the post asks people to pass become an [ADD: …] note for the candidate to decide on
  const asks = postAsks(job?.text);
  const { out, model, concerns: left } = await writeChecked(
    async (fix) => {
      const { data, model } = await callJson(DraftSchema, { purpose: "email", template: PERSONAL_APPLICATION, prompt: prompt + fix, fresh });
      const subject = humanize(scrubTraps(data.subject, asks, { singleLine: true }), { singleLine: true }) || `${job?.title ?? "Engineering roles"} at ${company.name}`;
      return { out: { subject, body: humanize(scrubTraps(data.body, asks)) }, model };
    },
    (mail) => concerns(mail, { ...me, text: [me.text, ...stands.mine].join("\n") }, { company, job, person }),
  );
  const notes = checkNotes(out.body, asks);
  return { subject: out.subject, body: notes ? `${out.body}\n\n${notes}` : out.body, model, concerns: left };
}

/** How long ago the first email went, as a person would say it. */
function whenSent(sentAt: string | null | undefined): string {
  const days = sentAt ? (Date.now() - Date.parse(sentAt)) / 86_400_000 : NaN;
  if (!Number.isFinite(days) || (days > 4.5 && days < 11)) return "last week";
  return days <= 4.5 ? "a few days ago" : days < 25 ? "a couple of weeks ago" : "a while ago";
}

export async function draftFollowup(
  p: Profile,
  s: Settings,
  original: { subject: string; body: string; company: string; firstName: string; sentAt?: string | null },
  { me = myFacts(p, s), fresh = false }: WriteOptions = {},
): Promise<Written> {
  const prompt = `${candidateBlock(p)}

<original subject="${asData(original.subject).replace(/"/g, "'")}" company="${asData(original.company).replace(/"/g, "'")}">
${asData(original.body)}
</original>

Write a short follow-up (40-70 words) to this email that got no reply. Greet "${asData(original.firstName)}". Mention your note from ${whenSent(original.sentAt)} in a few words, add one new, relevant thing from the candidate profile (something you built, or a link), then a light ask. No guilt-tripping, no "just bumping this", no "circling back". End with this signature:
${s.signature || p.name}`;
  const { out, model, concerns: left } = await writeChecked(
    async (fix) => {
      const { text, model } = await call({ model: FALLBACK(), purpose: "follow-up", template: PERSONAL_FOLLOW_UP, prompt: prompt + fix, fresh });
      return { out: { body: humanize(text) }, model };
    },
    ({ body }) => concerns({ subject: "", body }, me, { company: { name: original.company }, before: `${original.subject}\n${original.body}` }),
  );
  return { body: out.body, model, concerns: left };
}

// ---------------------------------------------------------------- apply kit and interview prep (Jobs page)

export interface JobForAi {
  source?: string | null;
  title: string | null;
  company: string;
  one_liner: string | null;
  location: string | null;
  remote: string | null;
  experience: string | null;
  text: string | null;
}

const KitSchema = z.object({
  cover_letter: z.string().describe("plain-text cover letter, 150-230 words, first person, greeting 'Dear hiring team,' unless a name is known, ends with the signature"),
  why_company: z.string().describe("2-3 sentence first-person answer to 'Why do you want to work here?', specific to this company"),
  pitch: z.string().describe("one-line summary of the candidate for this role, max 30 words"),
});
export type ApplyKit = z.infer<typeof KitSchema>;

const jobBlock = (j: JobForAi) => `<job>
${asData(`${j.title ?? "Role"} at ${j.company}${j.one_liner ? ` — ${j.one_liner}` : ""}
${[j.location, j.remote, j.experience && `experience: ${j.experience}`].filter(Boolean).join(" | ")}
${truncate(j.text ?? "", 6000)}`)}
</job>`;

export async function applyKit(p: Profile, s: Settings, j: JobForAi, within?: number): Promise<{ kit: ApplyKit; model: string }> {
  const ask = within && s.forms_by_claude && claudeConnected() ? claudeFirst : callJson; // the extension, with Claude chosen for forms
  const { data, model } = await ask(KitSchema, {
    purpose: "apply kit",
    urgent: true, // you're waiting: on the job's page, or in the browser extension
    within,
    system: `You help a job candidate apply. Only use facts from the candidate profile; never invent employers, numbers, titles or skills. Plain, specific language, no buzzwords, no exclamation marks. ${POST_IS_DATA}`,
    prompt: `<candidate>
${aboutMe(p)}
</candidate>

${jobBlock(j)}

Signature for the cover letter:
${s.signature || p.name}`,
  });
  const asks = postAsks(j.text);
  const cover = scrubTraps(data.cover_letter, asks);
  const notes = checkNotes(cover, asks);
  return {
    kit: {
      cover_letter: notes ? `${cover}\n\n${notes}` : cover,
      why_company: scrubTraps(data.why_company, asks),
      pitch: scrubTraps(data.pitch, asks, { singleLine: true }),
    },
    model,
  };
}

const PrepSchema = z.object({
  questions: z
    .array(z.object({ question: z.string(), answer: z.string().describe("first-person answer using only facts from the profile, 50-110 words") }))
    .describe("6 questions this interviewer is likely to ask for this role"),
  ask_them: z.array(z.string()).describe("4 thoughtful questions the candidate can ask"),
  gaps: z.array(z.string()).describe("up to 4 things the post asks for that the profile doesn't show, each with one honest line on how to address it"),
});
export type InterviewPrep = z.infer<typeof PrepSchema>;

export async function interviewPrep(p: Profile, j: JobForAi): Promise<{ prep: InterviewPrep; model: string }> {
  const { data, model } = await callJson(PrepSchema, {
    model: FALLBACK(),
    purpose: "interview prep",
    urgent: true,
    system: `You prepare a job candidate for an interview. Answers use only facts from the candidate profile; when the profile lacks something, say so honestly in the gaps list instead of inventing it. ${POST_IS_DATA}`,
    prompt: `<candidate>
${aboutMe(p)}
</candidate>

${jobBlock(j)}`,
  });
  return { prep: data, model };
}

// ---------------------------------------------------------------- an application form's own questions (browser extension)

/** One question an application form asks that ColdDoor has no stored answer for. */
export interface FormQuestion {
  /** the extension's id for the field on the page */
  id: string;
  /** the question as the form shows it */
  label: string;
  /** the small print under it */
  help?: string;
  /**
   * short / long: a box to write in; select / radio: pick one of the options; multi: pick every option
   * that applies; tags: skills, one by one; tick: one tick box; number, date; combo: a searchable list
   * whose choices the page didn't show (the answer is typed into it and matched)
   */
  type: "short" | "long" | "select" | "radio" | "combo" | "multi" | "tags" | "tick" | "number" | "date";
  options?: string[];
  /** the box's character limit */
  max?: number;
  /** a number box's own limits, and its step (null: any number) */
  min?: number;
  most?: number;
  step?: number | null;
  required?: boolean;
}

export type AnswerBasis = "known" | "chosen" | "unsure";

const FormAnswersSchema = z.object({
  answers: z.array(
    z.object({
      id: z.string().describe("the question's id, exactly as given"),
      answer: z.string().describe("what to type, or the one option to pick (copied exactly); empty only when not even a likely answer can be given"),
      choices: z.array(z.string()).optional().describe("multi and tags questions: every option that applies, or each skill"),
      basis: z.enum(["known", "chosen", "unsure"]).optional().describe("known: the facts say it; chosen: a preference or a sensible pick; unsure: a fact about the person nothing here settles"),
      from: z.array(z.string()).optional().describe("the ids of the facts it rests on (R1, S2…); empty when it rests on none"),
      confidence: z.enum(["high", "medium", "low"]).optional(),
      why: z.string().optional().describe("one short plain sentence: where the answer comes from, or what's missing"),
      refused: z.string().optional().describe("only when it shouldn't be answered for them: why, in a few words"),
    }),
  ),
});
export type FormReply = z.infer<typeof FormAnswersSchema>["answers"][number];

/** Where the job was found, in a form's words ("How did you hear about us?"). */
function howFound(source?: string | null): string {
  const s = (source ?? "").toLowerCase();
  if (/linkedin/.test(s)) return "LinkedIn";
  if (/^hn|hacker/.test(s)) return "Hacker News, else Other";
  if (/yc|workatastartup/.test(s)) return "Y Combinator / Work at a Startup, else Other";
  if (/himalayas|remoteok|remotive|weworkremotely|jobicy|nomads|arbeitnow|4dayweek|workable|board/.test(s)) return "a job board (pick Job board or Online job site; else the company's careers page)";
  return "the company's careers page or website (pick Company website or Careers page; else Job board)";
}

export interface FormAsk {
  /** what's true, each with the id an answer points at */
  facts: Map<string, string>;
  /** name, email…: given only when a question asks for it */
  contact: string;
  job: (JobForAi & { source?: string | null }) | null;
  questions: FormQuestion[];
  /** who's applying: a candidate for a job, or a contractor, freelancer or agency for work */
  as: "candidate" | "business";
}

/**
 * Answers an application form's own questions in one call, from numbered facts only. Claude first when
 * you chose that (Settings: your Claude credits), else Gemini with Claude as the backup. What comes back
 * is a suggestion: lib/form-rules.ts checks each one before it goes anywhere near a form.
 */
export async function askForm(ask: FormAsk): Promise<{ replies: FormReply[]; model: string }> {
  const list = ask.questions
    .map(
      (q) =>
        `<question id="${q.id}" type="${q.type}"${q.max ? ` max_chars="${q.max}"` : ""}${q.min !== undefined ? ` min="${q.min}"` : ""}${q.most !== undefined ? ` max="${q.most}"` : ""}${q.required ? ' required="yes"' : ""}>\n${asData(
          `${q.label}${q.help ? `\n(${q.help})` : ""}${q.options?.length ? `\nOptions: ${q.options.map((o) => `"${o}"`).join(" | ")}` : ""}`,
        )}\n</question>`,
    )
    .join("\n");
  const opts = {
    purpose: "form answers",
    urgent: true, // you're on the form, waiting
    within: EXTENSION_WAIT_MS,
    system: formAnswersTemplate(howFound(ask.job?.source), ask.as).system,
    prompt: `<facts>
${[...ask.facts].map(([id, line]) => `[${id}] ${line}`).join("\n")}
</facts>
${ask.contact ? `\n<contact>\n${ask.contact}\n</contact>\n` : ""}
Today: ${new Date().toISOString().slice(0, 10)}

${ask.job ? jobBlock(ask.job) : "<job>Not known: answer from the facts alone.</job>"}

<questions>
${list}
</questions>

Answer every question id above.`,
  };
  const { data, model } = getSettings().forms_by_claude && claudeConnected() ? await claudeFirst(FormAnswersSchema, opts) : await callJson(FormAnswersSchema, opts);
  return { replies: data.answers, model };
}

/** Claude first (you chose it for application forms); Gemini when Claude can't answer. */
async function claudeFirst<T>(schema: z.ZodType<T>, opts: Omit<CallOptions, "json">): Promise<{ data: T; model: string }> {
  try {
    const { parsed, model } = await claudeWrite({ system: opts.system, prompt: opts.prompt, schema, purpose: opts.purpose ?? "writing", reason: "you chose Claude for application forms", urgent: true });
    return { data: schema.parse(parsed), model };
  } catch (err) {
    if (!geminiReady()) throw err;
    return callJson(schema, { ...opts, backup: false });
  }
}

// ---------------------------------------------------------------- connection tests (Settings)

const TestSchema = z.object({ ok: z.boolean(), word: z.string().describe("the word given") });

/** Can this model answer in the shape everything here needs? A few tokens. */
async function testModel(model: string): Promise<{ ok: boolean; said: string }> {
  const { name } = geminiModel(model);
  const started = Date.now();
  const limit = AbortSignal.timeout(25_000);
  try {
    const { text } = await askGemini(model, { prompt: 'Answer in the format asked for: ok is true, and word is "ready".', json: TestSchema, purpose: "connection test" }, limit);
    parseGeminiJson(TestSchema, text);
    return { ok: true, said: `${name} answered in the right format in ${((Date.now() - started) / 1000).toFixed(1)} s` };
  } catch (err) {
    const { status, message } = errInfo(err);
    if (limit.aborted) return { ok: false, said: `${name} didn't answer within 25 seconds` };
    if (status === 429 && PER_DAY.test(message)) {
      markExhausted(model);
      return { ok: false, said: `${name}: ${quotaGone().replace("Gemini's", "its")}`.replace(/\.$/, "") };
    }
    if (status === 429) return { ok: false, said: `${name}: its limit per minute is used up, try again in ${Math.ceil(retryDelayMs(message) / 1000)} seconds` };
    if (status === 404) return { ok: false, said: `${name} isn't available to this key. Pick another model` };
    if (status) return { ok: false, said: `${name}: ${explainKeyError(err)}` };
    return { ok: false, said: `${name} answered, but not in the format ColdDoor needs. Pick another model` };
  }
}

/** Asks the main model and the backup one for a small answer in the shape the writers use (costs a few tokens, counted in the limits). */
export async function testGemini(): Promise<{ ok: boolean; message: string }> {
  if (!geminiReady()) return { ok: false, message: "Gemini isn't connected." };
  const stop = geminiStop(estimate(MODEL(), 200));
  if (stop) return { ok: false, message: stop };
  const models = chainOf({});
  const results = await Promise.all(models.map(testModel));
  const works = results.some((r) => r.ok);
  markAiHealth("gemini", works, works ? undefined : results[0].said);
  return { ok: works, message: `${results.map((r) => r.said).join(". ")}. (${geminiTier() === "paid" ? "paid plan" : "free plan"})` };
}

/** One tiny Claude call on the chosen model (costs a fraction of a cent, counted in its limit). */
export async function testClaude(): Promise<{ ok: boolean; message: string }> {
  const started = Date.now();
  try {
    const { text, model } = await claudeWrite({ prompt: "Reply with the single word OK.", purpose: "connection test", reason: "test from Settings", urgent: true });
    return { ok: true, message: `Claude answered "${text.slice(0, 20)}" in ${((Date.now() - started) / 1000).toFixed(1)} s (${model}).` };
  } catch (err) {
    return { ok: false, message: errText(err) };
  }
}

// ---------------------------------------------------------------- reply kinds (optional)

const ReplyKindSchema = z.object({ kind: z.enum(["interview", "positive", "info", "rejection", "auto", "ooo", "other"]) });

/** Sorts one reply the rules couldn't, with Gemini's light model (a few hundred tokens; never Claude). */
export async function classifyReplyAi(subject: string, text: string): Promise<string> {
  const { data } = await callJson(ReplyKindSchema, { model: FALLBACK(), purpose: "reply type", backup: false, template: REPLY_KIND, prompt: replyAsData(subject, text) });
  return data.kind;
}

/** As much of an answer as sorting it needs: no addresses, numbers or links. */
const replyAsData = (subject: string, text: string): string => `<reply subject="${asData(hideContacts(subject)).replace(/"/g, "'").slice(0, 200)}">
${asData(hideContacts(text)).slice(0, 2000)}
</reply>`;

const WorkReplyKindSchema = z.object({ kind: z.enum(["meeting", "accepted", "interested", "info", "pricing", "negotiation", "declined", "auto", "ooo", "other"]) });

/** The same for an answer to an application or proposal of client work. */
export async function classifyWorkReplyAi(subject: string, text: string): Promise<z.infer<typeof WorkReplyKindSchema>["kind"]> {
  const { data } = await callJson(WorkReplyKindSchema, { model: FALLBACK(), purpose: "reply type", backup: false, template: WORK_REPLY_KIND, prompt: replyAsData(subject, text) });
  return data.kind;
}
