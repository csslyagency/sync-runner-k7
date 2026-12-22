"use client";

import { useActionState, useState, useTransition } from "react";
import { archiveProposalAction, markProposalSentAction, rewriteProposalAction, saveProposalAction, sendProposalAction } from "@/app/actions";
import type { Proposal } from "@/lib/freelance/proposals";
import Link from "./Link";
import { Icon, Spinner } from "./ui";
import { useHere } from "./workspace-here";

/** A proposal (or a contractor's application): edit it, then send it yourself (your email app, or the project's page) and say so. */
export function ProposalEditor({
  p,
  applyUrl,
  how,
  clientId,
  mailbox,
}: {
  p: Proposal;
  applyUrl: string | null;
  how: string;
  clientId: number | null;
  /** the chosen mailbox, when one is connected: Send goes from it */
  mailbox: { address: string } | null;
}) {
  const here = useHere();
  const [message, save, saving] = useActionState(saveProposalAction.bind(null, here.id, p.id), null);
  const [subject, setSubject] = useState(p.subject);
  const [body, setBody] = useState(p.body);
  const [copied, setCopied] = useState(false);
  const [busy, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState(p.status === "sent");
  const sentNow = () =>
    start(async () => {
      const why = await markProposalSentAction(here.id, p.id);
      if (why) setProblem(why);
      else setSent(true);
    });
  const copy = async () => {
    await navigator.clipboard.writeText(p.channel === "email" ? `${subject}\n\n${body}` : body);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const sendNow = () =>
    start(async () => {
      if (!window.confirm(`Send it to ${p.toEmail} from ${mailbox?.address} now? Save your changes first if you made any.`)) return;
      setProblem(null);
      const msg = await sendProposalAction(here.id, p.id);
      if (msg.startsWith("Sent")) setSent(true);
      else setProblem(msg);
    });
  const mailto = p.toEmail ? `mailto:${encodeURIComponent(p.toEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null;
  return (
    <div className="space-y-5">
      {p.unchecked.length > 0 && !sent && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="alert">
          <strong>Check these figures before you send it:</strong> {p.unchecked.join(", ")}. They aren&apos;t in your {here.words.profile.toLowerCase()} or the post, so the AI may have
          made them up. Change or remove them, or add them to your profile if they&apos;re true.
        </div>
      )}
      <form action={save} className="card space-y-4 p-5 sm:p-6">
        <label className="block">
          <span className="label">{p.channel === "email" ? "Subject" : "Title (for your records)"}</span>
          <input name="subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={160} className="input" disabled={sent} />
        </label>
        <label className="block">
          <span className="label capitalize">{here.words.piece}</span>
          <textarea name="body" value={body} onChange={(e) => setBody(e.target.value)} rows={16} className="input font-[inherit] leading-relaxed" disabled={sent} />
          <span className="mt-1 block text-xs text-muted">{body.trim().split(/\s+/).filter(Boolean).length} words</span>
        </label>
        {!sent && (
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn" disabled={saving} aria-busy={saving || undefined}>
              {saving && <Spinner />}
              Save changes
            </button>
            {message && <span className={`text-sm ${message.startsWith("Saved.") && message.length < 8 ? "text-emerald-700" : "text-amber-800"}`}>{message}</span>}
          </div>
        )}
      </form>
      {p.questions.length > 0 && (
        <section className="card p-5 sm:p-6">
          <h2 className="font-semibold">Worth asking the client</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink/85">
            {p.questions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </section>
      )}
      <section className="card space-y-3 p-5 sm:p-6">
        <h2 className="font-semibold">Send it yourself</h2>
        <p className="text-sm text-muted">
          {how} {mailbox && p.channel === "email" ? `Send goes from ${mailbox.address}, only when you press it.` : "ColdDoor doesn't send it for you: you read it, then send it."}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {mailbox && p.channel === "email" && p.toEmail && !sent && (
            <button type="button" className="btn btn-primary" disabled={busy} aria-busy={busy || undefined} onClick={sendNow}>
              {busy ? <Spinner /> : <Icon name="send" className="h-4 w-4" />} Send from {mailbox.address}
            </button>
          )}
          {mailto && !mailbox && (
            <a href={mailto} className="btn btn-primary">
              <Icon name="mail" className="h-4 w-4" /> Open in your email app
            </a>
          )}
          <button type="button" className={mailto ? "btn" : "btn btn-primary"} onClick={() => void copy()}>
            {copied ? "Copied" : p.channel === "email" ? "Copy subject and text" : "Copy the text"}
          </button>
          {applyUrl && (
            <a href={applyUrl} target="_blank" rel="noopener" className="btn">
              Open the project&apos;s page <Icon name="external" className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
          {sent ? (
            <p className="text-sm text-emerald-700">
              Sent. {clientId && <Link href={`${here.base}/clients/${clientId}`} className="font-medium underline underline-offset-4">Its client card</Link>} is at Submitted.
            </p>
          ) : (
            <>
              <button type="button" className="btn" disabled={busy} aria-busy={busy || undefined} onClick={sentNow}>
                {busy && <Spinner />}I sent it
              </button>
              <button
                type="button"
                className="btn btn-ghost text-muted"
                disabled={busy}
                onClick={() =>
                  start(async () => {
                    const why = await rewriteProposalAction(here.id, p.id);
                    if (why) setProblem(why);
                  })
                }
              >
                Write it again
              </button>
              <button type="button" className="btn btn-ghost text-muted" disabled={busy} onClick={() => start(() => archiveProposalAction(here.id, p.id))}>
                Put it away
              </button>
            </>
          )}
          {problem && <p className="w-full text-sm text-red-700">{problem}</p>}
        </div>
      </section>
    </div>
  );
}
