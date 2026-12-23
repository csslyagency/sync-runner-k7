import type { ReactNode } from "react";

// Drawn here, not taken from ui.tsx: the top-level error page is part of every page's script, and
// would bring the whole icon set along a second time.
const DRAWING = {
  alert: "M12 3.5 2.5 20h19L12 3.5ZM12 10v4.5M12 17.3h.01",
  search: "m21 21-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z",
};

/** A page with one thing to say: it isn't here, or it couldn't be made. */
export function PageNotice({ icon, title, children, actions, note }: { icon: keyof typeof DRAWING; title: string; children: ReactNode; actions: ReactNode; note?: ReactNode }) {
  return (
    <div className="card mx-auto mt-4 flex max-w-xl flex-col items-center px-6 py-12 text-center sm:mt-10">
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-lg shadow-brand-500/30">
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d={DRAWING[icon]} />
        </svg>
      </span>
      <h1 className="mt-5 text-xl font-semibold tracking-tight text-ink">{title}</h1>
      <div className="mt-2 max-w-md space-y-2 text-[15px] leading-relaxed text-muted">{children}</div>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">{actions}</div>
      {note && <p className="mt-6 text-xs text-muted">{note}</p>}
    </div>
  );
}
