/** What a form's text fields hold, tidied: one line, a list, a number. */

export const line = (v: unknown, max: number): string => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** One per line, or separated by commas or semicolons; each once. */
export const lines = (v: unknown, most: number, each = 60): string[] =>
  [...new Set(String(v ?? "").slice(0, 8000).split(/[\n,;]+/).map((x) => line(x, each)).filter(Boolean))].slice(0, most);

/** "", null; "40", 40; "5k", 5000; anything else, or over the limit: not a number */
export function number(v: unknown, max: number): number | null | undefined {
  const s = line(v, 20).toLowerCase().replace(/[, ]/g, "");
  if (!s) return null;
  const m = /^(\d+(?:\.\d+)?)(k)?$/.exec(s);
  if (!m) return undefined;
  const n = Number(m[1]) * (m[2] ? 1000 : 1);
  return n > 0 && n <= max ? n : undefined;
}
