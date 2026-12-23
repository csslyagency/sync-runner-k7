import { useId } from "react";

/**
 * The ColdDoor mark: a door left ajar on a violet-to-ice tile, with cool light coming through.
 * `size` is the tile's edge in px.
 */
export function LogoMark({ size = 36, className = "" }: { size?: number; className?: string }) {
  const light = useId(); // the menu and the phone's top bar each have one
  return (
    <span
      className={`relative grid shrink-0 place-items-center overflow-hidden bg-[linear-gradient(135deg,#9a8bff_0%,#5b42f3_48%,#2563eb_78%,#22d3ee_100%)] shadow-[0_10px_28px_-10px_rgba(91,66,243,0.75)] ${className}`}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.3) }}
    >
      <svg viewBox="0 0 24 24" width={Math.round(size * 0.62)} height={Math.round(size * 0.62)} aria-hidden>
        <defs>
          <linearGradient id={light} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ecfeff" />
            <stop offset="1" stopColor="#67e8f9" />
          </linearGradient>
        </defs>
        <rect x="6.5" y="3.5" width="11" height="17" rx="1.4" fill={`url(#${light})`} />
        <path d="M6.5 3.6 13.4 2.4V21.6L6.5 20.4Z" fill="#fff" />
        <circle cx="11.7" cy="12.4" r="0.95" fill="#4a33d4" />
        <path d="M4 21.3h16" stroke="#fff" strokeOpacity="0.75" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
      <span className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-white/25" />
    </span>
  );
}

/** Mark and name together. */
export function Logo({ size = 36, dark = false, className = "" }: { size?: number; dark?: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoMark size={size} />
      <span className={`font-semibold tracking-tight ${dark ? "text-white" : "text-ink"}`} style={{ fontSize: Math.max(16, Math.round(size * 0.5)) }}>
        Cold<span className={dark ? "text-[#a5f3fc]" : "text-brand-600"}>Door</span>
      </span>
    </span>
  );
}
