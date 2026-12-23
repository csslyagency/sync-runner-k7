import { markAnswersSeenAction } from "@/app/actions";
import { ServerButton } from "@/components/Connections";
import { FilterForm } from "@/components/FilterForm";
import Link from "@/components/Link";
import { LocalWhen } from "@/components/LocalWhen";
import { CheckAnswers } from "@/components/OutboxButtons";
import { ReadingWords, ReadMailbox } from "@/components/ReadingForms";
import { Select } from "@/components/Select";
import { AddAnswer, WorkReplies } from "@/components/WorkReplies";
import { WorkspacePage } from "@/components/WorkspacePage";
import { EmptyState, Pills } from "@/components/ui";
import { isReplyView, listReplies, numbersBySource, replyNumbers, REPLY_PAGE, REPLY_VIEWS, sentLetters, type LetterLine, type ReplyFilter, type ReplyView } from "@/lib/freelance/replies";
import { isWorkReplyKind, replyKindLabel, WORK_REPLY_KINDS } from "@/lib/freelance/reply-kinds";
import { readingView } from "@/lib/freelance/reply-settings";
import { SOURCE_NAME } from "@/lib/freelance/source-names";
import { requireFreelance } from "@/lib/session";
import { stoppedForAll } from "@/lib/stop";
import { baseOf, MODES } from "@/lib/workspace-types";

export const metadata = { title: "Replies" };

const DAYS = [
  { v: "", label: "Any time" },
  { v: 7, label: "Last 7 days" },
  { v: 30, label: "Last 30 days" },
  { v: 90, label: "Last 90 days" },
];
const PERIODS = [
  { v: 30, label: "30 days" },
  { v: 90, label: "90 days" },
  { v: 0, label: "All time" },
];
type Query = { view?: string; q?: string; source?: string; kind?: string; days?: string; page?: string; letter?: string; period?: string };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const nameOf = (l: LetterLine) => [l.title.length > 60 ? `${l.title.slice(0, 59)}…` : l.title, l.client ?? l.to, day(l.sentAt)].filter(Boolean).join(" · ");

function Tally({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-3.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums">{value}</dd>
      {note && <dd className="text-xs text-muted">{note}</dd>}
    </div>
  );
}

/** What came back to what this workspace sent, and what that adds up to. */
export default async function RepliesPage({ searchParams }: { searchParams: Promise<Query> }) {
  const w = (await requireFreelance()).workspace;
  const words = MODES[w.mode];
  const at = baseOf(w.mode);
  const s = await searchParams;
  const f: ReplyFilter = {
    view: isReplyView(s.view) ? s.view : "all",
    q: String(s.q ?? "").slice(0, 100),
    source: String(s.source ?? "").slice(0, 60),
    kind: isWorkReplyKind(s.kind) ? s.kind : "",
    days: DAYS.some((d) => String(d.v) === s.days) ? Number(s.days) : 0,
    page: Math.max(1, Math.min(500, Math.floor(Number(s.page)) || 1)),
    letter: Math.max(0, Math.floor(Number(s.letter)) || 0),
  };
  const period = PERIODS.some((p) => String(p.v) === s.period) ? Number(s.period) : 30;
  const { rows, total, counts, sources } = listReplies(f);
  const reading = readingView();
  const n = replyNumbers(period);
  const bySource = n.sent ? numbersBySource(period) : [];
  const letters = sentLetters();
  const choices = letters.map((l) => ({ id: l.id, label: nameOf(l) }));
  const link = (over: Partial<ReplyFilter & { period: number }>) => {
    const x = { ...f, page: 1, period, ...over };
    const q = new URLSearchParams();
    if (x.view !== "all") q.set("view", x.view);
    if (x.q) q.set("q", x.q);
    if (x.source) q.set("source", x.source);
    if (x.kind) q.set("kind", x.kind);
    if (x.days) q.set("days", String(x.days));
    if (x.letter) q.set("letter", String(x.letter));
    if (x.period !== 30) q.set("period", String(x.period));
    if (x.page > 1) q.set("page", String(x.page));
    return `${at}/replies${q.size ? `?${q}` : ""}`;
  };
  const on = reading.boxes.filter((b) => b.on);
  const filtered = Boolean(f.q || f.source || f.kind || f.days || f.letter);
  const pages = Math.ceil(total / REPLY_PAGE);
  const rate = (a: number, of: number) => (of ? `${Math.round((a / of) * 100)}%` : "0%");
  const one = f.letter ? letters.find((l) => l.id === f.letter) : null;
  return (
    <WorkspacePage
      w={w}
      title="Replies"
      subtitle={
        on.length ? (
          <>
            Answers to what {w.name} sent, looked for in {on.map((b) => b.address).join(" and ")} without changing anything there.{" "}
            {on.map((b) => b.okAt).filter(Boolean).length > 0 && (
              <>
                Last looked <LocalWhen iso={on.map((b) => b.okAt ?? "").sort().at(-1)!} />.{" "}
              </>
            )}
            <Link href={`${at}/settings#answers`} className="underline underline-offset-4">
              Change this
            </Link>
          </>
        ) : (
          `Answers to the ${words.pieces} ${w.name} sent.`
        )
      }
      actions={
        <>
          {counts.unread > 0 && <ServerButton action={markAnswersSeenAction.bind(null, w.id)} label="Mark all read" busy="Marking…" className="btn btn-sm" />}
          {on.length > 0 && <CheckAnswers />}
        </>
      }
    >
      {on.length > 0 && stoppedForAll() && (
        <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="font-semibold">Everything automatic is stopped</span> by ColdDoor&apos;s owner, so nothing looks for answers by itself just now. Check now still does.
        </p>
      )}
      {on
        .filter((b) => b.error)
        .map((b) => (
          <p key={b.address} role="alert" className="break-words rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <span className="font-semibold">{b.address} couldn&apos;t be read.</span> {b.error}
            {!b.error!.includes(b.address) && " Answers there aren't found until it can be."}
          </p>
        ))}
      {!on.length && (
        <section className="card space-y-4 p-5 sm:p-6">
          <div>
            <h2 className="font-semibold">Let ColdDoor look for answers</h2>
            <p className="mt-1 text-sm text-muted">Off until you allow it, one mailbox at a time. Then answers show up here by themselves, and a client who wrote back moves to &ldquo;Client replied&rdquo;.</p>
          </div>
          {reading.boxes.length ? (
            <>
              <ReadingWords keep={reading.keep} />
              <div className="grid gap-3 sm:grid-cols-2">
                {reading.boxes.map((b) => (
                  <ReadMailbox key={b.address} box={b} />
                ))}
              </div>
            </>
          ) : (
            <p className="text-sm text-muted">
              No mailbox is connected here yet.{" "}
              <Link href={`${at}/settings#mailbox`} className="font-medium text-brand-700 underline underline-offset-4">
                Connect one
              </Link>{" "}
              first.
            </p>
          )}
          <p className="text-xs text-muted">Only Gmail and Google Workspace mailboxes can be read. Answers that arrive anywhere else can be added by hand below.</p>
        </section>
      )}
      {on.length > 0 && reading.missing.length > 0 && (
        <p className="rounded-2xl border border-line bg-white px-4 py-3 text-sm text-muted">
          Answers to {reading.missing.reduce((x, m) => x + m.letters, 0)} of the emails sent in the last 90 days arrive in {reading.missing.map((m) => m.from || "another mailbox").join(", ")}, which isn&apos;t read here. Add them by hand, or{" "}
          <Link href={`${at}/settings#answers`} className="underline underline-offset-4">
            allow it
          </Link>
          .
        </p>
      )}

      {(n.sent > 0 || n.bounced > 0 || n.failed > 0 || n.unsure > 0 || n.planned > 0 || period !== 30) && (
        <section aria-labelledby="numbers" className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="numbers" className="text-sm font-semibold">
              Sent {period ? `in the last ${period} days` : "so far"}, and what came of it
            </h2>
            <p className="flex gap-3 text-sm">
              {PERIODS.map((p) => (
                <Link key={p.v} href={link({ period: p.v })} aria-current={p.v === period ? "true" : undefined} className={p.v === period ? "font-semibold" : "text-muted underline underline-offset-4 hover:text-ink"}>
                  {p.label}
                </Link>
              ))}
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
            <Tally label="Sent" value={String(n.sent)} note={[n.confirmed && `${n.confirmed} seen in Sent mail`, n.accepted && `${n.accepted} accepted by Gmail`, n.yours && `${n.yours} sent by you`].filter(Boolean).join(" · ")} />
            <Tally label="Answered by a person" value={String(n.replied)} note={`${rate(n.replied, n.sent)} of the ${n.sent} sent`} />
            <Tally label={replyKindLabel("meeting", w.mode)} value={String(n.meeting)} note={`${n.positive} positive in all`} />
            <Tally label="Said no" value={String(n.declined)} />
            <Tally label="Came back" value={String(n.bounced)} note="the address takes no email" />
            <Tally label="Didn't go out" value={String(n.failed)} note={`${n.planned} planned · ${n.unsure} not sure`} />
          </dl>
          <p className="text-xs text-muted">
            Each one sent counts once, by the day it went, however many emails came back and forth. &ldquo;Sent&rdquo; is Gmail&apos;s word for it, or yours: nobody can confirm that an email reached the inbox. Automatic answers don&apos;t count as
            answers, and what came back doesn&apos;t count as sent.
          </p>
          {bySource.length > 1 && (
            <details className="text-sm">
              <summary className="w-fit cursor-pointer text-xs font-medium text-muted hover:text-ink">By where you found them</summary>
              <div className="mt-2 overflow-x-auto rounded-2xl border border-line bg-white">
                <table className="w-full min-w-[22rem] text-left text-sm">
                  <thead className="text-xs text-muted">
                    <tr>
                      <th scope="col" className="px-4 py-2 font-medium">Source</th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">Sent</th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">Answered</th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">Share</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line tabular-nums">
                    {bySource.map((x) => (
                      <tr key={x.source}>
                        <th scope="row" className="px-4 py-2 font-medium">{x.source ? (SOURCE_NAME[x.source] ?? x.source) : "No listing"}</th>
                        <td className="px-4 py-2 text-right">{x.sent}</td>
                        <td className="px-4 py-2 text-right">{x.replied}</td>
                        <td className="px-4 py-2 text-right">{rate(x.replied, x.sent)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </section>
      )}

      {f.letter ? (
        <p className="text-sm text-muted">
          Answers to <strong className="text-ink">{one ? nameOf(one) : "one you sent"}</strong>.{" "}
          <Link href={link({ letter: 0 })} className="underline underline-offset-4">
            Show all
          </Link>
        </p>
      ) : null}
      <Pills active={f.view} items={(Object.keys(REPLY_VIEWS) as ReplyView[]).filter((k) => k === "all" || k === f.view || counts[k] > 0).map((k) => ({ key: k, label: REPLY_VIEWS[k].label, href: link({ view: k }), count: counts[k] }))} />
      {(counts.all > 0 || filtered) && (
        <FilterForm
          action={`${at}/replies`}
          now={{ q: f.q, kind: f.kind, source: f.source, days: f.days ? String(f.days) : "" }}
          className="card grid grid-cols-2 items-end gap-3 p-4 lg:grid-cols-[1fr_auto_auto_auto_auto]"
        >
          {f.view !== "all" && <input type="hidden" name="view" value={f.view} />}
          {period !== 30 && <input type="hidden" name="period" value={period} />}
          {f.letter ? <input type="hidden" name="letter" value={f.letter} /> : null}
          <label className="col-span-2 block lg:col-span-1">
            <span className="label">Find</span>
            <input name="q" defaultValue={f.q} placeholder={`Client, ${w.mode === "contractor" ? "role" : "project"}, sender or words`} className="input" maxLength={100} />
          </label>
          <label className="block">
            <span className="label">Kind</span>
            <Select name="kind" defaultValue={f.kind} className="input">
              <option value="">Every kind</option>
              {WORK_REPLY_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {replyKindLabel(k.id, w.mode)}
                </option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="label">Source</span>
            <Select name="source" defaultValue={f.source} className="input">
              <option value="">Every source</option>
              {sources.map((x) => (
                <option key={x} value={x}>
                  {SOURCE_NAME[x] ?? x}
                </option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="label">Came in</span>
            <Select name="days" defaultValue={f.days ? String(f.days) : ""} className="input">
              {DAYS.map((d) => (
                <option key={d.v} value={d.v}>
                  {d.label}
                </option>
              ))}
            </Select>
          </label>
          <div className="flex gap-2">
            <button className="btn">Show</button>
            {filtered && (
              <Link href={link({ q: "", source: "", kind: "", days: 0, letter: 0 })} className="btn btn-ghost">
                Clear
              </Link>
            )}
          </div>
        </FilterForm>
      )}
      {rows.length ? (
        <WorkReplies rows={rows.map((r) => ({ ...r, letter: r.letter && { ...r.letter, body: r.letter.body.slice(0, 1500) } }))} letters={choices} />
      ) : (
        <EmptyState icon="mail" title={filtered || f.view !== "all" ? "Nothing here like that" : "No answers yet"}>
          {filtered || f.view !== "all"
            ? "Try another tab, or clear the search."
            : on.length
              ? "They show up here within about half an hour of arriving, while you've sent something in the last two weeks."
              : "They show up here once a mailbox may be read, or when you add one yourself."}
        </EmptyState>
      )}
      {pages > 1 && (
        <nav className="flex items-center justify-between text-sm" aria-label="Pages">
          {f.page > 1 ? (
            <Link href={link({ page: f.page - 1 })} className="btn btn-sm">
              Newer
            </Link>
          ) : (
            <span />
          )}
          <span className="text-muted">
            {f.page} of {pages}
          </span>
          {f.page < pages ? (
            <Link href={link({ page: f.page + 1 })} className="btn btn-sm">
              Older
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
      {choices.length > 0 && <AddAnswer letters={choices} today={new Date().toISOString().slice(0, 10)} />}
    </WorkspacePage>
  );
}
