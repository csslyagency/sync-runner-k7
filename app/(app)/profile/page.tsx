import { analyzeProfileAction, saveProfileAction } from "@/app/actions";
import { RunButton } from "@/components/RunButton";
import { SaveForm } from "@/components/SaveForm";
import { SubmitButton } from "@/components/SubmitButton";
import Link from "@/components/Link";
import { Icon, PageHeader } from "@/components/ui";
import { AnswersForm } from "@/components/AnswersForm";
import { PersonalForm } from "@/components/PersonalForm";
import { getPersonal } from "@/lib/personal";
import { SavedAnswersList, SkillsSection } from "@/components/FormFacts";
import { aiReady } from "@/lib/ai";
import { getAnswers } from "@/lib/jobs";
import { getProfile } from "@/lib/profile";
import { OLD_DEFAULTS, ownWords } from "@/lib/relevance/seeker";
import { sayWishes } from "@/lib/wishes";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Profile" };

export default async function ProfilePage() {
  await requireUser(); // this person's own data only
  const p = getProfile();
  const ai = aiReady();
  const answers = getAnswers();
  const a = p.analysis;
  const said = sayWishes(p.preferences.wishes);
  const skills = ownWords(p.preferences.skills, OLD_DEFAULTS.skills);
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Profile" title="Your profile" subtitle="Used for matching and for every email Gemini writes. Upload your LinkedIn or resume PDF on Best fit to see what to change." />
      <section id="looking-for" className="card scroll-mt-24 p-5 sm:p-6">
        <h2 className="font-semibold">What you look for</h2>
        <p className="mt-1 max-w-3xl text-sm text-muted">{said ? said : "Not said yet, so jobs are compared with this profile."}</p>
        <Link href="/preferences" className="btn mt-4">
          <Icon name="sliders" className="h-4 w-4" /> Opportunity preferences
        </Link>
      </section>
      <section id="answers" className="card scroll-mt-24 p-5 sm:p-6">
        <h2 className="font-semibold">Answers for application forms</h2>
        <p className="mt-1 mb-4 text-sm text-muted">Fill these in once: the browser extension uses them on every application form, and every job&apos;s apply kit shows them with a Copy button.</p>
        <AnswersForm answers={answers} />
        <div id="personal" className="mt-6 scroll-mt-24 border-t border-line pt-5">
          <h3 className="text-sm font-semibold">Personal details some forms insist on</h3>
          <p className="mt-1 mb-3 max-w-3xl text-xs leading-relaxed text-muted">All optional. The extension puts them only in the boxes that ask for exactly that. No AI is given them, and no email or resume uses them.</p>
          <PersonalForm personal={getPersonal()} />
        </div>
        <div id="saved" className="mt-6 scroll-mt-24 border-t border-line pt-5">
          <h3 className="text-sm font-semibold">Answers saved from application forms</h3>
          <SavedAnswersList />
        </div>
      </section>
      <SkillsSection papers="résumé" />
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <SaveForm action={saveProfileAction} className="card space-y-4 p-5 sm:p-6">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {(
            [
              ["name", "Name", p.name],
              ["email", "Personal email (for replies)", p.email],
              ["location", "Where you live", p.location],
              ["linkedin_url", "LinkedIn URL", p.linkedin_url],
              ["github", "GitHub URL", p.github],
              ["website", "Portfolio / website", p.website],
            ] as const
          ).map(([k, label, v]) => (
            <label key={k}>
              <span className="label">{label}</span>
              <input name={k} defaultValue={v} className="input" />
            </label>
          ))}
        </div>
        <label className="block">
          <span className="label">Headline</span>
          <input name="headline" defaultValue={p.headline} className="input" />
        </label>
        <label className="block">
          <span className="label">Paste your LinkedIn profile or resume text (LinkedIn → More → Save to PDF, then copy the text)</span>
          <textarea name="raw_text" defaultValue={p.raw_text} className="input min-h-[12rem] sm:text-sm" />
        </label>
        <label className="block">
          <span className="label">Proof points emails may cite (one per line, only true facts; Gemini never adds others)</span>
          <textarea name="proof_points" defaultValue={p.proof_points} className="input min-h-[14rem] sm:text-sm" />
        </label>

        <label className="block">
          <span className="label">Your skills (a listing that asks for them fits you better)</span>
          <textarea name="skills" defaultValue={skills.join(", ")} className="input min-h-[5rem] sm:text-[14px]" />
          <span className="mt-1 block text-xs text-muted">
            {skills.length ? "" : a?.skills?.length ? `Until you write some, the ones in your read-out count: ${a.skills.slice(0, 8).join(", ")}${a.skills.length > 8 ? "…" : ""}. ` : ""}
            Where you&apos;d work, on what terms and what to leave out is in Opportunity preferences.
          </span>
        </label>
        <SubmitButton label="Save and re-score" />
      </SaveForm>

      <aside className="space-y-4">
        <div className="card p-5 sm:p-6 lg:sticky lg:top-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">Your read-out</h2>
            <RunButton
              action={analyzeProfileAction}
              label={a ? "Redo with Gemini" : "Write my read-out"}
              busyLabel="Reading your work…"
              disabled={!ai}
              small
              title={ai ? "Gemini reads your profile, GitHub and portfolio, then writes this read-out" : "Connect Gemini in Settings first"}
            />
          </div>
          {a ? (
            <div className="mt-4 space-y-4 text-sm">
              <section>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">What you do well</h3>
                <ul className="mt-1.5 list-disc space-y-1 pl-4">
                  {a.strengths.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </section>
              <section>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Your work we found online</h3>
                <ul className="mt-1.5 list-disc space-y-1 pl-4">
                  {a.found_online.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </section>
              <section>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">In short</h3>
                <p className="mt-1.5">{a.summary}</p>
              </section>
              <p className="text-xs text-faint">Sources: {a.sources.join(" · ")}</p>
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted">No read-out yet.</p>
          )}
          {!ai && (
            <p className="mt-3 rounded-xl bg-canvas p-3 text-xs text-muted">
              Connect Gemini in{" "}
              <a className="font-medium text-brand-600 hover:underline" href="/settings#connections">
                Settings
              </a>{" "}
              to write this.
            </p>
          )}
        </div>
      </aside>
    </div>
    </div>
  );
}
