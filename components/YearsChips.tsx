import Link from "@/components/Link";
import { YEAR_CHIPS, YEAR_LABEL, type YearBand } from "@/lib/relevance/years";

/** Years of experience a listing asks for: several can be on at once, and every choice is in the page's address. */
export function YearsChips({ on, href, limit }: { on: YearBand[]; href: (years: string) => string; limit: number }) {
  const pill = (is: boolean) => `rounded-full border px-3 py-1 text-xs font-medium transition ${is ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line bg-surface text-muted hover:text-ink"}`;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Years of experience asked for">
      <span className="text-muted">Years asked:</span>
      <Link href={href("")} className={pill(!on.length)} aria-current={!on.length ? "true" : undefined}>
        Any
      </Link>
      {YEAR_CHIPS.map((b) => {
        const is = on.includes(b);
        return (
          <Link key={b} href={href(YEAR_CHIPS.filter((x) => (x === b ? !is : on.includes(x))).join(","))} aria-current={is ? "true" : undefined} className={pill(is)}>
            {YEAR_LABEL[b]}
          </Link>
        );
      })}
      <span className="text-xs text-muted">{limit >= 60 ? "No limit set" : `Your limit: ${limit} required years`}</span>
    </div>
  );
}
