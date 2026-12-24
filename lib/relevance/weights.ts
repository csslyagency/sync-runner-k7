import type { WorkspaceMode } from "../workspace-types";

/**
 * What the fit is made of, and what each part weighs. The fit says how well a listing suits you, from
 * what it says and what you said; it's no chance of being hired, and nobody's nationality is in it.
 * A listing that isn't your kind of work, or isn't open to you, never gets this far. Browser-safe.
 */
export const PARTS = {
  place: { label: "Open to you", says: "where the work may be done from, and what right to work it asks for" },
  work: { label: "The work itself", says: "how close it is to what you look for, and your skills in it" },
  experience: { label: "Experience", says: "the years and the level it asks for" },
  fresh: { label: "How new it is", says: "when it was posted, never when ColdDoor found it" },
  abroad: { label: "Hires across borders", says: "what the listing itself shows of hiring people in other countries" },
  zone: { label: "Working hours", says: "how far its working day is from yours" },
  channel: { label: "How to apply", says: "a person to write to, a form ColdDoor can fill, or only a link" },
  pay: { label: "Pay", says: "against the least you'd take, in the same currency" },
  terms: { label: "Terms", says: "who may apply, the hours and the length" },
  portfolio: { label: "Your past work", says: "projects of your profile that used the same skills" },
} as const;
export type Part = keyof typeof PARTS;
export type Weights = Record<Part, number>;
export const PART_IDS = Object.keys(PARTS) as Part[];

export type WeightsFor = "regular" | "contractor" | "freelance";
export const USUAL_WEIGHTS: Record<WeightsFor, Weights> = {
  regular: { place: 25, work: 25, experience: 15, fresh: 15, abroad: 10, zone: 5, channel: 5, pay: 0, terms: 0, portfolio: 0 },
  contractor: { place: 25, work: 25, experience: 10, fresh: 15, abroad: 5, zone: 5, channel: 5, pay: 5, terms: 5, portfolio: 0 },
  freelance: { place: 15, work: 30, experience: 5, fresh: 15, abroad: 5, zone: 5, channel: 5, pay: 10, terms: 5, portfolio: 5 },
};
export const weightsFor = (mode: WorkspaceMode | null | undefined): WeightsFor => (!mode ? "regular" : mode === "contractor" ? "contractor" : "freelance");
/** The usual ones with your changes; all at nought would say nothing, so then they're the usual ones. */
export function weightsOf(mode: WorkspaceMode | null | undefined, own: Partial<Weights>): Weights {
  const w = { ...USUAL_WEIGHTS[weightsFor(mode)], ...own };
  return PART_IDS.some((k) => w[k] > 0) ? w : USUAL_WEIGHTS[weightsFor(mode)];
}

/** One part of a fit, as it's kept: how much of it there is (0 to 1), what it weighs, and why. */
export interface PartScore {
  /** "learned": what your own results add or take, in points (lib/relevance/learning.ts); it weighs nothing itself */
  id: Part | "learned";
  part: number;
  of: number;
  say: string;
}
/** 0 to 100, from the parts by their weights, and the few points your own results add or take. */
export function total(parts: PartScore[], { learned = true } = {}): number {
  const all = parts.reduce((n, p) => n + p.of, 0);
  const fit = all ? Math.round((parts.reduce((n, p) => n + p.part * p.of, 0) / all) * 100) : 0;
  const more = learned ? (parts.find((p) => p.id === "learned")?.part ?? 0) : 0;
  return Math.max(0, Math.min(100, fit + more));
}
/** Points out of 100 one part adds. */
export const pointsOf = (p: PartScore, parts: PartScore[]): number => {
  if (p.id === "learned") return p.part;
  const all = parts.reduce((n, x) => n + x.of, 0);
  return all ? Math.round((p.part * p.of * 1000) / all) / 10 : 0;
};
export const packParts = (parts: PartScore[]): string => JSON.stringify(parts.map((p) => [p.id, Math.round(p.part * 100) / 100, p.of, p.say]));
export function unpackParts(json: string | null | undefined): PartScore[] {
  try {
    const xs = JSON.parse(json || "[]") as [PartScore["id"], number, number, string][];
    return Array.isArray(xs) ? xs.filter((x) => Array.isArray(x) && (x[0] === "learned" || Object.hasOwn(PARTS, x[0]))).map(([id, part, of, say]) => ({ id, part, of, say })) : [];
  } catch {
    return [];
  }
}
