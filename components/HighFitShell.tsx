import type { ReactNode } from "react";
import Link from "@/components/Link";
import { SortedOut } from "@/components/SortedOut";
import type { Sorted } from "@/lib/relevance/sorted";
import { EmptyState } from "@/components/ui";

const pill = (on: boolean) => `inline-flex items-center rounded-full border px-3 py-1.5 text-sm transition ${on ? "border-brand-200 bg-brand-50 font-medium text-brand-700" : "border-line bg-white text-muted hover:border-brand-200 hover:text-ink"}`;

interface Props {
  base: string;
  what: string;
  /** the fit it starts at */
  from: number;
  sorted: Sorted;
  links: { fit: string; check: string; out: string; preferences: string };
  sort: "match" | "new";
  page: number;
  pages: number;
  total: number;
  checkTotal: number;
  cards: ReactNode[];
  checkCards: ReactNode[];
  /** the cards are items of a list (client work's), not articles (jobs') */
  items?: boolean;
}

/** The High-fit page of every workspace: how everything came out, the strong matches, then a separate list to check yourself. */
export function HighFitShell({ base, what, from, sorted, links, sort, page, pages, total, checkTotal, cards, checkCards, items = false }: Props) {
  const List = items ? "ul" : "div";
  const at = (o: { sort?: string; p?: number }) => {
    const u = new URLSearchParams();
    if ((o.sort ?? sort) === "new") u.set("sort", "new");
    if (o.p && o.p > 1) u.set("p", String(o.p));
    return `${base}${u.size ? `?${u}` : ""}`;
  };
  return (
    <>
      <SortedOut s={sorted} fit={links.fit} review={links.check} out={links.out} what={`open ${what}`} />
      <section aria-label="High fit" className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <span className="text-muted">
            <strong className="tabular-nums text-ink">{total.toLocaleString("en")}</strong> with a fit of {from} or more
          </span>
          <span className="flex items-center gap-2" role="group" aria-label="Order">
            <Link href={at({ sort: "match" })} aria-current={sort === "match" ? "true" : undefined} className={pill(sort === "match")}>
              Best fit first
            </Link>
            <Link href={at({ sort: "new" })} aria-current={sort === "new" ? "true" : undefined} className={pill(sort === "new")}>
              Latest first
            </Link>
          </span>
          <Link href={`${links.preferences}#fit`} className="ml-auto font-medium text-brand-700 underline underline-offset-4">
            Change what counts
          </Link>
        </div>
        {cards.length ? (
          <List className="grid grid-cols-1 gap-3">{cards}</List>
        ) : (
          <EmptyState icon="target" title="Nothing reaches that fit yet">
            {sorted.fit > 0 ? (
              <>
                {sorted.fit.toLocaleString("en")} {what}
                {sorted.fit === 1 ? " is" : "s are"} for you with a lower fit.{" "}
                <Link href={links.fit} className="font-medium text-brand-700 underline underline-offset-4">
                  See them
                </Link>
                , or start the high fit lower under Opportunity preferences.
              </>
            ) : (
              <>New ones are looked for through the day. If nothing ever shows up here, see why listings are left out above, and what you said under Opportunity preferences.</>
            )}
          </EmptyState>
        )}
        {pages > 1 && (
          <nav className="flex items-center justify-between gap-3" aria-label="Pages">
            {page > 1 ? (
              <Link className="btn" href={at({ p: page - 1 })}>
                ← Previous
              </Link>
            ) : (
              <span />
            )}
            <span className="text-sm text-muted">
              Page {page} of {pages}
            </span>
            {page < pages ? (
              <Link className="btn" href={at({ p: page + 1 })}>
                Next →
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </section>
      {page === 1 && checkTotal > 0 && (
        <section id="check" aria-labelledby="check-title" className="scroll-mt-24 space-y-3">
          <div>
            <h2 id="check-title" className="text-lg font-semibold tracking-tight">
              Check first
            </h2>
            <p className="mt-1 max-w-3xl text-sm text-muted">
              Your kind of work as far as the listing says, but something is open: often it doesn&apos;t say who may apply. Nothing is written or sent about these by itself. Save one, and it counts as checked.
            </p>
          </div>
          <List className="grid grid-cols-1 gap-3">{checkCards}</List>
          {checkTotal > checkCards.length && (
            <Link href={links.check} className="btn">
              See all {checkTotal.toLocaleString("en")}
            </Link>
          )}
        </section>
      )}
    </>
  );
}
