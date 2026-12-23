"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";

/**
 * Columns, one series or several stacked, for every chart that counts things per day, week or kind: a scale
 * with round numbers, a legend when there's more than one series, each column's numbers on hover, touch or
 * with the arrow keys, and the same numbers as a table.
 * Colours: the app's chart colours in order (globals.css), checked for colour-blind readers in both themes.
 */
export interface Column {
  key: string;
  /** under the column */
  label: string;
  /** its whole name, where there's room (default: the label) */
  name?: string;
  /** one number per series */
  parts: number[];
  /** a number that belongs to it but isn't drawn */
  aside?: number;
}

const COLORS = ["var(--viz-1)", "var(--viz-2)", "var(--viz-3)", "var(--viz-4)"];
const H = 220;
const PAD = { top: 12, right: 8, bottom: 28, left: 34 };

function scale(peak: number): { max: number; ticks: number[] } {
  const rough = Math.max(peak, 4) / 4;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= rough && Number.isInteger(s)) ?? 10 * mag;
  const max = Math.ceil(Math.max(peak, 4) / step) * step;
  return { max, ticks: Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step) };
}

const n = (v: number) => v.toLocaleString("en");

export function Columns({
  columns,
  series,
  aside,
  what,
  head,
  every = 1,
}: {
  /** null while they're being worked out: the space is kept */
  columns: Column[] | null;
  series: string[];
  /** what the number that isn't drawn is called */
  aside?: string;
  /** the chart in a sentence, for who can't see it */
  what: string;
  /** what a column stands for, over the table's first column */
  head: string;
  /** a label under every n-th column, counted from the last */
  every?: number;
}) {
  const [width, setWidth] = useState(640);
  const [at, setAt] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const list = columns ?? [];
  const count = list.length;
  const now = at !== null && at < count ? at : null;
  const plotW = Math.max(10, width - PAD.left - PAD.right);
  const plotH = H - PAD.top - PAD.bottom;
  const band = plotW / Math.max(1, count);
  const barW = Math.max(3, Math.min(24, band - 2)); // capped, and always 2px between neighbours
  const { max, ticks } = scale(Math.max(0, ...list.map((c) => c.parts.reduce((a, b) => a + b, 0))));
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const totals = series.map((_, i) => list.reduce((sum, c) => sum + c.parts[i], 0));
  const asides = list.reduce((sum, c) => sum + (c.aside ?? 0), 0);

  const key = (e: KeyboardEvent) => {
    if (!count) return;
    const last = count - 1;
    const to = { ArrowRight: Math.min(last, (now ?? -1) + 1), ArrowLeft: Math.max(0, (now ?? count) - 1), Home: 0, End: last }[e.key];
    if (to !== undefined) {
      e.preventDefault();
      setAt(to);
    } else if (e.key === "Escape") setAt(null);
  };

  // square at the baseline, a 4px round top on the topmost part, a 2px gap between parts
  const drawn = (c: Column, x: number) => {
    const top = c.parts.findLastIndex((v) => v > 0);
    let sum = 0;
    return c.parts.map((v, i) => {
      const from = y(sum) - (sum > 0 ? 2 : 0);
      sum += v;
      const to = y(sum);
      const h = from - to;
      if (v <= 0 || h <= 0) return null;
      const r = i === top ? Math.min(4, h, barW / 2) : 0;
      return (
        <path
          key={i}
          fill={COLORS[i % COLORS.length]}
          d={r ? `M${x},${from} V${to + r} Q${x},${to} ${x + r},${to} H${x + barW - r} Q${x + barW},${to} ${x + barW},${to + r} V${from} Z` : `M${x},${from} V${to} H${x + barW} V${from} Z`}
        />
      );
    });
  };

  const tip = now === null ? null : list[now];
  /** a label under the first or last column keeps its letters inside the picture (about 6 px each) */
  const inside = (x: number, label: string) => Math.max(label.length * 3.2, Math.min(width - label.length * 3.2, x));
  const spoken = tip && `${tip.name ?? tip.label}: ${[...series.map((s, i) => `${n(tip.parts[i])} ${s.toLowerCase()}`), ...(aside ? [`${n(tip.aside ?? 0)} ${aside.toLowerCase()}`] : [])].join(", ")}`;
  return (
    <div>
      {(series.length > 1 || aside) && (
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
          {series.map((s, i) => (
            <li key={s} className="inline-flex items-center gap-1.5 tabular-nums">
              <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: COLORS[i % COLORS.length] }} aria-hidden />
              {s} · {n(totals[i])}
            </li>
          ))}
          {aside && (
            <li className="tabular-nums">
              {aside} · {n(asides)}
            </li>
          )}
        </ul>
      )}
      <div
        ref={box}
        className="relative mt-3 rounded-xl"
        style={{ minHeight: H }}
        role="group"
        aria-label={`${what}${count ? " Use the arrow keys to go through it." : ""}`}
        tabIndex={count ? 0 : undefined}
        onKeyDown={key}
        onBlur={() => setAt(null)}
        onPointerLeave={() => setAt(null)}
      >
        {columns && (
          <svg width={width} height={H} className="block max-w-full" aria-hidden>
            {ticks.map((v) => (
              <g key={v}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} stroke={v === 0 ? "var(--viz-axis)" : "var(--viz-grid)"} strokeWidth={1} shapeRendering="crispEdges" />
                <text x={PAD.left - 8} y={y(v)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--viz-ink-2)" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {n(v)}
                </text>
              </g>
            ))}
            {list.map((c, i) => (
              <g key={c.key} opacity={now === null || now === i ? 1 : 0.55}>
                {drawn(c, PAD.left + i * band + (band - barW) / 2)}
                {(count - 1 - i) % every === 0 && (
                  <text x={inside(PAD.left + i * band + band / 2, c.label)} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--viz-ink-2)">
                    {c.label}
                  </text>
                )}
                <rect x={PAD.left + i * band} y={PAD.top} width={band} height={plotH} fill="transparent" onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)} />
              </g>
            ))}
          </svg>
        )}
        {tip && (
          <div
            className="pointer-events-none absolute top-0 z-10 min-w-[150px] -translate-x-1/2 rounded-xl border border-line bg-white px-3 py-2 text-xs shadow-lg"
            style={{ left: Math.min(Math.max(PAD.left + now! * band + band / 2, 90), width - 90) }}
          >
            <p className="font-medium text-muted">{tip.name ?? tip.label}</p>
            {[...series.map((s, i) => ({ name: s, v: tip.parts[i], color: COLORS[i % COLORS.length] })), ...(aside ? [{ name: aside, v: tip.aside ?? 0, color: "" }] : [])].map((r) => (
              <p key={r.name} className="mt-1 flex items-center gap-2 text-muted">
                <span className="h-0.5 w-3 rounded" style={r.color ? { backgroundColor: r.color } : undefined} />
                <span className="font-semibold tabular-nums text-ink">{n(r.v)}</span>
                {r.name.toLowerCase()}
              </p>
            ))}
          </div>
        )}
        <p className="sr-only" aria-live="polite">
          {spoken}
        </p>
      </div>
      <details className="mt-3 text-sm">
        <summary className="w-fit cursor-pointer py-1 text-xs font-medium text-muted hover:text-ink">Show as a table</summary>
        <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-line">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-canvas text-muted">
              <tr>
                {[head, ...series, ...(aside ? [aside] : [])].map((h, i) => (
                  <th key={h} scope="col" className={`px-3 py-2 font-medium ${i ? "text-right" : ""}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {(every > 1 ? [...list].reverse() : list).map((c) => (
                <tr key={c.key} className="border-t border-line">
                  <th scope="row" className="px-3 py-1.5 font-normal">
                    {c.name ?? c.label}
                  </th>
                  {[...c.parts, ...(aside ? [c.aside ?? 0] : [])].map((v, i) => (
                    <td key={i} className="px-3 py-1.5 text-right">
                      {n(v)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/** The buttons that pick how far back a chart looks. */
export function Ranges<T extends string | number>({ items, now, pick }: { items: readonly { id: T; label: string }[]; now: T; pick: (id: T) => void }) {
  return (
    <div className="inline-flex rounded-xl border border-line bg-canvas p-0.5" role="group" aria-label="How far back">
      {items.map((r) => (
        <button
          key={r.id}
          type="button"
          onClick={() => pick(r.id)}
          aria-pressed={now === r.id}
          className={`rounded-[10px] px-3 py-1 text-xs font-medium transition ${now === r.id ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink"}`}
        >
          {r.label}
        </button>
      ))}
    </div>
  );
}
