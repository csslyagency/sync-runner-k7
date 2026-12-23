import { FilterForm } from "@/components/FilterForm";
import Link from "@/components/Link";
import { markAllRepliesSeenAction } from "@/app/actions";
import { LocalTime, ServerButton } from "@/components/Connections";
import { RepliesList } from "@/components/RepliesList";
import { Select } from "@/components/Select";
import { Card, PageHeader, Pills } from "@/components/ui";
import { replyStatus } from "@/lib/gmail";
import { automaticAnswers, listReplies, outcomes, REPLY_KINDS, replyCounts, replySources, unreadReplies, type ReplyFilter } from "@/lib/replies";
import { requireUser } from "@/lib/session";
import { sourceLabel } from "@/lib/sources";

export const metadata = { title: "Replies" };

const FILTERS: { key: ReplyFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  ...REPLY_KINDS.filter((k) => k.key !== "auto" && k.key !== "ooo").map((k) => ({ key: k.key as ReplyFilter, label: k.label })),
  { key: "auto", label: "Automatic" },
  { key: "ooo", label: "Out of office" },
];

const DAYS = [7, 30, 90];

function Metric({ label, value, note, href }: { label: string; value: string; note?: string; href?: string }) {
  const body = (
    <>
      <p className="text-[12px] text-muted">{label}</p>
      <p className="text-xl font-semibold tabular-nums">{value}</p>
      {note && <p className="text-[12px] text-muted">{note}</p>}
    </>
  );
  return href ? (
    <Link href={href} className="rounded-2xl border border-line bg-white p-3.5 transition hover:border-brand-200">
      {body}
    </Link>
  ) : (
    <div className="rounded-2xl border border-line bg-white p-3.5">{body}</div>
  );
}

export default async function RepliesPage({ searchParams }: { searchParams: Promise<{ filter?: string; q?: string; source?: string; days?: string }> }) {
  await requireUser(); // this person's own data only
  const sp = await searchParams;
  const filter = (FILTERS.find((f) => f.key === sp.filter)?.key ?? "all") as ReplyFilter;
  const q = (sp.q ?? "").slice(0, 80);
  const sources = replySources();
  const source = sources.includes(sp.source ?? "") ? sp.source! : "";
  const days = DAYS.includes(Number(sp.days)) ? Number(sp.days) : 0;
  const o = outcomes();
  const counts = replyCounts({ q, source, days });
  const rows = listReplies({ filter, q, source, days });
  const unread = unreadReplies();
  const gmail = replyStatus();
  const auto = filter === "all" || filter === "auto" || filter === "ooo" ? automaticAnswers(20) : [];
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const href = (f: ReplyFilter) => `/replies?${new URLSearchParams([["filter", f], ["q", q], ["source", source], ["days", days ? String(days) : ""]].filter(([, v]) => v)).toString()}`;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Replies"
        title="What came back"
        subtitle={
          gmail.connected ? (
            <>
              Found in your Gmail ({gmail.address}) by the scheduled run, read-only; {gmail.okAt ? <>last checked <LocalTime iso={gmail.okAt} /></> : "not checked yet"}. Only a short preview of each
              reply is kept.
            </>
          ) : (
            <>
              Connect Gmail in <Link className="font-medium text-brand-600 hover:underline" href="/settings#connections">Settings</Link> (an app password, read-only use) so
              replies are found. Signing in with Google doesn&apos;t give ColdDoor your mailbox.
            </>
          )
        }
        actions={unread > 0 ? <ServerButton action={markAllRepliesSeenAction} label="Mark all read" busy="Marking…" className="btn btn-sm" /> : undefined}
      />

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        <Metric label="Sent today" value={String(o.sentToday)} note={`${o.sentWeek} this week · ${o.sentMonth} in 30 days`} href="/outbox?tab=sent" />
        <Metric label="Companies emailed" value={String(o.companies)} note={`${o.sentAll} emails in all`} />
        <Metric label="Replied" value={String(o.replied)} note={`${pct(o.replyRate)} of companies`} />
        <Metric label="Interviews" value={String(o.interviews)} note={`${o.positive} positive or asking`} href="/replies?filter=interview" />
        <Metric label="Rejections" value={String(o.rejections)} href="/replies?filter=rejection" />
        <Metric label="Bounced · failed" value={`${o.bounced} · ${o.failed}`} note={`${o.pending} waiting to go out`} href="/outbox?tab=sent" />
      </section>
      <p className="-mt-3 text-xs text-muted">&ldquo;Sent&rdquo; means Gmail (or Brevo) took the email; nobody can confirm it reached the inbox. Automatic answers don&apos;t count as replies.</p>

      <div className="space-y-3">
        <Pills items={FILTERS.map((f) => ({ key: f.key, label: f.label, href: href(f.key), count: counts[f.key] }))} active={filter} />
        <FilterForm action="/replies" now={{ q, source, days: days ? String(days) : "" }} className="flex flex-wrap gap-2">
          {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
          <input name="q" type="search" defaultValue={q} placeholder="Search company, person, words" className="input h-9 w-full sm:w-64" aria-label="Search replies" />
          {sources.length > 0 && (
            <Select name="source" defaultValue={source} className="input h-9 w-auto py-1" aria-label="Where the job was found">
              <option value="">Every source</option>
              {sources.map((s) => (
                <option key={s} value={s}>
                  {sourceLabel(s)}
                </option>
              ))}
            </Select>
          )}
          <Select name="days" defaultValue={days ? String(days) : ""} className="input h-9 w-auto py-1" aria-label="When it came">
            <option value="">Any time</option>
            {DAYS.map((d) => (
              <option key={d} value={d}>
                Last {d} days
              </option>
            ))}
          </Select>
          <button className="btn">Search</button>
          {(q || source || days > 0) && (
            <Link href={filter === "all" ? "/replies" : `/replies?filter=${filter}`} className="btn btn-ghost">
              Clear
            </Link>
          )}
        </FilterForm>
      </div>

      <RepliesList rows={rows} mailbox={gmail.address} />

      {auto.length > 0 && (
        <Card className="p-5">
          <h2 className="text-sm font-semibold">Automatic answers</h2>
          <p className="mt-0.5 text-xs text-muted">Out of office and &ldquo;we got your email&rdquo; notes. Follow-ups still go out after these.</p>
          <ul className="mt-3 divide-y divide-line text-sm">
            {auto.map((a) => (
              <li key={a.id} className="py-2">
                <span className="font-medium">{a.company}</span> <span className="text-muted">· {a.note}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
