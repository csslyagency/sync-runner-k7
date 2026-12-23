import { pipelineSummary } from "./crm";
import { sentLog, WENT_SQL } from "./replies";
import { AGES, countedFrom, listingNumbers, type AgeId } from "./store";

/**
 * The Numbers page of a contractor or freelance workspace, from its own database: how fresh the open
 * listings are, what became of the ones that came in, what was sent and answered, and which source it
 * came from. Counts only, nothing estimated.
 */
export const PERIODS = [
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 365, label: "12 months" },
] as const;
export type PeriodDays = (typeof PERIODS)[number]["days"];

export interface SourceLine {
  source: string;
  look: number;
  found: number;
  kept: number;
  sent: number;
  answered: number;
}

export interface WorkNumbers {
  /** open now, by when they were posted */
  ages: { id: AgeId; n: number }[];
  look: number;
  /** of the listings that came in during the period */
  steps: { found: number; kept: number; written: number; sent: number; answered: number; won: number };
  /** the day exact counting began, when it's inside the period and there were listings before it */
  exactFrom: string | null;
  /** everything sent in the period, also what had no listing: [minutes since 1970, 1 when a person answered] */
  went: [number, 0 | 1][];
  sent: number;
  answered: number;
  sources: SourceLine[];
  clients: ReturnType<typeof pipelineSummary>;
}

export function workNumbers(days: PeriodDays, at = Date.now()): WorkNumbers {
  const day = new Date(at - (days - 1) * 86_400_000).toISOString().slice(0, 10); // whole days, today included
  const lines = listingNumbers(day, WENT_SQL, at);
  const log = sentLog(day);
  const sum = (k: "found" | "kept" | "written" | "sent" | "answered" | "won") => lines.reduce((n, l) => n + l[k], 0);
  const ages = AGES.map((a) => ({ id: a.id, n: lines.reduce((n, l) => n + (l.look[a.id] ?? 0), 0) }));
  const sources = [...new Set([...lines.map((l) => l.source), ...log.map((s) => s.source)])]
    .map((source) => {
      const l = lines.find((x) => x.source === source);
      const mine = log.filter((s) => s.source === source);
      return { source, look: Object.values(l?.look ?? {}).reduce((a, b) => a + b, 0), found: l?.found ?? 0, kept: l?.kept ?? 0, sent: mine.length, answered: mine.filter((s) => s.answered).length };
    })
    .filter((l) => l.look + l.found + l.kept + l.sent > 0)
    .sort((a, b) => b.answered - a.answered || b.sent - a.sent || b.kept - a.kept || b.found - a.found || b.look - a.look || a.source.localeCompare(b.source));
  return {
    ages,
    look: ages.reduce((n, a) => n + a.n, 0),
    steps: { found: sum("found"), kept: sum("kept"), written: sum("written"), sent: sum("sent"), answered: sum("answered"), won: sum("won") },
    exactFrom: countedFrom(day),
    went: log.map((s) => [s.at, s.answered ? 1 : 0]),
    sent: log.length,
    answered: log.filter((s) => s.answered).length,
    sources,
    clients: pipelineSummary(),
  };
}
