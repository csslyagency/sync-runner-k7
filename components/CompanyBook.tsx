import Link from "@/components/Link";
import { FilterForm } from "@/components/FilterForm";
import { LocalWhen } from "@/components/LocalWhen";
import { Select } from "@/components/Select";
import { NewsRead, RemoveList, WatchButton, WatchThis } from "@/components/WatchButtons";
import { Avatar, EmptyState, Icon, Pills } from "@/components/ui";
import { HQ_CHOICES, KIND_CHOICES, type Company } from "@/lib/companies/book";
import type { CompanyPage } from "@/lib/companies/page";
import { SIGNAL_IDS, SIGNALS, type Evidence } from "@/lib/companies/signals";
import { sayRule, type CompanyNews } from "@/lib/companies/watch";
import { countryName, type Country } from "@/lib/places";
import { FIELDS } from "@/lib/relevance/fields";
import { INDUSTRIES } from "@/lib/relevance/industries";

const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
/** "Software and AI engineering" in the middle of a sentence; "IT and networks" as it is. */
const inside = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const places = (codes: Country[], most = 6) => `${codes.slice(0, most).map(countryName).join(", ")}${codes.length > most ? ` and ${codes.length - most} more` : ""}`;

/** The words a point was read from, and the listing they're in. */
function Said({ label, e }: { label: string; e: Evidence }) {
  return (
    <li className="py-2 text-sm">
      <span className="font-medium">{label}</span>
      <span className="text-muted">
        : “{e.q}”, in{" "}
        <a href={e.u} target="_blank" rel="noreferrer" className="font-medium text-brand-700 underline underline-offset-2">
          {e.t || "a listing"}
        </a>
        , seen {day(e.on)}
        {e.n > 1 ? ` and in ${e.n - 1} more` : ""}
      </span>
    </li>
  );
}

function CompanyCard({ c, p }: { c: Company; p: CompanyPage }) {
  const f = c.facts;
  const mine = p.home.filter((x) => c.takes.includes(x));
  const about = [c.hq && countryName(c.hq), ...c.stage, ...f.industries.map((i) => INDUSTRIES[i])].filter(Boolean);
  const inField = p.field ? (f.fields[p.field] ?? 0) : 0;
  const site = c.website && /^https?:\/\//.test(c.website) ? c.website : null;
  const board = p.boardLink(c.board);
  return (
    <article className="card min-w-0 p-4 sm:p-5">
      <div className="flex items-start gap-3.5">
        <Avatar name={c.name} size={40} />
        <div className="min-w-0 flex-1">
          <h2 className="text-[17px] font-semibold leading-snug tracking-tight">{c.name}</h2>
          <p className="mt-0.5 text-sm text-muted">{about.length ? about.join(" · ") : "Where it's from isn't known"}</p>
        </div>
        <WatchButton company={c.key} name={c.name} on={p.watched.has(c.key)} />
      </div>
      {c.oneLiner && <p className="mt-2.5 text-sm leading-relaxed text-ink/85">{c.oneLiner}</p>}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {p.home.length > 0 && (mine.length > 0 || c.takes.includes("*")) && (
          <span className="chip border-emerald-200 bg-emerald-50 text-emerald-700">{mine.length ? `Has had roles for people in ${countryName(mine[0])}` : "Has had roles open to anywhere"}</span>
        )}
        {SIGNAL_IDS.filter((k) => f.says[k]).map((k) => (
          <span key={k} className={`chip ${k === "novisa" ? "border-amber-200 bg-amber-50 text-amber-800" : ""}`}>
            {SIGNALS[k].label}
          </span>
        ))}
        {c.tags.includes("staffing") && <span className="chip border-amber-200 bg-amber-50 text-amber-800">Looks like a staffing firm</span>}
      </div>
      <p className="mt-3 text-sm text-muted">
        {f.open ? (
          <>
            <strong className="text-ink tabular-nums">{f.open}</strong> open {f.open === 1 ? "role" : "roles"}
            {f.remote ? `, ${f.remote === f.open ? (f.open === 1 ? "remote" : "all remote") : `${f.remote} remote`}` : ""}
            {inField && p.field ? `, ${f.open === 1 ? "" : inField === f.open ? "all " : `${inField} `}in ${inside(FIELDS[p.field])}` : ""}
          </>
        ) : (
          "No open roles seen right now"
        )}
        {c.lastSeen && ` · last seen ${day(c.lastSeen)}`}
      </p>
      <details className="mt-2">
        <summary className="cursor-pointer text-sm font-medium text-brand-700">What its listings say</summary>
        <ul className="mt-1 divide-y divide-line">
          {SIGNAL_IDS.map((k) => f.says[k] && <Said key={k} label={SIGNALS[k].label} e={f.says[k]} />)}
          {f.remoteIn.map((r) => (
            <Said key={r.c.join()} label={`Remote roles for people in ${places(r.c)}`} e={r.e} />
          ))}
          {f.offices.length > 0 && (
            <li className="py-2 text-sm">
              <span className="font-medium">Offices with open roles lately</span>
              <span className="text-muted">
                : {places(f.offices.map((o) => o.c), 10)}
                {f.engineering.length ? `. Technical roles in ${places(f.engineering, 10)}.` : ""}
              </span>
            </li>
          )}
        </ul>
        <p className="mt-1 text-xs text-muted">From its own public listings of the last two months. Whether one job is open to you is decided by that job&apos;s own words.</p>
      </details>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-[13px] font-medium">
        <Link href={p.rolesOf(c)} className="text-brand-700 hover:underline">
          Its listings here
        </Link>
        {site && (
          <a href={site} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-600 hover:underline">
            Website <Icon name="external" className="h-3 w-3" />
          </a>
        )}
        {board && (
          <a href={board} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-600 hover:underline">
            Careers page <Icon name="external" className="h-3 w-3" />
          </a>
        )}
      </div>
    </article>
  );
}

function News({ list, p }: { list: CompanyNews[]; p: CompanyPage }) {
  const fresh = list.filter((n) => !n.seen_at);
  if (!list.length) return null;
  return (
    <section className="card p-5 sm:p-6" aria-labelledby="company-news">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="company-news" className="font-semibold">
          {fresh.length ? `${fresh.length} new from companies you watch` : "From companies you watch"}
        </h2>
        {fresh.length > 0 && <NewsRead />}
      </div>
      <ul className="mt-2 divide-y divide-line">
        {(fresh.length ? fresh : list).slice(0, 12).map((n) => (
          <li key={n.id} className="py-2.5 text-sm">
            <span className="font-medium">{n.name}</span> {n.say}
            {n.quote && (
              <>
                :{" "}
                {n.ref_id ? (
                  <Link href={p.roleLink(n)} className="font-medium text-brand-700 underline underline-offset-2">
                    {n.quote}
                  </Link>
                ) : (
                  <span className="text-muted">“{n.quote}”</span>
                )}
              </>
            )}
            <span className="text-muted">
              {" "}
              · <LocalWhen iso={n.at} />
              {n.url && !n.ref_id && (
                <>
                  {" · "}
                  <a href={n.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                    the listing
                  </a>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The company directory, for every workspace: who hires in other countries, by what their own listings say. */
export function CompanyBook({ p }: { p: CompanyPage }) {
  const { filter: f } = p;
  const at = (o: Record<string, string>) => {
    const u = new URLSearchParams(Object.entries({ ...p.asked, ...o }).filter(([, v]) => v));
    return `${p.base}${u.size ? `?${u}` : ""}`;
  };
  const narrowed = f.kinds.length > 0 || Boolean(f.hq || f.q);
  const from = p.home.slice(0, 2).map(countryName).join(" or ");
  return (
    <>
      <News list={p.news} p={p} />
      <Pills
        active={p.view}
        items={[
          { key: "all", label: "Find companies", href: p.base },
          { key: "watching", label: "Watching", href: `${p.base}?view=watching`, count: p.watched.size + p.lists.length },
        ]}
      />
      {p.view === "watching" ? (
        <>
          {p.lists.length > 0 && (
            <section className="card p-5 sm:p-6">
              <h2 className="font-semibold">Lists that fill themselves</h2>
              <ul className="mt-2 divide-y divide-line">
                {p.lists.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                    <Link href={`${p.base}?${new URLSearchParams({ ...(l.rule.q ? { q: l.rule.q } : {}), ...(l.rule.hq ? { hq: l.rule.hq } : {}), ...(l.rule.takes ? {} : { takes: "all" }), ...Object.fromEntries(l.rule.kinds.map((k) => [k, "1"])) })}`} className="min-w-0 flex-1 basis-60 text-sm font-medium text-brand-700 hover:underline">
                      {l.name}
                      <span className="block text-xs font-normal text-muted">{sayRule(l.rule, p.home)}</span>
                    </Link>
                    <RemoveList list={l.id} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {p.rows.length ? (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {p.rows.map((c) => (
                <CompanyCard key={c.key} c={c} p={p} />
              ))}
            </div>
          ) : (
            <EmptyState icon="bell" title="You don't watch a company yet">
              Press Watch on one. Its careers page is then read with every update, and you&apos;re told about new roles for you and when what it says about hiring changes.
            </EmptyState>
          )}
        </>
      ) : (
        <>
          <FilterForm action={p.base} className="card space-y-4 p-4 sm:p-5" now={{ q: f.q, hq: f.hq, takes: f.takes ? "" : "all" }}>
            <div className="grid gap-3 sm:grid-cols-3">
              <input type="search" name="q" defaultValue={f.q} placeholder="Company name" aria-label="Company name" className="input" />
              <Select name="takes" defaultValue={f.takes ? "" : "all"} className="input" aria-label="Who it takes">
                <option value="">{from ? `Roles for people in ${from}` : "Your country isn't known yet"}</option>
                <option value="all">Any company here</option>
              </Select>
              <Select name="hq" defaultValue={f.hq} className="input" aria-label="Where it's from">
                <option value="">From anywhere</option>
                {[...HQ_CHOICES, ...p.moreHq].map(([v, label]) => (
                  <option key={v} value={v}>
                    From {label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Kinds of company">
              {KIND_CHOICES.map(([k, label]) => (
                <label key={k} className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-sm transition hover:border-brand-200 has-[:checked]:border-brand-200 has-[:checked]:bg-brand-50 has-[:checked]:text-brand-700">
                  <input type="checkbox" name={k} value="1" key={String(f.kinds.includes(k))} defaultChecked={f.kinds.includes(k)} className="accent-brand-600" />
                  {label}
                </label>
              ))}
            </div>
          </FilterForm>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <p className="text-sm text-muted">
              <strong className="tabular-nums text-ink">{p.total.toLocaleString("en")}</strong> {p.total === 1 ? "company" : "companies"}
              {narrowed && (
                <>
                  {" · "}
                  <Link href={p.base} className="font-medium text-brand-700 underline underline-offset-4">
                    Clear
                  </Link>
                </>
              )}
            </p>
            {narrowed && p.total > 0 && <WatchThis key={JSON.stringify(p.asked)} filter={{ ...p.asked, takes: f.takes || "all" }} />}
          </div>
          {p.rows.length ? (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {p.rows.map((c) => (
                <CompanyCard key={c.key} c={c} p={p} />
              ))}
            </div>
          ) : (
            <EmptyState icon="globe" title={p.size ? "No company here fits that" : "The directory fills with the next update"}>
              {p.size ? "Try fewer kinds, or any company." : "It's made from the listings ColdDoor reads anyway, so there's nothing to set up."}
            </EmptyState>
          )}
          {p.pages > 1 && (
            <nav className="flex items-center justify-between gap-3" aria-label="Pages">
              {p.page > 1 ? (
                <Link className="btn" href={at({ page: String(p.page - 1) })}>
                  ← Previous
                </Link>
              ) : (
                <span />
              )}
              <span className="text-sm text-muted">
                Page {p.page} of {p.pages}
              </span>
              {p.page < p.pages ? (
                <Link className="btn" href={at({ page: String(p.page + 1) })}>
                  Next →
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </>
      )}
    </>
  );
}
