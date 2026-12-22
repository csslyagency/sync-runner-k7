import Link from "@/components/Link";
import { OpportunityCard } from "@/components/OpportunityCard";
import { PageHeader } from "@/components/ui";
import { CLASS_LABEL, FREELANCE_CLASSES, type OpportunityClass } from "@/lib/freelance/classify";
import { integratedSources, SOURCES } from "@/lib/freelance/sources";
import { listOpportunities, opportunityCounts, PAGE_SIZE, type OpportunityFilter } from "@/lib/freelance/store";
import { requireFreelance } from "@/lib/session";

export const metadata = { title: "Opportunities" };

const VIEWS: { id: OpportunityFilter["view"]; label: string }[] = [
  { id: "open", label: "To look at" },
  { id: "saved", label: "Saved" },
  { id: "applied", label: "Applied" },
  { id: "dismissed", label: "Not for me" },
];

type Search = { view?: string; cls?: string; source?: string; age?: string; page?: string };

export default async function OpportunitiesPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireFreelance();
  const sp = await searchParams;
  const counts = opportunityCounts();
  // the shared sources, and any this workspace reads with its own key (Google for Jobs) once it has listings
  const sources = [...integratedSources(), ...SOURCES.filter((s) => s.status !== "integrated" && counts.bySource[s.id])];
  const f: OpportunityFilter = {
    view: VIEWS.some((v) => v.id === sp.view) ? (sp.view as OpportunityFilter["view"]) : "open",
    cls: FREELANCE_CLASSES.includes(sp.cls as OpportunityClass) ? (sp.cls as OpportunityClass) : "",
    source: sources.some((s) => s.id === sp.source) ? sp.source! : "",
    age: sp.age === "all" ? "all" : "fresh",
    page: Math.max(1, Math.min(200, Number(sp.page) || 1)),
  };
  const { rows, total } = listOpportunities(f);
  const href = (patch: Partial<Record<keyof Search, string>>) => {
    const q = new URLSearchParams();
    const next = { view: f.view, cls: f.cls, source: f.source, age: f.age, ...patch } as Record<string, string>;
    for (const [k, v] of Object.entries(next)) if (v && !(k === "view" && v === "open") && !(k === "age" && v === "fresh") && !(k === "page" && v === "1")) q.set(k, v);
    const s = q.toString();
    return `/f/opportunities${s ? `?${s}` : ""}`;
  };
  const pill = (on: boolean) => `rounded-full border px-3 py-1 text-sm transition ${on ? "border-brand-200 bg-brand-50 font-medium text-brand-700" : "border-line bg-white text-muted hover:text-ink"}`;
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Freelance & Contractor"
        title="Opportunities"
        subtitle="Contract, freelance, part-time and consulting work from sources that allow it, checked through the day. Best fit for your business profile first."
      />
      <nav className="flex flex-wrap gap-2" aria-label="Which ones">
        {VIEWS.map((v) => (
          <Link key={v.id} href={href({ view: v.id, page: "1" })} className={pill(f.view === v.id)}>
            {v.label}
            {v.id === "saved" && counts.saved ? ` (${counts.saved})` : v.id === "applied" && counts.applied ? ` (${counts.applied})` : ""}
          </Link>
        ))}
      </nav>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Kind:</span>
        <Link href={href({ cls: "", page: "1" })} className={pill(!f.cls)}>
          All
        </Link>
        {FREELANCE_CLASSES.filter((c) => counts.byClass[c] || f.cls === c).map((c) => (
          <Link key={c} href={href({ cls: c, page: "1" })} className={pill(f.cls === c)}>
            {CLASS_LABEL[c]} {counts.byClass[c] ? `(${counts.byClass[c]})` : ""}
          </Link>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Source:</span>
        <Link href={href({ source: "", page: "1" })} className={pill(!f.source)}>
          All
        </Link>
        {sources.map((s) => (
          <Link key={s.id} href={href({ source: s.id, page: "1" })} className={pill(f.source === s.id)}>
            {s.name.replace(/ \(.*\)$/, "")} {counts.bySource[s.id] ? `(${counts.bySource[s.id]})` : ""}
          </Link>
        ))}
        {f.view === "open" && (
          <Link href={href({ age: f.age === "fresh" ? "all" : "fresh", page: "1" })} className="ml-auto text-sm font-medium text-brand-700 underline underline-offset-4">
            {f.age === "fresh" ? "Show older ones too (up to 30 days)" : "Only the last 3 days"}
          </Link>
        )}
      </div>
      {rows.length ? (
        <ul className="space-y-3">
          {rows.map((o) => (
            <OpportunityCard key={o.id} o={o} />
          ))}
        </ul>
      ) : (
        <div className="card p-6 text-sm text-muted">
          {counts.lastFound
            ? f.view === "open"
              ? f.age === "fresh"
                ? "Nothing posted in the last 3 days matches these filters. Try older ones, or another kind."
                : "Nothing matches these filters."
              : "None here yet."
            : "No opportunities yet. The sources are checked every hour; the first ones arrive within the hour of setting up this workspace."}
        </div>
      )}
      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between text-sm text-muted">
          <span>
            {Math.min(total, (f.page - 1) * PAGE_SIZE + 1)}–{Math.min(total, f.page * PAGE_SIZE)} of {total}
          </span>
          <span className="flex gap-2">
            {f.page > 1 && (
              <Link href={href({ page: String(f.page - 1) })} className="btn btn-sm">
                Newer
              </Link>
            )}
            {f.page * PAGE_SIZE < total && (
              <Link href={href({ page: String(f.page + 1) })} className="btn btn-sm">
                More
              </Link>
            )}
          </span>
        </div>
      )}
    </div>
  );
}
