import { AtThisCompany } from "@/components/AtThisCompany";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { draftAction, findEmailsAction } from "@/app/actions";
import { EmailBadge, ScoreBadge } from "@/components/Badges";
import { SkipButton } from "@/components/CompanyActions";
import { DraftCard } from "@/components/DraftCard";
import { PersonEmail } from "@/components/PersonEmail";
import { RunButton } from "@/components/RunButton";
import { SourceCredit } from "@/components/SourceCredit";
import { Avatar, Card, Icon } from "@/components/ui";
import { parseJson } from "@/lib/db";
import { companyBundle } from "@/lib/drafts";
import { isOut } from "@/lib/freshness";
import { attachmentPlan } from "@/lib/resume-versions";
import { approvalSender, sendingProvider, senderOptions } from "@/lib/mailer";
import { postLinkLabel } from "@/lib/sources";
import { daysAgo, inDays, truncate } from "@/lib/text";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Startup" };

export default async function StartupPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser(); // this person's own data only
  const { id } = await params;
  const b = companyBundle(Number(id));
  if (!b) notFound();
  const { company, jobs, people, drafts } = b;
  const best = jobs[0];
  const reasons = parseJson<string[]>(best?.rule_reasons, []);
  const peopleById = new Map(people.map((p) => [p.id, p]));
  const senders = senderOptions()
    .filter((o) => o.verified)
    .map((o) => o.email);
  const openJobs = jobs.filter((j) => !j.closed_at);
  const skipped = company.ai_reason?.startsWith("Skipped when drafting");

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href="/" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <Icon name="chevron" className="h-4 w-4 rotate-180" /> Matches
      </Link>

      <Card className="p-5 sm:p-6">
        <div className="flex items-start gap-4">
          <Avatar name={company.name} size={56} />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">{company.name}</h1>
            {company.one_liner && <p className="mt-1 text-muted">{company.one_liner}</p>}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {company.batch && <span className="chip border-orange-200 bg-orange-50 text-orange-700">YC {company.batch}</span>}
              {company.team_size && <span className="chip">{company.team_size} people</span>}
              {company.location && <span className="chip">{truncate(company.location, 50)}</span>}
              {company.regions && <span className="chip">Hires in: {truncate(company.regions, 40)}</span>}
            </div>
          </div>
          <ScoreBadge score={company.ai_score ?? company.best_score} ai={company.ai_score !== null} size={52} />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {company.website && (
            <a className="btn" href={company.website} target="_blank" rel="noreferrer">
              Website <Icon name="external" className="h-3.5 w-3.5" />
            </a>
          )}
          {company.yc_slug && (
            <a className="btn" href={`https://www.ycombinator.com/companies/${company.yc_slug}`} target="_blank" rel="noreferrer">
              YC page <Icon name="external" className="h-3.5 w-3.5" />
            </a>
          )}
          <SkipButton id={company.id} skipped={company.status === "skipped"} />
        </div>
      </Card>

      <AtThisCompany company={company.key} />

      {(company.ai_reason || reasons.length > 0) && (
        <Card className="p-5 sm:p-6">
          <h2 className="font-semibold">{skipped ? "Why it was skipped (restore it if you disagree)" : "Why it fits"}</h2>
          {company.ai_reason && <p className="mt-2 text-sm text-ink/90">{company.ai_reason.replace(/^Skipped when drafting: /, "")}</p>}
          {company.ai_angle && (
            <p className="mt-1 text-sm text-muted">
              <span className="font-medium text-ink">Lead with:</span> {company.ai_angle}
            </p>
          )}
          {reasons.length > 0 && (
            <ul className="mt-3 grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2">
              {reasons.map((r) => (
                <li key={r} className="flex gap-2">
                  <Icon name={r.startsWith("−") ? "x" : "check"} className={`mt-0.5 h-4 w-4 shrink-0 ${r.startsWith("−") ? "text-faint" : "text-emerald-500"}`} />
                  <span className={r.startsWith("−") ? "text-muted" : ""}>{r.replace(/^[+−]\s*/, "")}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Who to write to</h2>
          <RunButton action={findEmailsAction.bind(null, [company.id])} label="Look for emails on their site" busyLabel="Checking…" small />
        </div>
        <ul className="mt-3 divide-y divide-line">
          {people.length === 0 && <li className="py-2 text-sm text-muted">No people found. Try their website&apos;s team page or the post&apos;s apply link.</li>}
          {people.map((p) => (
            <li key={p.id} className="py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{p.full_name}</span>
                {p.title && <span className="text-muted">{p.title}</span>}
                <EmailBadge status={p.email_status} />
                {p.linkedin_url && (
                  <a className="text-xs font-medium text-brand-600 hover:underline" href={p.linkedin_url} target="_blank" rel="noreferrer">
                    LinkedIn
                  </a>
                )}
                {p.twitter_url && (
                  <a className="text-xs font-medium text-brand-600 hover:underline" href={p.twitter_url} target="_blank" rel="noreferrer">
                    X
                  </a>
                )}
                {p.hn_user && (
                  <a className="text-xs font-medium text-brand-600 hover:underline" href={`https://news.ycombinator.com/user?id=${p.hn_user}`} target="_blank" rel="noreferrer">
                    HN: {p.hn_user}
                  </a>
                )}
              </div>
              <div className="mt-1.5">
                <PersonEmail personId={p.id} email={p.email} isGuess={p.email_status === "guess"} />
                {p.email_source && <span className="ml-2 text-xs text-faint">{p.email_source}</span>}
              </div>
              {p.bio && <p className="mt-1 text-xs text-muted">{truncate(p.bio, 300)}</p>}
            </li>
          ))}
        </ul>
      </Card>

      <section id="draft" className="scroll-mt-20 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Email</h2>
          {!drafts.some((d) => d.kind === "first" && d.status !== "skipped") && (
            <RunButton action={draftAction.bind(null, [company.id], true)} label="Write email" busyLabel="Writing…" primary icon={<Icon name="sparkles" />} />
          )}
        </div>
        {drafts.length === 0 && <p className="text-sm text-muted">No email yet.</p>}
        {drafts.map((d) => (
          <DraftCard
            key={d.id}
            draft={{
              ...d,
              company_name: company.name,
              email_status: d.person_id ? peopleById.get(d.person_id)?.email_status ?? null : null,
              ...(d.kind === "first" ? (({ label, href }) => ({ attach_label: label, attach_href: href }))(attachmentPlan(d)) : {}),
            }}
            senders={senders}
            defaultSender={approvalSender() ?? ""}
            onlySender={sendingProvider() === "gmail"}
            canCancel={sendingProvider() === "brevo" || sendingProvider() === "gmail"}
          />
        ))}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">
          Open roles <span className="text-muted">({openJobs.length})</span>
        </h2>
        {jobs.map((j) => (
          <Card key={j.id} as="article" className={`p-5 ${j.closed_at ? "opacity-60" : ""}`}>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold">{j.title}</h3>
              <SourceCredit source={j.source} />
              {j.closed_at && <span className="chip border-stone-300">Closed</span>}
              {j.posted_at && <span className="text-xs text-faint">{inDays(daysAgo(j.posted_at) ?? 0)}</span>}
              <span className="ml-auto text-xs text-faint">{isOut(j) ? "you leave this out" : `fit ${j.rule_score}`}</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[j.remote, j.location, j.visa, j.experience, j.salary].filter(Boolean).map((x, i) => (
                <span key={`${i}-${x}`} className="chip">
                  {truncate(x!, 60)}
                </span>
              ))}
            </div>
            <details className="group mt-3">
              <summary className="cursor-pointer list-none text-sm font-medium text-brand-600">
                <span className="group-open:hidden">Read the post</span>
                <span className="hidden group-open:inline">Hide the post</span>
              </summary>
              <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap font-sans text-sm leading-relaxed text-ink/85">{j.text}</pre>
            </details>
            <div className="mt-3 flex flex-wrap gap-2">
              {j.url && (
                <a className="btn btn-sm" href={j.url} target="_blank" rel="noreferrer">
                  {postLinkLabel(j.source).replace(/\s*↗$/, "")} <Icon name="external" className="h-3.5 w-3.5" />
                </a>
              )}
              {j.apply_url && j.apply_url !== j.url && (
                <a className="btn btn-sm" href={j.apply_url} target="_blank" rel="noreferrer">
                  Apply link <Icon name="external" className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </Card>
        ))}
      </section>
    </div>
  );
}
