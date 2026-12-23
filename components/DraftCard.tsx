"use client";

import Link from "@/components/Link";
import { memo, useState, useTransition } from "react";
import { useInBrowser } from "./useInBrowser";
import {
  bulkDraftAction,
  cancelScheduledAction,
  followupAction,
  markSentAction,
  rewriteDraftAction,
  setDraftResumeAction,
  setDraftSenderAction,
  setOutcomeAction,
  settleSendAction,
  tailorDraftAction,
  updateDraftAction,
} from "@/app/actions";
import { gmailComposeUrl } from "@/lib/compose";
import type { ResumeChoice } from "@/lib/resume-versions";
import type { DraftRow, EmailStatus } from "@/lib/types";
import { EmailBadge, StatusPill } from "./Badges";
import { Avatar, Icon, Spinner } from "./ui";
import { whyNot } from "./why-not";

export type DraftView = DraftRow & {
  company_name: string;
  email_status: EmailStatus | null;
  followup_due?: boolean;
  attach_label?: string;
  attach_href?: string | null;
};

const GOOD = "border-emerald-200 bg-emerald-50 text-emerald-700";
const BAD = "border-red-200 bg-red-50 text-red-700";
const DELIVERY: Record<string, [string, string]> = {
  delivered: ["Delivered", GOOD],
  opened: ["Opened", GOOD],
  clicked: ["Link clicked", GOOD],
  delayed: ["Delayed", "border-amber-200 bg-amber-50 text-amber-800"],
  bounced: ["Bounced", BAD],
  blocked: ["Blocked", BAD],
  spam: ["Marked as spam", BAD],
};

function writer(by: string | null): string {
  if (!by || by === "template") return "Template";
  if (by.startsWith("gemini:")) return `Gemini · ${by.slice(7).replace(/^gemini-/, "")}`;
  if (by === "claude-code") return "Claude Code";
  if (by.startsWith("claude:")) return `Claude · ${by.slice(7).replace(/^claude-/, "")}`;
  if (by.startsWith("claude")) return "Claude";
  return by;
}

function when(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export const DraftCard = memo(function DraftCard({
  draft,
  senders = [],
  defaultSender = "",
  onlySender = false,
  canCancel,
  selectable,
  selected,
  onSelect,
  aiOn,
}: {
  draft: DraftView;
  senders?: string[];
  defaultSender?: string;
  /** everything goes from the default sender (sending through your Gmail) */
  onlySender?: boolean;
  canCancel?: boolean;
  aiOn?: boolean;
  selectable?: boolean;
  selected?: boolean;
  onSelect?: (id: number, checked: boolean) => void;
}) {
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const [to, setTo] = useState(draft.to_email ?? "");
  const [pending, start] = useTransition();
  // which control started the work: only that button shows the wheel, while every action stays disabled
  const [busyKey, setBusyKey] = useState<string | null>(null);
  if (!pending && busyKey !== null) setBusyKey(null); // the transition has ended: forget it
  const busy = (key: string) => pending && busyKey === key;
  const [note, setNote] = useState<string | null>(null);
  const [by, setBy] = useState(draft.generated_by);
  const inBrowser = useInBrowser();
  const editable = ["draft", "approved", "failed", "skipped"].includes(draft.status);
  const dirty = subject !== draft.subject || body !== draft.body || to !== (draft.to_email ?? "");
  const sentish = ["sent", "replied", "interview", "closed"].includes(draft.status);
  // handed over, but the answer never came (lib/send-state.ts)
  const unsure = draft.status === "sending" && draft.outcome === "unknown";
  const late = inBrowser && draft.status === "scheduled" && Boolean(draft.sent_at) && Date.parse(draft.sent_at!) < Date.now();
  const words = body.split(/\s+/).filter(Boolean).length;
  // with one possible sender (your Gmail) that's what it goes from, whatever an old draft says
  const from = (editable && onlySender ? defaultSender : draft.sender_email) || defaultSender;

  const run = (key: string, fn: () => Promise<unknown>, done?: string) => {
    setBusyKey(key);
    start(async () => {
      try {
        await fn();
        if (done) setNote(done);
      } catch (e) {
        setNote(whyNot(e));
      }
    });
  };

  return (
    <article className={`card card-lift p-4 sm:p-5 ${selected ? "ring-2 ring-brand-500" : ""}`}>
      <div className="flex flex-wrap items-center gap-2">
        {selectable && !unsure && (
          <input type="checkbox" className="h-4 w-4 accent-[#5b42f3]" checked={selected} onChange={(e) => onSelect?.(draft.id, e.target.checked)} aria-label="Select email" />
        )}
        <Avatar name={draft.company_name} size={28} />
        <Link href={`/startups/${draft.company_id}`} className="font-semibold tracking-tight hover:text-brand-700">
          {draft.company_name}
        </Link>
        {draft.kind === "followup" && <span className="chip">Follow-up</span>}
        <StatusPill status={draft.status} unsure={unsure} />
        {draft.email_status && <EmailBadge status={draft.email_status} />}
        {draft.delivery && DELIVERY[draft.delivery] && (
          <span
            className={`chip ${DELIVERY[draft.delivery][1]}`}
            title={`${DELIVERY[draft.delivery][0]} (Brevo)${inBrowser && draft.delivery_at ? `, ${new Date(draft.delivery_at).toLocaleString()}` : ""}${draft.delivery_note ? `: ${draft.delivery_note}` : ""}`}
          >
            {DELIVERY[draft.delivery][0]}
          </span>
        )}
        <span className="ml-auto text-xs text-faint">
          {writer(by)}
          {!inBrowser || !draft.sent_at
            ? ""
            : late
              ? ` · was due ${when(draft.sent_at)}, not confirmed yet`
              : draft.status === "scheduled"
                ? ` · goes out ${when(draft.sent_at)}`
                : unsure
                  ? ` · tried ${when(draft.claimed_at ?? draft.sent_at)}`
                  : draft.status === "sending"
                    ? " · being sent now"
                    : ` · sent ${when(draft.sent_at)}`}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2">
        <label className="grid grid-cols-[3.5rem_1fr] items-center gap-2">
          <span className="text-xs font-semibold text-muted">To</span>
          <input className="input" value={to} onChange={(e) => setTo(e.target.value)} disabled={!editable} placeholder="founder@company.com" />
        </label>
        {(senders.length > 0 || draft.sender_email) && (
          <div className="grid grid-cols-[3.5rem_1fr] items-center gap-2">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted">From{busy("sender") && <Spinner className="text-brand-600" />}</span>
            {editable && senders.length > 0 && !onlySender ? (
              <select
                className="input"
                aria-label="From"
                value={senders.includes(from) ? from : ""}
                disabled={pending}
                onChange={(e) => run("sender", () => setDraftSenderAction(draft.id, e.target.value === defaultSender ? "" : e.target.value), "Sender changed")}
              >
                {!senders.includes(from) && <option value="">{from || "Choose a sender"}</option>}
                {senders.map((s) => (
                  <option key={s} value={s}>
                    {s}
                    {s === defaultSender ? " (default)" : ""}
                  </option>
                ))}
              </select>
            ) : (
              <span className="truncate text-sm text-muted">{from}</span>
            )}
          </div>
        )}
        <label className="grid grid-cols-[3.5rem_1fr] items-center gap-2">
          <span className="text-xs font-semibold text-muted">Subject</span>
          <input className="input font-medium" value={subject} onChange={(e) => setSubject(e.target.value)} disabled={!editable} />
        </label>
        <textarea
          className="input min-h-[16rem] leading-relaxed sm:min-h-[14rem]"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          disabled={!editable}
          aria-label="Email body"
        />
      </div>

      {draft.email_status === "guess" && editable && (
        <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
          This address is a guess (first@domain). Check it on LinkedIn or the company site first. Sending skips guessed addresses unless you allow them in Settings.
        </p>
      )}
      {draft.error && (
        <p className={`mt-2 rounded-xl px-3 py-2 text-xs leading-relaxed ${unsure || /^(Check this first|Held for your review):/.test(draft.error) ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-800"}`}>{draft.error}</p>
      )}
      {draft.reply_at && (
        <p className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs leading-relaxed text-emerald-900">
          <strong>They replied</strong>
          {inBrowser ? ` ${when(draft.reply_at)}` : ""}
          {draft.reply_from ? ` from ${draft.reply_from}` : ""}
          {draft.reply_subject ? `: “${draft.reply_subject}”` : ""}. Follow-ups to them are off.{" "}
          {draft.reply_from && (
            <a
              className="font-medium underline decoration-dotted"
              href={`https://mail.google.com/mail/u/0/#search/${encodeURIComponent(`from:${draft.reply_from}`)}`}
              target="_blank"
              rel="noreferrer"
            >
              Open in Gmail ↗
            </a>
          )}
        </p>
      )}
      {!draft.reply_at && draft.reply_note && (
        <p className="mt-2 rounded-xl bg-canvas px-3 py-2 text-xs text-muted">{draft.reply_note}. An automatic answer, so a follow-up still goes out.</p>
      )}
      {editable && /\[ADD:/.test(body) && <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">Fill in the [ADD: …] placeholder before approving.</p>}

      {draft.kind === "first" && (
        <div className="mt-3 flex flex-col gap-2 rounded-xl border border-line bg-canvas/60 px-3 py-2.5 text-sm sm:flex-row sm:items-center">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <Icon name="file" className="h-4 w-4 shrink-0 text-faint" />
            <span className="text-muted">Attaches</span>
            <span className="font-medium text-ink">{draft.attach_label ?? "your resume"}</span>
            {busy("resume") && (
              <span className="inline-flex items-center gap-1.5 text-xs text-brand-600">
                <Spinner /> Preparing the PDF…
              </span>
            )}
            {draft.attach_href && (
              <a className="font-medium text-brand-600 hover:underline" href={`/api/resume/${draft.id}?t=${encodeURIComponent(draft.updated_at)}`} target="_blank" rel="noreferrer">
                open PDF
              </a>
            )}
          </span>
          {editable && (
            <select
              className="input h-9 min-h-0 py-0 sm:ml-auto sm:w-auto sm:text-[14px]"
              value={draft.resume_variant ?? "auto"}
              disabled={pending}
              aria-label="Resume to attach"
              onChange={(e) => {
                const choice = e.target.value as ResumeChoice;
                run("resume", async () => {
                  if (choice === "tailored" && !draft.resume_path) await tailorDraftAction(draft.id);
                  await setDraftResumeAction(draft.id, choice);
                }, "Resume choice saved");
              }}
            >
              <option value="auto">Fits the role (automatic)</option>
              <option value="fullstack">Full-stack version</option>
              <option value="frontend">Frontend version</option>
              <option value="ai">AI version</option>
              <option value="backend">Backend version</option>
              <option value="tailored">Tailored one-page</option>
              <option value="default">Main resume</option>
              <option value="none">Don&apos;t attach</option>
            </select>
          )}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {editable && (
          <>
            {dirty && (
              <button
                className="btn"
                onClick={() => run("save", () => updateDraftAction(draft.id, { subject, body, to_email: to }), "Saved")}
                disabled={pending}
                aria-busy={busy("save") || undefined}
              >
                {busy("save") && <Spinner />}
                Save
              </button>
            )}
            {draft.status !== "approved" ? (
              <button
                className="btn btn-primary"
                disabled={pending || !to}
                aria-busy={busy("approve") || undefined}
                onClick={() =>
                  run("approve", async () => {
                    if (dirty) await updateDraftAction(draft.id, { subject, body, to_email: to });
                    await bulkDraftAction([draft.id], "approve");
                  }, "Approved")
                }
              >
                {busy("approve") ? <Spinner /> : <Icon name="check" />} Approve
              </button>
            ) : (
              <button className="btn" disabled={pending} aria-busy={busy("unapprove") || undefined} onClick={() => run("unapprove", () => bulkDraftAction([draft.id], "unapprove"))}>
                {busy("unapprove") && <Spinner />}
                Back to review
              </button>
            )}
            <a className="btn" href={to ? gmailComposeUrl(to, subject, body, from || undefined) : undefined} target="_blank" rel="noreferrer" aria-disabled={!to}>
              Gmail <Icon name="external" className="h-3.5 w-3.5" />
            </a>
            <button className="btn btn-ghost" onClick={() => void navigator.clipboard.writeText(`${subject}\n\n${body}`).then(() => setNote("Copied"))}>
              Copy
            </button>
            {aiOn && ["draft", "failed"].includes(draft.status) && (
              <button
                className="btn btn-ghost"
                disabled={pending}
                aria-busy={busy("rewrite") || undefined}
                title="Write this email again with Gemini, for the same founder and role"
                onClick={() => {
                  const template = !by || by === "template";
                  if ((dirty || !template) && !window.confirm("Replace this draft's subject and text with a new Gemini version?")) return;
                  run("rewrite", async () => {
                    const out = await rewriteDraftAction(draft.id);
                    setSubject(out.subject);
                    setBody(out.body);
                    setBy(out.generated_by);
                  }, "Rewritten with Gemini");
                }}
              >
                {busy("rewrite") ? <Spinner /> : <Icon name="sparkles" />} {busy("rewrite") ? "Writing…" : "Rewrite with Gemini"}
              </button>
            )}
            <button
              className="btn btn-ghost"
              disabled={pending}
              aria-busy={busy("sent") || undefined}
              onClick={() => run("sent", () => markSentAction(draft.id), "Marked as sent")}
              title="Use after sending it yourself"
            >
              {busy("sent") && <Spinner />}
              Mark sent
            </button>
            {draft.status !== "skipped" ? (
              <button className="btn btn-ghost btn-danger" disabled={pending} aria-busy={busy("skip") || undefined} onClick={() => run("skip", () => bulkDraftAction([draft.id], "skip"))}>
                {busy("skip") && <Spinner />}
                Skip
              </button>
            ) : (
              <button className="btn btn-ghost" disabled={pending} aria-busy={busy("restore") || undefined} onClick={() => run("restore", () => bulkDraftAction([draft.id], "restore"))}>
                {busy("restore") && <Spinner />}
                Restore
              </button>
            )}
          </>
        )}
        {unsure && (
          <>
            <button
              className="btn btn-primary"
              disabled={pending}
              aria-busy={busy("went") || undefined}
              title="It's in your Sent mail: it counts as sent from now on"
              onClick={() => run("went", () => settleSendAction(draft.id, true), "Marked as sent")}
            >
              {busy("went") ? <Spinner /> : <Icon name="check" />} It went out
            </button>
            <button
              className="btn"
              disabled={pending}
              aria-busy={busy("didnt") || undefined}
              title="It isn't in your Sent mail: it goes back to review, and only goes out when you approve it again"
              onClick={() => run("didnt", () => settleSendAction(draft.id, false), "Back in To review")}
            >
              {busy("didnt") && <Spinner />}
              It didn&apos;t go out
            </button>
            {draft.provider !== "brevo" && draft.to_email && (
              <a className="btn btn-ghost" href={`https://mail.google.com/mail/u/0/#search/${encodeURIComponent(`in:sent to:${draft.to_email}`)}`} target="_blank" rel="noreferrer">
                Look in Sent mail <Icon name="external" className="h-3.5 w-3.5" />
              </a>
            )}
          </>
        )}
        {draft.status === "scheduled" && canCancel && (
          <button
            className="btn btn-danger"
            disabled={pending}
            aria-busy={busy("cancel") || undefined}
            onClick={() => {
              if (window.confirm("Cancel this scheduled email? It moves back to Approved.")) run("cancel", () => cancelScheduledAction(draft.id), "Cancelled");
            }}
          >
            {busy("cancel") && <Spinner />}
            Cancel send
          </button>
        )}
        {sentish && (
          <>
            <span className="text-xs text-muted">Outcome:</span>
            {(["replied", "interview", "closed"] as const).map((o) => (
              <button
                key={o}
                className={`btn btn-sm ${draft.status === o ? "btn-primary" : ""}`}
                disabled={pending}
                aria-busy={busy(o) || undefined}
                onClick={() => run(o, () => setOutcomeAction(draft.id, draft.status === o ? "sent" : o))}
              >
                {busy(o) && <Spinner />}
                {o === "replied" ? "Replied" : o === "interview" ? "Interview" : "No / closed"}
              </button>
            ))}
            {draft.followup_due && (
              <button
                className="btn btn-sm"
                disabled={pending}
                aria-busy={busy("followup") || undefined}
                onClick={() => run("followup", () => followupAction(draft.id), "Follow-up drafted (see To review)")}
              >
                {busy("followup") && <Spinner />}
                Draft follow-up
              </button>
            )}
          </>
        )}
        <span className={`ml-auto text-xs ${words > 170 ? "text-amber-700" : "text-faint"}`}>{words} words</span>
        {note && <span role="status" className="w-full text-xs text-muted sm:w-auto">{note}</span>}
      </div>
    </article>
  );
});
