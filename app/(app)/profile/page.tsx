import { analyzeProfileAction, saveProfileAction } from "@/app/actions";
import { RunButton } from "@/components/RunButton";
import { SaveForm } from "@/components/SaveForm";
import { SubmitButton } from "@/components/SubmitButton";
import { PageHeader } from "@/components/ui";
import { AnswersForm } from "@/components/AnswersForm";
import { JobWishesForm } from "@/components/JobWishesForm";
import { SavedAnswersList, SkillsSection } from "@/components/FormFacts";
import { aiReady } from "@/lib/ai";
import { getAnswers } from "@/lib/jobs";
import { DEFAULT_PREFERENCES, getProfile } from "@/lib/profile";
import { placesSaid } from "@/lib/places";
import { firstWishes, JOB_MODES, JOB_TYPES, WISH_PRESETS, wishesOf } from "@/lib/wishes";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Profile" };

export default async function ProfilePage() {
  await requireUser(); // this person's own data only
  const p = getProfile();
  const ai = aiReady();
  const answers = getAnswers();
  const a = p.analysis;
  const looks = p.preferences.wishes ? wishesOf(p.preferences.wishes) : firstWishes(p, DEFAULT_PREFERENCES);
  const options = (from: Record<string, string>) => Object.entries(from).map(([id, label]) => ({ id, label }));
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Profile" title="Your profile" subtitle="Used for matching and for every email Gemini writes. Upload your LinkedIn or resume PDF on Best fit to see what to change." />
      <section id="looking-for" className="card scroll-mt-24 p-5 sm:p-6">
        <h2 className="font-semibold">What you look for</h2>
        <p className="mt-1 mb-5 max-w-3xl text-sm text-muted">
          Raises the roles that suit you and lowers the rest, with the reason on each. Nothing is hidden, except what you leave out isn&apos;t written about. ColdDoor&apos;s
          list holds software roles that are remote, in India or with visa help; other professions only turn up where such a company posts them.
        </p>
        <JobWishesForm
          w={looks}
          choices={{ presets: WISH_PRESETS, modes: options(JOB_MODES), types: options(JOB_TYPES) }}
          places={placesSaid(looks.places)}
          saved={Boolean(p.preferences.wishes)}
        />
      </section>
      <section id="answers" className="card scroll-mt-24 p-5 sm:p-6">
        <h2 className="font-semibold">Answers for application forms</h2>
        <p className="mt-1 mb-4 text-sm text-muted">Fill these in once: the browser extension uses them on every application form, and every job&apos;s apply kit shows them with a Copy button.</p>
        <AnswersForm answers={answers} />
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

        <fieldset className="grid grid-cols-1 gap-3 rounded-2xl border border-line p-4 sm:grid-cols-2">
          <legend className="px-1 text-sm font-semibold">Matching</legend>
          <label>
            <span className="label">Your stack (raises a match)</span>
            <textarea name="skills" defaultValue={p.preferences.skills.join(", ")} className="input min-h-[5rem] sm:text-[14px]" />
          </label>
          <label>
            <span className="label">Words in a post that count against it</span>
            <textarea name="avoid" defaultValue={p.preferences.avoid.join(", ")} className="input min-h-[4rem] sm:text-[14px]" />
          </label>
          <label>
            <span className="label">Highest &ldquo;years of experience&rdquo; ask you&apos;ll go for</span>
            <input type="number" name="max_years_required" min={0} max={15} defaultValue={p.preferences.max_years_required} className="input" />
          </label>
          <div className="flex flex-col justify-end gap-2 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" name="remote_ok" defaultChecked={p.preferences.remote_ok} className="accent-[#5b42f3]" /> Remote roles
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="relocate_ok" defaultChecked={p.preferences.relocate_ok} className="accent-[#5b42f3]" /> Relocate abroad with visa sponsorship
            </label>
          </div>
        </fieldset>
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
