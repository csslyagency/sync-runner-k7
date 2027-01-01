import Link from "@/components/Link";
import type { JobListRow } from "@/lib/jobs";
import { whyAndSkills, workMode } from "@/lib/jobs";
import { daysAgo, truncate } from "@/lib/text";
import type { FitView } from "@/lib/relevance/fit-facts";
import { ApplyLink } from "./ApplyLink";
import { Badges, FitFacts, Verdict, WhyFit } from "./Fit";
import { JobActions } from "./JobActions";
import { SourceCredit } from "./SourceCredit";
import { Avatar, Icon } from "./ui";

/** "just now", "12 min ago", "3 h ago" when the time is known; a bare date reads "today"/"yesterday". */
function ago(iso: string | null): string {
  const d = daysAgo(iso);
  if (d === null) return "";
  const hasTime = !!iso && /T\d\d:\d\d/.test(iso) && !/T00:00:00(\.000)?Z?$/.test(iso);
  const min = d * 1440;
  if (hasTime && min < 1) return "just now";
  if (hasTime && min < 60) return `${Math.max(1, Math.round(min))} min ago`;
  if (hasTime && min < 24 * 60) return `${Math.round(min / 60)} h ago`;
  if (d < 1) return "today";
  if (d < 2) return "yesterday";
  return `${Math.round(d)}d ago`;
}

export function MatchPill({ score }: { score: number | null }) {
  if ((score ?? 0) < 0) return <span className="chip shrink-0">Not for you</span>;
  const s = Math.max(0, Math.min(100, score ?? 0));
  const best = s >= 80;
  const cls = s >= 80 ? "bg-emerald-50 text-emerald-700 border-emerald-200" : s >= 60 ? "bg-amber-50 text-amber-700 border-amber-200" : "bg-stone-100 text-stone-600 border-stone-200";
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold tabular-nums ${cls}`}>
      {s}% {best && <span className="font-semibold">· ★ Best match</span>}
    </span>
  );
}

/** `view`: how it was judged (lib/relevance/fit-facts.ts); `detailed`: with the facts side by side, as the High-fit page shows it. */
export function JobCard({ j, view, detailed = false }: { j: JobListRow; view?: FitView; detailed?: boolean }) {
  const { why, watch, skills } = whyAndSkills(j.rule_reasons);
  const apply = j.apply_url || j.url;
  return (
    <article className="card card-hover min-w-0 p-4 sm:p-5">
      <div className="flex items-start gap-3.5">
        <Avatar name={j.company} size={44} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-muted">
            <Link href={`/startups/${j.company_id}`} className="text-ink hover:text-brand-700">
              {j.company}
            </Link>
            {j.batch && <span className="ml-1.5 text-xs text-orange-700">YC {j.batch}</span>}
            <span className="text-faint"> · {j.posted_at ? `posted ${ago(j.posted_at)}` : `posting time unknown, found ${ago(j.created_at)}`}</span>
            {(daysAgo(j.created_at) ?? 9) < 1 / 24 && <span className="chip ml-1.5 border-emerald-200 bg-emerald-50 text-emerald-700">Just added</span>}
          </p>
          <Link href={`/jobs/${j.id}`} className="mt-0.5 block text-[18px] font-semibold leading-snug tracking-tight text-ink hover:text-brand-700">
            {j.title}
          </Link>
        </div>
        <div className="hidden sm:block">
          <MatchPill score={j.rule_score} />
        </div>
      </div>
      <div className="mt-2 sm:hidden">
        <MatchPill score={j.rule_score} />
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {(j.remote || j.location) && (
          <span className="chip">
            <Icon name="globe" className="h-3 w-3" />
            {truncate(j.remote ?? j.location ?? "", 42)}
          </span>
        )}
        <span className="chip">{workMode(j)}</span>
        {j.experience && <span className="chip">{j.experience}</span>}
        {j.salary && <span className="chip border-emerald-200 bg-emerald-50 text-emerald-700">{truncate(j.salary, 36)}</span>}
        {j.visa && /sponsor|relocation/i.test(j.visa) && <span className="chip">{truncate(j.visa, 30)}</span>}
        <SourceCredit source={j.source} />
      </div>

      {view && <Badges list={view.badges} />}
      {view && <Verdict verdict={view.verdict} why={view.why} />}
      {view?.verdict !== "out" && (why.length > 0 || watch.length > 0) && (
        <p className="mt-2.5 text-sm leading-relaxed text-ink/85">
          {why.slice(0, 3).join(" · ")}
          {watch.length > 0 && <span className="text-muted"> · Watch out: {watch.slice(0, 2).join(" · ")}</span>}
        </p>
      )}
      {skills.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-muted">Skills you match</span>
          {skills.map((s) => (
            <span key={s} className="chip border-brand-200 bg-brand-50 text-brand-700">
              {s}
            </span>
          ))}
        </div>
      )}

      {view && detailed && <FitFacts facts={view.facts} />}
      {view && view.verdict !== "out" && <WhyFit score={j.rule_score} parts={view.parts} badges={view.badges} />}

      <div className="mt-4 space-y-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2 sm:space-y-0">
        <div className="grid grid-cols-2 gap-2 sm:contents">
          {apply ? (
            <ApplyLink job={j.id} url={apply} className="btn btn-primary w-full sm:w-auto">
              Apply <Icon name="external" className="h-3.5 w-3.5" />
            </ApplyLink>
          ) : (
            <span />
          )}
          <Link className="btn w-full sm:w-auto" href={`/jobs/${j.id}`}>
            Apply kit
          </Link>
        </div>
        <div className="grid grid-cols-3 gap-2 sm:contents">
          <JobActions jobId={j.id} mark={j.mark} />
        </div>
        {j.has_contact ? (
          <Link className="btn btn-ghost w-full sm:w-auto" href={`/startups/${j.company_id}#draft`}>
            <Icon name="mail" className="h-3.5 w-3.5" /> Email the founder
          </Link>
        ) : null}
      </div>
    </article>
  );
}
