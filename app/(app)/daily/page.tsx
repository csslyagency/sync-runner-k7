import Link from "@/components/Link";
import { InboxJobs } from "@/components/InboxJobs";
import { LinkedInSearchForm } from "@/components/LinkedInSearchForm";
import { Icon, PageHeader } from "@/components/ui";
import { DAILY_LINKS } from "@/lib/daily-links";
import { groupsToText, jobsUrl, linkedInPrefs, postsUrl } from "@/lib/linkedin-searches";
import { requireUser } from "@/lib/session";
import { getProfile } from "@/lib/profile";
import { getPrefs, whoLooks } from "@/lib/relevance/regular";
import { phrasesOf, worldSearches } from "@/lib/relevance/searches";
import { jobSiteList, wholeSearch } from "@/lib/search-links";
import { SearchLinks } from "@/components/SearchLinks";
import { wishesOf, wishRoles } from "@/lib/wishes";
import { inboxJobs } from "@/lib/linkedin-alerts";
import { getSettings } from "@/lib/settings";

export const metadata = { title: "Daily searches" };

export default async function DailyPage() {
  await requireUser(); // this person's own data only
  const li = linkedInPrefs();
  const posted = li.posted === "past-24h" ? "last 24 hours" : li.posted === "past-week" ? "last week" : "last month";
  const alertsOn = getSettings().linkedin_alert_emails;
  const alertJobs = alertsOn ? inboxJobs(14) : [];
  const looks = wishesOf(getProfile().preferences.wishes);
  const roles = wishRoles(looks);
  const prefs = getPrefs();
  const me = whoLooks();
  const home = me.where.home[0] ?? null;
  const own = jobSiteList(roles, home, !home || (looks.modes.length === 1 && looks.modes[0] === "remote"), phrasesOf("jobs", prefs.phrases));
  const world = roles.length || prefs.searches.length ? worldSearches({ kind: "jobs", roles, home: me.where.home, hq: me.countries, own: prefs.searches }).map((x) => wholeSearch(x, true)) : [];
  const change = (
    <Link href="/preferences" className="font-medium text-brand-600 hover:underline">
      What you look for
    </Link>
  );
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        eyebrow="Daily searches"
        title="Ten minutes every morning"
        subtitle={
          <>
            LinkedIn, Naukri, Wellfound, Indeed and Glassdoor don&apos;t allow automated collection, so ColdDoor doesn&apos;t read them. Each link opens a live search, newest first.{" "}
            <Link href="/sources" className="font-medium text-brand-600 hover:underline">
              What ColdDoor does read
            </Link>
          </>
        }
      />

      <section className="card p-5 sm:p-6">
        <h2 className="font-semibold">From your LinkedIn job alerts</h2>
        {alertsOn ? (
          <>
            <p className="mt-1 text-xs text-muted">
              The jobs in LinkedIn&apos;s alert emails in your Gmail (read-only, looked at with every update), newest first. Set alerts up on LinkedIn: Jobs → search a role → Set alert.
            </p>
            {alertJobs.length ? (
              <div className="mt-3">
                <InboxJobs jobs={alertJobs} />
              </div>
            ) : (
              <p className="mt-3 rounded-xl border border-dashed border-line p-4 text-sm text-muted">No alert jobs in the last 14 days yet. They show up with the next update once LinkedIn emails you.</p>
            )}
          </>
        ) : (
          <p className="mt-1 text-sm text-muted">
            LinkedIn emails you new jobs for searches you save there. ColdDoor can list those jobs here, from your Gmail, read-only:{" "}
            <Link className="font-medium text-brand-600 hover:underline" href="/settings#connections">
              switch it on in Settings → Gmail
            </Link>
            .
          </p>
        )}
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="font-semibold">LinkedIn: hiring posts and jobs for your roles</h2>
        <p className="mt-1 text-xs text-muted">
          Posts: each role with any of your {li.phrases.length} hiring phrases (&ldquo;we&apos;re hiring&rdquo;, &ldquo;send your resume&rdquo;…), {posted}, newest first.
          Jobs: the same role in {li.location || "any location"}, {posted}. They open in your own LinkedIn.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2">
          {li.groups.map((g) => (
            <div key={g.name}>
              <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted">{g.name}</h3>
              <ul className="mt-1 divide-y divide-line text-sm">
                {g.roles.map((r) => (
                  <li key={r} className="flex items-center justify-between gap-3 py-1.5">
                    <span className="min-w-0 truncate font-medium">{r}</span>
                    <span className="flex shrink-0 gap-3 text-[13px]">
                      <a className="inline-flex items-center gap-1 font-medium text-brand-600 hover:underline" href={postsUrl(r, li)} target="_blank" rel="noreferrer">
                        Posts <Icon name="external" className="h-3 w-3" />
                      </a>
                      <a className="inline-flex items-center gap-1 font-medium text-brand-600 hover:underline" href={jobsUrl(r, li)} target="_blank" rel="noreferrer">
                        Jobs <Icon name="external" className="h-3 w-3" />
                      </a>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <details className="mt-5 rounded-xl border border-line p-4">
          <summary className="cursor-pointer text-sm font-medium">Edit roles, phrases and filters</summary>
          <div className="mt-4">
            <LinkedInSearchForm prefs={li} groupsText={groupsToText(li.groups)} />
          </div>
        </details>
      </section>

      {own.length > 0 && (
        <section className="card p-5 sm:p-6">
          <h2 className="font-semibold">Your roles on other sites</h2>
          <p className="mt-1 text-xs text-muted">
            Posted in the last day, newest first. The roles, the country and remote come from your profile: {change}. Nothing else about you is in a link.
          </p>
          <ul className="mt-3 divide-y divide-line text-sm">
            {own.map((r) => (
              <li key={r.role} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                <span className="min-w-0 basis-full truncate font-medium sm:basis-52">{r.role}</span>
                {r.links.map((l) => (
                  <a key={l.site} className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-600 hover:underline" href={l.url} target="_blank" rel="noreferrer">
                    {l.label} <Icon name="external" className="h-3 w-3" />
                  </a>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}

      {world.length > 0 && (
        <section className="card p-5 sm:p-6">
          <h2 className="font-semibold">At companies anywhere</h2>
          <p className="mt-1 text-xs text-muted">
            Whole searches from the last week, from your titles and countries. Change them, or add your own:{" "}
            <Link href="/preferences#searches" className="font-medium text-brand-600 hover:underline">
              Searches
            </Link>
            .
          </p>
          <SearchLinks list={world} />
        </section>
      )}

      <details open={!own.length || undefined}>
        <summary className="cursor-pointer pt-2 text-lg font-semibold">General developer searches</summary>
        {!own.length && <p className="mt-1 text-sm text-muted">Say {change} on your profile, and you get the same links for your own roles and country.</p>}
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {DAILY_LINKS.map((g) => (
            <section key={g.site} className="card p-5 sm:p-6">
              <h3 className="font-semibold">{g.site}</h3>
              <p className="mt-1 text-xs text-muted">{g.note}</p>
              <ul className="-mx-3 mt-2 space-y-0.5 text-sm">
                {g.links.map((l) => (
                  <li key={l.url}>
                    <a className="flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 font-medium text-ink transition hover:bg-brand-50 hover:text-brand-700" href={l.url} target="_blank" rel="noreferrer">
                      {l.label}
                      <Icon name="external" className="h-3.5 w-3.5 shrink-0 text-faint" />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </details>
    </div>
  );
}
