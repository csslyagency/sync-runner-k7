import { getAnswers } from "@/lib/jobs";
import { listSavedAnswers, outOfDate, standardAnswer } from "@/lib/saved-answers";
import { myTimes, profileVersion } from "@/lib/skill-facts";
import { SavedAnswers } from "./SavedAnswers";
import { SkillTimes } from "./SkillTimes";

/** "Skills and how long", for the profile page of the job search and of each client-work workspace. */
export function SkillsSection({ papers }: { papers: "résumé" | "profile" }) {
  const t = myTimes();
  return (
    <section id="skills" className="card scroll-mt-24 p-5 sm:p-6">
      <h2 className="font-semibold">Skills and how long</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted">
        When a form asks &ldquo;how many years of Java?&rdquo;, the answer comes from here: your own word first, else the dates of the roles in your {papers} that name it. Months in two roles at once count once, and the AI never works it out. What nobody has
        said is asked, not guessed.
      </p>
      <SkillTimes total={t.total} skills={t.skills} papers={papers} />
    </section>
  );
}

/** The answers kept from forms, with the ones that need another look marked. */
export function SavedAnswersList() {
  const version = profileVersion();
  const standard = getAnswers();
  return (
    <SavedAnswers
      items={listSavedAnswers().map((s) => ({ id: s.id, question: s.question, value: s.value, personal: s.personal, company: s.company, stale: outOfDate(s, version), standard: s.company || s.personal ? null : standardAnswer(s.question, s.value, standard) }))}
    />
  );
}
