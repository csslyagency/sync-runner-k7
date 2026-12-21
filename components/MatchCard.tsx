import Link from "@/components/Link";
import { draftAction } from "@/app/actions";
import type { MatchView } from "@/lib/queries";
import { postLinkLabel, sourceLabel } from "@/lib/sources";
import { daysAgo, truncate } from "@/lib/text";
import { EmailBadge, ScoreBadge, StatusPill } from "./Badges";
import { SkipButton } from "./CompanyActions";
import { RunButton } from "./RunButton";
import { SourceCredit } from "./SourceCredit";
import { Avatar, Icon } from "./ui";

function ago(iso: string | null): string {
  const d = daysAgo(iso);
  if (d === null) return "";
  if (d < 1) return "today";
  if (d < 2) return "yesterday";
  return `${Math.round(d)}d ago`;
}

export function MatchCard({ m, rank }: { m: MatchView; rank: number }) {
  const { company, job, recipient } = m;
  const founders = m.people.filter((p) => p.is_founder);
  const why = company.ai_reason ? [company.ai_reason] : m.reasons.filter((r) => r.startsWith("+")).slice(0, 3).map((r) => r.slice(2));
  const watch = company.ai_reason ? [] : m.reasons.filter((r) => r.startsWith("−")).slice(0, 2).map((r) => r.slice(2));
  const contact = recipient ?? founders[0] ?? null;
  const skippedReason = why[0]?.startsWith("Skipped when drafting");
  return (
    <article className="card card-hover group min-w-0 p-4 sm:p-5">
      <div className="flex items-start gap-3.5">
        <Avatar name={company.name} size={44} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Link href={`/startups/${company.id}`} className="text-base font-semibold tracking-tight text-ink hover:text-brand-700">
              {company.name}
            </Link>
            {company.batch && <span className="chip border-orange-200 bg-orange-50 text-orange-700">YC {company.batch}</span>}
            <span className="text-xs text-faint">
              #{rank}
              {job ? ` · ${sourceLabel(job.source)}` : ""}
              {job?.posted_at ? ` · ${ago(job.posted_at)}` : ""}
            </span>
          </div>
          {company.one_liner && <p className="mt-0.5 line-clamp-2 text-sm text-muted">{company.one_liner}</p>}
        </div>
        <ScoreBadge score={m.score} ai={company.ai_score !== null} />
      </div>

      {job && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          <span className="chip border-brand-200 bg-brand-50 text-brand-700">{truncate(job.title ?? "Engineering", 64)}</span>
          {(job.remote || job.location) && (
            <span className="chip">
              <Icon name="globe" className="h-3 w-3" />
              {truncate(job.remote ?? job.location ?? "", 44)}
            </span>
          )}
          {job.visa && <span className="chip">{truncate(job.visa, 36)}</span>}
          {job.experience && <span className="chip">{job.experience}</span>}
          {job.salary && <span className="chip">{truncate(job.salary, 36)}</span>}
          {m.jobCount > 1 && <span className="chip">+{m.jobCount - 1} roles</span>}
          {job.source === "adzuna" && <SourceCredit source="adzuna" />}
        </div>
      )}

      {why.length > 0 && (
        <p className="mt-3 text-sm leading-relaxed text-ink/90">
          <span className={`font-semibold ${skippedReason ? "text-amber-700" : "text-emerald-700"}`}>{skippedReason ? "Skipped: " : "Why it fits: "}</span>
          {why.map((w) => w.replace(/^Skipped when drafting: /, "")).join(" · ")}
          {watch.length > 0 && <span className="text-muted"> · Watch out: {watch.join(" · ")}</span>}
        </p>
      )}
      {company.ai_angle && (
        <p className="mt-1 text-sm text-muted">
          <span className="font-medium text-ink">Lead with:</span> {company.ai_angle}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-2xl border border-line bg-canvas/60 px-3.5 py-3 text-sm">
        <Icon name="mail" className="h-4 w-4 text-faint" />
        {recipient ? (
          <>
            <span className="font-medium">{recipient.full_name}</span>
            {recipient.title && <span className="text-muted">{truncate(recipient.title, 32)}</span>}
            <span className="min-w-0 break-all font-mono text-xs text-muted">{recipient.email}</span>
            <EmailBadge status={recipient.email_status} />
          </>
        ) : founders.length ? (
          <>
            <span className="font-medium">{founders.map((f) => f.full_name).join(", ")}</span>
            <EmailBadge status="none" />
          </>
        ) : (
          <span className="text-muted">No email yet: apply through the job page{company.website ? " or their site" : ""}</span>
        )}
        {contact?.linkedin_url && (
          <a className="text-xs font-medium text-brand-600 hover:underline" href={contact.linkedin_url} target="_blank" rel="noreferrer">
            LinkedIn
          </a>
        )}
        {contact?.twitter_url && (
          <a className="text-xs font-medium text-brand-600 hover:underline" href={contact.twitter_url} target="_blank" rel="noreferrer">
            X
          </a>
        )}
      </div>

      <div className="mt-4 space-y-2 sm:flex sm:flex-wrap sm:items-start sm:gap-2 sm:space-y-0">
        {m.draft ? (
          <Link className="btn btn-primary w-full sm:w-auto" href={`/startups/${company.id}#draft`}>
            Open email <StatusPill status={m.draft.status} />
          </Link>
        ) : (
          <RunButton action={draftAction.bind(null, [company.id], true)} label="Write email" busyLabel="Writing…" primary stretch icon={<Icon name="sparkles" />} />
        )}
        <div className="grid grid-cols-3 gap-2 sm:contents">
          {job?.url ? (
            <a className="btn w-full px-2 sm:w-auto sm:px-4" href={job.url} target="_blank" rel="noreferrer">
              <span className="sm:hidden">Post</span>
              <span className="hidden sm:inline">{postLinkLabel(job.source).replace(/\s*↗$/, "")}</span>
              <Icon name="external" className="h-3.5 w-3.5" />
            </a>
          ) : (
            <span />
          )}
          {company.website ? (
            <a className="btn btn-ghost w-full px-2 sm:w-auto sm:px-4" href={company.website} target="_blank" rel="noreferrer">
              Website <Icon name="external" className="h-3.5 w-3.5" />
            </a>
          ) : (
            <span />
          )}
          <SkipButton id={company.id} skipped={company.status === "skipped"} className="w-full px-2 sm:w-auto sm:px-4" />
        </div>
      </div>
    </article>
  );
}
