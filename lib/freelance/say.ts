import type { Facts, Pay } from "./facts";

/** What a listing says, in a few words each: for its card. Text only, so the browser can use it too. */

const PER: Record<string, string> = { hour: "an hour", day: "a day", week: "a week", month: "a month", year: "a year", project: "for the project", piece: "for each piece" };
/** "a word", "an article" */
const each = (p: Pay) => (p.per === "piece" && p.of ? `${/^[aeiou]/.test(p.of) ? "an" : "a"} ${p.of}` : p.per ? PER[p.per] : "");
const n = (v: number) => v.toLocaleString("en", { maximumFractionDigits: v < 100 ? 2 : 0 });

/** "USD 50–70 an hour", in the listing's own currency */
export function sayPay(p: Pay | null): string | null {
  if (!p || (p.min === null && p.max === null)) return null;
  const sum = p.min !== null && p.max !== null ? (p.min === p.max ? n(p.min) : `${n(p.min)}–${n(p.max)}`) : p.max === null ? `from ${n(p.min!)}` : `up to ${n(p.max)}`;
  return [p.currency, sum, each(p)].filter(Boolean).join(" ");
}

export function sayFacts(f: Facts): string[] {
  const out: (string | null)[] = [
    f.mode && { remote: "Remote", hybrid: "Partly at an office", onsite: "On site" }[f.mode],
    sayPay(f.pay),
    f.months !== null ? (f.months < 1 ? `about ${Math.max(1, Math.round(f.months * 4.35))} weeks` : `about ${n(f.months)} ${f.months === 1 ? "month" : "months"}`) : null,
    f.hours !== null ? `up to ${n(f.hours)} hours a week` : null,
    f.years !== null ? `${n(f.years)}+ years asked` : null,
    f.anywhere ? "open to anyone, anywhere" : f.onlySaid ? `for people in ${f.onlySaid}` : null,
    f.zone ? `works ${f.zone.name}${f.zone.overlap ? `, ${f.zone.overlap} hours shared` : ""}` : null,
    f.who === "individuals" ? "no agencies" : f.who === "companies" ? "agencies only" : f.who === "employees" ? "US payroll (W-2)" : null,
  ];
  return out.filter((x): x is string => Boolean(x));
}

/** The beginning of a post, for a card: on one line, so an empty line doesn't use up its three. */
export const opening = (text: string): string => text.slice(0, 700).replace(/\s+/g, " ").trim().slice(0, 480);

/** A listing as its card needs it: only the beginning of its text, and without what the server read of it. */
export function forCard<T extends { description: string; facts: (Facts & { reading?: unknown }) | null }>(o: T): T {
  return { ...o, description: opening(o.description), facts: o.facts && { ...o.facts, reading: undefined } };
}
