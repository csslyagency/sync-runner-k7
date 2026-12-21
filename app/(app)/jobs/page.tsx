import Link from "@/components/Link";
import { FilterForm } from "@/components/FilterForm";
import { JobCard } from "@/components/JobCard";
import { EmptyState, Icon, PageHeader, Pills } from "@/components/ui";
import { jobTabCounts, JOBS_PAGE, listJobs, sourceBreakdown, type JobFilters, type JobTab } from "@/lib/jobs";
import { ATS_SOURCE_LIST, BOARD_SOURCES, sourceLabel } from "@/lib/sources";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Jobs" };

type SP = Record<string, string | undefined>;

const WHERE = [
  ["", "Location: any"],
  ["india", "India (any city)"],
  ["remote", "Remote, open to India"],
  ["bengaluru", "Bengaluru"],
  ["hyderabad", "Hyderabad"],
  ["pune", "Pune"],
  ["mumbai", "Mumbai"],
  ["delhi", "Delhi NCR"],
  ["chennai", "Chennai"],
  ["abroad", "Abroad (on-site)"],
];
const MODE = [
  ["", "Work mode: any"],
  ["remote", "Remote"],
  ["hybrid", "Hybrid"],
  ["onsite", "On-site"],
];
const EXP = [
  ["", "Experience: any"],
  ["0", "Fresher / new grad"],
  ["2", "Up to 2 years"],
  ["3", "Up to 3 years"],
  ["5", "Up to 5 years"],
];
const DAYS = [
  ["", "Posted: any time"],
  ["0.0417", "Posted in the last hour"],
  ["0.25", "Last 6 hours"],
  ["1", "Last 24 hours"],
  ["3", "Last 3 days"],
  ["7", "Last 7 days"],
  ["30", "Last 30 days"],
];
const ADDED = [
  ["", "Added: any time"],
  ["latest", "In the latest refresh"],
  ["1", "Added in the last 24 hours"],
  ["3", "Last 3 days"],
  ["7", "Last 7 days"],
];
const MIN = [
  ["0", "Match: any"],
  ["50", "50%+ match"],
  ["65", "65%+ match"],
  ["80", "80%+ match"],
];

function parse(sp: SP): JobFilters {
  const tab = (["all", "saved", "applied"].includes(sp.tab ?? "") ? sp.tab : "all") as JobTab;
  return {
    tab,
    q: sp.q ?? "",
    where: sp.where ?? "",
    mode: sp.mode ?? "",
    exp: sp.exp !== undefined && sp.exp !== "" ? Number(sp.exp) : null,
    days: sp.days && Number(sp.days) > 0 ? Number(sp.days) : null,
    added: sp.added === "latest" ? "latest" : sp.added && Number(sp.added) > 0 ? Number(sp.added) : null,
    min: Number(sp.min ?? 0) || 0,
    source: sp.source ?? "",
    sort: sp.sort === "new" ? "new" : sp.sort === "added" ? "added" : "match",
    page: Math.max(1, Number(sp.p) || 1),
  };
}

function Select({ name, value, options }: { name: string; value: string; options: string[][] }) {
  return (
    <select name={name} defaultValue={value} className="input sm:text-sm" aria-label={name}>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

export default async function JobsPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireUser(); // this person's own data only
  const sp = await searchParams;
  const f = parse(sp);
  const { rows, total } = listJobs(f);
  const counts = jobTabCounts();
  const bySource = sourceBreakdown();
  const group = (list: string[]) => bySource.filter((x) => list.includes(x.source)).reduce((a, x) => a + x.n, 0);
  const origin = [
    ["Careers pages", group(ATS_SOURCE_LIST)],
    ["Remote boards & job APIs", group(BOARD_SOURCES)],
    ["Hacker News", group(["hn"])],
    ["YC", group(["yc"])],
  ].filter(([, n]) => Number(n) > 0) as [string, number][];
  const pages = Math.max(1, Math.ceil(total / JOBS_PAGE));
  const keep = (extra: Record<string, string | number>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...extra })) if (v !== undefined && v !== "" && k !== "p") u.set(k, String(v));
    if (extra.p) u.set("p", String(extra.p));
    return `/jobs?${u.toString()}`;
  };
  const sources = [
    ["", "Source: all"],
    ["careers", "Companies' careers pages"],
    ["boards", "Remote job boards"],
    ["hn", "Hacker News"],
    ["yc", "YC"],
    ...ATS_SOURCE_LIST.filter((s) => s !== "careers").map((s) => [s, sourceLabel(s)]),
    ...BOARD_SOURCES.map((s) => [s, sourceLabel(s)]),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Jobs"
        title="Every open role, ranked for you"
        subtitle="Live openings from companies' own careers pages, Hacker News, YC and remote boards, refreshed every morning. Apply on the company's site, or email the founder from Matches."
      />

      {origin.length > 0 && (
        <p className="-mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
          <span className="font-medium text-ink">Where they come from:</span>
          {origin.map(([label, n]) => (
            <span key={label}>
              {label} <strong className="tabular-nums text-ink">{n.toLocaleString()}</strong>
            </span>
          ))}
          <span className="text-faint">
            · Careers-board list includes the{" "}
            <a className="underline decoration-dotted hover:text-ink" href="https://lastroundai.com/blog/salary-transparency-study-2026" target="_blank" rel="noopener">
              LastRound AI ATS Company Directory
            </a>{" "}
            (CC BY 4.0) and{" "}
            <a className="underline decoration-dotted hover:text-ink" href="https://github.com/kalil0321/ats-scrapers" target="_blank" rel="noopener">
              Stapply&apos;s board directory
            </a>{" "}
            (CC0)
          </span>
        </p>
      )}

      <Pills
        items={[
          { key: "all", label: "Open roles", href: keep({ tab: "all" }), count: counts.all },
          { key: "saved", label: "Saved", href: keep({ tab: "saved" }), count: counts.saved },
          { key: "applied", label: "Applied", href: keep({ tab: "applied" }), count: counts.applied },
        ]}
        active={f.tab}
      />

      <FilterForm action="/jobs" className="card space-y-3 p-4 sm:p-5">
        <input type="hidden" name="tab" value={f.tab} />
        <div className="relative">
          <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
          <input name="q" defaultValue={f.q} placeholder="Search job titles and companies…" className="input pl-10" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          <Select name="where" value={f.where} options={WHERE} />
          <Select name="mode" value={f.mode} options={MODE} />
          <Select name="exp" value={f.exp === null ? "" : String(f.exp)} options={EXP} />
          <Select name="days" value={f.days ? String(f.days) : ""} options={DAYS} />
          <Select name="added" value={f.added ? String(f.added) : ""} options={ADDED} />
          <Select name="min" value={String(f.min)} options={MIN} />
          <Select name="source" value={f.source} options={sources} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-muted">
            <strong className="text-ink">{total.toLocaleString()}</strong> {f.tab === "all" ? "open roles" : f.tab === "saved" ? "saved" : "applied"}
          </span>
          <span className="flex items-center gap-2">
            <span className="text-xs text-muted">Sort</span>
            <Select
              name="sort"
              value={f.sort}
              options={[
                ["match", "Best match"],
                ["new", "Newest posted"],
                ["added", "Recently added"],
              ]}
            />
          </span>
        </div>
      </FilterForm>

      {rows.length === 0 ? (
        <EmptyState icon="search" title={f.tab === "all" ? "No roles match these filters" : f.tab === "saved" ? "Nothing saved yet" : "Nothing marked as applied yet"}>
          {f.tab === "all" ? "Try a wider location or an older date range." : "Use Save or Mark applied on any job."}
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {rows.map((j) => (
            <JobCard key={j.id} j={j} />
          ))}
        </div>
      )}

      {pages > 1 && (
        <nav className="flex items-center justify-between gap-3" aria-label="Pages">
          {f.page > 1 ? (
            <Link className="btn" href={keep({ p: f.page - 1 })}>
              ← Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-sm text-muted">
            Page {f.page} of {pages}
          </span>
          {f.page < pages ? (
            <Link className="btn" href={keep({ p: f.page + 1 })}>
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
