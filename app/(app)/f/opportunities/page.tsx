import { YearsChips } from "@/components/YearsChips";
import { bandsOf } from "@/lib/relevance/years";
import { AddListingForm } from "@/components/AddListingForm";
import { FilterForm } from "@/components/FilterForm";
import Link from "@/components/Link";
import { OpportunityCard } from "@/components/OpportunityCard";
import { Select } from "@/components/Select";
import { WorkspacePage } from "@/components/WorkspacePage";
import { inBands } from "@/lib/bands";
import { CLASS_LABEL, FREELANCE_CLASSES, type OpportunityClass } from "@/lib/freelance/classify";
import { WORK_LABEL, type Belongs } from "@/lib/freelance/kinds";
import { seekerOf } from "@/lib/freelance/match";
import { forCard } from "@/lib/freelance/say";
import { getWorkSearch } from "@/lib/freelance/search";
import { integratedSources, SOURCES } from "@/lib/freelance/sources";
import { BY_HAND, comparedByPresentRules, LENGTHS, listOpportunities, opportunityCounts, PAGE_SIZE, sortedWork, whoIsLooking, type OpportunityFilter } from "@/lib/freelance/store";
import { countryName, myCountries } from "@/lib/places";
import { viewOfWork } from "@/lib/relevance/fit-facts";
import { isReason, REASONS } from "@/lib/relevance/judge";
import { requireFreelance } from "@/lib/session";
import { baseOf, MODES } from "@/lib/workspace-types";

export const metadata = { title: "Opportunities" };

const VIEWS: { id: OpportunityFilter["view"]; label: string }[] = [
  { id: "open", label: "To look at" },
  { id: "saved", label: "Saved" },
  { id: "applied", label: "Applied" },
  { id: "dismissed", label: "Not for me" },
];

const WORKS: Belongs["work"][] = ["contractor", "freelance", "unclear"];

/** How recently they were posted, newest first; a time that isn't known comes last. */
/** What the filter panel holds, as it's written in the address. */
const PANEL = ["q", "mode", "place", "pay", "per", "cur", "length", "hours", "apart"] as const;
const FIELDS = ["view", "cls", "source", "age", "work", "other", "sort", "can", "why", "years", ...PANEL] as const;
type Search = Partial<Record<(typeof FIELDS)[number] | "page" | "add", string>>;
const DEFAULTS: Search = { view: "open", age: "fresh", per: "hour", page: "1" };

/** A number typed into the panel; nothing, or something else, filters nothing. */
const num = (v: string | undefined, max: number): number | null => {
  const n = Number(String(v ?? "").replace(/[, ]/g, ""));
  return v && Number.isFinite(n) && n > 0 && n <= max ? n : null;
};

export default async function OpportunitiesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireFreelance();
  const w = me.workspace;
  const at = baseOf(w.mode);
  const sp = await searchParams;
  const counts = opportunityCounts();
  // the shared sources, any this workspace reads with its own key (Google for Jobs) once it has listings, and what you added yourself
  const sources = [
    ...integratedSources().map(({ id, name }) => ({ id, name })),
    ...SOURCES.filter((s) => s.status !== "integrated" && counts.bySource[s.id]).map(({ id, name }) => ({ id, name })),
    ...(counts.bySource[BY_HAND] ? [{ id: BY_HAND, name: "Added by you" }] : []),
  ];
  const looking = getWorkSearch();
  const typed = (k: (typeof PANEL)[number], max = 60) => (typeof sp[k] === "string" ? sp[k]!.trim().slice(0, max) : "");
  const cur = /^[a-z]{3}$/i.test(typed("cur")) ? typed("cur").toUpperCase() : "";
  const per = sp.per === "day" || sp.per === "month" ? sp.per : "hour";
  const place = typed("place");
  const f: OpportunityFilter = {
    view: VIEWS.some((v) => v.id === sp.view) ? (sp.view as OpportunityFilter["view"]) : "open",
    cls: FREELANCE_CLASSES.includes(sp.cls as OpportunityClass) ? (sp.cls as OpportunityClass) : "",
    source: sources.some((s) => s.id === sp.source) ? sp.source! : "",
    age: sp.age === "all" ? "all" : "fresh",
    page: Math.max(1, Math.min(200, Number(sp.page) || 1)),
    work: (w.mode === "combined" || sp.work === "unclear") && WORKS.includes(sp.work as Belongs["work"]) ? (sp.work as Belongs["work"]) : "",
    other: sp.other === "1" && counts.other > 0,
    sort: sp.sort === "fit" ? "fit" : "new",
    can: (["no", "all", "yes", "check"] as const).find((c) => c === sp.can) ?? "",
    why: isReason(sp.why) && (sp.can === "no" || sp.can === "check") ? sp.why : "",
    q: typed("q", 80),
    years: bandsOf(sp.years),
    mode: sp.mode === "remote" || sp.mode === "hybrid" || sp.mode === "onsite" ? sp.mode : "",
    place: place === "anyone" || myCountries([place]).countries.length ? place : "",
    pay: cur ? { amount: num(sp.pay, 10_000_000), currency: cur, per } : null,
    length: Object.hasOwn(LENGTHS, sp.length ?? "") ? (sp.length as keyof typeof LENGTHS) : "",
    hours: num(sp.hours, 80),
    apart: num(sp.apart, 12),
  };
  const now: Search = {
    view: f.view, cls: f.cls, source: f.source, age: f.age, work: f.work, other: f.other ? "1" : "", sort: f.sort === "fit" ? "fit" : "", can: f.can, why: f.why, years: (f.years ?? []).join(","),
    q: f.q, mode: f.mode, place: f.place, cur, pay: cur && f.pay?.amount ? String(f.pay.amount) : "", per: cur ? per : "", length: f.length, hours: f.hours ? String(f.hours) : "", apart: f.apart ? String(f.apart) : "",
  };
  const filtered = PANEL.filter((k) => k !== "per" && now[k]).length;
  const notUsed = [place && !f.place ? `“${place}” isn't a country or region ColdDoor knows` : "", typed("pay") && !cur ? "pay needs its currency beside it" : ""].filter(Boolean);
  const { rows, total } = listOpportunities(f);
  const href = (patch: Search) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...now, ...patch })) if (v && DEFAULTS[k as keyof Search] !== v) q.set(k, v);
    const s = q.toString();
    return `${at}/opportunities${s ? `?${s}` : ""}`;
  };
  const clear = Object.fromEntries(PANEL.map((k) => [k, ""])) as Search;
  // newest first is told in bands; "best fit first" is one list
  const groups: { title: string | null; rows: typeof rows }[] = f.view === "open" && f.sort === "new" ? inBands(rows, (o) => o.postedAt) : [{ title: null, rows }];
  const pill = (on: boolean) => `rounded-full border px-3 py-1 text-sm transition ${on ? "border-brand-200 bg-brand-50 font-medium text-brand-700" : "border-line bg-white text-muted hover:text-ink"}`;
  const work = counts.byWork[f.view === "open" || f.view === "live" ? "new" : f.view];
  const who = whoIsLooking();
  const seeker = seekerOf(who);
  const sorted = f.can === "no" || f.can === "check" ? sortedWork() : null;
  const what = w.mode === "contractor" ? "Contract, fixed-term and consulting work" : w.mode === "freelance" ? "Freelance projects, agency work and retainers" : "Contract, freelance, part-time and consulting work";
  return (
    <WorkspacePage
      w={w}
      className="space-y-5"
      title={f.other ? "Opportunities of other kinds" : "Opportunities"}
      subtitle={
        f.other ? (
          <>
            From when this workspace also looked for them. Nothing new of these kinds arrives; older ones go after 30 days, unless you save them.{" "}
            <Link href={href({ other: "", page: "1", cls: "" })} className="underline underline-offset-4">
              Back to this workspace&apos;s own
            </Link>
          </>
        ) : (
          `${what} from sources that allow it, checked through the day. The latest posted come first, whichever source they're from.`
        )
      }
    >
      <nav className="flex flex-wrap gap-2" aria-label="Which ones">
        {VIEWS.map((v) => (
          <Link key={v.id} href={href({ view: v.id, page: "1" })} className={pill(f.view === v.id)}>
            {v.label}
            {v.id === "saved" && counts.saved ? ` (${counts.saved})` : v.id === "applied" && counts.applied ? ` (${counts.applied})` : ""}
          </Link>
        ))}
      </nav>
      {(w.mode === "combined" || work.unclear > 0 || f.work) && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Work:</span>
          <Link href={href({ work: "", page: "1" })} className={pill(!f.work)}>
            All
          </Link>
          {(w.mode === "combined" ? WORKS : (["unclear"] as const)).map((x) => (
            <Link key={x} href={href({ work: x, page: "1" })} className={pill(f.work === x)}>
              {WORK_LABEL[x]} {work[x] ? `(${work[x]})` : ""}
            </Link>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Kind:</span>
        <Link href={href({ cls: "", page: "1" })} className={pill(!f.cls)}>
          All
        </Link>
        {FREELANCE_CLASSES.filter((c) => counts.byClass[c] || f.cls === c).map((c) => (
          <Link key={c} href={href({ cls: c, page: "1" })} className={pill(f.cls === c)}>
            {CLASS_LABEL[c]} {counts.byClass[c] ? `(${counts.byClass[c]})` : ""}
          </Link>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Source:</span>
        <Link href={href({ source: "", page: "1" })} className={pill(!f.source)}>
          All
        </Link>
        {sources.map((s) => (
          <Link key={s.id} href={href({ source: s.id, page: "1" })} className={pill(f.source === s.id)}>
            {s.name.replace(/ \(.*\)$/, "")} {counts.bySource[s.id] ? `(${counts.bySource[s.id]})` : ""}
          </Link>
        ))}
        {f.view === "open" && (
          <Link href={href({ age: f.age === "fresh" ? "all" : "fresh", page: "1" })} className="ml-auto text-sm font-medium text-brand-700 underline underline-offset-4">
            {f.age === "fresh" ? "Show older ones too (up to 30 days)" : "Only the last 3 days"}
          </Link>
        )}
      </div>
      {who.fromJobs && (
        <p className="text-sm text-muted">
          Compared with {who.from.map(countryName).join(" and ")}, the country of your Regular Jobs profile.{" "}
          <Link href={`${at}/searches`} className="font-medium text-brand-700 underline underline-offset-4">
            Say where you work from here
          </Link>
        </p>
      )}
      <YearsChips on={f.years ?? []} limit={seeker.cap} href={(years) => href({ years, page: "1" })} />
      <div className="flex flex-wrap items-start gap-3">
        <details className="card min-w-0 flex-1 basis-72 p-0 open:basis-full" open={filtered > 0 || undefined}>
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium sm:px-5">
            Search and filter
            {filtered > 0 && <span className="chip ml-2 border-brand-200 bg-brand-50 text-brand-700">{filtered} on</span>}
          </summary>
          <FilterForm now={{ ...Object.fromEntries(PANEL.map((k) => [k, now[k] ?? ""])), per }} action={`${at}/opportunities`} className="grid gap-4 border-t border-line p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-4">
            {(["view", "cls", "source", "age", "work", "other", "sort", "can", "why", "years"] as const).filter((k) => now[k] && now[k] !== DEFAULTS[k]).map((k) => (
              <input key={k} type="hidden" name={k} value={now[k]} />
            ))}
            <label className="block sm:col-span-2">
              <span className="label">Words</span>
              <input name="q" defaultValue={f.q} maxLength={80} className="input" placeholder="In the title, the client's name or the text" />
            </label>
            <label className="block">
              <span className="label">Where the work is done</span>
              <Select name="mode" defaultValue={f.mode} className="input">
                <option value="">Any, or not said</option>
                <option value="remote">Remote</option>
                <option value="hybrid">Partly at an office</option>
                <option value="onsite">On site</option>
              </Select>
            </label>
            <label className="block">
              <span className="label">Open to people in</span>
              <input name="place" defaultValue={place} className="input" list="work-places" placeholder="A country or region" />
              <datalist id="work-places">
                {[...new Set(["anyone", ...looking.places, "Europe", "United States", "United Kingdom", "India", "Asia", "Middle East", "Latin America"])].map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </label>
            <div className="sm:col-span-2">
              <span className="label" id="pay-label">
                Pays at least
              </span>
              <div className="grid grid-cols-[1fr_5rem_7.5rem] gap-2" role="group" aria-labelledby="pay-label">
                <input name="pay" defaultValue={now.pay} className="input" inputMode="decimal" aria-label="Amount" placeholder="Any" />
                <input name="cur" defaultValue={cur} maxLength={3} className="input uppercase" aria-label="Currency" placeholder={looking.currency || "USD"} />
                <Select name="per" defaultValue={per} className="input" aria-label="For each">
                  <option value="hour">an hour</option>
                  <option value="day">a day</option>
                  <option value="month">a month</option>
                </Select>
              </div>
            </div>
            <label className="block">
              <span className="label">Length</span>
              <Select name="length" defaultValue={f.length} className="input">
                <option value="">Any, or not said</option>
                {Object.entries(LENGTHS).map(([id, l]) => (
                  <option key={id} value={id}>
                    {l.label}
                  </option>
                ))}
              </Select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="label">Hours a week</span>
                <input name="hours" defaultValue={now.hours} className="input" inputMode="decimal" placeholder="up to" />
              </label>
              <label className="block">
                <span className="label">Hours apart</span>
                <input name="apart" defaultValue={now.apart} className="input" inputMode="decimal" placeholder="up to" disabled={!looking.zone} title={looking.zone ? undefined : "Set your time zone under What you look for"} />
              </label>
            </div>
            <p className="text-xs text-muted sm:col-span-2 lg:col-span-3">
              Pay, length, hours and time zone only find listings that say them. Pay is compared in its own currency, never converted.
              {!looking.zone && " For hours apart, set your time zone under What you look for."}
              {notUsed.length > 0 && <span className="block text-amber-800">Not used: {notUsed.join("; ")}.</span>}
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {filtered > 0 && (
                <Link href={href({ ...clear, page: "1" })} className="btn btn-sm btn-ghost">
                  Clear
                </Link>
              )}
              <button className="btn btn-sm btn-primary">Show</button>
            </div>
          </FilterForm>
        </details>
        <details className="card min-w-0 flex-1 basis-72 p-0 open:basis-full" open={sp.add === "1" || undefined}>
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium sm:px-5">Add one you found yourself</summary>
          <div className="border-t border-line p-4 sm:p-5">
            <AddListingForm />
          </div>
        </details>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="tabular-nums text-muted">
          {total.toLocaleString("en")} {total === 1 ? "listing" : "listings"}
        </span>
        <span className="flex items-center gap-2" role="group" aria-label="Order">
          <Link href={href({ sort: "", page: "1" })} aria-current={f.sort === "new" ? "true" : undefined} className={pill(f.sort === "new")}>
            Latest first
          </Link>
          <Link href={href({ sort: "fit", page: "1" })} aria-current={f.sort === "fit" ? "true" : undefined} className={pill(f.sort === "fit")}>
            Best fit first
          </Link>
        </span>
        {f.view === "open" && !f.other && (counts.notOpen > 0 || f.can) && (
          <Link href={href({ can: f.can ? "" : "no", why: "", page: "1", ...(f.can ? {} : { age: "all" }) })} className="ml-auto font-medium text-brand-700 underline underline-offset-4">
            {f.can ? "Back to the ones that may be for you" : `${counts.notOpen.toLocaleString("en")} not for you, and why`}
          </Link>
        )}
      </div>
      {f.view === "open" && f.can === "no" && sorted && sorted.why.length > 1 && (
        <nav className="flex flex-wrap items-center gap-2 text-sm" aria-label="Why they aren't for you">
          <span className="text-muted">Because:</span>
          <Link href={href({ why: "", page: "1" })} className={pill(!f.why)}>
            Any reason
          </Link>
          {sorted.why.map((x) => (
            <Link key={x.code} href={href({ why: x.code, page: "1" })} className={pill(f.why === x.code)}>
              {REASONS[x.code]}
            </Link>
          ))}
        </nav>
      )}
      {rows.length ? (
        groups.map((g) => (
          <section key={g.title ?? "all"} className="space-y-3" aria-label={g.title ?? undefined}>
            {g.title && <h2 className="pt-1 text-[13px] font-semibold uppercase tracking-wide text-muted">{g.title}</h2>}
            <ul className="space-y-3">
              {g.rows.map((o) => (
                <OpportunityCard key={o.id} o={forCard(o)} view={viewOfWork(o, seeker)} />
              ))}
            </ul>
          </section>
        ))
      ) : (
        <div className="card p-6 text-sm text-muted">
          {f.view === "open" && !comparedByPresentRules()
            ? "ColdDoor is sorting these listings again by its present rules. They're back with the next look for work, within the hour."
            : counts.lastFound
            ? f.view === "open"
              ? f.age === "fresh"
                ? "Nothing posted in the last 3 days matches this. Try older ones, or fewer filters."
                : "Nothing matches this. Try fewer filters."
              : "None here yet."
            : "No opportunities yet. The sources are checked every hour; the first ones arrive within the hour of setting up this workspace."}
        </div>
      )}
      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between text-sm text-muted">
          <span>
            {Math.min(total, (f.page - 1) * PAGE_SIZE + 1)}–{Math.min(total, f.page * PAGE_SIZE)} of {total}
          </span>
          <span className="flex gap-2">
            {f.page > 1 && (
              <Link href={href({ page: String(f.page - 1) })} className="btn btn-sm">
                {f.sort === "fit" ? "Back" : "Newer"}
              </Link>
            )}
            {f.page * PAGE_SIZE < total && (
              <Link href={href({ page: String(f.page + 1) })} className="btn btn-sm">
                More
              </Link>
            )}
          </span>
        </div>
      )}
      {counts.other > 0 && f.view === "open" && !f.other && (
        <p className="text-sm text-muted">
          {counts.other.toLocaleString("en")} more {counts.other === 1 ? "is" : "are"} of kinds this workspace no longer looks for.{" "}
          <Link href={href({ other: "1", page: "1", cls: "", age: "all" })} className="font-medium text-brand-700 underline underline-offset-4">
            Show them
          </Link>
        </p>
      )}
    </WorkspacePage>
  );
}
