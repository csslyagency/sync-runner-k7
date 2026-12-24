import type { ReactNode } from "react";
import type { Badge } from "@/lib/relevance/badges";
import { PARTS, pointsOf, type Part, type PartScore } from "@/lib/relevance/weights";

/** What a listing's card shows of how it was judged, the same in every workspace. No hooks: for the server and the browser. */

const TONE: Record<Badge["tone"], string> = {
  good: "border-emerald-200 bg-emerald-50 text-emerald-700",
  plain: "border-sky-200 bg-sky-50 text-sky-700",
  ask: "border-amber-200 bg-amber-50 text-amber-800",
};

/** Each label opens the listing's own words behind it. */
export function Badges({ list }: { list: Badge[] }) {
  if (!list.length) return null;
  return (
    <ul className="mt-2.5 flex flex-wrap gap-1.5" aria-label="What the listing shows">
      {list.map((b) => (
        <li key={b.label} className={`chip ${TONE[b.tone]}`} title={b.said ? `“${b.said}”` : undefined}>
          {b.label}
        </li>
      ))}
    </ul>
  );
}

/** Why it isn't for them, or what to check before anything is sent. */
export function Verdict({ verdict, why }: { verdict: "fit" | "review" | "out" | null; why: string[] }) {
  if (!why.length || (verdict !== "out" && verdict !== "review")) return null;
  return (
    <p className={`mt-2 text-sm ${verdict === "out" ? "text-red-700" : "text-amber-800"}`}>
      <span className="font-medium">{verdict === "out" ? "Not for you:" : "Check first:"}</span> {why.join(" ")}
    </p>
  );
}

export interface Fact {
  label: string;
  value: ReactNode;
}
/** The facts that decide, side by side; what the listing doesn't say says so. */
export function FitFacts({ facts }: { facts: Fact[] }) {
  return (
    <dl className="fit-facts mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-line pt-3 text-sm sm:gap-x-6 lg:grid-cols-3">
      {facts.map((f) => (
        <div key={f.label}>
          <dt>{f.label}</dt>
          <dd>{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What the fit is made of, each part with its points and reason, and the words the labels go by. */
export function WhyFit({ score, parts, badges = [] }: { score: number | null; parts: PartScore[]; badges?: Badge[] }) {
  if (!parts.length || score === null) return null;
  const all = parts.reduce((n, p) => n + p.of, 0) || 1;
  const learned = parts.find((p) => p.id === "learned");
  const quoted = badges.filter((b) => b.said && b.tone !== "ask" && b.label !== "High technical match");
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-[13px] font-medium text-brand-700">Why {score} of 100</summary>
      <ul className="fit-why mt-2 space-y-1.5">
        {parts.filter((p) => p !== learned).map((p) => (
          <li key={p.id}>
            <span>
              <b>{Math.round(pointsOf(p, parts))}</b> of {Math.round((p.of / all) * 100)}
            </span>
            <b>{PARTS[p.id as Part].label}</b>
            <span>{p.say}</span>
          </li>
        ))}
        {learned && (
          <li>
            <span>
              <b>{learned.part > 0 ? `+${learned.part}` : `−${Math.abs(learned.part)}`}</b>
            </span>
            <b>Your own results</b>
            <span>{learned.say}</span>
          </li>
        )}
      </ul>
      {quoted.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium text-muted">In the listing&apos;s own words</p>
          <ul className="mt-1 space-y-1">
            {quoted.map((b) => (
              <li key={b.label} className="text-muted">
                <span className="text-ink">{b.label}:</span> “{b.said}”
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-2 text-xs text-faint">How well it suits what you said, not a chance of being hired.</p>
    </details>
  );
}
