"use client";

import { useRef, useState } from "react";
import { archiveProposalAction, lookInSentAction, markProposalSentAction, rewriteProposalAction, saveProposalAction, sendProposalAction, settleProposalAction, takeBackProposalAction } from "@/app/actions";
import type { Proposal } from "@/lib/freelance/proposals";
import { SEND_STATE, TONE, type SendState } from "@/lib/freelance/send-states";
import { FillWithColdDoor } from "./FillWithColdDoor";
import { KeepForm } from "./KeepForm";
import Link from "./Link";
import { LocalWhen } from "./LocalWhen";
import { Icon, Spinner } from "./ui";
import { useHere } from "./workspace-here";
import { useAnswer, usePress } from "./press";
import { whyNot } from "./why-not";

/** What became of an approved one, as much of it as the page shows. */
export interface SendShown {
  id: number;
  proposalId: number;
  state: SendState;
  auto: boolean;
  from: string | null;
  to: string | null;
  file: string | null;
  dueAt: string | null;
  dueWhy: string | null;
  sentAt: string | null;
  said: string | null;
  error: string | null;
}

interface Props {
  p: Proposal;
  /** on its way or arrived; null: a draft */
  live: SendShown | null;
  applyUrl: string | null;
  /** in words, how this one is applied to */
  how: string;
  /** bids on a marketplace never go by email */
  byEmail: boolean;
  clientId: number | null;
  /** the chosen mailbox, when one is connected: Send goes from it. note: why it can't just now */
  mailbox: { address: string; note: string | null } | null;
  /** this workspace's PDF, if it has one */
  file: string | null;
  /** the next good moment for it, and why then */
  plan: { at: string; why: string } | null;
}

/** A proposal (or a contractor's application): read it, change it, send it, and see what became of it. */
export function ProposalEditor({ p, live, applyUrl, how, byEmail, clientId, mailbox, file, plan }: Props) {
  const here = useHere();
  const [message, save, saving] = useAnswer(saveProposalAction.bind(null, here.id, p.id));
  const [subject, setSubject] = useState(p.subject);
  const [body, setBody] = useState(p.body);
  const [to, setTo] = useState(p.toEmail ?? "");
  const [copied, setCopied] = useState(false);
  const [doing, setDoing] = useState("");
  const [answer, setAnswer] = useState<{ ok: boolean; line: string } | null>(null);
  const [busy, press] = usePress((line) => setAnswer(line ? { ok: false, line } : null));
  const form = useRef<HTMLFormElement>(null);
  const locked = live !== null || p.status === "sent";
  const email = byEmail && to.trim() !== "";

  /** Runs one of the buttons; what it answers is shown beside them. */
  const run = (name: string, task: () => Promise<string | null | void>) => {
    setDoing(name);
    press(async () => {
      const problem = await task();
      if (problem) setAnswer({ ok: false, line: problem });
    });
  };
  const send = (when: "now" | "later") => {
    const fields = new FormData(form.current ?? undefined);
    if (when === "now" && !window.confirm(`Send it to ${live?.to ?? to.trim()} from ${live?.from ?? mailbox?.address} now?`)) return;
    setDoing(when);
    press(async () => {
      try {
        const r = await sendProposalAction(here.id, p.id, when, fields);
        setAnswer({ ok: r.did !== "back", line: r.line });
      } catch (e) {
        // the letter may be on its way all the same; the server doesn't let it go a second time
        setAnswer({ ok: false, line: `${whyNot(e)} If it did go out, you're told so: it's never sent twice.` });
      }
    });
  };
  const copy = async () => {
    await navigator.clipboard.writeText(email ? `${subject}\n\n${body}` : body);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const mailto = email ? `mailto:${encodeURIComponent(to.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null;
  const wheel = (name: string) => busy && doing === name && <Spinner />;
  const toCheck = !locked && (p.unchecked.length > 0 || p.checks.length > 0);

  return (
    <div className="space-y-5">
      {live && <SendCard s={live} busy={busy} doing={doing} onSend={() => send("now")} run={run} clientId={clientId} />}
      {!locked && p.held === "" && (
        <p className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>It passed every check.</strong> The post asks for applications at this address, and the text holds nothing your {here.words.profile.toLowerCase()} and the post don&apos;t back up. It goes when you approve it.
          </span>
        </p>
      )}
      {!locked && p.held && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
          <strong>It waits for you:</strong> {p.held}
        </div>
      )}
      {toCheck && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="alert">
          {p.unchecked.length > 0 && (
            <p>
              <strong>Check these figures before you send it:</strong> {p.unchecked.join(", ")}. They aren&apos;t in your {here.words.profile.toLowerCase()} or the post, so the AI may have made them up. Change or remove them, or add
              them to your profile if they&apos;re true.
            </p>
          )}
          {p.checks.length > 0 && (
            <ul className={`list-disc space-y-1 pl-5 ${p.unchecked.length ? "mt-2" : ""}`}>
              {p.checks.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <KeepForm ref={form} action={save} className="card space-y-4 p-5 sm:p-6">
        {byEmail && (
          <label className="block">
            <span className="label">To</span>
            <input name="to" type="email" value={to} onChange={(e) => setTo(e.target.value)} maxLength={254} placeholder="No address: it goes on their page" autoComplete="off" className="input" disabled={locked} />
            {!locked && (
              <span className="mt-1 block text-xs text-muted">
                {p.toBy === "post" && to === p.toEmail ? "The address in the post." : "Only an address they gave for applications. Leave it empty when it goes on their page."}
              </span>
            )}
          </label>
        )}
        <label className="block">
          <span className="label">{email ? "Subject" : "Title (for your records)"}</span>
          <input name="subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={160} className="input" disabled={locked} />
        </label>
        <label className="block">
          <span className="label capitalize">{here.words.piece}</span>
          <textarea name="body" value={body} onChange={(e) => setBody(e.target.value)} rows={16} className="input font-[inherit] leading-relaxed" disabled={locked} />
          <span className="mt-1 block text-xs text-muted">{body.trim().split(/\s+/).filter(Boolean).length} words</span>
        </label>
        {email && file && !locked && (
          <label className="flex items-center gap-2 text-sm">
            <input type="hidden" name="has_file" value="1" />
            <input type="checkbox" name="attach" defaultChecked={p.attach !== false} className="accent-brand-600" />
            <Icon name="file" className="h-4 w-4 text-muted" /> Attach {file}
          </label>
        )}
        {!locked && (
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn" disabled={saving || busy} aria-busy={saving || undefined}>
              {saving && <Spinner />}
              Save changes
            </button>
            {message && <span className={`text-sm ${message === "Saved." ? "text-emerald-700" : "text-amber-800"}`}>{message}</span>}
          </div>
        )}
      </KeepForm>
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
        <h2 className="font-semibold">{locked ? "Its text" : "Send it"}</h2>
        {!locked && (
          <p className="text-sm text-muted">
            {how}{" "}
            {email
              ? mailbox
                ? "What's on screen is what goes, exactly once, from the address below."
                : `No sending address is chosen yet, so it opens in your own email app.`
              : "You read it, then paste it there; ColdDoor doesn't submit it for you."}
          </p>
        )}
        {!locked && email && mailbox?.note && <p className="text-sm text-amber-800">{mailbox.note}</p>}
        <div className="flex flex-wrap items-center gap-2">
          {!locked && mailbox && email && (
            <>
              <button type="button" className="btn btn-primary" disabled={busy || saving} aria-busy={(busy && doing === "now") || undefined} onClick={() => send("now")}>
                {wheel("now") || <Icon name="send" className="h-4 w-4" />} Send now from {mailbox.address}
              </button>
              <button type="button" className="btn" disabled={busy || saving} aria-busy={(busy && doing === "later") || undefined} onClick={() => send("later")}>
                {wheel("later") || <Icon name="clock" className="h-4 w-4" />} Send at a good time
              </button>
            </>
          )}
          {!locked && mailto && !mailbox && (
            <>
              <a href={mailto} className="btn btn-primary">
                <Icon name="mail" className="h-4 w-4" /> Open in your email app
              </a>
              <Link href={`${here.base}/settings#mailbox`} className="btn">
                Choose an address to send from
              </Link>
            </>
          )}
          <button type="button" className={locked || email ? "btn" : "btn btn-primary"} onClick={() => void copy()}>
            {copied ? "Copied" : email ? "Copy subject and text" : "Copy the text"}
          </button>
          {applyUrl && (
            <a href={applyUrl} target="_blank" rel="noopener" className="btn">
              Open the project&apos;s page <Icon name="external" className="h-3.5 w-3.5" />
            </a>
          )}
          {!locked && !email && p.opportunityId && <FillWithColdDoor job={p.opportunityId} url={applyUrl} />}
        </div>
        {!locked && mailbox && email && plan && (
          <p className="text-xs text-muted">
            A good time is <LocalWhen iso={plan.at} />. {plan.why}
          </p>
        )}
        {!locked && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <button type="button" className="btn" disabled={busy} aria-busy={(busy && doing === "mine") || undefined} onClick={() => run("mine", () => markProposalSentAction(here.id, p.id))}>
              {wheel("mine")}I sent it
            </button>
            <button type="button" className="btn btn-ghost text-muted" disabled={busy} aria-busy={(busy && doing === "again") || undefined} onClick={() => run("again", () => rewriteProposalAction(here.id, p.id))}>
              {wheel("again")}Write it again
            </button>
            <button type="button" className="btn btn-ghost text-muted" disabled={busy} onClick={() => run("away", () => archiveProposalAction(here.id, p.id))}>
              Put it away
            </button>
          </div>
        )}
        {answer && answer.line !== p.held && (
          <p role="status" className={`text-sm ${answer.ok ? "text-emerald-700" : "text-red-700"}`}>
            {answer.line}
          </p>
        )}
      </section>
    </div>
  );
}

/** What happened to it since it was approved, and what you can still do about it. */
function SendCard({ s, busy, doing, onSend, run, clientId }: { s: SendShown; busy: boolean; doing: string; onSend: () => void; run: (name: string, task: () => Promise<string | null | void>) => void; clientId: number | null }) {
  const here = useHere();
  const st = SEND_STATE[s.state];
  const [looked, setLooked] = useState<string | null>(null);
  const wheel = (name: string) => busy && doing === name && <Spinner />;
  const went = s.state === "accepted" || s.state === "confirmed";
  return (
    <section className="card space-y-3 p-5 sm:p-6" aria-label="What became of it">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`chip ${TONE[st.tone]}`}>{st.label}</span>
        {s.auto && <span className="chip">By your automation</span>}
        <span className="text-sm text-muted">{st.says}</span>
      </div>
      <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-[7rem_1fr]">
        {s.to && (
          <>
            <dt className="text-muted">To</dt>
            <dd className="break-words">{s.to}</dd>
          </>
        )}
        {s.from && (
          <>
            <dt className="text-muted">From</dt>
            <dd className="break-words">{s.from}</dd>
          </>
        )}
        {s.file && (
          <>
            <dt className="text-muted">Attached</dt>
            <dd className="break-words">{s.file}</dd>
          </>
        )}
        {s.state === "scheduled" && s.dueAt && (
          <>
            <dt className="text-muted">Goes</dt>
            <dd>
              <LocalWhen iso={s.dueAt} />, with the first run after that (they come about every 20 minutes). {s.dueWhy}
            </dd>
          </>
        )}
        {s.sentAt && s.state !== "scheduled" && (
          <>
            <dt className="text-muted">Sent</dt>
            <dd>
              <LocalWhen iso={s.sentAt} />
            </dd>
          </>
        )}
        {s.said && went && (
          <>
            <dt className="text-muted">Gmail said</dt>
            <dd className="break-words text-muted">{s.said}</dd>
          </>
        )}
        {s.error && !went && (
          <>
            <dt className="text-muted">Note</dt>
            <dd>{s.error}</dd>
          </>
        )}
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        {s.state === "scheduled" && (
          <>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={onSend}>
              {wheel("now") || <Icon name="send" className="h-4 w-4" />} Send it now
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => run("back", () => takeBackProposalAction(here.id, s.proposalId))}>
              {wheel("back")}Take it back
            </button>
          </>
        )}
        {s.state === "unknown" && (
          <>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() =>
                run("look", async () => {
                  setLooked(await lookInSentAction(here.id));
                })
              }
            >
              {wheel("look") || <Icon name="search" className="h-4 w-4" />} Look in Sent mail now
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => run("went", () => settleProposalAction(here.id, s.id, true))}>
              {wheel("went")}It went out
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => run("didnt", () => settleProposalAction(here.id, s.id, false))}>
              {wheel("didnt")}It didn&apos;t
            </button>
          </>
        )}
        {s.state === "manual" && (
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => run("confirmed", () => markProposalSentAction(here.id, s.proposalId, true))}>
            {wheel("confirmed")}They confirmed it arrived
          </button>
        )}
      </div>
      {looked && (
        <p role="status" className="text-sm text-muted">
          {looked}
        </p>
      )}
      {(went || s.state === "manual" || s.state === "submitted") && clientId && (
        <p className="text-sm text-muted">
          <Link href={`${here.base}/clients/${clientId}`} className="font-medium text-brand-700 underline underline-offset-4">
            Its client card
          </Link>{" "}
          moved to Submitted.
        </p>
      )}
    </section>
  );
}
