/**
 * Google's Gemini models ColdDoor can write with, from Google's own model, price and rate-limit pages
 * (read on 22 December 2026: aistudio.google.com/docs). Safe to import from a client component.
 * How many requests the free plan allows a day isn't published in a table: each project sees its own
 * at aistudio.google.com/rate-limit.
 */
export interface GeminiModel {
  id: string;
  name: string;
  /** what it's for, in a few words */
  note: string;
  /** requests a minute on the free plan, to space calls out by */
  rpm: number;
  /** false: only on the paid plan */
  free: boolean;
  /** US dollars per million tokens on the paid plan; thinking counts as output */
  input: number;
  output: number;
  /** the day Google switches it off, when that's announced */
  ends?: string;
}

/** The ones offered in Settings: the best writer first. 3.8 and 3.6 Flash are at their January 2027 price (twice December's), so estimates don't come in low. */
export const GEMINI_MODELS: GeminiModel[] = [
  { id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen", note: "newest, best writing", rpm: 5, free: true, input: 1.5, output: 7.5 },
  { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash", note: "strong all-rounder", rpm: 5, free: true, input: 1.5, output: 7.5 },
  { id: "gemini-3.6-flash", name: "Gemini 3.6 Flash", note: "older all-rounder", rpm: 5, free: true, input: 1.5, output: 7.5 },
  { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite", note: "fast and cheap, largest free allowance", rpm: 10, free: true, input: 0.3, output: 2.5 },
  { id: "gemini-3.1-flash-lite", name: "Gemini 3.1 Flash-Lite", note: "cheapest", rpm: 10, free: true, input: 0.25, output: 1.5, ends: "2027-05-07" },
];

/** Others a key may list: they can be picked too, once the key shows them. */
const OTHERS: GeminiModel[] = [
  { id: "gemini-4-carbon", name: "Gemini 4 Carbon", note: "dearest", rpm: 5, free: false, input: 4, output: 20 },
  { id: "gemini-4-neon", name: "Gemini 4 Neon", note: "", rpm: 5, free: false, input: 3, output: 15 },
  { id: "gemini-helium", name: "Gemini Helium", note: "", rpm: 5, free: true, input: 1.5, output: 7.5 },
  { id: "gemini-3.1-pro-preview", name: "Gemini 3.1 Pro", note: "preview", rpm: 5, free: false, input: 4, output: 18 },
  { id: "gemini-3-flash-preview", name: "Gemini 3 Flash", note: "preview", rpm: 5, free: true, input: 0.5, output: 3 },
];

export const isLite = (id: string): boolean => /lite/i.test(id);

/** What's known about a model. One nobody here knows is priced like the dearest, so its cost is never under-counted. */
export function geminiModel(id: string): GeminiModel {
  return (
    [...GEMINI_MODELS, ...OTHERS].find((m) => m.id === id) ?? { id, name: id, note: "price not known here, so it's counted like the dearest", rpm: isLite(id) ? 10 : 5, free: true, input: 4, output: 20 }
  );
}

/** Models that answer in text. A key also lists ones that make pictures, sound or number codes. */
const NOT_FOR_WRITING = /embedding|image|tts|audio|live|robotics|computer-use|veo|imagen|aqa|customtools/i;

/** What can be picked: the usual ones, then what else the key listed when it was connected. */
export function geminiChoices(listed: string[]): GeminiModel[] {
  const extra = listed.filter((id) => /^gemini-/.test(id) && !NOT_FOR_WRITING.test(id) && !GEMINI_MODELS.some((m) => m.id === id));
  // Google retires models: one the key doesn't list any more isn't offered (all are, before a key says)
  const usual = listed.length ? GEMINI_MODELS.filter((m) => listed.includes(m.id)) : GEMINI_MODELS;
  return [...(usual.length ? usual : GEMINI_MODELS), ...extra.map(geminiModel)];
}

/** US dollars for one paid call. */
export function geminiCost(model: string, input: number, output: number): number {
  const m = geminiModel(model);
  return (input * m.input + output * m.output) / 1e6;
}

/** A typical email on this model, in US cents: about 2,500 tokens read and 500 written (thinking included). */
export const centsAnEmail = (id: string): number => geminiCost(id, 2500, 500) * 100;
