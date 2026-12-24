import { JobPreferencesForm } from "@/components/JobPreferencesForm";
import Link from "@/components/Link";
import { SortedOut } from "@/components/SortedOut";
import { PageHeader } from "@/components/ui";
import { sortedJobs } from "@/lib/jobs";
import { placesSaid } from "@/lib/places";
import { getProfile, NO_YEARS_LIMIT } from "@/lib/profile";
import { preferenceChoices } from "@/lib/relevance/choices";
import { getPrefs, whoLooks } from "@/lib/relevance/regular";
import { OLD_DEFAULTS, ownWords } from "@/lib/relevance/seeker";
import { requireUser } from "@/lib/session";
import { firstWishes, JOB_MODES, JOB_TYPES, WISH_PRESETS, wishesOf } from "@/lib/wishes";

export const metadata = { title: "Opportunity preferences" };

/** What decides which jobs are for you, in one place. */
export default async function PreferencesPage() {
  await requireUser(); // this person's own data only
  const p = getProfile();
  const prefs = getPrefs();
  const looks = p.preferences.wishes ? wishesOf(p.preferences.wishes) : firstWishes(p, OLD_DEFAULTS);
  const options = (from: Record<string, string>) => Object.entries(from).map(([id, label]) => ({ id, label }));
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Regular Jobs"
        title="Opportunity preferences"
        subtitle={
          <>
            What decides which jobs are for you: in the lists, in alerts, and in everything ColdDoor writes or fills in. Everything is optional. Your skills and résumé are in your{" "}
            <Link href="/profile" className="font-medium text-brand-600 hover:underline">
              profile
            </Link>
            .
          </>
        }
      />
      <SortedOut s={sortedJobs()} fit="/high-fit" review="/high-fit#check" out="/jobs?only=out" what="open job" />
      <JobPreferencesForm
        w={looks}
        p={{ ...prefs, relocate: prefs.relocate || (p.preferences.relocate_ok ? "sponsored" : "no") }}
        words={[...new Set([...prefs.leaveWords, ...ownWords(p.preferences.avoid, OLD_DEFAULTS.avoid)])]}
        maxYears={p.preferences.max_years_required < NO_YEARS_LIMIT ? p.preferences.max_years_required : null}
        choices={{ presets: WISH_PRESETS, modes: options(JOB_MODES), types: options(JOB_TYPES) }}
        more={preferenceChoices(whoLooks(), prefs, null)}
        places={placesSaid(looks.places)}
        saved={Boolean(p.preferences.wishes)}
      />
    </div>
  );
}
