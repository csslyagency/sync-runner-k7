import { FilterForm } from "@/components/FilterForm";
import Link from "@/components/Link";
import { LookInSent } from "@/components/OutboxButtons";
import { LocalWhen } from "@/components/LocalWhen";
import { Select } from "@/components/Select";
import { WorkspacePage } from "@/components/WorkspacePage";
import { EmptyState, Pills } from "@/components/ui";
import { isOutboxView, listOutbox, OUTBOX_PAGE, OUTBOX_VIEWS, type OutboxFilter, type OutboxLine, type OutboxView } from "@/lib/freelance/outbox-list";
import { SEND_STATE, TONE } from "@/lib/freelance/send-states";
import { SOURCE_NAME } from "@/lib/freelance/source-names";
import { requireFreelance } from "@/lib/session";
import { baseOf, MODES } from "@/lib/workspace-types";

export const metadata = { title: "Outbox" };

const DAYS = [
  { v: "", label: "Any time" },
  { v: 7, label: "Last 7 days" },
  { v: 30, label: "Last 30 days" },
  { v: 90, label: "Last 90 days" },
];
type Query = { view?: string; q?: string; source?: string; days?: string; page?: string };

/** Everything that was approved or sent from this workspace, exactly as it was, and what became of it. */
export default async function OutboxPage({ searchParams }: { searchParams: Promise<Query> }) {
  const w = (await requireFreelance()).workspace;
  const words = MODES[w.mode];
  const at = baseOf(w.mode);
  const s = await searchParams;
  const f: OutboxFilter = {
    view: isOutboxView(s.view) ? s.view : "all",
    q: String(s.q ?? "").slice(0, 100),
    source: String(s.source ?? "").slice(0, 60),
    days: DAYS.some((d) => String(d.v) === s.days) ? Number(s.days) : 0,
    page: Math.max(1, Math.min(500, Math.floor(Number(s.page)) || 1)),
  };
  const { rows, total, counts, sources } = listOutbox(f);
  const link = (over: Partial<OutboxFilter>) => {
    const n = { ...f, page: 1, ...over };
    const q = new URLSearchParams();
    if (n.view !== "all") q.set("view", n.view);
    if (n.q) q.set("q", n.q);
    if (n.source) q.set("source", n.source);
    if (n.days) q.set("days", String(n.days));
    if (n.page > 1) q.set("page", String(n.page));
    return `${at}/outbox${q.size ? `?${q}` : ""}`;
  };
  const filtered = Boolean(f.q || f.source || f.days);
  const pages = Math.ceil(total / OUTBOX_PAGE);
  return (
    <WorkspacePage
      w={w}
      title="Outbox"
      subtitle={`What was approved or sent from ${w.name}, as it was at that moment, and what became of it. "Sent" is Gmail's word for it; "confirmed" means its copy is in the mailbox's Sent mail.`}
      actions={counts.unsure > 0 || counts.sent > 0 ? <LookInSent /> : undefined}
    >
      <Pills active={f.view} items={(Object.keys(OUTBOX_VIEWS) as OutboxView[]).filter((k) => k === "all" || k === f.view || counts[k] > 0).map((k) => ({ key: k, label: OUTBOX_VIEWS[k].label, href: link({ view: k }), count: counts[k] }))} />
      <FilterForm action={`${at}/outbox`} now={{ q: f.q, source: f.source, days: f.days ? String(f.days) : "" }} className="card grid grid-cols-2 items-end gap-3 p-4 sm:grid-cols-[1fr_auto_auto_auto]">
        {f.view !== "all" && <input type="hidden" name="view" value={f.view} />}
        <label className="col-span-2 block sm:col-span-1">
          <span className="label">Find</span>
          <input name="q" defaultValue={f.q} placeholder={`Client, ${w.mode === "contractor" ? "role" : "project"} or address`} className="input" maxLength={100} />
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
          <span className="label">When</span>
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
            <Link href={link({ q: "", source: "", days: 0 })} className="btn btn-ghost">
              Clear
            </Link>
          )}
        </div>
      </FilterForm>
      {rows.length ? (
        <section className="card overflow-hidden" aria-label="What was sent">
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <Line key={r.id} r={r} at={at} />
            ))}
          </ul>
        </section>
      ) : (
        <EmptyState icon="send" title={filtered || f.view !== "all" ? "Nothing here like that" : "Nothing sent yet"}>
          {filtered || f.view !== "all" ? "Try another tab, or clear the search." : `${words.Pieces} you approve, send or mark as sent are kept here, with what became of each.`}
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
    </WorkspacePage>
  );
}

/** One of them. What was sent stays readable in full, whatever happened to the draft since. */
function Line({ r, at }: { r: OutboxLine; at: string }) {
  const st = SEND_STATE[r.state];
  const time = r.sentAt ?? r.dueAt ?? r.createdAt;
  return (
    <li className="px-4 py-3.5 sm:px-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <Link href={`${at}/proposals/${r.proposalId}`} className="min-w-0 flex-1 basis-60 font-medium hover:text-brand-700">
          {r.title}
        </Link>
        {r.repliedAt && (
          <Link href={`${at}/replies?letter=${r.id}`} className={`chip ${TONE.good} hover:underline`}>
            Answered <LocalWhen iso={r.repliedAt} dateOnly />
          </Link>
        )}
        <span className={`chip ${TONE[st.tone]}`} title={st.says}>
          {st.label}
        </span>
        {r.auto && <span className="chip">By your automation</span>}
        <span className="text-xs text-faint">
          {r.state === "scheduled" ? "goes " : r.state === "dryrun" ? "would have gone " : ""}
          <LocalWhen iso={time} />
        </span>
      </div>
      <p className="mt-1 break-words text-sm text-muted">
        {r.client ?? "No client named"}
        {r.channel === "email" && r.to ? ` · to ${r.to}` : " · on their page"}
        {r.from ? ` from ${r.from}` : ""}
        {r.source ? ` · found on ${SOURCE_NAME[r.source] ?? r.source}` : ""}
      </p>
      {r.error && r.state !== "accepted" && r.state !== "confirmed" && <p className="mt-1 text-sm text-amber-800">{r.error}</p>}
      <details className="mt-1.5 text-sm">
        <summary className="w-fit cursor-pointer text-xs font-medium text-muted hover:text-ink">The text</summary>
        <div className="mt-2 space-y-2 rounded-xl border border-line bg-canvas p-3">
          <p className="font-medium">{r.subject}</p>
          <p className="whitespace-pre-wrap break-words text-ink/85">{r.body}</p>
          {r.file && <p className="text-xs text-muted">Attached: {r.file.name}</p>}
          {r.dueWhy && <p className="text-xs text-muted">When: {r.dueWhy}</p>}
        </div>
      </details>
    </li>
  );
}
