import { Told } from "./told";
/** Errors the AI writers share (kept apart so lib/ai.ts and lib/claude.ts can both use them). */

/** No AI can write more today: Gemini's free daily quota is used up (and Claude can't step in). Callers stop for the day. */
export class QuotaError extends Told {}

/** Claude would have stepped in, but its spending limit for the last 24 hours is used up. */
export class SpendLimitError extends QuotaError {}
