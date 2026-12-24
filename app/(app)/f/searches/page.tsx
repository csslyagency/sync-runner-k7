import Link from "@/components/Link";
import { WorkSearchForm } from "@/components/WorkSearchForm";
import { WorkspacePage } from "@/components/WorkspacePage";
import { asRole } from "@/lib/freelance/jsearch";
import { getBusinessProfile } from "@/lib/freelance/profile";
import { getWorkSearch, presetGroups, projectsOf, rolesOf, searchIsSet } from "@/lib/freelance/search";
import { SearchLinks } from "@/components/SearchLinks";
import { SortedOut } from "@/components/SortedOut";
import { seekerOf } from "@/lib/freelance/match";
import { getWorkPrefs, sortedWork, whoIsLooking } from "@/lib/freelance/store";
import { placesSaid } from "@/lib/places";
import { preferenceChoices } from "@/lib/relevance/choices";
import { phrasesOf, worldSearches } from "@/lib/relevance/searches";
import { allLinks, wholeSearch } from "@/lib/search-links";
import { requireFreelance } from "@/lib/session";
import { baseOf } from "@/lib/workspace-types";

export const metadata = { title: "Opportunity preferences" };

/** What decides which listings are for this workspace, and the same searches on sites ColdDoor may not read, to open yourself. */
export default async function SearchesPage() {
  const w = (await requireFreelance()).workspace;
  const at = baseOf(w.mode);
  const profile = getBusinessProfile();
  const saved = getWorkSearch();
  // a contractor's profile already says where they may work: a start for the form, saved only when you press Save
  const s = searchIsSet(saved) || w.mode !== "contractor" ? saved : { ...saved, allowed: profile.countries };
  const prefs = getWorkPrefs();
  const roles = rolesOf(s);
  const projects = projectsOf(s);
  const fromProfile = !roles.length && !projects.length;
  const named = fromProfile ? [...new Set([...profile.services, ...profile.skills].map(asRole).filter(Boolean))].slice(0, 4) : roles;
  const me = seekerOf(whoIsLooking());
  const phrases = phrasesOf(w.mode, prefs.phrases);
  const links = allLinks(named, projects, { mode: w.mode, phrases, place: s.places[0] ?? "", remoteOnly: s.remoteOnly });
  const world = worldSearches({ kind: w.mode, roles: named, projects, home: me.where.home, hq: me.countries, own: prefs.searches }).map((x) => wholeSearch(x, w.mode !== "freelance"));
  return (
    <WorkspacePage w={w} title="Opportunity preferences" subtitle="What decides which listings are for this workspace: in the lists, and in everything ColdDoor writes by itself. Everything is optional, and your other workspaces have their own.">
      <SortedOut s={sortedWork()} fit={`${at}/high-fit`} review={`${at}/high-fit#check`} out={`${at}/opportunities?can=no`} what="listing" here="here" />
      <WorkSearchForm
        s={s}
        p={prefs}
        more={preferenceChoices(me, prefs, w.mode)}
        groups={presetGroups(w.mode)}
        zones={Intl.supportedValuesOf("timeZone")}
        currency={profile.currency}
        places={{ from: placesSaid(s.places), allowed: placesSaid(s.allowed) }}
      />
      <section id="yourself" className="card scroll-mt-24 space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="font-semibold">Searches to open yourself</h2>
          <p className="mt-1 text-sm text-muted">
            LinkedIn, X, Reddit, Upwork, Freelancer and Indeed don&apos;t let an app read them, so ColdDoor doesn&apos;t. These links open each one, newest first, already asking for your roles
            {phrases.length ? ` with ${phrases.slice(0, 4).map((p) => `“${p}”`).join(", ")} and the like` : ""}. They hold nothing about you. Found something?{" "}
            <Link href={`${at}/opportunities?add=1`} className="font-medium text-brand-700 underline underline-offset-4">
              Add it here
            </Link>{" "}
            to write to them from ColdDoor.
          </p>
        </div>
        {links.length ? (
          <>
            <SearchLinks list={links} />
            {world.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold">With clients anywhere</h3>
                <p className="mt-0.5 text-xs text-muted">Whole searches from the last week, from your titles and countries above. Change them, or add your own, under Searches.</p>
                <SearchLinks list={world} />
              </div>
            )}
          </>
        ) : (
          <p className="text-sm text-muted">Pick a role or project above and save: its searches appear here.</p>
        )}
        {fromProfile && links.length > 0 && <p className="text-xs text-muted">From the services and skills in your profile, until you pick roles above.</p>}
      </section>
    </WorkspacePage>
  );
}
