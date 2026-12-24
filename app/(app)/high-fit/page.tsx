import { HighFitShell } from "@/components/HighFitShell";
import { JobCard } from "@/components/JobCard";
import { PageHeader } from "@/components/ui";
import { JOBS_PAGE, listJobs, sortedJobs, type JobFilters } from "@/lib/jobs";
import { hintsFor } from "@/lib/companies/hints";
import { viewOfJob } from "@/lib/relevance/fit-facts";
import { getPrefs, whoLooks } from "@/lib/relevance/regular";
import { requireUser } from "@/lib/session";

export const metadata = { title: "High-fit jobs" };

/** Only the jobs that passed every check and suit you well, then the ones to look at yourself first. */
export default async function HighFitPage({ searchParams }: { searchParams: Promise<{ sort?: string; p?: string }> }) {
  await requireUser(); // this person's own data only
  const sp = await searchParams;
  const sort = sp.sort === "new" ? "new" : "match";
  const page = Math.max(1, Number(sp.p) || 1);
  const { highFit } = getPrefs();
  const me = whoLooks();
  const every: JobFilters = { tab: "all", q: "", where: "", mode: "", exp: null, days: null, added: null, min: 0, source: "", sort, page: 1 };
  const fit = listJobs({ ...every, only: "fit", min: highFit, page });
  const check = page === 1 ? listJobs({ ...every, only: "check", sort: "match" }) : { rows: [], total: 0 };
  const hint = hintsFor([...fit.rows, ...check.rows.slice(0, 10)].map((j) => j.company_key));
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Regular Jobs" title="High-fit jobs" subtitle="Your kind of work, open to you by the listing's own words, and a strong match. ColdDoor writes and applies by itself only from these." />
      <HighFitShell
        base="/high-fit"
        what="job"
        from={highFit}
        sorted={sortedJobs()}
        links={{ fit: "/jobs?only=fit", check: "/jobs?only=check", out: "/jobs?only=out", preferences: "/preferences" }}
        sort={sort}
        page={page}
        pages={Math.max(1, Math.ceil(fit.total / JOBS_PAGE))}
        total={fit.total}
        checkTotal={check.total}
        cards={fit.rows.map((j) => (
          <JobCard key={j.id} j={j} view={hint(j.company_key, viewOfJob(j, me))} detailed />
        ))}
        checkCards={check.rows.slice(0, 10).map((j) => (
          <JobCard key={j.id} j={j} view={hint(j.company_key, viewOfJob(j, me))} detailed />
        ))}
      />
    </div>
  );
}
