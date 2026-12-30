import { keptResumes } from "@/lib/tailored";
import { sayResumes } from "@/lib/resumes-here";
import Link from "@/components/Link";
import { CopyBlock } from "@/components/CopyBlock";
import { LinkedInRewrite } from "@/components/LinkedInRewrite";
import { ResumeEditor } from "@/components/ResumeEditor";
import { ResumeVersions } from "@/components/ResumeVersions";
import { TailorPreview } from "@/components/TailorPreview";
import { UploadPdf } from "@/components/UploadPdf";
import { PageHeader } from "@/components/ui";
import { uploadMaxMb } from "@/lib/freelance/file-limit";
import { aiReady } from "@/lib/ai";
import { db } from "@/lib/db";
import { fileExists } from "@/lib/files";
import { consistency, keywordDemand, linkedinKit } from "@/lib/fit";
import { getProfile } from "@/lib/profile";
import { loadResume } from "@/lib/resume";
import { getSettings, setting } from "@/lib/settings";
import { resumeVersions } from "@/lib/resume-versions";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Best fit" };

function Mark({ v }: { v: boolean | null }) {
  return (
    <span role="img" aria-label={v === null ? "not known" : v ? "yes" : "no"} className={v ? "text-emerald-600" : "text-faint"}>
      {v === null ? "–" : v ? "✓" : "✗"}
    </span>
  );
}

export default async function FitPage() {
  await requireUser(); // this person's own data only
  const p = getProfile();
  const s = getSettings();
  const ai = aiReady();
  const { rows, jobsRead } = keywordDemand();
  const kit = linkedinKit(rows);
  const issues = consistency();
  const resume = loadResume();
  const resumeFile = fileExists(s.resume_path) ? setting("resume_filename") ?? s.resume_path.replace(/^db:|.*\//g, "") : null;
  const linkedinUploaded = Boolean(p.linkedin_text?.trim());
  const made = keptResumes();
  const versions = resumeVersions();
  const versionCards = (
    [
      ["fullstack", "Full-stack", versions.backend ? "Full-stack and software engineer roles" : "Full-stack, software engineer and backend roles"],
      ["frontend", "Frontend", "Frontend, UI, web and React roles"],
      ["ai", "AI", "AI, LLM, ML and agent roles"],
      ["backend", "Backend (optional)", versions.backend ? "Backend, API, platform, infrastructure and data roles" : "Backend roles; uses Full-stack when not added"],
    ] as const
  ).map(([variant, label, hint]) => ({
    variant,
    label,
    hint,
    filename: versions[variant]?.filename ?? null,
    pages: versions[variant]?.pages ?? null,
    uploaded: versions[variant]?.uploaded_at ?? null,
  }));
  const easyWins = rows.filter((r) => r.onResume && r.onLinkedIn === false).slice(0, 8);
  const gaps = rows.filter((r) => !r.onResume && r.share >= 10).slice(0, 8);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Best fit"
        title="Your LinkedIn and resume, tuned for your matches"
        subtitle={`${jobsRead > 1 ? `Built from the ${jobsRead} live openings that match you best.` : jobsRead ? "Built from the one live opening that matches you." : "Filled in as soon as live openings match your profile."} Everything suggested comes from your own resume; nothing is invented.`}
      />

      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <UploadPdf
          maxMb={uploadMaxMb()}
          kind="linkedin"
          label={linkedinUploaded ? "LinkedIn PDF: uploaded (upload again after you edit it)" : "Upload your LinkedIn PDF"}
          hint="On LinkedIn: your profile → Resources (or More) → Save to PDF. The app compares it with your resume and shows what to fix."
        />
        <UploadPdf
          maxMb={uploadMaxMb()}
          kind="resume"
          label={resumeFile ? `Resume PDF: ${resumeFile}` : "Upload your resume PDF"}
          hint="Becomes the default attachment and is checked against what your matches ask for."
        />
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="font-semibold">Fix these first</h2>
        {issues.length === 0 ? (
          <p className="mt-2 text-sm text-emerald-700">Your LinkedIn and resume agree.</p>
        ) : (
          <ul className="mt-2 space-y-1.5 text-sm">
            {issues.map((i) => (
              <li key={i.text} className="flex gap-2">
                <span className={`chip shrink-0 self-start ${i.severity === "fix" ? "border-amber-200 bg-amber-50 text-amber-800" : ""}`}>{i.severity === "fix" ? "Fix" : "Check"}</span>
                <span>{i.text}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="card overflow-x-auto p-5 sm:p-6">
          <h2 className="font-semibold">What your matches ask for</h2>
          <p className="mt-1 text-xs text-muted">
            {jobsRead > 1 ? `Share of your top ${jobsRead} live openings that mention each skill` : "The skills your matches mention"}, and whether your resume and LinkedIn show it.
          </p>
          {easyWins.length > 0 && (
            <p className="mt-3 rounded-lg bg-emerald-50 p-2 text-xs text-emerald-900">
              <strong>Easy wins:</strong> on your resume but missing from LinkedIn: {easyWins.map((r) => r.keyword).join(", ")}.
            </p>
          )}
          {gaps.length > 0 && (
            <p className="mt-2 rounded-lg bg-stone-50 p-2 text-xs text-stone-700">
              <strong>Asked for often, not on your resume:</strong> {gaps.map((r) => `${r.keyword} (${r.share}%)`).join(", ")}. Add one only if you&apos;ve really used it, or
              build a small public project with it.
            </p>
          )}
          <table className="mt-3 w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="py-1.5">Skill</th>
                <th className="py-1.5 pl-3 text-right">Matches</th>
                <th className="py-1.5 pl-3 text-center">Resume</th>
                <th className="py-1.5 pl-3 text-center">LinkedIn</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 28).map((r) => (
                <tr key={r.keyword} className="border-t border-line">
                  <td className="py-1.5">{r.keyword}</td>
                  <td className="whitespace-nowrap py-1.5 pl-3 text-right tabular-nums">
                    <span className="mr-2 hidden h-1.5 rounded bg-brand-200 align-middle sm:inline-block" style={{ width: `${Math.max(4, r.share)}px` }} />
                    {r.share}%
                  </td>
                  <td className="py-1.5 pl-3 text-center">
                    <Mark v={r.onResume} />
                  </td>
                  <td className="py-1.5 pl-3 text-center">
                    <Mark v={r.onLinkedIn} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card space-y-4 p-5 sm:p-6">
          <div>
            <h2 className="font-semibold">LinkedIn, ready to paste</h2>
            <p className="mt-1 text-xs text-muted">
              Built from your resume and the skills your matches ask for most. Edit on LinkedIn at linkedin.com/in/me (pencil icons). ColdDoor never signs in to LinkedIn
              for you.
            </p>
          </div>
          <CopyBlock label="Headline" text={kit.headline} rows={2} />
          <CopyBlock label="About" text={kit.about} rows={10} />
          {kit.experience.slice(0, 2).map((e) => (
            <CopyBlock key={e.org} label={`Experience: ${e.title}, ${e.org} (${e.dates})`} text={e.description} rows={6} />
          ))}
          <CopyBlock label="Skills section (most in demand first)" text={kit.skills.join(", ")} rows={2} />
          <LinkedInRewrite enabled={ai} why={ai ? "" : "Connect Gemini in Settings to polish this"} />
        </div>
      </section>

      <section id="versions" className="card scroll-mt-24 space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">Your resume versions</h2>
            <p className="mt-1 text-sm font-medium">{sayResumes()}</p>
            <p className="mt-1 max-w-2xl text-sm text-muted">
              Each first email attaches the version that fits the role: AI roles get your AI resume, frontend roles your Frontend one,{" "}
              {versions.backend ? "backend roles your Backend one, " : ""}everything else your Full-stack one.
              Founders see it as {setting("resume_filename") || "your resume"}. You can pick another version on any draft in the Outbox.
            </p>
          </div>
          <Link href="/settings#sending" className="btn btn-sm">
            Attachment settings
          </Link>
        </div>
        <ResumeVersions maxMb={uploadMaxMb()} cards={versionCards} />
      </section>

      {made.length > 0 && (
        <section id="made" className="card scroll-mt-24 p-5 sm:p-6">
          <h2 className="font-semibold">Resumes made for one job</h2>
          <p className="mt-1 text-sm text-muted">Each belongs to the application beside it and is kept as it was made.</p>
          <ul className="mt-3 divide-y divide-line">
            {made.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 text-sm">
                <span className="min-w-0 flex-1 basis-56">
                  <Link href={`/jobs/${r.item}`} className="block truncate font-medium hover:text-brand-700">
                    {r.title}
                  </Link>
                  <span className="block text-xs text-muted">
                    {[r.company, `made ${r.at.slice(0, 10)}`, r.applied ? "applied" : null, r.current ? null : "from an earlier version of the listing or your resume"].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="flex gap-2">
                  <a className="btn btn-sm" href={`/api/tailored?made=${r.id}`} target="_blank" rel="noreferrer" aria-label={`Open the resume for ${r.title}`}>
                    Open
                  </a>
                  <a className="btn btn-sm" href={`/api/tailored?made=${r.id}&save=1`} aria-label={`Download the resume for ${r.title}`}>
                    Download
                  </a>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="font-semibold">Your resume, tailored per application</h2>
          <p className="mt-1 text-sm text-stone-600">
            {s.resume_mode === "tailored" ? "On:" : "Off (your versions are used instead):"} each email gets its own one-page resume. The headline and summary switch between full-stack, AI, frontend and backend versions to
            fit the role; the skills each post asks for come first; bullets are ordered by relevance. Nothing is added. Choose it in{" "}
            <Link className="underline" href="/settings">
              Settings
            </Link>
            .
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {resumeFile && (
            <a className="btn" href="/api/resume-file?name=default" target="_blank" rel="noreferrer">
              Your current resume ↗
            </a>
          )}
          <TailorPreview />
        </div>
        <details>
          <summary className="cursor-pointer text-sm text-stone-600">Edit the resume data tailoring uses (JSON)</summary>
          <p className="mt-2 text-xs text-muted">
            After you upload a new resume PDF, update this too: tailored versions are printed from it. Keep the summaries and headlines true; they swap by role.
          </p>
          <div className="mt-2">
            <ResumeEditor json={resume ? JSON.stringify(resume, null, 2) : ""} />
          </div>
        </details>
      </section>
    </div>
  );
}
