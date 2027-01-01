import { YearsChips } from "@/components/YearsChips";
import { bandsOf } from "@/lib/relevance/years";
import { comparedNow, maxJobAgeDays } from "@/lib/freshness";
import Link from "@/components/Link";
import { FilterForm } from "@/components/FilterForm";
import { JobCard } from "@/components/JobCard";
import { Select } from "@/components/Select";
import { EmptyState, Icon, PageHeader, Pills } from "@/components/ui";
import { inBands } from "@/lib/bands";
import { jobTabCounts, JOBS_PAGE, leftOutCount, listJobs, olderCount, sortedJobs, sourceBreakdown, type JobFilters, type JobTab } from "@/lib/jobs";
import { pipelinePrefs } from "@/lib/pipeline";
import { countryName, type Country } from "@/lib/places";
import { getProfile } from "@/lib/profile";
import { viewOfJob } from "@/lib/relevance/fit-facts";
import { REASONS } from "@/lib/relevance/judge";
import { whoLooks } from "@/lib/relevance/regular";
import { ATS_SOURCE_LIST, BOARD_SOURCES, sourceLabel } from "@/lib/sources";
import { requireUser } from "@/lib/session";
import { sayWishes, wishesOf, wishRoles } from "@/lib/wishes";

export const metadata = { title: "Jobs" };

type SP = Record<string, string | undefined>;

const INDIAN_CITIES = [
  ["bengaluru", "Bengaluru"],
  ["hyderabad", "Hyderabad"],
  ["pune", "Pune"],
  ["mumbai", "Mumbai"],
  ["delhi", "Delhi NCR"],
  ["chennai", "Chennai"],
];
/** Places to pick from, around where this person is. */
const whereOptions = (home: Country[]) => {
  const here = home.length ? home.slice(0, 2).map(countryName).join(" or ") : "";
  return [
    ["", "Location: any"],
    ...(here ? [["home", `In ${here}`], ["remote", `Remote, open to ${here}`]] : []),
    ...(home.includes("IN") ? INDIAN_CITIES : []),
    ...(here ? [["abroad", "At an office elsewhere"]] : []),
  ];
};
const MODE = [
  ["", "Work mode: any"],
  ["remote", "Remote"],
  ["hybrid", "Hybrid"],
  ["onsite", "On-site"],
];
const EXP = [
  ["", "Experience: any"],
  ["0", "Fresher / new grad"],
  ["1", "Up to 1 year"],
  ["2", "Up to 2 years"],
  ["3", "Up to 3 years"],
  ["4", "Up to 4 years"],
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

const HEADING = { new: "Every open role, newest first", match: "Every open role, best match first", added: "Every open role, latest found first" };

function parse(sp: SP, listBy: "new" | "match", home: Country[]): JobFilters {
  const tab = (["all", "saved", "applied"].includes(sp.tab ?? "") ? sp.tab : "all") as JobTab;
  return {
    tab,
    q: sp.q ?? "",
    where: sp.where === "india" ? "home" : (sp.where ?? ""),
    home: sp.where === "india" ? ["IN"] : home,
    why: sp.why ?? "",
    mode: sp.mode ?? "",
    exp: sp.exp !== undefined && sp.exp !== "" ? Number(sp.exp) : null,
    years: bandsOf(sp.years),
    days: sp.days && Number(sp.days) > 0 ? Number(sp.days) : null,
    added: sp.added === "latest" ? "latest" : sp.added && Number(sp.added) > 0 ? Number(sp.added) : null,
    min: Number(sp.min ?? 0) || 0,
    source: sp.source ?? "",
    only: (["wanted", "fit", "check", "visa", "pay", "out"] as const).find((o) => o === sp.only) ?? "",
    sort: (["new", "match", "added"] as const).find((o) => o === sp.sort) ?? listBy,
    page: Math.max(1, Number(sp.p) || 1),
  };
}

/** What each list is for, for who can't see its first option. */
const CHOICE: Record<string, string> = { where: "Where", mode: "Remote, hybrid or office", exp: "Years of experience", days: "Posted within", added: "Found within", min: "Lowest match score", source: "Source", only: "Only those that", sort: "Order" };

function Choice({ name, value, options }: { name: string; value: string; options: string[][] }) {
  return (
    <Select name={name} defaultValue={value} className="input sm:text-sm" aria-label={CHOICE[name] ?? name}>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </Select>
  );
}

export default async function JobsPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireUser(); // this person's own data only
  const sp = await searchParams;
  const me = whoLooks();
  const home = [...new Set([...me.where.home, ...me.where.allowed])];
  const f = parse(sp, pipelinePrefs().listBy, home);
  const { rows, total } = listJobs(f);
  const looks = wishesOf(getProfile().preferences.wishes);
  const said = sayWishes(looks);
  const out = leftOutCount();
  const older = f.tab === "all" && f.only !== "out" ? olderCount() : 0;
  const sorted = f.only === "out" || f.only === "check" ? sortedJobs() : null;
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
        title={HEADING[f.sort]}
        subtitle="Live openings from companies' own careers pages, Hacker News and remote job boards, read through the day. Apply on the company's site, or email the founder from Matches."
      />

      <p className="-mt-2 text-sm text-muted">
        {said ? (
          <>
            You look for <span className="font-medium text-ink">{said}</span> ·{" "}
            <Link href="/preferences" className="font-medium text-brand-700 underline underline-offset-4">
              Change
            </Link>
          </>
        ) : (
          <>
            Say which roles, places and pay you look for, and the matches follow:{" "}
            <Link href="/preferences" className="font-medium text-brand-700 underline underline-offset-4">
              What you look for
            </Link>
          </>
        )}
        {out > 0 && f.only !== "out" && (
          <>
            {" "}
            ·{" "}
            <Link href={keep({ tab: "all", only: "out" })} className="underline underline-offset-4 hover:text-ink">
              {out.toLocaleString()} not for you, and why
            </Link>
          </>
        )}
      </p>

      {origin.length > 0 && (
        <p className="-mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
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

      <YearsChips on={f.years ?? []} limit={me.cap} href={(years) => keep({ years })} />

      <FilterForm action="/jobs" className="card space-y-3 p-4 sm:p-5">
        <input type="hidden" name="tab" value={f.tab} />
        {f.years?.length ? <input type="hidden" name="years" value={f.years.join(",")} /> : null}
        <div className="relative">
          <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
          <input name="q" type="search" aria-label="Search job titles and companies" defaultValue={f.q} placeholder="Search job titles and companies…" className="input pl-10" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Choice name="where" value={f.where} options={whereOptions(home)} />
          <Choice name="mode" value={f.mode} options={MODE} />
          <Choice name="exp" value={f.exp === null ? "" : String(f.exp)} options={EXP} />
          <Choice name="days" value={f.days ? String(f.days) : ""} options={DAYS} />
          <Choice name="added" value={f.added ? String(f.added) : ""} options={ADDED} />
          <Choice name="min" value={String(f.min)} options={MIN} />
          <Choice name="source" value={f.source} options={sources} />
          <Choice
            name="only"
            value={f.only ?? ""}
            options={[
              ["", "Every role"],
              ["fit", "Passed every check"],
              ["check", "To check first"],
              ...(wishRoles(looks).length || f.only === "wanted" ? [["wanted", "Only the titles you look for"]] : []),
              ["visa", "Offers visa or relocation help"],
              ["pay", "Says what it pays"],
              ["out", "The ones that aren't for you"],
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-muted">
            <strong className="text-ink">{total.toLocaleString()}</strong> {f.tab === "saved" ? "saved" : f.tab === "applied" ? "applied" : total === 1 ? "open role" : "open roles"}
            {f.days ? ", counting only roles that say when they were posted" : ""}
            {older > 0 && (
              <>
                {". "}
                {older.toLocaleString()} more for you {older === 1 ? "was" : "were"} posted over {maxJobAgeDays()} days ago and {older === 1 ? "is" : "are"} hidden.{" "}
                <Link href="/settings#latest-first" className="font-medium text-brand-600 hover:underline">
                  Change the age limit
                </Link>
              </>
            )}
          </span>
          <span className="flex items-center gap-2">
            <span className="text-xs text-muted">Sort</span>
            <Choice
              name="sort"
              value={f.sort}
              options={[
                ["new", "Newest posted"],
                ["match", "Best match"],
                ["added", "Latest found"],
              ]}
            />
          </span>
        </div>
      </FilterForm>

      {sorted && f.only === "out" && sorted.why.length > 1 && (
        <nav className="flex flex-wrap items-center gap-2 text-sm" aria-label="Why they aren't for you">
          <span className="text-muted">Because:</span>
          {[{ code: "", label: "Any reason" }, ...sorted.why.map((x) => ({ code: x.code as string, label: REASONS[x.code] }))].map((x) => (
            <Link
              key={x.code}
              href={keep({ why: x.code })}
              aria-current={(f.why ?? "") === x.code ? "true" : undefined}
              className={`rounded-full border px-3 py-1 transition ${(f.why ?? "") === x.code ? "border-brand-200 bg-brand-50 font-medium text-brand-700" : "border-line bg-white text-muted hover:text-ink"}`}
            >
              {x.label}
            </Link>
          ))}
        </nav>
      )}

      {rows.length === 0 ? (
        <EmptyState icon="search" title={f.tab === "all" && !comparedNow() ? "Being sorted again" : f.tab === "all" ? "No roles match these filters" : f.tab === "saved" ? "Nothing saved yet" : "Nothing marked as applied yet"}>
          {f.tab === "all" && !comparedNow() ? "ColdDoor is sorting your jobs again by its present rules. They're back with the next update, within the hour." : f.tab === "all" ? "Try a wider location or an older date range." : "Use Save or Mark applied on any job."}
        </EmptyState>
      ) : (
        (f.sort === "new" ? inBands(rows, (j) => j.posted_at) : [{ title: "", rows }]).map((g) => (
          <section key={g.title} className="space-y-3" aria-label={g.title || undefined}>
            {g.title && <h2 className="pt-1 text-[13px] font-semibold uppercase tracking-wide text-muted">{g.title}</h2>}
            <div className="grid grid-cols-1 gap-3">
              {g.rows.map((j) => (
                <JobCard key={j.id} j={j} view={viewOfJob(j, me)} />
              ))}
            </div>
          </section>
        ))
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
