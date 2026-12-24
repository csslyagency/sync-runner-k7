import type { ReactNode } from "react";
import { Columns } from "@/components/Columns";
import { FilterForm } from "@/components/FilterForm";
import { Funnel, type Step } from "@/components/Funnel";
import Link from "@/components/Link";
import { Select } from "@/components/Select";
import { Card } from "@/components/ui";
import { countryName } from "@/lib/places";
import { REASONS } from "@/lib/relevance/judge";
import { MIN, sayTrait, TRAIT_IDS, TRAITS, type Kind, type Learned } from "@/lib/relevance/learning";
import type { byMonth, Found, Results } from "@/lib/relevance/numbers";
import { ACCESS } from "@/lib/relevance/open";

/** The parts of a Numbers page that Regular Jobs and client work share. Counts only; nothing here is an estimate. */

const say = (n: number) => n.toLocaleString("en");
const share = (a: number, of: number) => (of ? `${Math.round((a / of) * 100)}%` : "–");
const link = "font-medium text-brand-700 underline underline-offset-4";

export function NumbersFilter({ base, days, periods, place, places }: { base: string; days: number; periods: readonly { days: number; label: string }[]; place: string; places: [string, string][] }) {
  return (
    <FilterForm action={base} className="grid gap-3 sm:grid-cols-2 lg:max-w-xl" now={{ days: days === periods[0].days ? "" : String(days), place }}>
      <Select name="days" defaultValue={days === periods[0].days ? "" : String(days)} className="input" aria-label="How far back">
        {periods.map((p, i) => (
          <option key={p.days} value={i ? p.days : ""}>
            Last {p.label}
          </option>
        ))}
      </Select>
      <Select name="place" defaultValue={place} className="input" aria-label="Country">
        {places.map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </Select>
    </FilterForm>
  );
}

/** A table with a name in the first column and numbers after it. */
function Table({ label, head, rows }: { label: string; head: string[]; rows: { key: string; cells: ReactNode[] }[] }) {
  return (
    <div className="-mx-5 mt-3 overflow-x-auto px-5 sm:mx-0 sm:px-0" tabIndex={0} role="group" aria-label={label}>
      <table className="w-full min-w-[24rem] text-left text-sm">
        <thead className="text-xs text-muted">
          <tr>
            {head.map((h, i) => (
              <th key={h} scope="col" className={`py-2 align-bottom font-medium ${i ? "pl-3 text-right" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line tabular-nums">
          {rows.map((r) => (
            <tr key={r.key}>
              {r.cells.map((c, i) =>
                i ? (
                  <td key={i} className="py-2 pl-3 text-right">
                    {c}
                  </td>
                ) : (
                  <th key={i} scope="row" className="py-2 font-medium">
                    {c}
                  </th>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Whom the listings that came in were for: found, your kind of work, open to you, for you, a high fit; and why not the rest. */
export function WhomFor({ f, highFit, label, what, links, preferences }: { f: Found; highFit: number; label: string; what: string; links: { fit: string; out: (code: string) => string; high: string }; preferences: string }) {
  const steps: Step[] = [
    { label: "Came in", value: f.all, hint: f.waiting ? `${say(f.waiting)} not compared yet` : undefined },
    { label: "Your kind of work", value: f.work },
    { label: "…and open to you, or it doesn't say", value: f.open + f.unsaid, hint: `${say(f.unsaid)} don't say who may apply` },
    { label: "For you: passed every check", value: f.fit },
    { label: `High fit, ${highFit} or more`, value: f.high },
  ];
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card className="p-5 sm:p-6">
        <h2 className="font-semibold">Whom they were for</h2>
        <p className="mb-4 mt-1 text-sm text-muted">
          The {what} that came in during the last {label}, as the rules read them. How well one suits you says nothing about whether you&apos;d get it.
        </p>
        <Funnel steps={steps} />
        <p className="mt-4 text-sm">
          <Link href={links.fit} className={link}>
            The ones for you
          </Link>{" "}
          ·{" "}
          <Link href={links.high} className={link}>
            High fits
          </Link>
        </p>
      </Card>
      <div className="flex flex-col gap-4">
        <Card className="p-5 sm:p-6">
          <h2 className="font-semibold">Why the rest was left out</h2>
          {f.out.length ? (
            <dl className="mt-2 divide-y divide-line text-sm tabular-nums">
              {f.out.map((o) => (
                <div key={o.code} className="flex items-baseline justify-between gap-3 py-1.5">
                  <dt>
                    <Link href={links.out(o.code)} className="hover:text-brand-700 hover:underline">
                      {REASONS[o.code]}
                    </Link>
                  </dt>
                  <dd className="font-medium">{say(o.n)}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="mt-1 text-sm text-muted">Nothing was left out.</p>
          )}
          <p className="mt-3 text-xs text-muted">
            Each is counted once, for the first reason.{" "}
            <Link href={preferences} className={link}>
              Change what counts
            </Link>
          </p>
        </Card>
        <Card className="flex-1 p-5 sm:p-6">
          <h2 className="font-semibold">How they&apos;re open to you</h2>
          <p className="mt-1 text-sm text-muted">
            Of the {say(f.work)} that are your kind of work. {say(f.abroad)} are open to you at a company abroad, or to people anywhere.
          </p>
          <dl className="mt-2 divide-y divide-line text-sm tabular-nums">
            {f.access.map((a) => (
              <div key={a.access} className="flex items-baseline justify-between gap-3 py-1.5">
                <dt>{ACCESS[a.access]}</dt>
                <dd className="font-medium">
                  {say(a.n)} <span className="font-normal text-muted">({share(a.n, f.work)})</span>
                </dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </div>
  );
}

/** By the country a listing belongs to, and by source: how much of what came from there was for you. */
export function WhereFrom({ f, sourceName }: { f: Found; sourceName: (id: string) => string }) {
  const known = f.countries.filter((c) => c.from);
  const none = f.countries.find((c) => !c.from);
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card className="p-5 sm:p-6">
        <h2 className="font-semibold">By country</h2>
        <p className="mt-1 text-sm text-muted">Where the company is from by its own details, or the only country a listing names. Your kind of work only.</p>
        {known.length ? <Table label="Listings by country" head={["Country", "Your kind of work", "For you", "High fit"]} rows={known.slice(0, 12).map((c) => ({ key: c.from, cells: [countryName(c.from), say(c.n), say(c.fit), say(c.high)] }))} /> : <p className="mt-2 text-sm">No listing says where it&apos;s from.</p>}
        {none && <p className="mt-2 text-xs text-muted">Not known for {say(none.n)} more, {say(none.fit)} of them for you.</p>}
      </Card>
      <Card className="p-5 sm:p-6">
        <h2 className="font-semibold">What each source brings</h2>
        <p className="mt-1 text-sm text-muted">Which places bring what&apos;s for you, and which mostly don&apos;t.</p>
        {f.sources.length ? <Table label="Listings by source" head={["Source", "Came in", "Your kind of work", "For you", "High fit"]} rows={f.sources.slice(0, 14).map((s) => ({ key: s.source, cells: [sourceName(s.source), say(s.n), say(s.work), say(s.fit), say(s.high)] }))} /> : <p className="mt-2 text-sm">Nothing came in.</p>}
      </Card>
    </div>
  );
}

const monthName = (m: string, long = false) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", long ? { month: "long", year: "numeric", timeZone: "UTC" } : { month: "short", timeZone: "UTC" });
/** What was sent and what came back, and the same month by month. */
export function CameBack({ r, months, label, names }: { r: Results; months: ReturnType<typeof byMonth>; label: string; names: { sent: string; hint: string; talk: string; won: string } }) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card className="p-5 sm:p-6">
        <h2 className="font-semibold">What came of what you sent</h2>
        <p className="mb-4 mt-1 text-sm text-muted">{names.hint}</p>
        <Funnel
          steps={[
            { label: names.sent, value: r.sent, hint: r.waiting ? `${say(r.waiting)} too recent to say` : undefined },
            { label: "Answered by a person", value: r.answered },
            { label: "Good answers", value: r.good, hint: "interested, asking for more, a call or better" },
            { label: names.talk, value: r.talk },
            { label: names.won, value: r.won },
          ]}
        />
      </Card>
      <Card className="p-5 sm:p-6">
        <h2 className="font-semibold">Month by month</h2>
        <p className="mb-2 mt-1 text-sm text-muted">By when each went out, however late its answer came. The latest month has had the least time.</p>
        {months.length ? (
          <Columns
            columns={months.map((m) => ({ key: m.month, label: monthName(m.month), name: monthName(m.month, true), parts: [m.good, m.sent - m.good], aside: m.waiting }))}
            series={["Good answer", "No good answer, or none yet"]}
            aside="Too recent to say"
            head="Month"
            what={`Sent by month: ${months.map((m) => `${monthName(m.month, true)} ${m.sent}, ${m.good} with a good answer`).join("; ")}.`}
          />
        ) : (
          <p className="text-sm">Nothing went out in the last {label}.</p>
        )}
      </Card>
    </div>
  );
}

const THAN: Record<Kind["than"], { label: string; cls: string }> = {
  more: { label: "Clearly more", cls: "text-emerald-700" },
  fewer: { label: "Clearly fewer", cls: "text-amber-800" },
  "": { label: "No clear difference", cls: "text-muted" },
  few: { label: "Too few to say", cls: "text-muted" },
};
/** Which kinds of listings brought good answers, and what was made of it. */
export function WhatWorked({ kinds, learned, on, preferences, sourceName }: { kinds: Kind[]; learned: Learned | null; on: boolean; preferences: string; sourceName: (id: string) => string }) {
  const lessons = learned?.lessons ?? [];
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="font-semibold">What brought good answers</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted">
        Your finished applications and emails, by what was known of the listing. A difference is called clear only with at least {MIN} on both sides, and when chance would hardly make it. Two things that go together needn&apos;t cause each other.
      </p>
      <div className="mt-3 rounded-xl border border-line p-3 text-sm">
        {!on ? (
          <>
            Your results don&apos;t move the fit:{" "}
            <Link href={preferences} className={link}>
              it&apos;s switched off
            </Link>
            .
          </>
        ) : lessons.length ? (
          <>
            <p className="font-medium">What it adds to a fit, or takes</p>
            <ul className="mt-1 space-y-1">
              {lessons.map((l) => (
                <li key={`${l.trait}:${l.value}`}>
                  <span className="font-medium tabular-nums">{l.points > 0 ? `+${l.points}` : `−${Math.abs(l.points)}`}</span> <span className="text-muted">{l.say}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">
              Never more than 5 points for one listing, and never whom it&apos;s for.{" "}
              <Link href={preferences} className={link}>
                Switch it off
              </Link>
            </p>
          </>
        ) : (
          <span className="text-muted">Nothing is clear enough yet to move a fit.</span>
        )}
      </div>
      {kinds.length > 0 && (
        <div className="mt-2 divide-y divide-line">
          {TRAIT_IDS.filter((t) => kinds.some((k) => k.trait === t)).map((t, i) => (
            <details key={t} open={i === 0} className="py-3">
              <summary className="cursor-pointer text-sm font-medium text-brand-700">{TRAITS[t]}</summary>
              <Table
                label={`Results by: ${TRAITS[t].toLowerCase()}`}
                head={["", "Finished", "Answered", "Good answers", "Against the others"]}
                rows={kinds
                  .filter((k) => k.trait === t)
                  .slice(0, 8)
                  .map((k) => ({ key: k.value, cells: [sayTrait(t, k.value, sourceName), say(k.n), `${say(k.answered)} (${share(k.answered, k.n)})`, `${say(k.good)} (${share(k.good, k.n)})`, <span key="than" className={THAN[k.than].cls}>{THAN[k.than].label}</span>] }))}
              />
            </details>
          ))}
        </div>
      )}
    </Card>
  );
}
