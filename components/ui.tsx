import Link from "@/components/Link";
import type { ReactNode } from "react";

/** Small design system: icons, page header, cards, stats, empty states. Server-safe (no hooks). */

export type IconName =
  | "menu"
  | "chart"
  | "trend"
  | "keyboard"
  | "book"
  | "target"
  | "list"
  | "download"
  | "send"
  | "sparkles"
  | "search"
  | "user"
  | "settings"
  | "refresh"
  | "mail"
  | "check"
  | "x"
  | "external"
  | "bolt"
  | "link"
  | "file"
  | "clock"
  | "globe"
  | "shield"
  | "plus"
  | "logout"
  | "chevron"
  | "eye"
  | "eyeOff"
  | "bell"
  | "briefcase"
  | "pulse"
  | "sliders"
  | "alert";

const PATHS: Record<IconName, string> = {
  menu: "M4 6h16M4 12h16M4 18h16",
  pulse: "M3 12h4l3-8 4 16 3-8h4",
  sliders: "M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  alert: "M12 3.5 2.5 20h19L12 3.5ZM12 10v4.5M12 17.3h.01",
  chart: "M4 20h16M7 16v-5M12 16V6M17 16v-8",
  keyboard: "M3 6.5h18v11H3zM6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M8 14h8",
  trend: "M3 17l6-6 4 4 8-8M15 7h6v6",
  briefcase: "M4 8h16v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V8Zm5 0V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M4 13h16",
  book: "M4 5.5A2.5 2.5 0 0 1 6.5 3H12v16H6.5A2.5 2.5 0 0 0 4 21.5v-16Zm16 0A2.5 2.5 0 0 0 17.5 3H12v16h5.5a2.5 2.5 0 0 1 2.5 2.5v-16Z",
  target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-4a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-4a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z",
  download: "M12 4v11m0 0 4-4m-4 4-4-4M5 20h14",
  list: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  send: "M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z",
  sparkles: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3ZM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z",
  search: "m21 21-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z",
  user: "M20 21a8 8 0 1 0-16 0M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
  settings:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z",
  refresh: "M21 12a9 9 0 0 1-15.5 6.2M3 12a9 9 0 0 1 15.5-6.2M21 4v5h-5M3 20v-5h5",
  mail: "M3 6h18v12H3zM3 7l9 6 9-6",
  check: "M5 12.5l4.5 4.5L19 7.5",
  x: "M6 6l12 12M18 6 6 18",
  external: "M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5",
  bolt: "M13 2 4 14h7l-1 8 9-12h-7l1-8Z",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  file: "M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5Zm0 0v5h5M9 13h6M9 17h6",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v4.5l3 2",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3.5 9h17M3.5 15h17M12 3c2.5 2.4 3.6 5.4 3.6 9s-1.1 6.6-3.6 9c-2.5-2.4-3.6-5.4-3.6-9S9.5 5.4 12 3Z",
  shield: "M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3Zm-3 9 2 2 4-4",
  plus: "M12 5v14M5 12h14",
  logout: "M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3",
  chevron: "m9 6 6 6-6 6",
  eye: "M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7S2.5 12 2.5 12Zm9.5 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  bell: "M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0",
  eyeOff: "M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10 10 0 0 1 12 5c6 0 9.5 7 9.5 7a16.9 16.9 0 0 1-3 3.9M6.6 6.6C4 8.3 2.5 12 2.5 12S6 19 12 19c1.6 0 3-.4 4.3-1",
};

/** The loading wheel used everywhere: a ring with a fading comet tail, sized to the text (1em). */
export function Spinner({ className = "" }: { className?: string }) {
  return <span className={`spinner ${className}`} aria-hidden />;
}

/** A shimmering placeholder block, shaped by its classes (height, width, radius). */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden />;
}

export function Icon({ name, className = "h-4 w-4" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: string; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="rise flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && (
          <span className="eyebrow">
            <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
            {eyebrow}
          </span>
        )}
        <h1 className="mt-3 text-[26px] font-semibold leading-tight tracking-tight text-ink sm:text-[32px]">{title}</h1>
        {subtitle && <p className="mt-2 max-w-2xl text-[16px] leading-relaxed text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ children, className = "", as: Tag = "section" }: { children: ReactNode; className?: string; as?: "section" | "article" | "div" }) {
  return <Tag className={`card ${className}`}>{children}</Tag>;
}

export function Stat({
  label,
  value,
  hint,
  tone = "default",
  href,
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: "default" | "brand" | "good" | "warn";
  href?: string;
  icon?: IconName;
}) {
  const toneCls = { default: "text-ink", brand: "text-brand-600", good: "text-emerald-600", warn: "text-amber-600" }[tone];
  const iconCls = { default: "bg-stone-100 text-stone-600", brand: "bg-brand-50 text-brand-600", good: "bg-emerald-50 text-emerald-600", warn: "bg-amber-50 text-amber-600" }[tone];
  const inner = (
    <div className={`card flex h-full flex-col p-4 sm:p-5 ${href ? "card-hover" : ""}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[14px] font-medium text-muted">{label}</p>
        {icon && (
          <span className={`grid h-7 w-7 place-items-center rounded-lg ${iconCls}`}>
            <Icon name={icon} className="h-3.5 w-3.5" />
          </span>
        )}
      </div>
      <p className={`mt-2 text-[28px] font-semibold leading-none tracking-tight tabular-nums ${toneCls}`}>{value}</p>
      {hint && <p className="mt-2 text-xs text-faint">{hint}</p>}
    </div>
  );
  return href ? (
    <Link href={href} className="block h-full">
      {inner}
    </Link>
  ) : (
    inner
  );
}

/** How much of a limit is used: green, amber from 60%, red from 85%, always with the numbers. */
export function Meter({ label, used, limit, fmt = (n) => n.toLocaleString() }: { label: string; used: number; limit: number; fmt?: (n: number) => string }) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const tone = pct >= 85 ? "bg-red-500" : pct >= 60 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className="rounded-xl bg-canvas p-3">
      <div className="flex justify-between gap-2 text-[12px] text-muted">
        <span>{label}</span>
        <span className="tabular-nums">{pct}%</span>
      </div>
      <p className="mt-0.5 text-sm font-medium tabular-nums">
        {fmt(used)} <span className="font-normal text-muted">of {fmt(limit)}</span>
      </p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function EmptyState({ icon = "sparkles", title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center px-6 py-14 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-lg shadow-brand-500/30">
        <Icon name={icon} className="h-6 w-6" />
      </span>
      <h2 className="mt-5 text-base font-semibold text-ink">{title}</h2>
      {children && <div className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{children}</div>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function Pills({ items, active }: { items: { key: string; label: string; href: string; count?: number }[]; active: string }) {
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
      {items.map((it) => (
        <Link
          key={it.key}
          href={it.href}
          className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-4 text-[14px] font-medium transition ${
            active === it.key ? "border-transparent bg-ink text-white shadow-md shadow-ink/20" : "border-line bg-white text-muted hover:-translate-y-px hover:border-brand-200 hover:text-ink hover:shadow-[0_6px_14px_-8px_rgba(46,31,140,0.25)]"
          }`}
        >
          {it.label}
          {it.count !== undefined && (
            <span className={`rounded-full px-1.5 text-[12px] font-semibold tabular-nums ${active === it.key ? "bg-white/15 text-white" : "bg-canvas text-faint"}`}>
              {it.count.toLocaleString()}
            </span>
          )}
        </Link>
      ))}
    </div>
  );
}

export function Section({ title, description, children, aside }: { title: string; description?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-ink">{title}</h2>
          {description && <p className="mt-1 text-sm leading-relaxed text-muted">{description}</p>}
        </div>
        {aside}
      </div>
      <div className="mt-5">{children}</div>
    </Card>
  );
}

export function Dot({ ok, label, dark }: { ok: boolean; label: string; dark?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2 text-xs ${dark ? "text-white/70" : "text-muted"}`}>
      <span className={`h-2 w-2 rounded-full ${ok ? "bg-emerald-400 shadow-[0_0_0_3px_rgba(52,211,153,0.18)]" : dark ? "bg-white/25" : "bg-stone-300"}`} />
      {label}
    </span>
  );
}

const AVATAR_TONES = [
  "from-violet-500 to-indigo-600",
  "from-sky-500 to-blue-600",
  "from-emerald-500 to-teal-600",
  "from-amber-500 to-orange-600",
  "from-rose-500 to-pink-600",
  "from-fuchsia-500 to-purple-600",
  "from-cyan-500 to-sky-600",
  "from-lime-500 to-green-600",
];

/** A company's initials on a colour picked from its name (same company, same colour). */
export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const clean = name.replace(/\(.*?\)|,?\s+(inc|llc|ltd|limited|pvt|private|technologies|labs)\.?$/gi, "").trim() || name;
  const words = clean.split(/\s+/).filter(Boolean);
  const initials = (words.length > 1 ? words[0][0] + words[1][0] : clean.slice(0, 2)).toUpperCase();
  let h = 0;
  for (const c of clean) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-xl bg-gradient-to-br font-semibold text-white shadow-sm ${AVATAR_TONES[h % AVATAR_TONES.length]}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
      aria-hidden
    >
      {initials}
    </span>
  );
}
