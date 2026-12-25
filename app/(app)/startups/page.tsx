import { comparedNow } from "@/lib/freshness";
import { FilterForm } from "@/components/FilterForm";
import Link from "@/components/Link";
import { StartupsTable, type StartupRow } from "@/components/StartupsTable";
import { EmptyState, Icon, PageHeader, Pills } from "@/components/ui";
import { countMatches, matches, type MatchFilter } from "@/lib/queries";
import { sourceLabel } from "@/lib/sources";
import { truncate } from "@/lib/text";
import { requireUser } from "@/lib/session";

export const metadata = { title: "All startups" };

const FILTERS: { key: MatchFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "best", label: "Best matches" },
  { key: "new", label: "New today" },
  { key: "email", label: "Email known" },
  { key: "remote", label: "Remote, open to you" },
  { key: "home", label: "In your country" },
  { key: "visa", label: "Visa / relocation" },
  { key: "yc", label: "YC" },
  { key: "hn", label: "Hacker News" },
  { key: "boards", label: "Remote boards" },
  { key: "companyboards", label: "Careers pages" },
];
const PAGE = 50;

export default async function Startups({ searchParams }: { searchParams: Promise<{ f?: string; q?: string; p?: string }> }) {
  await requireUser(); // this person's own data only
  const sp = await searchParams;
  const filter = (FILTERS.find((f) => f.key === (sp.f === "india" ? "home" : sp.f))?.key ?? "all") as MatchFilter;
  const q = sp.q ?? "";
  const total = countMatches(filter, q);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const page = Math.min(pages, Math.max(1, Number(sp.p) || 1));
  const list = matches(filter, PAGE, q, (page - 1) * PAGE);
  const rows: StartupRow[] = list.map((m) => ({
    id: m.company.id,
    name: m.company.name,
    oneLiner: truncate(m.company.one_liner ?? "", 110),
    batch: m.company.batch,
    score: m.score,
    ai: m.company.ai_score !== null,
    role: truncate(m.job?.title ?? "—", 90),
    where: truncate([m.job?.remote, m.job?.visa].filter(Boolean).join(" · ") || m.job?.location || "—", 70),
    source: sourceLabel(m.job?.source),
    contact: m.recipient ? `${m.recipient.full_name} · ${m.recipient.email}` : m.people.filter((p) => p.is_founder).map((p) => p.full_name).join(", ") || "—",
    emailStatus: m.recipient?.email_status ?? "none",
    status: m.company.status,
    draftStatus: m.draft?.status ?? null,
  }));
  const qs = (extra: Record<string, string | number>) => {
    const u = new URLSearchParams({ f: filter, ...(q ? { q } : {}) });
    for (const [k, v] of Object.entries(extra)) u.set(k, String(v));
    return `/startups?${u.toString()}`;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="All startups"
        title={`${total.toLocaleString()} hiring startups`}
        subtitle="Everything collected, scored against your profile. Tick several and write emails in one go."
      />
      <div className="flex flex-col gap-3">
        <FilterForm action="/startups" className="relative">
          <input type="hidden" name="f" value={filter} />
          <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
          <input name="q" type="search" aria-label="Search companies, roles and stack" defaultValue={q} placeholder="Search companies, roles, stack…" className="input pl-10" />
        </FilterForm>
        <Pills items={FILTERS.map((f) => ({ key: f.key, label: f.label, href: `/startups?f=${f.key}${q ? `&q=${encodeURIComponent(q)}` : ""}` }))} active={filter} />
      </div>

      {rows.length === 0 ? (
        <EmptyState icon="search" title={comparedNow() ? "No startups match" : "Being sorted again"}>
          {comparedNow() ? "Try another filter or a shorter search." : "ColdDoor is sorting your jobs again by its present rules. They're back with the next update, within the hour."}
        </EmptyState>
      ) : (
        <StartupsTable rows={rows} />
      )}

      {pages > 1 && (
        <nav className="flex items-center justify-between gap-3" aria-label="Pages">
          {page > 1 ? (
            <Link className="btn" href={qs({ p: page - 1 })}>
              ← Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-sm text-muted">
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Link className="btn" href={qs({ p: page + 1 })}>
              Next →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
