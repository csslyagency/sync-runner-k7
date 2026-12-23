"use client";

import Link from "@/components/Link";
import { useState } from "react";
import { markReplySeenAction, setJobMarkAction, setReplyKindAction } from "@/app/actions";
import type { ReplyRow } from "@/lib/replies";
import { LocalTime } from "./Connections";
import { Icon, Spinner } from "./ui";
import { useRefreshSoon } from "./refresh-soon";
import { usePress } from "./press";

const KINDS: { key: string; label: string; chip: string }[] = [
  { key: "interview", label: "Interview", chip: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  { key: "positive", label: "Positive", chip: "border-sky-200 bg-sky-50 text-sky-700" },
  { key: "info", label: "Wants more info", chip: "border-violet-200 bg-violet-50 text-violet-700" },
  { key: "rejection", label: "Rejection", chip: "border-rose-200 bg-rose-50 text-rose-700" },
  { key: "auto", label: "Automatic reply", chip: "border-stone-200 bg-stone-100 text-stone-600" },
  { key: "ooo", label: "Out of office", chip: "border-stone-200 bg-stone-100 text-stone-600" },
  { key: "other", label: "Unsorted", chip: "border-stone-200 bg-white text-stone-600" },
];

/** Gmail's search for this reply, opened in the account you send from. */
function gmailLink(r: ReplyRow, mailbox: string): string {
  const subject = (r.reply_subject ?? r.subject).replace(/^(re|fwd?|aw):\s*/gi, "").slice(0, 80);
  const q = `${r.reply_from ? `from:${r.reply_from} ` : ""}"${subject}"`;
  return `https://mail.google.com/mail/u/${encodeURIComponent(mailbox || "0")}/#search/${encodeURIComponent(q)}`;
}

function Reply({ r, mailbox }: { r: ReplyRow; mailbox: string }) {
  const [seen, setSeen] = useState(Boolean(r.reply_seen_at));
  const [kind, setKind] = useState(r.reply_kind ?? "other");
  const [mark, setMark] = useState(r.job_mark);
  const [open, setOpen] = useState(false);
  const [pending, press] = usePress();
  const refreshSoon = useRefreshSoon();
  const k = KINDS.find((x) => x.key === kind) ?? KINDS[KINDS.length - 1];
  const read = (value: boolean) => {
    setSeen(value);
    press(() => markReplySeenAction(r.id, value).then(refreshSoon), () => setSeen(!value));
  };
  const expand = () => {
    setOpen((o) => !o);
    if (!seen) read(true); // opening it is reading it
  };
  return (
    <li className={`rounded-2xl border p-4 transition-colors ${seen ? "border-line bg-white" : "border-brand-200 bg-brand-50/40"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm">
            {!seen && <span className="h-2 w-2 rounded-full bg-brand-600" aria-label="Unread" />}
            <span className="font-semibold">{r.company}</span>
            {r.job_title && <span className="text-muted">· {r.job_title}</span>}
          </p>
          <p className="mt-0.5 truncate text-xs text-muted">
            {r.reply_from ?? r.to_email} replied <LocalTime iso={r.reply_at} /> · you wrote <LocalTime iso={r.sent_at} />
          </p>
        </div>
        <span className={`chip relative pr-5 ${k.chip}`} title="Change the kind if it's wrong">
          <select
            className="-my-1 cursor-pointer appearance-none bg-transparent py-1 text-[12px] font-medium outline-none [field-sizing:content] focus-visible:underline"
            value={kind}
            onChange={(e) => {
              const next = e.target.value;
              setKind(next);
              press(() => setReplyKindAction(r.id, next), () => setKind(kind));
            }}
            aria-label="Kind of reply"
          >
            {KINDS.map((x) => (
              <option key={x.key} value={x.key}>
                {x.label}
              </option>
            ))}
          </select>
          <Icon name="chevron" className="pointer-events-none absolute right-1.5 h-3 w-3 rotate-90" />
        </span>
      </div>
      <button type="button" className="mt-2 block w-full text-left" onClick={expand} aria-expanded={open}>
        <p className="text-sm font-medium">{r.reply_subject || "(no subject)"}</p>
        <p className={`mt-1 whitespace-pre-line text-sm text-muted ${open ? "" : "line-clamp-3"}`}>{r.reply_snippet || "No preview yet: it's read from Gmail with the next check."}</p>
      </button>
      {open && (
        <div className="mt-3 rounded-xl bg-canvas p-3 text-xs text-muted">
          <p className="font-medium text-ink">Your email: {r.subject}</p>
          <p className="mt-1 whitespace-pre-line">{r.body.slice(0, 1500)}</p>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <a className="btn btn-sm" href={gmailLink(r, mailbox)} target="_blank" rel="noreferrer">
          Open in Gmail <Icon name="external" className="h-3 w-3" />
        </a>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => read(!seen)} disabled={pending}>
          {seen ? "Mark unread" : "Mark read"}
        </button>
        {r.job_id && mark !== "interview" && (kind === "interview" || kind === "positive" || kind === "info") && (
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            disabled={pending}
            onClick={() => {
              setMark("interview");
              press(() => setJobMarkAction(r.job_id!, "interview").then(refreshSoon), () => setMark(mark));
            }}
          >
            Mark the job &ldquo;Interview&rdquo;
          </button>
        )}
        {mark === "interview" && <span className="chip border-emerald-200 bg-emerald-50 text-emerald-700">Interview ✓</span>}
        {r.job_id && (
          <Link className="text-xs font-medium text-brand-600 hover:underline" href={`/jobs/${r.job_id}`}>
            The job
          </Link>
        )}
        {pending && <Spinner />}
      </div>
    </li>
  );
}

export function RepliesList({ rows, mailbox }: { rows: ReplyRow[]; mailbox: string }) {
  if (!rows.length) return <p className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-muted">No replies here.</p>;
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <Reply key={r.id} r={r} mailbox={mailbox} />
      ))}
    </ul>
  );
}
