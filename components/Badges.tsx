import type { DraftStatus, EmailStatus } from "@/lib/types";

const EMAIL: Record<EmailStatus, { label: string; cls: string; title: string }> = {
  public: { label: "From their post", cls: "bg-emerald-50 text-emerald-700 border-emerald-200", title: "Written in their own job post, offered for applications" },
  site: { label: "On their site", cls: "bg-sky-50 text-sky-700 border-sky-200", title: "Printed on the company's website" },
  verified: { label: "Verified", cls: "bg-emerald-50 text-emerald-700 border-emerald-200", title: "Confirmed (entered by you)" },
  guess: { label: "Guessed", cls: "bg-amber-50 text-amber-700 border-amber-200", title: "first@domain pattern, not verified" },
  none: { label: "No email yet", cls: "bg-stone-50 text-stone-500 border-stone-200", title: "Use LinkedIn / X or the Apply link" },
};

export function EmailBadge({ status }: { status: EmailStatus }) {
  const e = EMAIL[status] ?? EMAIL.none;
  return (
    <span className={`chip ${e.cls}`} title={e.title}>
      {e.label}
    </span>
  );
}

const STATUS: Record<DraftStatus, { cls: string; label: string }> = {
  draft: { cls: "bg-stone-100 text-stone-700 border-stone-200", label: "To review" },
  approved: { cls: "bg-brand-50 text-brand-700 border-brand-200", label: "Approved" },
  sending: { cls: "bg-brand-50 text-brand-700 border-brand-200", label: "Sending" },
  scheduled: { cls: "bg-sky-50 text-sky-700 border-sky-200", label: "Scheduled" },
  sent: { cls: "bg-emerald-50 text-emerald-700 border-emerald-200", label: "Sent" },
  failed: { cls: "bg-red-50 text-red-700 border-red-200", label: "Failed" },
  skipped: { cls: "bg-stone-50 text-stone-400 border-stone-200", label: "Skipped" },
  replied: { cls: "bg-teal-50 text-teal-700 border-teal-200", label: "Replied" },
  interview: { cls: "bg-violet-50 text-violet-700 border-violet-200", label: "Interview" },
  closed: { cls: "bg-stone-100 text-stone-500 border-stone-200", label: "Closed" },
};

const UNSURE = { cls: "bg-amber-50 text-amber-800 border-amber-200", label: "Not sure it went out" };

export function StatusPill({ status, unsure = false }: { status: DraftStatus; unsure?: boolean }) {
  const s = unsure ? UNSURE : (STATUS[status] ?? STATUS.draft);
  return <span className={`chip ${s.cls}`}>{s.label}</span>;
}

/** Fit score as a small ring: green from 75, amber from 55. */
export function ScoreBadge({ score, ai, size = 44 }: { score: number | null; ai?: boolean; size?: number }) {
  if (score === null || score === undefined) return null;
  const color = score >= 75 ? "#10b981" : score >= 55 ? "#f59e0b" : "#a8a29e";
  const r = 18;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }} title={ai ? "AI fit score" : "Rule-based fit score"}>
      <svg viewBox="0 0 44 44" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="22" cy="22" r={r} fill="none" stroke="#efedf5" strokeWidth="4" />
        <circle cx="22" cy="22" r={r} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${(c * Math.min(100, score)) / 100} ${c}`} />
      </svg>
      <span className="text-[14px] font-bold tabular-nums text-ink">{score}</span>
      {ai && <span className="absolute -bottom-1 rounded-full bg-brand-600 px-1 text-[9px] font-bold leading-[12px] text-white">AI</span>}
    </span>
  );
}
