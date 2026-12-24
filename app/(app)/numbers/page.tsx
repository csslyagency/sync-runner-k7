import Link from "@/components/Link";
import { CameBack, NumbersFilter, WhatWorked, WhereFrom, WhomFor } from "@/components/NumbersParts";
import { EmptyState, PageHeader, Stat } from "@/components/ui";
import { LEARNED_KEY, learnedFrom } from "@/lib/relevance/learning";
import { pageNumbers, PERIODS } from "@/lib/relevance/numbers-page";
import { getPrefs, whoLooks } from "@/lib/relevance/regular";
import { jobAttempts } from "@/lib/relevance/results";
import { requireUser } from "@/lib/session";
import { setting } from "@/lib/settings";
import { sourceLabel } from "@/lib/sources";

export const metadata = { title: "Numbers" };

const say = (n: number) => n.toLocaleString("en");

/** What came in, whom it was for, what was sent and what came of it: counted from this account's own records. */
export default async function NumbersPage({ searchParams }: { searchParams: Promise<{ days?: string; place?: string }> }) {
  await requireUser(); // this person's own data only
  const prefs = getPrefs();
  const n = pageNumbers(await searchParams, whoLooks(), prefs.highFit, (days) => jobAttempts(Date.now(), days));
  const { found: f, results: r } = n;
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Regular Jobs" title="Numbers" subtitle="What came in and whom it was for, what you sent and what came of it. Counted from your own records; nothing here is an estimate." />
      <NumbersFilter base="/numbers" days={n.days} periods={PERIODS} place={n.place} places={n.places} />
      <section aria-label="In short" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={`Came in, ${n.label}`} value={say(f.all)} hint={`${say(f.work)} your kind of work`} href="/jobs" />
        <Stat label="For you" value={say(f.fit)} hint={`${say(f.high)} of them high fits`} href="/high-fit" />
        <Stat label={`Sent, ${n.label}`} value={say(r.sent)} hint="emails and applications" href="/outbox" />
        <Stat label="Good answers" value={say(r.good)} hint={r.sent ? `${say(r.answered)} answered of ${say(r.sent)}` : "nothing sent yet"} href="/replies" />
      </section>
      {!f.all && !r.sent && !n.months.length ? (
        <EmptyState icon="trend" title="Nothing to count here">
          {n.place ? "No listing or result belongs to that country in this time." : "Jobs are counted from the moment they arrive, and results from the day something goes out."}{" "}
          {n.place && (
            <Link href="/numbers" className="font-medium text-brand-700 underline underline-offset-4">
              Every country
            </Link>
          )}
        </EmptyState>
      ) : (
        <>
          <WhomFor f={f} highFit={prefs.highFit} label={n.label} what="jobs" links={{ fit: "/jobs?only=fit", high: "/high-fit", out: (code) => `/jobs?only=out&why=${code}` }} preferences="/preferences" />
          <WhereFrom f={f} sourceName={sourceLabel} />
          <CameBack r={r} months={n.months} label={n.label} names={{ sent: "Applications and emails", hint: `Everything that went out about a job during the last ${n.label}: one line a job, whether you wrote or applied.`, talk: "Interviews", won: "Offers" }} />
          <WhatWorked kinds={n.kinds} learned={learnedFrom(setting(LEARNED_KEY))} on={prefs.learn} preferences="/preferences#fit" sourceName={sourceLabel} />
        </>
      )}
    </div>
  );
}
