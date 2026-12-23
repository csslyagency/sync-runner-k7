/** Steps that lead to each other, each with what's left of the step before. Server-safe (no hooks). */
export interface Step {
  label: string;
  value: number;
  /** what it counts, in a few words */
  hint?: string;
  /** counted on its own, not out of the step before: no share, and a full bar again */
  apart?: boolean;
  /** some of them didn't come through the step before: the bar compares the two, no share is claimed */
  mixed?: boolean;
}

export function Funnel({ steps }: { steps: Step[] }) {
  return (
    <ol className="space-y-3">
      {steps.map((s, i) => {
        const before = i && !s.apart ? steps[i - 1].value : 0;
        const share = i === 0 || s.apart ? (s.value ? 1 : 0) : before > 0 ? Math.min(1, s.value / before) : 0;
        const note = [before > 0 && !s.mixed && `${Math.round((s.value / before) * 100)}% of the step before`, s.hint].filter(Boolean).join(" · ");
        return (
          <li key={s.label}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span>{s.label}</span>
              <span className="font-semibold tabular-nums">{s.value.toLocaleString("en")}</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: "var(--viz-grid)" }} aria-hidden>
              <div className="h-1.5 rounded-full" style={{ width: `${Math.round(share * 100)}%`, backgroundColor: "var(--viz-1)" }} />
            </div>
            {note && <p className="mt-1 text-xs text-muted">{note}</p>}
          </li>
        );
      })}
    </ol>
  );
}
