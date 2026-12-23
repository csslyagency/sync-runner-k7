"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import type { RunLine } from "@/lib/health";
import { minutes, RUN_WORDS, took } from "@/lib/health-words";
import { Icon, Spinner } from "./ui";
import { useInBrowser } from "./useInBrowser";

/** Reads the page again when asked, and once a minute while it's on screen (never in the background). */
export function KeepFresh() {
  const router = useRouter();
  const [pending, start] = useTransition();
  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) start(() => router.refresh());
    }, 60_000);
    return () => clearInterval(t);
  }, [router]);
  return (
    <button type="button" className="btn btn-sm" onClick={() => start(() => router.refresh())} aria-busy={pending || undefined}>
      {pending ? <Spinner /> : <Icon name="refresh" />} Refresh
    </button>
  );
}

/** "23:08", with the day only when that isn't today. */
export function ShortWhen({ iso }: { iso: string }) {
  const ready = useInBrowser();
  if (!ready) return <span>…</span>;
  const d = new Date(iso);
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return (
    <time dateTime={iso} title={d.toLocaleString()} className="tabular-nums">
      {d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString(undefined, { weekday: "short" })} ${time}`}
    </time>
  );
}

const DAY = 1440;
const bad = (r: Pick<RunLine, "status">) => r.status === "failed" || r.status === "cut off";

/** A round top for the scale: the target always fits, and the ticks are whole hours once gaps are long. */
function scale(peak: number): { max: number; step: number } {
  const step = [5, 10, 20, 30, 60, 120, 180, 240, 360, 480, 720].find((s) => peak / s <= 4) ?? 1440;
  return { max: Math.max(1, Math.ceil(peak / step)) * step, step };
}

interface Column {
  key: string;
  /** minutes before now */
  ago: number;
  gap: number;
  run: RunLine | null;
}

/**
 * Minutes between checks over the last 24 hours, against how often they're meant to run: even, short
 * columns are healthy, a tall one is a hole. Times are the reader's own (drawn once in the browser).
 */
export function GapsChart({ runs, everyMinutes }: { runs: RunLine[]; everyMinutes: number }) {
  const [now, setNow] = useState<number | null>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setNow(Date.now()), [runs]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const H = 200;
  const pad = { top: 22, right: 6, bottom: 26, left: 44 };
  const plotW = width - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const columns: Column[] = [];
  if (now !== null) {
    for (const r of runs) if (r.gapMin !== null) columns.push({ key: String(r.id), ago: (now - Date.parse(r.at)) / 60_000, gap: r.gapMin, run: r });
    // since the last one began: the hole that's open now
    if (runs[0]) columns.unshift({ key: "now", ago: 0, gap: Math.max(0, Math.round((now - Date.parse(runs[0].at)) / 60_000)), run: null });
  }
  const { max, step } = scale(Math.max(everyMinutes * 2, ...columns.map((c) => c.gap)));
  const x = (ago: number) => pad.left + plotW * (1 - Math.min(DAY, Math.max(0, ago)) / DAY);
  const y = (v: number) => pad.top + plotH * (1 - v / max);
  const barW = Math.max(3, Math.min(14, (plotW / DAY) * Math.max(12, everyMinutes) - 2));
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  const clock = (ago: number) => new Date((now ?? 0) - ago * 60_000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  const inTime = [...columns].sort((a, b) => b.ago - a.ago); // oldest first, as they stand from left to right
  const tip = columns.find((c) => c.key === hover) ?? null;
  const at = tip ? x(tip.ago) : 0;
  const beside = at > width / 2 ? { right: width - at + 14 } : { left: at + 14 };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: "var(--viz-1)" }} /> Worked
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: "var(--viz-critical)" }} />
          <Icon name="alert" className="h-3.5 w-3.5" /> Failed or cut off
        </span>
      </div>
      <div
        ref={box}
        className="relative mt-2 rounded-xl"
        role="group"
        tabIndex={now === null ? undefined : 0}
        aria-label={`Minutes between checks over the last 24 hours, meant to be every ${everyMinutes} minutes. ${runs.length} checks. Use the arrow keys to go through them; the table below has every number.`}
        onKeyDown={(e) => {
          const i = inTime.findIndex((c) => c.key === hover);
          const to = { ArrowRight: Math.min(inTime.length - 1, i + 1), ArrowLeft: i < 0 ? inTime.length - 1 : Math.max(0, i - 1), Home: 0, End: inTime.length - 1 }[e.key];
          if (e.key === "Escape") setHover(null);
          if (to === undefined || !inTime[to]) return;
          e.preventDefault();
          setHover(inTime[to].key);
        }}
        onBlur={() => setHover(null)}
        onPointerLeave={() => setHover(null)}
      >
        {now === null ? (
          <div style={{ height: H }} />
        ) : (
          <svg width={width} height={H} className="max-w-full" aria-hidden>
            {ticks.map((v) => (
              <g key={v}>
                <line x1={pad.left} x2={width - pad.right} y1={y(v)} y2={y(v)} stroke={v === 0 ? "var(--viz-axis)" : "var(--viz-grid)"} strokeWidth={1} shapeRendering="crispEdges" />
                <text x={pad.left - 8} y={y(v)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--viz-ink-2)" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {v >= 60 && step >= 60 ? `${v / 60} h` : v === 0 ? "0" : `${v} min`}
                </text>
              </g>
            ))}
            {[24, 18, 12, 6, 0].map((h) => (
              <text key={h} x={x(h * 60)} y={H - 8} textAnchor={h === 24 ? "start" : h === 0 ? "end" : "middle"} fontSize={11} fill="var(--viz-ink-2)">
                {h === 0 ? "now" : clock(h * 60)}
              </text>
            ))}
            {columns.map((c) => {
              const cx = Math.min(width - pad.right - barW, Math.max(pad.left, x(c.ago) - barW / 2));
              const top = Math.min(y(c.gap), y(0) - 2);
              const r = Math.min(4, barW / 2, y(0) - top);
              return (
                <g key={c.key} opacity={hover === null || hover === c.key ? (c.run ? 1 : 0.45) : 0.35}>
                  <path
                    d={`M${cx},${y(0)} V${top + r} Q${cx},${top} ${cx + r},${top} H${cx + barW - r} Q${cx + barW},${top} ${cx + barW},${top + r} V${y(0)} Z`}
                    fill={c.run && bad(c.run) ? "var(--viz-critical)" : "var(--viz-1)"}
                  />
                </g>
              );
            })}
            {/* over the bars: how often it's meant to run */}
            <line x1={pad.left} x2={width - pad.right} y1={y(everyMinutes)} y2={y(everyMinutes)} stroke="var(--viz-ink-2)" strokeWidth={1.5} strokeDasharray="6 4" />
            <text x={width - pad.right} y={pad.top - 9} textAnchor="end" fontSize={11} fill="var(--viz-ink-2)">
              Dashed: meant every {everyMinutes} min
            </text>
            {columns.map((c) => (
              <rect
                key={c.key}
                x={x(c.ago) - Math.max(12, barW) / 2}
                y={pad.top}
                width={Math.max(12, barW)}
                height={plotH}
                fill="transparent"
                onPointerEnter={() => setHover(c.key)}
                onPointerDown={() => setHover(c.key)}
              />
            ))}
          </svg>
        )}
        {tip && (
          <div className="pointer-events-none absolute top-2 z-10 w-max max-w-[190px] rounded-xl border border-line bg-white px-3 py-2 text-xs shadow-lg" style={beside}>
            <p className="font-semibold tabular-nums text-ink">{minutes(tip.gap)}</p>
            <p className="text-muted">{tip.run ? `after the one before, at ${clock(tip.ago)}` : "since the last one began"}</p>
            {tip.run && (
              <p className="mt-1 text-muted">
                {RUN_WORDS[tip.run.status]}
                {tip.run.ms !== null && ` in ${took(tip.run.ms)}`}
              </p>
            )}
          </div>
        )}
        <p className="sr-only" aria-live="polite">
          {tip && (tip.run ? `${clock(tip.ago)}: ${minutes(tip.gap)} after the one before, ${RUN_WORDS[tip.run.status]}` : `${minutes(tip.gap)} since the last one began`)}
        </p>
      </div>
    </div>
  );
}
