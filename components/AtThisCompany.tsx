import Link from "@/components/Link";
import { WatchButton } from "@/components/WatchButtons";
import { companiesByKey } from "@/lib/companies/book";
import { SIGNAL_IDS, SIGNALS } from "@/lib/companies/signals";
import { watchedCompanies } from "@/lib/companies/watch";
import { countryName } from "@/lib/places";
import { multiUser } from "@/lib/tenant";

/**
 * What a company's other listings say about hiring abroad, beside one of its jobs: something to know
 * when the job itself doesn't say. It never counts for the job: that's decided by its own words.
 */
export function AtThisCompany({ company }: { company: string }) {
  if (!multiUser() || !company) return null;
  const c = companiesByKey([company]).get(company);
  if (!c) return null;
  const said = SIGNAL_IDS.filter((k) => c.facts.says[k]).slice(0, 4);
  const places = [...new Set(c.facts.remoteIn.flatMap((r) => r.c))];
  if (!said.length && !places.length) return null;
  return (
    <section className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="font-semibold">What {c.name}&apos;s listings say about hiring abroad</h2>
        <WatchButton company={c.key} name={c.name} on={watchedCompanies().some((w) => w.key === c.key)} />
      </div>
      <ul className="mt-2 divide-y divide-line text-sm">
        {said.map((k) => {
          const e = c.facts.says[k]!;
          return (
            <li key={k} className="py-2">
              <span className="font-medium">{SIGNALS[k].label}</span>
              <span className="text-muted">
                : “{e.q}”, in{" "}
                <a href={e.u} target="_blank" rel="noreferrer" className="font-medium text-brand-700 underline underline-offset-2">
                  {e.t || "a listing"}
                </a>
              </span>
            </li>
          );
        })}
        {places.length > 0 && (
          <li className="py-2">
            <span className="font-medium">Remote roles for people in</span>
            <span className="text-muted">
              : {places.slice(0, 8).map(countryName).join(", ")}
              {places.length > 8 ? ` and ${places.length - 8} more` : ""}
            </span>
          </li>
        )}
      </ul>
      <p className="mt-2 text-xs text-muted">
        Said in its other listings. Who may take this one is decided by its own words.{" "}
        <Link href={`/companies?takes=all&q=${encodeURIComponent(c.name)}`} className="font-medium text-brand-700 underline underline-offset-2">
          All of it
        </Link>
      </p>
    </section>
  );
}
