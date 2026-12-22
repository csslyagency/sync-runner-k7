"use client";

import { useEffect, useMemo, useRef, useState } from "react";

/**
 * Emails sent per day (first emails and follow-ups stacked), bucketed by the viewer's own day.
 * Hover or focus a day for its numbers; the table view lists every day.
 * Colours: the app's chart colours 1 and 2 (globals.css), checked for colour-blind readers in both themes.
 */

const FIRST = "var(--viz-1)";
const FOLLOW = "var(--viz-2)";
const INK = "var(--viz-ink)";
const INK_2 = "var(--viz-ink-2)";
const GRID = "var(--viz-grid)";
const AXIS = "var(--viz-axis)";
const RANGES = [7, 30, 60] as const;

type Day = { key: string; label: string; first: number; followup: number; replies: number };

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function niceMax(v: number): { max: number; step: number } {
  if (v <= 4) return { max: 4, step: 1 };
  const rough = v / 4;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= rough) ?? 10 * mag;
  return { max: Math.ceil(v / step) * step, step };
}

export function ActivityChart({ sent, replies }: { sent: { at: string; kind: "first" | "followup" }[]; replies: string[] }) {
  const [range, setRange] = useState<(typeof RANGES)[number]>(30);
  const [days, setDays] = useState<Day[] | null>(null); // made after mount: the viewer's own day boundaries
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const out: Day[] = [];
    const index = new Map<string, Day>();
    const today = new Date();
    for (let i = range - 1; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const day = { key: dayKey(d), label: d.toLocaleDateString(undefined, { day: "numeric", month: "short" }), first: 0, followup: 0, replies: 0 };
      out.push(day);
      index.set(day.key, day);
    }
    for (const s of sent) {
      const day = index.get(dayKey(new Date(s.at)));
      if (day) day[s.kind === "first" ? "first" : "followup"]++;
    }
    for (const r of replies) {
      const day = index.get(dayKey(new Date(r)));
      if (day) day.replies++;
    }
    setDays(out);
    setHover(null);
  }, [sent, replies, range]);

  const totals = useMemo(
    () => (days ?? []).reduce((a, d) => ({ first: a.first + d.first, followup: a.followup + d.followup, replies: a.replies + d.replies }), { first: 0, followup: 0, replies: 0 }),
    [days],
  );

  const H = 220;
  const pad = { top: 12, right: 8, bottom: 28, left: 34 };
  const plotW = Math.max(10, width - pad.left - pad.right);
  const plotH = H - pad.top - pad.bottom;
  const n = days?.length ?? range;
  const band = plotW / n;
  const barW = Math.max(3, Math.min(24, band - 2)); // capped, 2px gap between neighbours at the narrowest
  const peak = Math.max(1, ...(days ?? []).map((d) => d.first + d.followup));
  const { max, step } = niceMax(peak);
  const y = (v: number) => pad.top + plotH - (v / max) * plotH;
  const ticks: number[] = [];
  for (let v = 0; v <= max + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);
  const labelEvery = n <= 7 ? 1 : n <= 30 ? 7 : 14;

  // a column: square at the baseline, 4px rounded top, 2px surface gap between the two segments
  const column = (x: number, top: number, bottom: number, rounded: boolean, fill: string, key: string) => {
    const h = bottom - top;
    if (h <= 0) return null;
    const r = rounded ? Math.min(4, h, barW / 2) : 0;
    const d = r
      ? `M${x},${bottom} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${bottom} Z`
      : `M${x},${bottom} V${top} H${x + barW} V${bottom} Z`;
    return <path key={key} d={d} fill={fill} />;
  };

  const tip = hover !== null && days ? days[hover] : null;
  const tipLeft = hover !== null ? Math.min(Math.max(pad.left + hover * band + band / 2, 90), width - 90) : 0;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-line bg-canvas p-0.5" role="group" aria-label="Time range">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              aria-pressed={range === r}
              className={`rounded-[10px] px-3 py-1 text-xs font-medium transition ${range === r ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink"}`}
            >
              {r} days
            </button>
          ))}
        </div>
        <div className="flex items-center gap-4 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: FIRST }} />
            First emails · {totals.first}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: FOLLOW }} />
            Follow-ups · {totals.followup}
          </span>
          <span className="tabular-nums">Replies · {totals.replies}</span>
        </div>
      </div>

      <div ref={box} className="relative mt-3" onPointerLeave={() => setHover(null)}>
        {days ? (
          <svg width={width} height={H} className="max-w-full" role="img" aria-label={`Emails sent per day, last ${range} days: ${totals.first} first emails, ${totals.followup} follow-ups, ${totals.replies} replies`}>
            {ticks.map((v) => (
              <g key={v}>
                <line x1={pad.left} x2={width - pad.right} y1={y(v)} y2={y(v)} stroke={v === 0 ? AXIS : GRID} strokeWidth={1} shapeRendering="crispEdges" />
                <text x={pad.left - 8} y={y(v)} dy="0.32em" textAnchor="end" fontSize={11} fill={INK_2} style={{ fontVariantNumeric: "tabular-nums" }}>
                  {v}
                </text>
              </g>
            ))}
            {days.map((d, i) => {
              const x = pad.left + i * band + (band - barW) / 2;
              const base = y(0);
              const fTop = y(d.first);
              const gap = d.first > 0 && d.followup > 0 ? 2 : 0;
              const uTop = y(d.first + d.followup) - gap;
              return (
                <g key={d.key} opacity={hover === null || hover === i ? 1 : 0.55}>
                  {column(x, fTop, base, d.followup === 0, FIRST, "f")}
                  {column(x, uTop, fTop - gap, true, FOLLOW, "u")}
                  {i % labelEvery === (n - 1) % labelEvery && (
                    <text x={x + barW / 2} y={H - 8} textAnchor="middle" fontSize={11} fill={INK_2}>
                      {d.label}
                    </text>
                  )}
                  <rect
                    x={pad.left + i * band}
                    y={pad.top}
                    width={band}
                    height={plotH}
                    fill="transparent"
                    tabIndex={0}
                    role="button"
                    aria-label={`${d.label}: ${d.first} first emails, ${d.followup} follow-ups, ${d.replies} replies`}
                    onPointerEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                    style={{ outline: "none", cursor: "default" }}
                  />
                </g>
              );
            })}
          </svg>
        ) : (
          <div style={{ height: H }} />
        )}
        {tip && (
          <div
            className="pointer-events-none absolute top-0 z-10 min-w-[150px] -translate-x-1/2 rounded-xl border border-line bg-white px-3 py-2 text-xs shadow-lg"
            style={{ left: tipLeft }}
          >
            <p className="font-medium" style={{ color: INK_2 }}>
              {tip.label}
            </p>
            {[
              { v: tip.first, name: "first emails", color: FIRST },
              { v: tip.followup, name: "follow-ups", color: FOLLOW },
              { v: tip.replies, name: "replies", color: null },
            ].map((r) => (
              <p key={r.name} className="mt-1 flex items-center gap-2">
                {r.color ? <span className="h-0.5 w-3 rounded" style={{ background: r.color }} /> : <span className="w-3" />}
                <span className="font-semibold tabular-nums" style={{ color: INK }}>
                  {r.v}
                </span>
                <span style={{ color: INK_2 }}>{r.name}</span>
              </p>
            ))}
          </div>
        )}
      </div>

      {days && totals.first + totals.followup === 0 && <p className="mt-2 text-sm text-muted">Nothing sent in the last {range} days yet.</p>}

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-xs font-medium text-muted hover:text-ink">Show as a table</summary>
        <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-line">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-canvas text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Day</th>
                <th className="px-3 py-2 text-right font-medium">First emails</th>
                <th className="px-3 py-2 text-right font-medium">Follow-ups</th>
                <th className="px-3 py-2 text-right font-medium">Replies</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {[...(days ?? [])].reverse().map((d) => (
                <tr key={d.key} className="border-t border-line">
                  <td className="px-3 py-1.5">{d.label}</td>
                  <td className="px-3 py-1.5 text-right">{d.first}</td>
                  <td className="px-3 py-1.5 text-right">{d.followup}</td>
                  <td className="px-3 py-1.5 text-right">{d.replies}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
