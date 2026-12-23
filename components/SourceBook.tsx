import type { ReactNode } from "react";
import Link from "@/components/Link";
import { LocalWhen } from "@/components/LocalWhen";
import { Icon } from "@/components/ui";
import type { SourceLine } from "@/lib/health";
import { factsOf, HIRING_SYSTEMS, SOURCE_STATUS_LABEL, STATUS_ORDER, type FactsId, type SourceInfo, type SourceStatus } from "@/lib/source-facts";

const TONE: Record<SourceStatus, string> = {
  integrated: "border-emerald-200 bg-emerald-50 text-emerald-700",
  credentials: "border-sky-200 bg-sky-50 text-sky-700",
  permission: "border-amber-200 bg-amber-50 text-amber-800",
  links: "border-violet-200 bg-violet-50 text-violet-700",
  manual: "border-line bg-stone-50 text-muted",
  restricted: "border-rose-200 bg-rose-50 text-rose-700",
};
const INTRO: Record<SourceStatus, string> = {
  integrated: "Each no more often than it asks, the way its terms allow: its own link on every listing and its name as the source.",
  credentials: "Possible with your own account or key, and sometimes a fee. Off until you add it.",
  permission: "Possible only once the platform agrees, in writing. Off until then.",
  links: "ColdDoor reads nothing here. It writes the search, newest first, and you open it yourself.",
  manual: "No feed ColdDoor may read. Look there yourself; a listing you find can be added by hand.",
  restricted: "Their terms rule out reading them automatically, so ColdDoor doesn't.",
};
const every = (min: number) => (min < 60 ? `every ${min} min` : min === 60 ? "every hour" : min < 1440 ? `every ${min / 60} hours` : "once a day");
const host = (url: string) => new URL(url).host.replace(/^www\./, "");

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-4 sm:grid-cols-[8.5rem_1fr]">
      <dt className="text-faint">{name}</dt>
      <dd className="min-w-0 text-muted">{children}</dd>
    </div>
  );
}

function Systems() {
  return (
    <ul className="mt-1 space-y-1">
      {HIRING_SYSTEMS.map((h) => (
        <li key={h.name}>
          {h.docs ? (
            <a href={h.docs} target="_blank" rel="noopener" className="font-medium text-ink underline decoration-line underline-offset-2 hover:decoration-ink">
              {h.name}
            </a>
          ) : (
            <span className="font-medium text-ink">{h.name}</span>
          )}
          : {h.says}
        </li>
      ))}
    </ul>
  );
}

/** How its last read went, when that isn't simply fine. */
function Trouble({ line }: { line: SourceLine }) {
  if (line.state !== "resting" && line.state !== "late") return null;
  return (
    <p className="mt-1 flex items-start gap-1.5 text-xs text-amber-800">
      <Icon name="alert" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>
        {line.state === "resting" ? `Having trouble: it ${line.problem}.` : "Late: not read for a while."}
        {line.lastGoodAt && (
          <>
            {" "}
            Last read <LocalWhen iso={line.lastGoodAt} />.
          </>
        )}
      </span>
    </p>
  );
}

/** Every platform a product reads, could read, or leaves alone, and what each allows (lib/source-facts.ts). */
export function SourceBook({
  sources,
  health,
  searches,
  extra,
}: {
  sources: SourceInfo[];
  /** how each one's last read went, by the source's id here */
  health?: Map<string, SourceLine>;
  /** the page with the searches ColdDoor writes, and which other sites have some there too */
  searches?: { href: string; page: string; sites?: Set<FactsId> };
  /** something of this person's own beside a source (its settings) */
  extra?: Partial<Record<FactsId, ReactNode>>;
}) {
  return (
    <>
      {STATUS_ORDER.map((status) => {
        const list = sources.filter((s) => s.status === status);
        if (!list.length) return null;
        return (
          <section key={status} className="card p-5 sm:p-6">
            <h2 className="flex flex-wrap items-center gap-2">
              <span className={`chip ${TONE[status]}`}>{SOURCE_STATUS_LABEL[status]}</span>
              <span className="text-xs font-normal tabular-nums text-faint">{list.length}</span>
            </h2>
            <p className="mt-2 text-sm text-muted">
              {INTRO[status]}
              {status === "links" && searches && (
                <>
                  {" "}
                  <Link href={searches.href} className="font-medium text-brand-600 hover:underline">
                    {searches.page}
                  </Link>{" "}
                  has them all.
                </>
              )}
            </p>
            <ul className="mt-3 divide-y divide-line">
              {list.map((s) => {
                const f = factsOf(s.id);
                const line = health?.get(s.id);
                return (
                  <li key={s.id} className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-4">
                    <div>
                      <a href={s.site} target="_blank" rel="noopener" className="font-semibold text-ink underline decoration-line underline-offset-4 hover:decoration-ink">
                        {s.name}
                      </a>
                      {s.everyMinutes && status === "integrated" && <p className="mt-0.5 text-xs text-faint">{every(s.everyMinutes)}</p>}
                    </div>
                    <div className="min-w-0 text-sm">
                      <p>{s.offers}</p>
                      {s.note && <p className="text-muted">{s.note}</p>}
                      {line && <Trouble line={line} />}
                      {extra?.[s.id]}
                      {status !== "links" && searches?.sites?.has(s.id) && (
                        <Link href={searches.href} className="text-xs font-medium text-brand-600 hover:underline">
                          Until then, its searches are under {searches.page}
                        </Link>
                      )}
                      <details className="group mt-1 text-xs">
                        <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded py-1 font-medium text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
                          <Icon name="chevron" className="h-3 w-3 transition group-open:rotate-90" />
                          What it allows
                        </summary>
                        <dl className="mt-1 space-y-1.5 rounded-xl border border-line p-3 leading-relaxed">
                          <Fact name="How">{f.method}</Fact>
                          <Fact name="Access">{f.auth}</Fact>
                          <Fact name="Cost">{f.cost}</Fact>
                          <Fact name="Limit">{f.quota}</Fact>
                          <Fact name="Keeping">{f.keep}</Fact>
                          <Fact name="Credit">{f.credit}</Fact>
                          <Fact name="Applying">{f.applying}</Fact>
                          <Fact name="Tested">{f.tested}</Fact>
                          {s.id === "boards" && (
                            <Fact name="Hiring systems">
                              <Systems />
                            </Fact>
                          )}
                          <Fact name="Read on">
                            {new Date(`${f.checked}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}:{" "}
                            {f.docs.map((d, i) => (
                              <span key={d}>
                                {i > 0 && ", "}
                                <a href={d} target="_blank" rel="noopener" className="break-words underline decoration-line underline-offset-2 hover:text-ink">
                                  {host(d)}
                                </a>
                              </span>
                            ))}
                          </Fact>
                        </dl>
                      </details>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </>
  );
}
