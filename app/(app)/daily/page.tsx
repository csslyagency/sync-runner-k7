import { Icon, PageHeader } from "@/components/ui";
import { DAILY_LINKS } from "@/lib/daily-links";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Daily searches" };

export default async function DailyPage() {
  await requireUser(); // this person's own data only
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        eyebrow="Daily searches"
        title="Ten minutes every morning"
        subtitle="LinkedIn, Naukri, Wellfound, Indeed and Glassdoor don't allow automated collection, so ColdDoor doesn't read them. Each link opens a live search, newest first."
      />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {DAILY_LINKS.map((g) => (
          <section key={g.site} className="card p-5 sm:p-6">
            <h2 className="font-semibold">{g.site}</h2>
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
    </div>
  );
}
