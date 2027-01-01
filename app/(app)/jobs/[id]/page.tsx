import { ApplyLink } from "@/components/ApplyLink";
import { TailoredPanel } from "@/components/Tailored";
import { stateOf } from "@/lib/tailored";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { JobActions, OutcomeButtons } from "@/components/JobActions";
import { ApplyKitPanel, CopyLine, PrepPanel } from "@/components/JobAi";
import { AtThisCompany } from "@/components/AtThisCompany";
import { Badges, FitFacts, Verdict, WhyFit } from "@/components/Fit";
import { MatchPill } from "@/components/JobCard";
import { viewOfJob } from "@/lib/relevance/fit-facts";
import { whoLooks } from "@/lib/relevance/regular";
import { SourceCredit } from "@/components/SourceCredit";
import { TailorPreview } from "@/components/TailorPreview";
import { Avatar, Card, Icon } from "@/components/ui";
import { aiReady, type ApplyKit, type InterviewPrep } from "@/lib/ai";
import { db } from "@/lib/db";
import { ANSWER_LABELS, cachedAi, getAnswers, jobDetail, otherRoles, whyAndSkills, workMode } from "@/lib/jobs";
import { getProfile } from "@/lib/profile";
import { versionForRole, VERSION_LABELS } from "@/lib/resume-versions";
import { daysAgo, inDays, truncate } from "@/lib/text";
import { requireUser } from "@/lib/session";
import { LocalWhen } from "@/components/LocalWhen";
import { ArrivedButtons } from "@/components/DidItArrive";
import { lastAttempt } from "@/lib/apply-attempts";
import { isCurrent, profileVersion } from "@/lib/skill-facts";

export const metadata = { title: "Job" };

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser(); // this person's own data only
  const { id } = await params;
  const j = jobDetail(Number(id));
  if (!j) notFound();
  const { why, watch, skills } = whyAndSkills(j.rule_reasons);
  const ready = aiReady();
  const kit = cachedAi(j.id, "kit");
  const prep = cachedAi(j.id, "prep");
  const sent = lastAttempt(j.id);
  const open = sent?.state === "unknown" || sent?.state === "pressed";
  const version = kit || prep ? profileVersion() : "";
  const answers = getAnswers();
  const p = getProfile();
  const others = otherRoles(j.company_id, j.id);
  const fit = versionForRole(j.title ?? "", j.text ?? "");
  const contact = db()
    .prepare("SELECT full_name, email, email_status FROM people WHERE company_id = ? AND email IS NOT NULL ORDER BY is_founder DESC LIMIT 1")
    .get(j.company_id) as { full_name: string; email: string; email_status: string } | undefined;
  const apply = j.apply_url || j.url;
  const posted = daysAgo(j.posted_at ?? j.created_at);
  const mode = workMode(j);
  const place = j.remote && j.remote !== mode ? j.remote : j.location; // the listing's own words on where
  const view = viewOfJob({ ...j, id: j.id, company: j.company, has_contact: contact ? 1 : 0, website: j.website, batch: j.batch, company_country: j.company_country, company_place: j.company_location, verdict: j.verdict, verdict_why: j.verdict_why ?? null, verdict_code: j.verdict_code ?? null, fit_parts: j.fit_parts ?? null, reading: j.reading ?? null, ai_reading: j.ai_reading ?? null }, whoLooks());
  const lines: [string, string][] = [
    ["Name", p.name],
    ["Email", p.email],
    ["LinkedIn", p.linkedin_url],
    ["GitHub", p.github],
    ["Portfolio", p.website],
    ...(Object.keys(ANSWER_LABELS) as (keyof typeof ANSWER_LABELS)[]).map((k): [string, string] => [ANSWER_LABELS[k], answers[k]]),
  ];
  const empty = lines.filter(([, value]) => !value).map(([label]) => label);
  const linkedinPeople = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${j.company} engineering`)}`;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href="/jobs" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <Icon name="chevron" className="h-4 w-4 rotate-180" /> Jobs
      </Link>

      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 basis-60 items-start gap-4">
          <Avatar name={j.company} size={56} />
          <div className="min-w-0">
            <p className="text-sm font-medium text-muted">
              <Link href={`/startups/${j.company_id}`} className="text-ink hover:text-brand-700">
                {j.company}
              </Link>
              {j.batch && <span className="ml-1.5 text-xs text-orange-700">YC {j.batch}</span>}
              {posted !== null && <span className="text-faint"> · posted {inDays(posted)}</span>}
            </p>
            <h1 className="mt-1 text-2xl font-semibold leading-tight tracking-tight">{j.title}</h1>
            {j.one_liner && <p className="mt-1 text-sm text-muted">{j.one_liner}</p>}
          </div>
          </div>
          <MatchPill score={j.rule_score} />
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {place && place !== mode && <span className="chip">{truncate(place, 60)}</span>}
          <span className="chip">{mode}</span>
          {j.experience && <span className="chip">{j.experience}</span>}
          {j.salary && <span className="chip border-emerald-200 bg-emerald-50 text-emerald-700">{j.salary}</span>}
          {j.visa && <span className="chip">{j.visa}</span>}
          <SourceCredit source={j.source} />
          {j.closed_at && <span className="chip border-red-200 bg-red-50 text-red-700">No longer listed</span>}
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:items-center">
          {apply && (
            <ApplyLink job={j.id} url={apply} className="btn btn-primary col-span-3">
              Apply on their site <Icon name="external" className="h-3.5 w-3.5" />
            </ApplyLink>
          )}
          <JobActions jobId={j.id} mark={j.mark} />
        </div>
        <OutcomeButtons jobId={j.id} mark={j.mark} />
      </Card>

      {(view.facts.length > 0 || why.length > 0 || skills.length > 0 || watch.length > 0) && (
        <Card className="p-5 sm:p-6">
          <h2 className="font-semibold">{view.verdict === "out" ? "Why it isn't for you" : view.verdict === "review" ? "What to check, and why it matches" : "Why it matches"}</h2>
          <Badges list={view.badges} />
          <Verdict verdict={view.verdict} why={view.why} />
          <FitFacts facts={view.facts} />
          {view.verdict !== "out" && <WhyFit score={j.rule_score} parts={view.parts} badges={view.badges} />}
          <p className="mt-3 text-xs text-muted">
            Not right?{" "}
            <Link href="/preferences" className="font-medium text-brand-700 underline underline-offset-4">
              Change what you look for
            </Link>
            , or save the job: one you saved counts as checked, unless it says it&apos;s closed to you.
          </p>
          {view.verdict !== "out" && <ul className="mt-3 grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2">
            {why.map((r) => (
              <li key={r} className="flex gap-2">
                <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                {r}
              </li>
            ))}
            {watch.map((r) => (
              <li key={r} className="flex gap-2 text-muted">
                <Icon name="x" className="mt-0.5 h-4 w-4 shrink-0 text-faint" />
                {r}
              </li>
            ))}
          </ul>}
          {skills.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-muted">Skills you match</span>
              {skills.map((s) => (
                <span key={s} className="chip border-brand-200 bg-brand-50 text-brand-700">
                  {s}
                </span>
              ))}
            </div>
          )}
        </Card>
      )}

      <AtThisCompany company={j.company_key} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="p-5 sm:p-6 lg:col-span-2">
          <h2 className="mb-2 font-semibold">Resume for this role</h2>
          <TailoredPanel id={j.id} state={stateOf("job", j.id)} />
        </Card>
        <Card className="p-5 sm:p-6">
          <h2 className="font-semibold">Apply kit</h2>
          <p className="mt-1 text-sm text-muted">Copy these into the application form. Fill in your standard answers once on the Profile page.</p>
          <div className="mt-3 divide-y divide-line">
            {lines.map(([label, value]) => value && <CopyLine key={label} label={label} value={value} />)}
          </div>
          {empty.length > 0 && (
            <p className="mt-3 text-sm text-muted">
              Not filled in yet: {empty.join(", ")}.
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {fit ? (
              <a className="btn" href={`/api/resume-file?version=${fit.variant}`} target="_blank" rel="noreferrer">
                <Icon name="file" className="h-4 w-4" /> Your {VERSION_LABELS[fit.variant]} resume
              </a>
            ) : (
              <TailorPreview jobId={j.id} label="Reordered copy, without AI" />
            )}
            <Link href="/profile#answers" className="btn btn-ghost">
              Edit answers
            </Link>
          </div>
        </Card>

        <div className="space-y-5">
          <Card className="p-5 sm:p-6">
            <h2 className="font-semibold">Cover letter and answers</h2>
            <p className="mt-1 mb-3 text-sm text-muted">Gemini writes them from your profile and this post. Nothing is invented.</p>
            <ApplyKitPanel jobId={j.id} ready={ready} initial={kit ? { kit: JSON.parse(kit.content) as ApplyKit, model: kit.model, before: !isCurrent(kit, version) } : null} />
          </Card>

          <Card className="p-5 sm:p-6">
            <h2 className="font-semibold">Get a referral or reach the founder</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {contact ? (
                <Link className="btn btn-primary" href={`/startups/${j.company_id}#draft`}>
                  <Icon name="mail" /> Email {contact.full_name.replace(/\s*\(HN\)$/, "")}
                </Link>
              ) : (
                <Link className="btn" href={`/startups/${j.company_id}`}>
                  Find someone to email
                </Link>
              )}
              <a className="btn" href={linkedinPeople} target="_blank" rel="noreferrer">
                People at {truncate(j.company, 24)} on LinkedIn <Icon name="external" className="h-3.5 w-3.5" />
              </a>
            </div>
            <p className="mt-2 text-xs text-faint">LinkedIn opens in your browser; ColdDoor never signs in to it or reads it.</p>
          </Card>
        </div>
      </div>

      {sent && (
        <Card className={`p-5 sm:p-6 ${open ? "border-amber-200" : ""}`}>
          <h2 className="font-semibold">{open ? "Did it arrive?" : sent.state === "failed" ? "What was tried" : "What was sent"}</h2>
          <p className="mt-1 text-sm text-muted">
            {sent.state === "confirmed" ? "Submitted" : "Submit was pressed"} <LocalWhen iso={sent.started_at} />
            {sent.auto ? ", by the extension on its own" : ""}
            {sent.resume && `, with ${sent.resume}`}.{" "}
            {sent.state === "confirmed" && (sent.settled_by === "you" ? "You said it arrived." : sent.proof && <>The site said: &ldquo;{sent.proof}&rdquo;{/[.!?…]$/.test(sent.proof) ? "" : "."}</>)}
            {sent.evidence?.reference && ` Reference: ${sent.evidence.reference}.`}
            {sent.state === "failed" && (sent.settled_by === "you" ? "You said it didn't arrive, so it can be sent again." : `Nothing went out${sent.evidence?.errors?.length ? `: the site asked to fix ${sent.evidence.errors.join("; ")}` : ""}.`)}
            {open && "The site never said in words that it got it. Look for a confirmation email or open the page: until you say so here, it doesn't count as applied and isn't sent again."}
          </p>
          {open && (
            <>
              {Boolean(sent.evidence?.signs?.length) && <p className="mt-1 text-xs text-muted">What the page showed: {sent.evidence!.signs!.join(". ")}.</p>}
              <div className="mt-3">
                <ArrivedButtons job={j.id} url={apply && /^https?:/i.test(apply) ? apply : null} />
              </div>
            </>
          )}
          {sent.answers.length > 0 && (
            <dl className="mt-3 space-y-3 text-sm">
              {sent.answers.map((a, i) => (
                <div key={i}>
                  <dt className="text-xs text-muted">{a.label}</dt>
                  <dd className="whitespace-pre-line">{a.answer}</dd>
                </div>
              ))}
            </dl>
          )}
          {sent.written_by && sent.answers.length > 0 && <p className="mt-3 text-xs text-faint">Answers written by {sent.written_by} from your profile and résumé.</p>}
        </Card>
      )}

      <Card className="p-5 sm:p-6">
        <h2 className="font-semibold">Interview prep</h2>
        <p className="mt-1 mb-3 text-sm text-muted">Likely questions with answers from your real experience, questions to ask them, and honest gaps.</p>
        <PrepPanel jobId={j.id} ready={ready} initial={prep ? { prep: JSON.parse(prep.content) as InterviewPrep, model: prep.model, before: !isCurrent(prep, version) } : null} />
      </Card>

      <Card className="p-5 sm:p-6">
        <h2 className="font-semibold">The post</h2>
        <pre className="mt-3 max-h-[32rem] overflow-auto whitespace-pre-wrap font-sans text-sm leading-relaxed text-ink/85">{j.text || "No description was published with this role. Open it on their site."}</pre>
      </Card>

      {others.length > 0 && (
        <Card className="p-5 sm:p-6">
          <h2 className="font-semibold">More roles at {j.company}</h2>
          <ul className="mt-2 divide-y divide-line">
            {others.map((o) => (
              <li key={o.id}>
                <Link href={`/jobs/${o.id}`} className="flex items-center justify-between gap-3 py-2.5 text-sm hover:text-brand-700">
                  <span className="min-w-0 truncate font-medium">{o.title}</span>
                  <span className="shrink-0 text-xs text-faint">{truncate(o.remote ?? o.location ?? "", 30)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
