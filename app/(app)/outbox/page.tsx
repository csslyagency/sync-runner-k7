import Link from "@/components/Link";
import { after } from "next/server";
import { checkDeliveryAction, checkRepliesAction, lookForSentAction, rewriteTemplateDraftsAction, startSendingAction, stopSendingAction, tailorAllAction } from "@/app/actions";
import { gmailReady } from "@/lib/gmail";
import { gasReady, gasSyncDue, syncGoogle } from "@/lib/gas";
import { ServerButton } from "@/components/Connections";
import { FilterForm } from "@/components/FilterForm";
import { AutopilotSwitch } from "@/components/AutopilotSwitch";
import { chromeStatus } from "@/lib/secrets";
import { deliveryDue, syncDeliveries } from "@/lib/delivery";
import { OutboxList } from "@/components/OutboxList";
import { RunButton } from "@/components/RunButton";
import { SaveForm } from "@/components/SaveForm";
import { EmptyState, Icon, PageHeader, Pills } from "@/components/ui";
import { approvalSender, dailyAllowance, sendBlockers, sendingProvider, senderOptions } from "@/lib/mailer";
import { dueFollowups, HISTORY_PAGE, outbox, outboxCounts, outboxIds, settleScheduled, type OutboxTab } from "@/lib/queries";
import { isRunning } from "@/lib/runner";
import { settleDue, settleUnsure } from "@/lib/send-state";
import { getSettings } from "@/lib/settings";
import { aiReady } from "@/lib/ai";
import { templateDraftIds } from "@/lib/drafts";
import { requireUser } from "@/lib/session";
import { PendingButton } from "@/components/PendingButton";

export const metadata = { title: "Outbox" };

const TABS: { key: OutboxTab; label: string }[] = [
  { key: "drafts", label: "To review" },
  { key: "approved", label: "Approved" },
  { key: "scheduled", label: "Scheduled" },
  { key: "sent", label: "Sent" },
  { key: "followups", label: "Follow-ups due" },
  { key: "skipped", label: "Skipped" },
];

export default async function Outbox({ searchParams }: { searchParams: Promise<{ tab?: string; show?: string; q?: string }> }) {
  await requireUser(); // this person's own data only
  const sp = await searchParams;
  const tab = (TABS.find((t) => t.key === sp.tab)?.key ?? "drafts") as OutboxTab;
  const s = getSettings();
  const due = dueFollowups().map((d) => d.id);
  let counts = outboxCounts(due.length);
  if (counts.overdueScheduled > 0) {
    settleScheduled();
    counts = outboxCounts(due.length);
  }
  const show = Math.max(HISTORY_PAGE, Math.round(Number(sp.show)) || 0);
  const q = String(sp.q ?? "").trim().slice(0, 100);
  const drafts = outbox(tab, due, show, q);
  const ticks = tab !== "sent" && tab !== "scheduled"; // what has gone, or is planned, isn't ticked
  // more than the page shows: "Select all" reaches those further down too
  const every = drafts.length >= show && (ticks || q) ? outboxIds(tab, due, q) : null;
  const more = drafts.length >= show ? Math.max(0, (every?.total ?? counts[tab]) - drafts.length) : 0;
  const provider = sendingProvider();
  // what Brevo knows about sent emails (delivered, bounced…), at most every 10 minutes, after the page is sent
  if (provider === "brevo" && deliveryDue()) after(() => syncDeliveries().then(() => undefined, () => undefined));
  // opening the Outbox (even on your phone) keeps Google's queue and results in step
  if (provider === "gmail" && gasSyncDue()) after(() => syncGoogle().then(() => undefined, () => undefined));
  // emails handed over without an answer: looked for in your Sent mail (or at Brevo), never sent again by itself
  if (counts.unsure > 0 && settleDue()) after(() => settleUnsure().then(() => undefined, () => undefined));
  const aiOn = aiReady();
  const templates = aiOn ? templateDraftIds().length : 0;
  const blockers = sendBlockers();
  const allowance = dailyAllowance();
  const sending = isRunning("send");
  const senders = senderOptions()
    .filter((o) => o.verified)
    .map((o) => o.email);
  const sender = approvalSender() ?? "";
  const plans = provider === "brevo" || provider === "gmail"; // both plan each email into working hours
  const sendLabel = plans ? `Schedule ${counts.approved} approved` : `Send ${counts.approved} approved`;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Outbox"
        title="Review, approve, send"
        subtitle={`Read every email and fix anything that isn't true or isn't you. Approved emails go out ${s.send_via === "gmail" ? "from your Gmail" : "through Brevo"} in each founder's working hours.`}
      />

      <section className="card overflow-hidden">
        <div className="grid grid-cols-1 gap-5 p-5 md:grid-cols-[1fr_19.5rem] md:items-start">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`chip ${provider ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-700"}`}
              >
                {provider === "gmail"
                  ? "Sending from your Gmail"
                  : provider === "brevo"
                    ? "Brevo connected"
                    : provider === "smtp"
                      ? "Your mailbox (SMTP)"
                      : s.send_via === "gmail"
                        ? "Gmail not connected"
                        : "Sending not connected"}
              </span>
              {s.send_mode === "auto" && <span className="chip border-brand-200 bg-brand-50 text-brand-700">Automatic sending on</span>}
            </div>
            {provider ? (
              <p className="mt-2 text-sm text-muted">
                From <strong className="text-ink">{s.sender_name || sender}</strong>
                {sender === "" ? " (choose the address in Settings)" : s.sender_name ? ` <${sender}>` : ""}
                {senders.length > 1 ? ` · ${senders.length} senders to pick from` : ""}.
              </p>
            ) : (
              <p className="mt-2 text-sm text-muted">
                <Link href="/settings#connections" className="font-medium text-brand-600 hover:underline">
                  {s.send_via === "gmail" ? "Connect Gmail" : "Connect Brevo"}
                </Link>{" "}
                to send from here. Until then use <strong>Open in Gmail</strong> on an email, press Send there, then <strong>Mark sent</strong>.
              </p>
            )}
            <div className="mt-3 max-w-md">
              <div className="flex justify-between text-xs text-muted">
                <span>Today&apos;s sends</span>
                <span className="tabular-nums">
                  {allowance.used} / {allowance.cap}
                  {allowance.warming ? " (warming up)" : ""}
                </span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-canvas">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-700"
                  style={{ width: `${Math.min(100, (allowance.used / Math.max(1, allowance.cap)) * 100)}%` }}
                />
              </div>
            </div>
            {blockers.length > 0 && provider && (
              <ul className="mt-3 space-y-1 text-xs text-red-700">
                {blockers.map((b) => (
                  <li key={b} className="flex gap-1.5">
                    <Icon name="x" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {b}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-xl border border-line bg-canvas/60 p-3">
            <AutopilotSwitch state={chromeStatus().autopilot} />
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-start md:col-span-2">
            <RunButton
              action={startSendingAction}
              label={sendLabel}
              busyLabel={plans ? "Scheduling…" : "Sending…"}
              primary
              stretch
              icon={<Icon name="send" />}
              disabled={!provider || blockers.length > 0 || counts.approved === 0 || sending}
              confirmText={
                provider === "gmail"
                  ? `Schedule ${counts.approved} approved email(s) from your Gmail? Each gets a time in the founder's working hours, up to ${allowance.left} more in the next 24 hours. You can cancel any of them until it goes out.`
                  : provider === "brevo"
                  ? `Schedule ${counts.approved} approved email(s) through Brevo? Each goes out in the founder's working hours, at least 90 seconds apart, up to ${allowance.left} more today. You can cancel any of them until it goes out.`
                  : `Send ${counts.approved} approved email(s) from ${sender}? They go out one at a time with pauses, up to ${allowance.left} today.`
              }
            />
            {sending && provider === "smtp" && (
              <SaveForm action={stopSendingAction} done="">
                <PendingButton className="btn btn-danger w-full sm:w-auto" pendingText="Stopping…">Stop sending</PendingButton>
              </SaveForm>
            )}
            {templates > 0 && (
              <RunButton
                action={rewriteTemplateDraftsAction}
                label={`Rewrite ${templates} template${templates === 1 ? "" : "s"} with Gemini`}
                busyLabel="Rewriting with Gemini…"
                icon={<Icon name="sparkles" />}
                stretch
                title="Writes each waiting template draft again with Gemini; the founder, sender and resume stay the same"
              />
            )}
            <RunButton action={tailorAllAction} label="Tailor all resumes" busyLabel="Printing resumes…" icon={<Icon name="file" />} stretch />
            {provider === "brevo" && <ServerButton action={checkDeliveryAction} label="Check delivery" busy="Asking Brevo…" className="btn w-full sm:w-auto" />}
            {gmailReady() && <ServerButton action={checkRepliesAction} label="Check replies" busy="Reading Gmail…" className="btn w-full sm:w-auto" />}
            <a className="btn w-full sm:w-auto" href="/api/export?type=drafts">
              Export CSV
            </a>
          </div>
        </div>
      </section>

      <Pills items={TABS.map((t) => ({ key: t.key, label: t.label, href: `/outbox?tab=${t.key}`, count: counts[t.key] }))} active={tab} />

      {(counts[tab] > 10 || q) && (
        <FilterForm action="/outbox" now={{ q }} className="flex gap-2">
          <input type="hidden" name="tab" value={tab} />
          <label className="relative min-w-0 flex-1 sm:max-w-md">
            <span className="sr-only">Find an email</span>
            <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <input name="q" type="search" defaultValue={q} placeholder="Company, person, address or subject" className="input pl-9" maxLength={100} />
          </label>
          <button className="btn">Find</button>
          {q && (
            <Link href={`/outbox?tab=${tab}`} className="btn btn-ghost">
              Clear
            </Link>
          )}
        </FilterForm>
      )}

      {counts.unsure > 0 && tab === "drafts" && (
        <section className="card border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 sm:flex sm:items-center sm:justify-between sm:gap-4">
          <p>
            <strong>{counts.unsure === 1 ? "One email" : `${counts.unsure} emails`} may or may not have gone out.</strong> The connection was lost before the answer came. ColdDoor looks for{" "}
            {counts.unsure === 1 ? "it" : "them"} in your {provider === "brevo" ? "Brevo account" : "Gmail's Sent mail"} and never sends {counts.unsure === 1 ? "it" : "one"} again by itself.
          </p>
          <div className="mt-3 shrink-0 sm:mt-0">
            <ServerButton action={lookForSentAction} label="Look now" busy="Looking…" className="btn" />
          </div>
        </section>
      )}
      {counts.late > 0 && (tab === "scheduled" || tab === "drafts") && (
        <section className="card border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <strong>
            {counts.late === 1 ? "One planned email is" : `${counts.late} planned emails are`} more than 2 hours past {counts.late === 1 ? "its" : "their"} time, and nothing has confirmed{" "}
            {counts.late === 1 ? "it" : "them"}.
          </strong>{" "}
          {gasReady() ? (
            <>
              Your Google sender hasn&apos;t answered for {counts.late === 1 ? "it" : "them"} yet. If this stays, open script.google.com, check that the sendDue trigger is there (Triggers, on the left), or run
              setup again.
            </>
          ) : (
            <>{counts.late === 1 ? "It goes" : "They go"} out on the next scheduled run, or {counts.late === 1 ? "gets" : "get"} a new time if working hours are over there.</>
          )}{" "}
          <Link href="/settings#connections" className="font-medium underline decoration-dotted">
            Sending settings
          </Link>
        </section>
      )}

      {drafts.length === 0 ? (
        <EmptyState icon="mail" title={q ? "Nothing like that here" : tab === "drafts" ? "Nothing to review" : "Nothing here"}>
          {q ? (
            `No email in this tab has "${q}" in its company, person, address or subject.`
          ) : tab === "drafts" ? (
            <>
              <Link className="font-medium text-brand-600 hover:underline" href="/">
                Write emails from your matches
              </Link>{" "}
              and they appear here.
            </>
          ) : tab === "scheduled" ? (
            "Approve emails, then press Schedule above."
          ) : null}
        </EmptyState>
      ) : (
        <OutboxList drafts={drafts} senders={senders} defaultSender={sender} onlySender={provider === "gmail"} tab={tab} canCancel={plans} aiOn={aiOn} everyId={ticks && more > 0 ? every!.ids : null} />
      )}
      {more > 0 && (
        <div className="text-center">
          <Link href={`/outbox?tab=${tab}${q ? `&q=${encodeURIComponent(q)}` : ""}&show=${show + HISTORY_PAGE}`} scroll={false} className="btn">
            Show {Math.min(HISTORY_PAGE, more)} more ({more.toLocaleString("en")} {tab === "sent" || tab === "skipped" ? "older" : "further down"})
          </Link>
        </div>
      )}
    </div>
  );
}
