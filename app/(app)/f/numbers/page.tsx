import { Columns } from "@/components/Columns";
import { Funnel } from "@/components/Funnel";
import Link from "@/components/Link";
import { SentChart } from "@/components/SentChart";
import { WorkspacePage } from "@/components/WorkspacePage";
import { CameBack, NumbersFilter, WhatWorked, WhereFrom, WhomFor } from "@/components/NumbersParts";
import { Card, EmptyState, Stat } from "@/components/ui";
import { seekerOf } from "@/lib/freelance/match";
import { workNumbers } from "@/lib/freelance/numbers";
import { workAttempts } from "@/lib/freelance/results";
import { SOURCE_NAME } from "@/lib/freelance/source-names";
import { STAGES } from "@/lib/freelance/stages";
import { AGES, getWorkPrefs, whoIsLooking } from "@/lib/freelance/store";
import { LEARNED_KEY, learnedFrom } from "@/lib/relevance/learning";
import { pageNumbers, PERIODS } from "@/lib/relevance/numbers-page";
import { setting } from "@/lib/settings";
import { requireFreelance } from "@/lib/session";
import { baseOf, MODES } from "@/lib/workspace-types";

export const metadata = { title: "Numbers" };

const say = (n: number) => n.toLocaleString("en");
const sourceName = (id: string) => (id === "manual" ? "Added by you" : id === "boards" ? "Companies' careers pages" : (SOURCE_NAME[id] ?? id));
const share = (a: number, of: number) => (of ? `${Math.round((a / of) * 100)}%` : "–");
const money = (m: Record<string, number>) =>
  Object.entries(m)
    .map(([currency, n]) => `${currency}\u00a0${n.toLocaleString("en", { maximumFractionDigits: 0 })}`)
    .join(" + ");

/** What came in, what was sent and what came of it: counted from this workspace's own records, nothing estimated. */
export default async function NumbersPage({ searchParams }: { searchParams: Promise<{ days?: string; place?: string }> }) {
  const w = (await requireFreelance()).workspace;
  const words = MODES[w.mode];
  const at = baseOf(w.mode);
  const prefs = getWorkPrefs();
  const whom = pageNumbers(await searchParams, seekerOf(whoIsLooking()), prefs.highFit, (d) => workAttempts(Date.now(), d));
  const { days, label } = whom;
  const n = workNumbers(days);
  const won = n.clients.byStage.won ?? 0;
  const fresh = n.ages.filter((a) => a.id === "1" || a.id === "3").reduce((sum, a) => sum + a.n, 0);
  const stages = STAGES.filter((s) => s.id !== "archived" && n.clients.byStage[s.id]);
  const nothing = !n.look && !n.steps.found && !n.went.length && !n.clients.total;
  return (
    <WorkspacePage w={w} title="Numbers" subtitle="What came in, what you sent and what came of it. Counted from this workspace's own records; nothing here is an estimate.">
      {nothing ? (
        <EmptyState
          icon="trend"
          title="Nothing to count yet"
          action={
            <Link href={`${at}/sources`} className="btn btn-primary">
              See the sources
            </Link>
          }
        >
          Listings are counted from the moment they arrive, and {words.pieces} from the day they go out.
        </EmptyState>
      ) : (
        <>
          <NumbersFilter base={`${at}/numbers`} days={days} periods={PERIODS} place={whom.place} places={whom.places} />
          <section aria-label="In short" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="To look at now" value={say(n.look)} hint={`${say(fresh)} posted in the last 3 days`} href={`${at}/opportunities?age=all`} />
            <Stat label={`Sent, ${label}`} value={say(n.sent)} hint={`${words.pieces} that went out`} href={`${at}/outbox`} />
            <Stat label={`Answered, ${label}`} value={say(n.answered)} hint={`${share(n.answered, n.sent)} of the ${say(n.sent)} sent`} href={`${at}/replies`} />
            <Stat label="Won so far" value={say(won)} hint={won ? `${money(n.clients.confirmed) || "no amount written down"} confirmed` : "clients who said yes"} href={`${at}/clients`} />
          </section>

          <Card className="p-5 sm:p-6">
            <h2 className="font-semibold">Sent and answered</h2>
            <p className="mb-4 mt-1 text-sm text-muted">Each one stands on the day it went out, however late its answer came. The newest ones have had the least time to be answered.</p>
            {n.went.length ? <SentChart went={n.went} days={days} pieces={words.Pieces} /> : <p className="text-sm">Nothing went out in the last {label}.</p>}
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="flex flex-col gap-4">
              <Card className="p-5 sm:p-6">
                <h2 className="font-semibold">How fresh the open listings are</h2>
                <p className="mt-1 text-sm text-muted">{say(n.look)} to look at now, by when the client posted them.</p>
                <Columns
                  columns={n.ages.map((a) => {
                    const age = AGES.find((x) => x.id === a.id)!;
                    return { key: a.id, label: age.label, name: age.name, parts: [a.n] };
                  })}
                  series={["Listings"]}
                  head="Posted"
                  what={`Open listings by when they were posted: ${n.ages.map((a) => `${AGES.find((x) => x.id === a.id)!.name.toLowerCase()} ${a.n}`).join(", ")}.`}
                />
              </Card>
              <Card className="flex-1 p-5 sm:p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-semibold">Clients now</h2>
                  <Link href={`${at}/clients`} className="text-sm font-medium text-brand-700 underline underline-offset-4">
                    The board
                  </Link>
                </div>
                {stages.length ? (
                  <dl className="mt-2 grid gap-x-8 text-sm tabular-nums sm:grid-cols-2">
                    {stages.map((s) => (
                      <div key={s.id} className="flex items-baseline justify-between gap-3 border-b border-line py-1.5">
                        <dt className="text-muted">{s.label}</dt>
                        <dd className="font-medium">{say(n.clients.byStage[s.id])}</dd>
                      </div>
                    ))}
                    {Object.keys(n.clients.quoted).length > 0 && (
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5 sm:col-span-2">
                        <dt className="text-muted">Quoted and still open</dt>
                        <dd className="font-medium">{money(n.clients.quoted)}</dd>
                      </div>
                    )}
                  </dl>
                ) : (
                  <p className="mt-1 text-sm text-muted">Nobody on the board yet.</p>
                )}
              </Card>
            </div>
            <Card className="p-5 sm:p-6">
              <h2 className="font-semibold">From listing to client</h2>
              <p className="mb-4 mt-1 text-sm text-muted">
                What became of the listings that came in during the last {label}. {words.Pieces} written without a listing aren&apos;t in it.
              </p>
              <Funnel
                steps={[
                  { label: "Came in", value: n.steps.found, hint: "of the kinds you collect" },
                  { label: "Kept", value: n.steps.kept, hint: "saved, applied to or written about" },
                  { label: `${words.Pieces} written`, value: n.steps.written },
                  { label: "Sent", value: n.steps.sent },
                  { label: "Answered by a person", value: n.steps.answered },
                  { label: "Won", value: n.steps.won },
                ]}
              />
              {n.exactFrom && <p className="mt-3 text-xs text-muted">Counted as they arrive since {new Date(n.exactFrom).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })}. Of earlier ones, only those still here are counted.</p>}
            </Card>
          </div>

          {n.sources.length > 0 && (
            <Card className="p-5 sm:p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-semibold">By source</h2>
                <Link href={`${at}/sources`} className="text-sm font-medium text-brand-700 underline underline-offset-4">
                  All sources
                </Link>
              </div>
              <p className="mt-1 text-sm text-muted">The last {label}; &ldquo;To look at&rdquo; is now. The ones that brought answers come first.</p>
              <div className="-mx-5 mt-3 overflow-x-auto px-5 sm:mx-0 sm:px-0" tabIndex={0} role="group" aria-label="Numbers by source">
                <table className="w-full min-w-[34rem] text-left text-sm">
                  <thead className="text-xs text-muted">
                    <tr>
                      {["Source", "Came in", "To look at", "Kept", "Sent", "Answered"].map((h, i) => (
                        <th key={h} scope="col" className={`py-2 font-medium ${i ? "pl-4 text-right" : ""}`}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line tabular-nums">
                    {n.sources.map((s) => (
                      <tr key={s.source}>
                        <th scope="row" className="py-2 font-medium">
                          {s.source ? (SOURCE_NAME[s.source] ?? s.source) : "Written without a listing"}
                        </th>
                        <td className="py-2 pl-4 text-right">{say(s.found)}</td>
                        <td className="py-2 pl-4 text-right">{say(s.look)}</td>
                        <td className="py-2 pl-4 text-right">{say(s.kept)}</td>
                        <td className="py-2 pl-4 text-right">{say(s.sent)}</td>
                        <td className="py-2 pl-4 text-right">{s.sent ? `${say(s.answered)} (${share(s.answered, s.sent)})` : "–"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          <WhomFor
            f={whom.found}
            highFit={prefs.highFit}
            label={label}
            what="listings"
            links={{ fit: `${at}/opportunities?can=yes&age=all`, high: `${at}/high-fit`, out: (code) => `${at}/opportunities?can=no&age=all&why=${code}` }}
            preferences={`${at}/searches`}
          />
          <WhereFrom f={whom.found} sourceName={sourceName} />
          <CameBack
            r={whom.results}
            months={whom.months}
            label={label}
            names={{ sent: `${words.Pieces} sent`, hint: `${words.Pieces} about a listing that went out during the last ${label}. The country filter above counts here too.`, talk: w.mode === "contractor" ? "Interviews and calls" : "Meetings", won: w.mode === "contractor" ? "Contracts won" : w.mode === "freelance" ? "Projects won" : "Contracts and projects won" }}
          />
          <WhatWorked kinds={whom.kinds} learned={learnedFrom(setting(LEARNED_KEY))} on={prefs.learn} preferences={`${at}/searches#fit`} sourceName={sourceName} />
          <p className="text-sm text-muted">
            Answers from a person are counted, automatic replies aren&apos;t. How the checks themselves are running is on the{" "}
            <Link href={`${at}/health`} className="font-medium text-brand-700 underline underline-offset-4">
              Health page
            </Link>
            .
          </p>
        </>
      )}
    </WorkspacePage>
  );
}
