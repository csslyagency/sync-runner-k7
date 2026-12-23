import { aiSpend, monthSpend, type AiProvider } from "./ai-usage";
import { geminiCost } from "./gemini-models";
import { getSettings } from "./settings";
import { tenantBag } from "./tenant";

/**
 * Gemini's spending limits on the paid plan: one for any 24 hours, one for the calendar month, both
 * the account's or workspace's own. They're hard stops, looked at before a call is made: one that
 * would pass a limit isn't made at all. The free plan costs nothing, so nothing is counted against them.
 * (Claude has its own two, in lib/claude.ts.) 0 means no limit.
 */

/** "free": Google's free plan; "paid": billing is on for the key's project. */
export const geminiTier = (): "free" | "paid" => (getSettings().gemini_tier === "paid" ? "paid" : "free");

export const GEMINI_DAY_MAX = 100;
export const GEMINI_MONTH_MAX = 500;
/** What the 24-hour limit starts at for someone who switches the paid plan on. */
export const GEMINI_DAY_START = 1;

const limit = (n: unknown, max: number) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Math.min(max, Number(n)) : 0);

export interface GeminiMoney {
  day: { spent: number; limit: number };
  month: { spent: number; limit: number };
}

/** `spent`: what a page has already read; before a call it's asked anew. */
export function geminiMoney(spent = { day: aiSpend("gemini", 1), month: monthSpend("gemini") }): GeminiMoney {
  const s = getSettings();
  return {
    day: { spent: spent.day.usd, limit: limit(s.gemini_daily_usd, GEMINI_DAY_MAX) },
    month: { spent: spent.month.usd, limit: limit(s.gemini_monthly_usd, GEMINI_MONTH_MAX) },
  };
}

type Bag = { __flAiHeld?: Record<AiProvider, number> };
/** Calls on their way right now: their cost isn't in the log yet, so it's held back from what's left. */
const held = () => (tenantBag<Bag>().__flAiHeld ??= { gemini: 0, claude: 0 });
/** What the calls on their way right now will roughly cost. */
export const onItsWay = (provider: AiProvider): number => held()[provider];

/** What a call will roughly cost: its text, and a typical answer with a little thinking. */
export const estimate = (model: string, chars: number): number => geminiCost(model, chars / 3.5, 1500);

const usd = (n: number) => `$${n.toFixed(2)}`;

/** Why a call this dear can't be made now, in plain words; null when it can. */
export function geminiStop(cost: number): string | null {
  if (geminiTier() !== "paid") return null;
  const { day, month } = geminiMoney();
  const waiting = onItsWay("gemini");
  if (month.limit && month.spent + waiting + cost > month.limit) return `Gemini's monthly budget (${usd(month.limit)}) is used up (${usd(month.spent)} spent this month).`;
  if (day.limit && day.spent + waiting + cost > day.limit) return `Gemini's limit for 24 hours (${usd(day.limit)}) is used up (${usd(day.spent)} spent).`;
  return null;
}

/** Holds a call's cost back while it runs. Give it back with what this returns. */
export function holdBack(provider: AiProvider, cost: number): () => void {
  if (provider === "gemini" && geminiTier() !== "paid") return () => {};
  const h = held();
  h[provider] += cost;
  let done = false;
  return () => {
    if (!done) h[provider] = Math.max(0, h[provider] - cost);
    done = true;
  };
}
