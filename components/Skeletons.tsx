import type { ReactNode } from "react";
import { Skeleton } from "./ui";

/**
 * Loading placeholders shaped like the real page parts (PageHeader, the dark hero, stat tiles, Pills,
 * match and job cards, tables, form cards, the emails-per-day chart), for each page's outline.tsx
 * (components/PageLoading.tsx). Built only from <Skeleton> and the `card` surface: server-safe, no data, no hooks.
 */

/** The shimmer recoloured for dark surfaces (hero, brand panels): faint white bars that still sweep. */
const ON_DARK = "bg-[linear-gradient(90deg,rgba(255,255,255,0.07)_25%,rgba(255,255,255,0.16)_37%,rgba(255,255,255,0.07)_63%)]";

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const pick = (list: string[], i: number) => list[i % list.length];

/** A Skeleton for dark surfaces (the hero, the brand-gradient panel). */
export function DarkSkeleton({ className = "" }: { className?: string }) {
  return <Skeleton className={`${ON_DARK} ${className}`} />;
}

/** The root of every outline.tsx: marks the region busy; the blocks inside are hidden from screen readers. */
export function SkeletonPage({ children, className = "space-y-6" }: { children: ReactNode; className?: string }) {
  return (
    <div className={className} aria-busy="true" aria-label="Loading">
      {children}
    </div>
  );
}

/** Mirrors PageHeader: eyebrow pill, title, subtitle lines, action buttons on the right (below them on phones). */
export function SkeletonHeader({
  eyebrow = "w-28",
  title = "w-80",
  wrap = false,
  lines = 1,
  phoneLines,
  actions = [],
}: {
  /** width of the eyebrow pill */
  eyebrow?: string;
  /** width of the title bar */
  title?: string;
  /** the title runs to a second line on phones */
  wrap?: boolean;
  /** subtitle lines from sm up, or the exact bar widths for every screen size */
  lines?: number | string[];
  /** subtitle lines on phones, where the text wraps more (default: about 1.6 times `lines`) */
  phoneLines?: number;
  /** widths of the action buttons */
  actions?: string[];
}) {
  const wide = typeof lines === "number" ? lines : 0;
  const phone = phoneLines ?? Math.round(wide * 1.6);
  const bars =
    typeof lines === "number"
      ? range(Math.max(wide, phone)).map(
          (i) =>
            `${i >= phone ? "hidden sm:block" : i >= wide ? "sm:hidden" : ""} ${i === phone - 1 ? "w-3/5" : "w-full"} ${i === wide - 1 ? "sm:w-3/5" : "sm:w-full"}`,
        )
      : lines;
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 flex-1">
        <Skeleton className={`h-7 rounded-full ${eyebrow}`} />
        <Skeleton className={`mt-4 h-7 max-w-full sm:h-8 ${title}`} />
        {wrap && <Skeleton className="mt-1.5 h-7 w-1/2 sm:hidden" />}
        {bars.length > 0 && (
          <div className="mt-3.5 max-w-2xl space-y-2.5 sm:mt-4">
            {bars.map((cls, i) => (
              <Skeleton key={i} className={`h-4 ${cls}`} />
            ))}
          </div>
        )}
      </div>
      {actions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {actions.map((w, i) => (
            <Skeleton key={i} className={`h-10 rounded-control ${w}`} />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Mirrors the dark hero on Matches and the Dashboard: status pill, big title, intro, four tiles and the
 * buttons (stacked full width on phones). Uses the real `hero` surface, so the page never flashes light.
 * Title and intro take one more line on phones than the `titleLines` / `intro` given for wide screens.
 */
export function SkeletonHero({
  titleLines = 2,
  intro = 2,
  actions = ["sm:w-56", "sm:w-48"],
}: {
  titleLines?: 1 | 2;
  intro?: 1 | 2;
  actions?: string[];
}) {
  return (
    <div className="hero p-5 sm:p-8">
      <div className="relative z-10">
        <div className="flex flex-wrap items-center gap-2">
          <DarkSkeleton className="h-7 w-36 rounded-full" />
          <DarkSkeleton className="h-3 w-56 max-w-full" />
        </div>
        <DarkSkeleton className="mt-5 h-6 w-full max-w-lg sm:h-8" />
        <DarkSkeleton className={`mt-1.5 h-6 w-2/3 max-w-sm sm:mt-3.5 sm:h-8 ${titleLines === 1 ? "sm:hidden" : ""}`} />
        <div className="mt-5 max-w-xl space-y-2.5 sm:mt-6">
          {range(intro + 1).map((i) => (
            <DarkSkeleton key={i} className={`h-4 ${i === intro ? "w-1/2 sm:hidden" : i === intro - 1 ? "w-full sm:w-4/5" : "w-full"}`} />
          ))}
        </div>
        <SkeletonStats dark className="mt-6" />
        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
          {actions.map((w, i) =>
            // the first is the white button, the others are the glass ones
            i === 0 ? (
              <Skeleton key={i} className={`h-10 w-full rounded-control ${w}`} />
            ) : (
              <DarkSkeleton key={i} className={`h-10 w-full rounded-control border border-white/15 ${w}`} />
            ),
          )}
        </div>
      </div>
    </div>
  );
}

/** Mirrors a row of Stat tiles (label and icon, number, hint); `dark` draws the translucent tiles inside the hero. */
export function SkeletonStats({ count = 4, dark = false, hint = true, className = "" }: { count?: number; dark?: boolean; hint?: boolean; className?: string }) {
  if (dark)
    return (
      <div className={`grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3 ${className}`}>
        {range(count).map((i) => (
          <div key={i} className="rounded-2xl border border-white/10 bg-white/[0.06] p-3.5 sm:p-4">
            <DarkSkeleton className="h-3 w-16" />
            <DarkSkeleton className="mt-3 h-6 w-14 sm:h-7" />
            {hint && <DarkSkeleton className="mt-3 h-3 w-24 max-w-full" />}
          </div>
        ))}
      </div>
    );
  return (
    <div className={`grid grid-cols-2 gap-3 lg:grid-cols-4 ${className}`}>
      {range(count).map((i) => (
        <div key={i} className="card flex flex-col p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-7 w-7 shrink-0 rounded-lg" />
          </div>
          <Skeleton className="mt-2 h-7 w-16" />
          {hint && <Skeleton className="mt-3.5 h-3 w-28 max-w-full" />}
        </div>
      ))}
    </div>
  );
}

const PILL_W = ["w-28", "w-24", "w-28", "w-36", "w-28", "w-32", "w-14", "w-28", "w-32", "w-32", "w-36", "w-24"];

/** Mirrors Pills: rounded tabs in one row that runs off the edge on phones, wrapping from sm up. */
export function SkeletonPills({ count = 6, widths = PILL_W }: { count?: number; widths?: string[] }) {
  return (
    <div className="-mx-4 flex gap-2 overflow-hidden px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
      {range(count).map((i) => (
        <Skeleton key={i} className={`h-9 shrink-0 rounded-full ${pick(widths, i)}`} />
      ))}
    </div>
  );
}

/** A row of chips. */
export function SkeletonChips({ widths = ["w-28", "w-20", "w-24"], className = "" }: { widths?: string[]; className?: string }) {
  return (
    <div className={`flex flex-wrap gap-1.5 ${className}`}>
      {widths.map((w, i) => (
        <Skeleton key={i} className={`h-6 rounded-full ${w}`} />
      ))}
    </div>
  );
}

/** A row of buttons (40px, or 32px when `small`). */
export function SkeletonButtons({ widths = ["w-32", "w-24"], small = false, className = "" }: { widths?: string[]; small?: boolean; className?: string }) {
  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      {widths.map((w, i) => (
        <Skeleton key={i} className={`${small ? "h-8 rounded-[10px]" : "h-10 rounded-control"} ${w}`} />
      ))}
    </div>
  );
}

/** Lines of body text; the last one is shorter. */
export function SkeletonText({ lines = 3, className = "" }: { lines?: number; className?: string }) {
  return (
    <div className={`space-y-2 ${className}`}>
      {range(lines).map((i) => (
        <Skeleton key={i} className={`h-3.5 ${lines > 1 && i === lines - 1 ? "w-3/5" : "w-full"}`} />
      ))}
    </div>
  );
}

const GRID_COLS = ["", "grid-cols-1", "grid-cols-2", "grid-cols-3", "grid-cols-4"];

/** A card's buttons as the real cards lay them out: rows of equal columns on phones, one wrapping line from sm up. */
function CardActions({ rows, widths }: { rows: number[]; widths: string[] }) {
  return (
    <div className="mt-4 space-y-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2 sm:space-y-0">
      {rows.map((n, r) => {
        const start = rows.slice(0, r).reduce((a, b) => a + b, 0);
        return (
          <div key={r} className={`grid gap-2 sm:contents ${GRID_COLS[n] ?? ""}`}>
            {range(n).map((i) => (
              <Skeleton key={i} className={`h-10 w-full rounded-control ${pick(widths, start + i)}`} />
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** MatchCard: logo, name and one-liner, score ring; role chips, why it fits, the founder strip, buttons. */
function MatchCardSkeleton() {
  return (
    <div className="card p-4 sm:p-5">
      <div className="flex items-start gap-3.5">
        <Skeleton className="h-11 w-11 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-5 w-36 max-w-full" />
            <Skeleton className="h-3 w-24" />
          </div>
          <Skeleton className="mt-2.5 h-3.5 w-full max-w-md" />
        </div>
        <Skeleton className="h-11 w-11 shrink-0 rounded-full" />
      </div>
      <SkeletonChips className="mt-3" widths={["w-44", "w-32", "w-20"]} />
      <SkeletonText lines={2} className="mt-3.5" />
      <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-canvas/60 px-3.5 py-3">
        <Skeleton className="h-4 w-4 rounded-md" />
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-3.5 w-40 max-w-full" />
        <Skeleton className="h-6 w-24 rounded-full" />
      </div>
      <CardActions rows={[1, 3]} widths={["sm:w-32", "sm:w-36", "sm:w-28", "sm:w-20"]} />
    </div>
  );
}

/** JobCard: logo, company line and job title, match pill (under the title on phones); chips, reasons, buttons. */
function JobCardSkeleton() {
  return (
    <div className="card p-4 sm:p-5">
      <div className="flex items-start gap-3.5">
        <Skeleton className="h-11 w-11 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <Skeleton className="mt-1 h-3.5 w-44 max-w-full" />
          <Skeleton className="mt-2.5 h-5 w-72 max-w-full" />
        </div>
        <Skeleton className="hidden h-7 w-16 shrink-0 rounded-full sm:block" />
      </div>
      <Skeleton className="mt-2 h-7 w-16 rounded-full sm:hidden" />
      <SkeletonChips className="mt-3" widths={["w-36", "w-20", "w-24", "w-28"]} />
      <Skeleton className="mt-3.5 h-3.5 w-4/5" />
      <CardActions rows={[2, 3]} widths={["sm:w-24", "sm:w-24", "sm:w-20", "sm:w-32", "sm:w-16"]} />
    </div>
  );
}

/** The phone card of the startups table: checkbox, logo, name and score ring, role, where, email badge. */
function CompactCardSkeleton() {
  return (
    <div className="card flex gap-3 p-3.5">
      <Skeleton className="mt-1 h-4 w-4 shrink-0 rounded" />
      <Skeleton className="h-9 w-9 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
        </div>
        <Skeleton className="mt-1 h-3.5 w-48 max-w-full" />
        <Skeleton className="mt-2 h-3 w-40 max-w-full" />
        <SkeletonChips className="mt-2.5" widths={["w-24"]} />
      </div>
    </div>
  );
}

const CARDS = { match: MatchCardSkeleton, job: JobCardSkeleton, compact: CompactCardSkeleton };

/** A list of cards shaped like MatchCard ("match"), JobCard ("job") or the startups phone card ("compact"). */
export function SkeletonCardList({ count = 3, variant = "match", className = "" }: { count?: number; variant?: keyof typeof CARDS; className?: string }) {
  const Card = CARDS[variant];
  return (
    <div className={`grid grid-cols-1 ${variant === "compact" ? "gap-2" : "gap-3"} ${className}`}>
      {range(count).map((i) => (
        <Card key={i} />
      ))}
    </div>
  );
}

/** Mirrors a data table: a header row and `rows` rows, with optional checkbox, score ring and company columns. */
export function SkeletonTable({
  rows = 5,
  cols = ["w-28", "w-20", "w-32", "w-16"],
  check = false,
  ring = false,
  lead = true,
  dense = false,
  framed = true,
  className = "",
}: {
  rows?: number;
  /** bar widths of the plain columns */
  cols?: string[];
  /** a checkbox column first */
  check?: boolean;
  /** a score-ring column */
  ring?: boolean;
  /** a wide company column (logo, name, one-liner, source) before the plain ones */
  lead?: boolean;
  /** short rows without side padding, for a small table inside a card */
  dense?: boolean;
  /** draw the table on its own card */
  framed?: boolean;
  className?: string;
}) {
  const row = (head: boolean, key: number) => (
    <div
      key={key}
      className={`flex ${dense ? "gap-4 py-2.5" : "gap-6 px-3 py-3"} ${head ? "items-center border-b border-line" : "items-start border-b border-line/70 last:border-0"}`}
    >
      {check && <div className="w-4 shrink-0">{!head && <Skeleton className="h-4 w-4 rounded" />}</div>}
      {ring && <div className="w-9 shrink-0">{head ? <Skeleton className="h-2.5 w-6" /> : <Skeleton className="h-9 w-9 rounded-full" />}</div>}
      {lead && (
        <div className="flex min-w-0 flex-[2] items-start gap-3">
          {head ? (
            <Skeleton className="h-2.5 w-16" />
          ) : (
            <>
              <Skeleton className="h-8 w-8 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1">
                <Skeleton className="h-4 w-32 max-w-full" />
                <Skeleton className="mt-2 h-3 w-full max-w-[14rem]" />
                <Skeleton className="mt-2 h-2.5 w-20" />
              </div>
            </>
          )}
        </div>
      )}
      {cols.map((w, i) => (
        <div key={i} className="min-w-0 flex-1">
          <Skeleton className={head ? "h-2.5 w-12 max-w-full" : `h-3.5 max-w-full ${w}`} />
        </div>
      ))}
    </div>
  );
  return (
    <div className={`${framed ? "card overflow-hidden" : ""} ${className}`}>
      {row(true, -1)}
      {range(rows).map((i) => row(false, i))}
    </div>
  );
}

/** One label and its input, or a taller text area when `area` is a height class (e.g. "h-28"). */
export function SkeletonField({ label = "w-28", area, className = "" }: { label?: string; area?: string; className?: string }) {
  return (
    <div className={className}>
      <Skeleton className={`mb-2.5 mt-1 h-3.5 max-w-full ${label}`} />
      <Skeleton className={`rounded-control ${area ?? "h-10"}`} />
    </div>
  );
}

/** A card heading: title bar and optional intro lines. */
function Heading({ title, intro = 0 }: { title: string; intro?: number }) {
  return (
    <div className="min-w-0 flex-1">
      <Skeleton className={`h-5 max-w-full ${title}`} />
      {intro > 0 && <SkeletonText lines={intro} className="mt-2.5 max-w-xl" />}
    </div>
  );
}

const LABEL_W = ["w-24", "w-32", "w-28", "w-36", "w-20", "w-32"];

/** Mirrors a form card: heading and intro, label + input pairs on a grid, a full-width text area, the save button. */
export function SkeletonForm({
  title = "w-48",
  intro = 1,
  fields = 4,
  grid = "sm:grid-cols-2",
  area,
  submit = "w-36",
  children,
  className = "",
}: {
  /** width of the heading, or false for none */
  title?: string | false;
  /** intro lines under the heading */
  intro?: number;
  fields?: number;
  /** column classes of the field grid */
  grid?: string;
  /** height class of a full-width text area after the fields, e.g. "h-24" */
  area?: string;
  /** width of the save button, or false for none */
  submit?: string | false;
  /** more of the form, drawn after the fields */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`card p-5 sm:p-6 ${className}`}>
      {title && <Heading title={title} intro={intro} />}
      <div className={`grid grid-cols-1 gap-3 ${grid} ${title ? "mt-5" : ""}`}>
        {range(fields).map((i) => (
          <SkeletonField key={i} label={pick(LABEL_W, i)} />
        ))}
        {area && <SkeletonField label="w-44" area={area} className="col-span-full" />}
      </div>
      {children}
      {submit && <Skeleton className={`mt-5 h-10 rounded-control ${submit}`} />}
    </div>
  );
}

/** Mirrors a titled card (Section, Card + h2): heading, intro lines, a link or button on the right, then content. */
export function SkeletonPanel({
  title = "w-40",
  intro = 0,
  aside,
  children,
  className = "",
}: {
  /** width of the heading */
  title?: string;
  /** intro lines under the heading */
  intro?: number;
  /** classes of the link or button on the right, e.g. "h-3 w-20" or "h-8 w-28 rounded-[10px]" */
  aside?: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`card p-5 sm:p-6 ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <Heading title={title} intro={intro} />
        {aside && <Skeleton className={`shrink-0 ${aside}`} />}
      </div>
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}

const ROW_W = ["w-36", "w-28", "w-40", "w-32"];

/** Mirrors a divided list (planned emails, replies, runs): a name and a detail line, a short value on the right. */
export function SkeletonRows({ rows = 4, aside = true, className = "" }: { rows?: number; aside?: boolean; className?: string }) {
  return (
    <div className={`divide-y divide-line ${className}`}>
      {range(rows).map((i) => (
        <div key={i} className="flex items-center justify-between gap-3 py-3">
          <div className="min-w-0 flex-1">
            <Skeleton className={`h-3.5 max-w-full ${pick(ROW_W, i)}`} />
            <Skeleton className="mt-2 h-3 w-24" />
          </div>
          {aside && <Skeleton className="h-3 w-16 shrink-0" />}
        </div>
      ))}
    </div>
  );
}

/** Mirrors DraftCard: company line with status chips, To/From/Subject fields, the body, resume row, buttons. */
export function SkeletonDraftCard({ check = false }: { check?: boolean }) {
  return (
    <div className="card p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        {check && <Skeleton className="h-4 w-4 rounded" />}
        <Skeleton className="h-7 w-7 rounded-xl" />
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-6 w-20 rounded-full" />
        <Skeleton className="h-6 w-24 rounded-full" />
        <Skeleton className="ml-auto h-3 w-28" />
      </div>
      <div className="mt-3 grid grid-cols-1 gap-2">
        {["w-6", "w-10", "w-12"].map((w, i) => (
          <div key={i} className="grid grid-cols-[3.5rem_1fr] items-center gap-2">
            <Skeleton className={`h-3 ${w}`} />
            <Skeleton className="h-10 rounded-control" />
          </div>
        ))}
        <Skeleton className="h-64 rounded-control sm:h-56" />
      </div>
      <div className="mt-3 flex flex-col gap-2 rounded-xl border border-line bg-canvas/60 px-3 py-2.5 sm:flex-row sm:items-center">
        <Skeleton className="h-4 w-56 max-w-full" />
        <Skeleton className="h-9 w-full rounded-control sm:ml-auto sm:w-52" />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {["w-28", "w-24", "w-16", "w-40", "w-24", "w-16"].map((w, i) => (
          <Skeleton key={i} className={`h-10 rounded-control ${w}`} />
        ))}
        <Skeleton className="ml-auto h-3 w-16" />
      </div>
    </div>
  );
}

const BAR_H = ["h-[30%]", "h-[55%]", "h-[20%]", "h-[70%]", "h-[45%]", "h-[85%]", "h-[35%]", "h-[60%]", "h-[25%]", "h-[75%]"];

/** Mirrors the emails-per-day card: heading and today's count, range switch and legend, then a bar chart. */
export function SkeletonChart({ bars = 20, className = "" }: { bars?: number; className?: string }) {
  return (
    <div className={`card p-5 sm:p-6 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Skeleton className="h-5 w-36" />
        <Skeleton className="h-3 w-36" />
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <Skeleton className="h-8 w-48 rounded-xl" />
        <div className="flex items-center gap-4">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-3 w-16" />
        </div>
      </div>
      {/* the plot keeps the real chart's 220px height and its axis margins */}
      <div className="relative mt-3 h-[220px]">
        <div className="absolute bottom-7 left-[34px] right-2 top-3 flex items-end gap-1 border-b border-line sm:gap-2">
          {range(bars).map((i) => (
            <Skeleton key={i} className={`flex-1 rounded-b-none rounded-t-[4px] ${pick(BAR_H, i * 3 + (i >> 2))}`} />
          ))}
        </div>
      </div>
    </div>
  );
}
