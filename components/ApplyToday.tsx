"use client";

import Link from "@/components/Link";
import { useCallback, useEffect, useRef, useState } from "react";
import { addToApplyTodayAction, setAutoApplyAction, setJobMarkAction } from "@/app/actions";
import type { ApplyItem } from "@/lib/apply-list";
import type { JobMark } from "@/lib/jobs";
import { BatchPanel, canRetry, StatusChip, useBatch, type BatchItem } from "./ApplyBatch";
import { ArrivedButtons } from "./DidItArrive";
import { askExtension } from "./extension-bridge";
import { tellApplied } from "./tell-extension";
import { useRefreshSoon } from "./refresh-soon";
import { Avatar, Icon, Spinner } from "./ui";
import { since, useExtension } from "./useExtension";
import { useWho } from "./workspace-here";
import { usePress } from "./press";

const done = (m: JobMark | null) => m === "applied" || m === "interview" || m === "offer" || m === "rejected";

function Row({ item, onApplied, extReady, filled, send }: { item: ApplyItem; onApplied: (delta: number) => void; extReady: boolean; filled: BatchItem | null; send: ReturnType<typeof useBatch>["send"] }) {
  const [mark, setMark] = useState<JobMark | null>(item.mark);
  const who = useWho();
  const refreshSoon = useRefreshSoon();
  const [open, setOpen] = useState(false);
  // Submit was pressed for it before, and nobody knows whether it arrived
  const [asked, setAsked] = useState(item.open);
  // submitted from here (or on its page): it counts as applied, once
  const submitted = filled?.status === "submitted";
  const counted = useRef(done(item.mark));
  const markSubmitted = useCallback(() => {
    if (counted.current) return;
    counted.current = true;
    setMark("applied");
    onApplied(1);
    refreshSoon(); // the counts at the top of the page follow
  }, [onApplied, refreshSoon]);
  useEffect(() => {
    if (submitted) markSubmitted();
  }, [submitted, markSubmitted]);
  const [pending, press] = usePress();
  const [busyKey, setBusyKey] = useState<"applied" | "skip" | null>(null);
  if (!pending && busyKey !== null) setBusyKey(null);
  const set = (key: "applied" | "skip", next: JobMark | null) => {
    const prev = mark;
    setMark(next);
    setBusyKey(key);
    if (done(next) !== done(prev)) onApplied(done(next) ? 1 : -1);
    press(
      async () => {
        await setJobMarkAction(item.id, next);
        if (key === "applied") tellApplied(item.id, 0, done(next), who);
        refreshSoon();
      },
      () => {
        setMark(prev);
        if (done(next) !== done(prev)) onApplied(done(next) ? -1 : 1);
      },
    );
  };
  if (mark === "hidden") return null;
  const applied = done(mark);
  const score = Math.max(0, Math.min(100, item.score ?? 0));
  // "Fill these for me" filled it: what to do with it shows under the row (answers wanted: open at once)
  const panel = filled && !applied && filled.status !== "submitted" ? filled : null;
  const showPanel = panel !== null && (open || panel.status === "needs" || panel.status === "unsure");
  const inTheAir = asked && !applied && !filled;
  return (
    <li>
    <div className={`-mx-2 flex flex-col gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-canvas sm:flex-row sm:items-center ${applied ? "opacity-70" : ""}`}>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {applied ? (
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
            <Icon name="check" className="h-4 w-4" />
          </span>
        ) : (
          <Avatar name={item.company} size={36} />
        )}
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-muted">
            {item.company}
            {item.place && <span className="text-faint"> · {item.place}</span>}
            {!applied && item.yourself && (
              <span className="text-amber-700" title={item.yourself}>
                {" "}
                · Apply there yourself
              </span>
            )}
          </p>
          <Link href={`/jobs/${item.id}`} className={`block truncate text-[15px] font-semibold leading-snug hover:text-brand-700 ${applied ? "line-through decoration-emerald-500/60" : ""}`}>
            {item.title}
          </Link>
        </div>
        <span
          className={`ml-auto shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold tabular-nums sm:ml-2 ${
            score >= 80 ? "border-emerald-200 bg-emerald-50 text-emerald-700" : score >= 60 ? "border-amber-200 bg-amber-50 text-amber-700" : "border-stone-200 bg-stone-100 text-stone-600"
          }`}
        >
          {score}%
        </span>
      </div>
      <div className="grid shrink-0 grid-cols-[1fr_1fr_1fr] gap-2 sm:flex sm:items-center">
        {panel ? (
          <button type="button" className="btn btn-sm btn-primary px-2 sm:px-3" aria-expanded={showPanel} onClick={() => setOpen((o) => !o)}>
            {panel.status === "ready" ? (panel.steps ? "Review" : "Review & submit") : panel.status === "needs" ? "Answers below" : panel.status === "unsure" ? "Say so below" : "Details"}
          </button>
        ) : inTheAir ? null : item.apply ? (
          <a
            className="btn btn-sm btn-primary px-2 sm:px-3"
            href={item.apply}
            target="_blank"
            rel="noreferrer"
            title={item.yourself ?? (extReady ? "Opens their application page; the ColdDoor extension fills it (you press Submit)" : "Opens their application page: click the ColdDoor extension there to fill it")}
            onClick={(e) => {
              if (!extReady || !item.apply || item.fills === "no") return; // a plain link
              e.preventDefault();
              const url = item.apply;
              // the extension opens it and fills the form when it appears; a plain tab if it doesn't answer
              void askExtension<{ ok?: boolean }>({ type: "colddoor-open", job: item.id, url, who }, 3000).then((r) => {
                if (!r?.ok) window.open(url, "_blank", "noopener");
              });
            }}
          >
            Apply <Icon name="external" className="h-3 w-3" />
          </a>
        ) : (
          <Link className="btn btn-sm btn-primary px-2 sm:px-3" href={`/jobs/${item.id}`}>
            Open
          </Link>
        )}
        <button
          type="button"
          className={`btn btn-sm px-2 sm:px-3 ${applied ? "border-emerald-200 bg-emerald-50 text-emerald-700" : ""}`}
          disabled={pending}
          aria-busy={(pending && busyKey === "applied") || undefined}
          onClick={() => set("applied", applied ? null : "applied")}
        >
          {pending && busyKey === "applied" && <Spinner />}
          {applied ? "Applied ✓" : "Applied"}
        </button>
        {!applied && (
          <button
            type="button"
            className="btn btn-sm btn-ghost px-2 text-muted sm:px-3"
            disabled={pending}
            aria-busy={(pending && busyKey === "skip") || undefined}
            onClick={() => {
              // it stops filling this one, closes its page and goes on with the next
              if (filled && filled.status !== "submitted") void send({ type: "colddoor-skip", job: item.id });
              set("skip", "hidden");
            }}
            title="Not for you: hide this job"
          >
            {pending && busyKey === "skip" && <Spinner />}
            Skip
          </button>
        )}
      </div>
    </div>
    {filled && submitted && (
      <p className="-mt-1 mb-2 pl-2 text-xs text-muted sm:pl-12">
        {filled.sentByItself ? "Submitted by itself. " : "Submitted. "}
        {filled.message}{" "}
        <Link href={`/jobs/${item.id}`} className="font-medium text-brand-600 hover:underline">
          What was sent
        </Link>
      </p>
    )}
    {filled && !applied && (
      <div className="-mt-1 mb-2 flex items-center gap-2 pl-2 sm:pl-12">
        <StatusChip item={filled} />
      </div>
    )}
    {inTheAir && (
      <div className="-mt-1 mb-3 space-y-2 pl-2 sm:pl-12">
        <p className="text-xs text-amber-800">Submit was pressed, and the site never said it got it. Did it arrive?</p>
        <ArrivedButtons
          job={item.id}
          url={item.apply && /^https?:/i.test(item.apply) ? item.apply : null}
          onSaid={(arrived) => {
            setAsked(false);
            if (arrived) markSubmitted();
          }}
        />
      </div>
    )}
    {showPanel && panel && <BatchPanel item={panel} send={send} onSubmitted={markSubmitted} />}
    </li>
  );
}

export function ApplyToday({
  items,
  target,
  appliedToday,
  appliedTotal,
  extension,
  autoSubmit,
  autoConsent,
  formsByClaude,
  claudeReady,
  applyDaily,
  applyHour,
}: {
  items: ApplyItem[];
  target: number;
  appliedToday: number;
  appliedTotal: number;
  extension: boolean;
  /** submit by itself when nothing is missing and there's no CAPTCHA (your switch) */
  autoSubmit: boolean;
  /** the extension makes every choice on the form for you (privacy boxes, "prefer not to say", Yes/No from your résumé) */
  autoConsent: boolean;
  /** application forms are answered by Claude (your Claude credits) */
  formsByClaude: boolean;
  /** Claude is connected in Settings */
  claudeReady: boolean;
  /** the extension starts today's list by itself once a day, from applyHour (your time) */
  applyDaily: boolean;
  applyHour: number;
}) {
  const [sw, setSw] = useState({ submit: autoSubmit, choose: autoConsent, claude: formsByClaude, daily: applyDaily, hour: applyHour });
  const auto = sw.submit;
  const save = (next: Partial<typeof sw>) => {
    const was = sw;
    const now = { ...sw, ...next };
    setSw(now);
    void setAutoApplyAction(now.submit, now.choose, { claude: now.claude, daily: now.daily, hour: now.hour }).catch(() => {
      setSw(was);
      setNote("Couldn't save that switch. Try again.");
    });
  };
  const [today, setToday] = useState(appliedToday);
  const [note, setNote] = useState<string | null>(null);
  const [pending, press] = usePress(setNote);
  const ext = useExtension();
  const extReady = extension && ext.ready; // it's in this browser, and connected to this account
  const batchOk = extReady && since(ext.version, 4); // an older one can't be told what became of a press
  const batch = useBatch(batchOk);
  const [starting, setStarting] = useState(false);
  const countApplied = useCallback((d: number) => setToday((t) => Math.max(0, t + d)), []);
  const share = target > 0 ? Math.min(1, today / target) : 0;
  // every role on the list that isn't applied to, not already filled, and on a page the extension can open
  const toFill = items.filter((i) => i.apply && i.fills === "list" && /^https?:/i.test(i.apply) && !done(i.mark) && i.mark !== "hidden" && !i.open && (!batch.items[i.id] || canRetry(batch.items[i.id])));
  const byHand = items.filter((i) => i.fills !== "list" && i.apply && !done(i.mark) && i.mark !== "hidden" && !i.open).length;
  const fillAll = async () => {
    setStarting(true);
    try {
      const r = await batch.send({ type: "colddoor-batch", submit: auto, jobs: toFill.map((i) => ({ job: i.id, url: i.apply, title: i.title, company: i.company })) });
      if (!r || r.error) setNote(r?.error ?? "The extension didn't answer. Check it's switched on in this browser.");
    } finally {
      setStarting(false);
    }
  };
  const ready = Object.values(batch.items).filter((i) => i.status === "ready").length;
  const needs = Object.values(batch.items).filter((i) => i.status === "needs" || i.status === "page" || i.status === "unsure").length;
  const more = () =>
    press(async () => {
      const n = await addToApplyTodayAction(5);
      setNote(n ? null : "No more fresh roles to add right now. New ones arrive through the day.");
    });
  return (
    <section className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Apply today</h2>
          <p className="mt-0.5 text-sm text-muted">Your best-fit open roles, one per company, saved jobs first. Picked once a day.</p>
        </div>
        <div className="w-full sm:w-auto sm:min-w-[10rem] sm:text-right">
          <p className="text-sm">
            <span className="text-xl font-semibold tabular-nums">{today}</span>
            <span className="text-muted"> of {target} applied today</span>
          </p>
          <div className="mt-1.5 h-1.5 rounded-full bg-[#cce3fd]">
            <div className="h-1.5 rounded-full bg-[#257de0] transition-all" style={{ width: `${Math.round(share * 100)}%` }} />
          </div>
          <p className="mt-1 text-[11px] text-faint">{(() => {
            const n = appliedTotal + (today - appliedToday);
            return `${n} application${n === 1 ? "" : "s"} in all`;
          })()}</p>
        </div>
      </div>

      {!extension && (
        <Link href="/settings#extension" className="mt-4 flex items-center gap-3 rounded-xl border border-brand-100 bg-brand-50/60 px-3.5 py-2.5 text-sm transition hover:border-brand-200">
          <Icon name="bolt" className="h-4 w-4 shrink-0 text-brand-600" />
          <span className="min-w-0 flex-1">
            <span className="font-medium">Fill these forms in seconds:</span> set up the free browser extension.
          </span>
          <Icon name="chevron" className="h-4 w-4 shrink-0 text-brand-600" />
        </Link>
      )}

      {extension && items.length > 0 && (
        <div className="mt-4 rounded-xl border border-brand-100 bg-brand-50/60 px-4 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">Apply without opening each page</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted">
                {batch.paused
                  ? "Paused: nothing more is opened or submitted until you press Resume."
                  : batch.busy
                  ? `The extension is opening the pages in the background and filling them: details, résumé and answers.${auto ? " Complete ones are submitted where the site leaves room for that." : ""} You can keep working.`
                  : ready || needs
                    ? `${ready ? `${ready} filled and ready to check` : ""}${ready && needs ? ", " : ""}${needs ? `${needs} need${needs === 1 ? "s" : ""} something from you` : ""}. ${auto ? "These wait for you: a CAPTCHA, an answer only you know, something to check, or a site where pressing Submit is yours." : "Read each one below, then submit it with one click."}`
                    : auto
                      ? "The extension opens each page in the background, fills your details, attaches your résumé and answers the questions. It submits the complete ones where the site's terms leave room for it; the rest wait for you here."
                      : "The extension opens each page in the background, fills your details, attaches your résumé and answers the questions. You check each one here and submit it with one click."}
              </p>
            </div>
            {ext.checking ? (
              <Spinner />
            ) : !extReady ? (
              <Link href="/settings#extension" className="btn btn-sm">
                {ext.other ? "It's connected to another account: connect it here" : ext.installed ? "Connect the extension" : "Open this in the browser with the extension"}
              </Link>
            ) : !batchOk ? (
              <Link href="/settings#extension" className="btn btn-sm">
                Update the extension to use this
              </Link>
            ) : (
              <button type="button" className="btn btn-sm btn-primary" disabled={!toFill.length || starting} aria-busy={starting || undefined} onClick={() => void fillAll()}>
                {starting || batch.busy ? <Spinner /> : <Icon name="bolt" className="h-3.5 w-3.5" />}
                {toFill.length ? `${auto ? "Fill and submit" : "Fill"} ${toFill.length === 1 ? "it" : `these ${toFill.length}`} for me` : batch.busy ? "Working…" : "All done"}
              </button>
            )}
            {batchOk && (batch.busy || batch.paused) && (
              <span className="flex gap-2">
                {since(ext.version, 5) && (
                  <button type="button" className="btn btn-sm" onClick={() => void batch.send({ type: batch.paused ? "colddoor-resume" : "colddoor-pause" })}>
                    {batch.paused ? "Resume" : "Pause"}
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={() => void batch.send({ type: "colddoor-stop" })}>
                  Stop
                </button>
              </span>
            )}
          </div>
          {batchOk && byHand > 0 && (
            <p className="mt-2 text-xs leading-relaxed text-muted">
              {byHand === 1 ? "One role here is" : `${byHand} roles here are`} on a site that wants you there in person (a login of its own, or terms that rule tools out), so {byHand === 1 ? "it isn't" : "they aren't"} in this count: open{" "}
              {byHand === 1 ? "it" : "them"} with Apply.
            </p>
          )}
          {batchOk && (
            <div className="mt-3 space-y-2 border-t border-brand-100 pt-3 text-xs leading-relaxed">
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5 accent-brand-600" checked={sw.choose} onChange={(e) => save({ choose: e.target.checked })} />
                <span>
                  <strong>Choose everything for me.</strong> Lists, tick boxes and Yes/No questions are answered from your résumé and profile, privacy boxes for the
                  application are ticked, and &ldquo;prefer not to say&rdquo; is picked for personal questions you haven&apos;t answered. Your right to work, visas,
                  legal statements and anything nobody is sure of always wait for you (you say it once).
                </span>
              </label>
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5 accent-brand-600" checked={sw.submit} onChange={(e) => save({ submit: e.target.checked })} />
                <span>
                  <strong>Submit by itself</strong> when nothing is missing and there&apos;s no CAPTCHA, on sites whose terms leave room for it (Greenhouse, Lever,
                  SmartRecruiters and others: <Link href="/settings#extension" className="font-medium text-brand-700 hover:underline">the list</Link>). Answers written by the AI then go out without you
                  reading them first; each job keeps a copy of what was sent, and only counts as applied once the site says it got it.
                </span>
              </label>
              {(claudeReady || sw.claude) && (
                <label className="flex items-start gap-2">
                  <input type="checkbox" className="mt-0.5 accent-brand-600" checked={sw.claude} onChange={(e) => save({ claude: e.target.checked })} />
                  <span>
                    <strong>Claude answers the forms</strong> (uses your Claude API credits, a few cents a form; Gemini when Claude can&apos;t).
                    {!claudeReady && " Claude isn't connected now, so Gemini answers."}
                  </span>
                </label>
              )}
              <div className="flex items-start gap-2">
                <input
                  id="apply-daily"
                  type="checkbox"
                  className="mt-0.5 accent-brand-600"
                  checked={sw.daily}
                  onChange={(e) => save({ daily: e.target.checked })}
                />
                <span>
                  <label htmlFor="apply-daily">
                    <strong>Apply every day</strong>
                  </label>{" "}
                  from{" "}
                  <select
                    aria-label="Hour to start"
                    className="rounded border border-line bg-white px-1 py-0.5 text-xs"
                    value={sw.hour}
                    onChange={(e) => save({ hour: Number(e.target.value) })}
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {`${String(h).padStart(2, "0")}:00`}
                      </option>
                    ))}
                  </select>
                  : the extension starts today&apos;s list by itself while this browser is open, with the switches above. Only jobs posted in the last week are on it.
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {items.length ? (
        <ul className="mt-3 divide-y divide-line">
          {items.map((it) => (
            <Row key={it.id} item={it} extReady={extReady} filled={batch.items[it.id] ?? null} send={batch.send} onApplied={countApplied} />
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-muted">No fresh roles to suggest right now. New ones arrive through the day; the Jobs page has everything.</p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-sm" disabled={pending} aria-busy={pending || undefined} onClick={more}>
          {pending ? <Spinner /> : <Icon name="plus" className="h-3.5 w-3.5" />}
          Add 5 more
        </button>
        <Link href="/jobs" className="btn btn-sm btn-ghost">
          All jobs
        </Link>
        <Link href="/settings#extension" className="btn btn-sm btn-ghost text-muted">
          How many a day
        </Link>
        {note && <p className="w-full text-xs text-muted">{note}</p>}
      </div>
    </section>
  );
}
