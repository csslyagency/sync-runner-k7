"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrivedButtons } from "./DidItArrive";
import { askExtension } from "./extension-bridge";
import { Icon, Spinner } from "./ui";
import { useWho } from "./workspace-here";

type FieldType = "text" | "short" | "long" | "number" | "date" | "select" | "radio" | "checkbox" | "tick" | "multi" | "tags" | "combo" | "consent" | "file";

/** A field the extension couldn't fill: you type it here (or tick it), and it goes into the form. */
interface Missing {
  id: string;
  label: string;
  question: string;
  type: FieldType;
  options?: string[];
  required: boolean;
  personal: boolean;
  /** an answer ColdDoor isn't sure of: shown filled in, for you to check */
  suggested?: string;
  /** why it's only offered ("Your profile has changed since you said this") */
  why?: string;
  /** only you can say it (the right to work, the law…), so nothing was put in */
  yours?: boolean;
}

/** A question of the form's own that was answered for you. (Extensions before 1.4 only send label and answer.) */
interface Written {
  id?: string;
  label: string;
  question?: string;
  answer: string;
  from?: "ai" | "dates" | "you";
  why?: string;
  type?: FieldType;
  options?: string[];
}

/** Every field that has something in it, and where that's from (from 1.4 on). */
interface Filled {
  id: string;
  label: string;
  value: string;
  from: "profile" | "saved" | "you" | "dates" | "ai" | "typed" | "left" | "kept" | "file" | "consent" | "missing";
  sure?: boolean;
  why?: string;
}

export interface BatchItem {
  job: number;
  title: string;
  company: string;
  url: string;
  /** why it's blocked: the site's terms, or Chrome's permission (that one can be tried again) */
  reason?: "terms" | "permission" | "sign-in" | null;
  status: "queued" | "opening" | "filling" | "ready" | "needs" | "blocked" | "failed" | "closed" | "submitting" | "submitted" | "page" | "unsure" | "retry" | "skipped";
  message: string | null;
  missing: Missing[];
  check: { label: string; why: string }[];
  ai: Written[];
  list?: Filled[];
  by?: string | null;
  filled: number;
  resume?: string;
  /** the attached file's own name */
  resumeName?: string | null;
  captcha?: boolean;
  /** the form has more steps after this one */
  steps?: boolean;
  step?: number;
  open?: boolean;
  /** submits itself once it's filled (your switch was on when it started) */
  auto?: boolean;
  sentByItself?: boolean;
  /** what happened to it, step by step (from 1.5 on) */
  log?: { at: number; say: string }[];
  /** privacy boxes ticked because you allowed it once for all */
  ticked?: string[];
}

const WORKING = new Set<BatchItem["status"]>(["queued", "opening", "filling", "submitting"]);
/** Nothing went out, and it can be started again. */
export const canRetry = (i: BatchItem) => i.status === "failed" || i.status === "closed" || i.status === "skipped" || (i.status === "blocked" && i.reason !== "terms");

interface Reply {
  items?: BatchItem[];
  paused?: boolean;
  error?: string;
  code?: string;
  applied?: { today: number } | null;
  failed?: number;
}

/** The list the extension is filling in the background: asked while it works, then now and then. */
export function useBatch(enabled: boolean) {
  const who = useWho();
  const [items, setItems] = useState<Record<number, BatchItem>>({});
  const [paused, setPaused] = useState(false);
  const take = (r: Reply | null) => {
    if (r?.items) setPaused(r.paused === true);
    if (r?.items) setItems(Object.fromEntries(r.items.map((i) => [i.job, i])));
  };
  const refresh = useCallback(async () => take(await askExtension<Reply>({ type: "colddoor-state", who }, 4000)), [who]);
  const busy = Object.values(items).some((i) => WORKING.has(i.status));
  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const t = setInterval(() => void refresh(), busy ? 2500 : 15_000);
    return () => clearInterval(t);
  }, [enabled, busy, refresh]);
  const send = useCallback(
    async (msg: Record<string, unknown>) => {
      const r = await askExtension<Reply>({ ...msg, who }, 60_000);
      take(r);
      return r;
    },
    [who],
  );
  return { items, busy, paused, send, refresh };
}

const CHIPS: Record<BatchItem["status"], (i: BatchItem) => [string, "muted" | "good" | "warn"]> = {
  queued: () => ["Waiting its turn", "muted"],
  opening: () => ["Opening the page…", "muted"],
  filling: () => ["Filling…", "muted"],
  submitting: () => ["Submitting…", "muted"],
  submitted: () => ["Submitted ✓", "good"],
  unsure: () => ["Submit pressed: did it arrive?", "warn"],
  ready: (i) => (i.captcha ? ["Filled: solve the CAPTCHA", "warn"] : i.steps ? [`Step ${i.step ?? 1} filled: go on to the next`, "good"] : ["Filled: check and submit", "good"]),
  needs: (i) => {
    const n = i.missing.filter((m) => m.required).length;
    return [n ? `Needs ${n} answer${n === 1 ? "" : "s"}` : "Needs you", "warn"];
  },
  page: () => ["Finish it on the page", "warn"],
  closed: () => ["Page closed", "muted"],
  failed: () => ["Couldn't fill it", "warn"],
  retry: () => ["Trying once more soon", "muted"],
  skipped: () => ["Skipped", "muted"],
  blocked: (i) => [i.reason === "terms" ? "Apply yourself" : i.reason === "sign-in" ? "Sign in there first" : "Couldn't open it", "warn"],
};
const TONES = {
  muted: "border-stone-200 bg-stone-100 text-stone-600",
  good: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warn: "border-amber-200 bg-amber-50 text-amber-800",
};

export function StatusChip({ item }: { item: BatchItem }) {
  const [text, tone] = CHIPS[item.status]?.(item) ?? ["Couldn't fill it", "warn"];
  return (
    <span className={`chip inline-flex items-center gap-1.5 ${TONES[tone]}`}>
      {WORKING.has(item.status) && <Spinner />}
      {text}
    </span>
  );
}

/** How far an application is, from found to finished. What stopped it stands beside it, in the chip. */
const STAGES = ["Matched", "Resume ready", "Form filled", "Checked", "Submitted", "Confirmed"] as const;
function stageOf(i: BatchItem): number {
  if (i.status === "submitted") return 6;
  if (i.status === "unsure" || i.status === "submitting") return 5;
  if (i.status === "ready") return 4;
  if (i.status === "needs" || i.status === "page") return 3;
  return i.resume === "attached" || i.resume === "kept" ? 2 : 1;
}
export function Stages({ item }: { item: BatchItem }) {
  const at = stageOf(item);
  return (
    <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px]" aria-label={`Stage: ${STAGES[at - 1]}`}>
      {STAGES.map((s, i) => (
        <li key={s} className={`flex items-center gap-1.5 ${i < at ? "font-medium text-emerald-700" : "text-muted"}`}>
          {i > 0 && <span aria-hidden="true">→</span>}
          {s}
        </li>
      ))}
    </ol>
  );
}

/** What happened to it, with the time and the reason: for "why wasn't this one sent?". */
export function ItemLog({ item }: { item: BatchItem }) {
  if (!item.log?.length) return null;
  return (
    <details>
      <summary className="cursor-pointer text-xs text-muted">What happened, step by step ({item.log.length})</summary>
      <ol className="mt-1.5 space-y-0.5 text-xs text-muted">
        {item.log.map((l, i) => (
          <li key={i} className="flex gap-2">
            <time className="shrink-0 tabular-nums">{new Date(l.at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time>
            <span className="min-w-0 break-words">{l.say}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

/** Several choices are sent as one line: "A; B". */
const MANY = "; ";

function Field({ m, value, onChange }: { m: Missing; value: string; onChange: (v: string) => void }) {
  const unsure = m.suggested !== undefined && value === m.suggested;
  const notes = (
    <>
      {m.required && <span className="text-red-600"> *</span>}
      {m.personal && <span className="ml-1.5 font-normal text-faint">personal: never sent to the AI</span>}
      {unsure && <span className="ml-1.5 font-normal text-amber-700">{m.why ?? "a guess: check it"}</span>}
      {!unsure && m.yours && m.why && <span className="ml-1.5 font-normal text-faint">{m.why}</span>}
    </>
  );
  if (m.type === "multi" && m.options?.length) {
    const picked = new Set(value ? value.split(MANY) : []);
    const flip = (o: string, on: boolean) => onChange(m.options!.filter((x) => (x === o ? on : picked.has(x))).join(MANY));
    return (
      <fieldset>
        <legend className="label">
          {m.question}
          {notes}
          <span className="ml-1.5 font-normal text-faint">choose any</span>
        </legend>
        <div className="mt-1 grid gap-1 sm:grid-cols-2">
          {m.options.map((o) => (
            <label key={o} className="flex items-start gap-2 text-sm leading-snug">
              <input type="checkbox" className="mt-0.5 accent-brand-600" checked={picked.has(o)} onChange={(e) => flip(o, e.target.checked)} />
              <span>{o}</span>
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  if (m.type === "consent" || m.type === "checkbox" || m.type === "tick")
    return (
      <label className="flex items-start gap-2 text-sm leading-snug">
        <input type="checkbox" className="mt-0.5 accent-brand-600" checked={value === "yes"} onChange={(e) => onChange(e.target.checked ? "yes" : "")} />
        <span>
          {m.question}
          {m.type === "consent" && <span className="ml-1 text-xs text-faint">(for this application only)</span>}
        </span>
      </label>
    );
  return (
    <label className="block">
      <span className="label">
        {m.question}
        {notes}
      </span>
      {m.options?.length ? (
        <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose…</option>
          {m.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : m.type === "long" ? (
        <textarea className="input min-h-[5rem]" value={value} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input
          className="input"
          type={m.type === "number" ? "number" : m.type === "date" ? "date" : "text"}
          step={m.type === "number" ? "any" : undefined}
          value={value}
          placeholder={m.type === "combo" ? "Typed, then picked from their list" : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </label>
  );
}

const FROM: Record<Filled["from"], string> = {
  profile: "your profile",
  saved: "you said so before",
  you: "you told ColdDoor",
  dates: "from the dates in your profile",
  ai: "written for you",
  typed: "you typed it",
  left: "you left it empty",
  kept: "it was there already",
  file: "your file",
  consent: "ticked, as you allowed",
  missing: "",
};

/** One answer that was written for you: where it's from, and a way to change it. */
function Answer({ a, by, sure, value, onEdit }: { a: Written; by: string; sure: boolean; /** undefined: not being changed */ value: string | undefined; onEdit: (v: string | undefined) => void }) {
  const from = a.from === "ai" || !a.from ? `written by ${by}` : FROM[a.from];
  const asField: Missing = { id: a.id ?? "", label: a.label, question: a.question ?? a.label, type: a.type ?? "text", options: a.options, required: false, personal: false };
  return (
    <li className="py-2.5 first:pt-0 last:pb-0">
      {value === undefined ? (
        <>
          <p className="text-xs text-muted">{a.label}</p>
          <p className="mt-0.5 whitespace-pre-line">{a.answer}</p>
        </>
      ) : (
        <Field m={asField} value={value} onChange={onEdit} />
      )}
      <p className={`mt-1 text-xs ${sure ? "text-faint" : "text-amber-800"}`}>
        {!sure && "Check this one: "}
        {[from, a.why].filter(Boolean).join(". ")}
        {a.id && (
          <button type="button" className="ml-2 font-medium text-brand-700 hover:underline" onClick={() => onEdit(value === undefined ? a.answer : undefined)}>
            {value === undefined ? "Change" : "Leave as it was"}
          </button>
        )}
      </p>
    </li>
  );
}

/** One filled application: what goes out and where it's from, what's still missing (typed here), and its own Submit. */
export function BatchPanel({ item, send, onSubmitted }: { item: BatchItem; send: ReturnType<typeof useBatch>["send"]; onSubmitted: () => void }) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState<"fill" | "submit" | "step" | "again" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const filled = item.status === "ready" || item.status === "needs" || item.status === "page";
  const open = item.missing.filter((m) => m.type !== "file");
  const need = open.filter((m) => m.required);
  // answers nobody is sure of start filled in, and are always in sight: they go out the way you leave them
  const offered = open.filter((m) => !m.required && m.suggested);
  const optional = open.filter((m) => !m.required && !m.suggested);
  const valueOf = (m: Missing) => typed[m.id] ?? m.suggested ?? "";
  const left = need.filter((m) => !valueOf(m).trim());
  const asked = new Set([...need, ...offered].flatMap((m) => [m.question, m.label]));
  const unsure = new Set((item.list ?? []).filter((x) => x.value && x.sure === false && x.from !== "missing").map((x) => x.id));
  const written = item.ai.filter((a) => !asked.has(a.question ?? a.label)).sort((a, b) => Number(unsure.has(b.id ?? "")) - Number(unsure.has(a.id ?? "")));
  const answered = new Set(written.map((a) => a.id));
  const rest = (item.list ?? []).filter((x) => x.from !== "missing" && !answered.has(x.id));
  const labels = new Set([...item.missing.map((m) => m.label), ...written.map((a) => a.label)]);
  const yours = item.check.filter((c) => !labels.has(c.label));
  const answers = () => [
    // one you cleared is sent too, empty: it's taken out of the form
    ...open.filter((m) => valueOf(m).trim() || m.suggested).map((m) => ({ id: m.id, question: m.question, type: m.type, value: valueOf(m).trim() })),
    ...written.filter((a) => a.id && typed[a.id] !== undefined && typed[a.id].trim() !== a.answer.trim()).map((a) => ({ id: a.id!, question: a.question ?? a.label, type: a.type ?? "text", value: typed[a.id!].trim() })),
  ];
  const type = (id: string, v: string | undefined) =>
    setTyped((t) => {
      const { [id]: _was, ...others } = t;
      return v === undefined ? others : { ...others, [id]: v };
    });

  const SILENT = "The extension didn't answer. Is it switched on in this browser?";
  const fillIn = async () => {
    const a = answers();
    if (!a.length) return true;
    const r = await send({ type: "colddoor-answers", job: item.job, answers: a, keep });
    if (!r || r.error) {
      setProblem(r?.error ?? SILENT);
      return false;
    }
    if (r.failed) {
      setProblem(`${r.failed} answer${r.failed === 1 ? "" : "s"} couldn't be put into the form. Open the page to check.`);
      return false;
    }
    setTyped({});
    return true;
  };
  const run = async (what: "fill" | "submit" | "step" | "again") => {
    setBusy(what);
    setProblem(null);
    try {
      if (what === "again") {
        const r = await send({ type: "colddoor-batch", submit: false, jobs: [{ job: item.job, url: item.url, title: item.title, company: item.company }] });
        if (!r || r.error) setProblem(r?.error ?? SILENT);
        return;
      }
      if (!(await fillIn()) || what === "fill") return;
      const r = await send({ type: what === "step" ? "colddoor-step" : "colddoor-submit", job: item.job });
      const now = r?.items?.find((i) => i.job === item.job);
      if (now?.status === "submitted") onSubmitted();
      else if (!r || r.error) setProblem(r?.error ?? "The extension didn't answer. Open the page to check.");
      else if (what === "submit" && now?.status !== "unsure") setProblem(now?.message ?? "Open the page to check.");
    } finally {
      setBusy(null);
    }
  };
  const canGo = filled && !left.length && busy === null;

  if (item.status === "unsure")
    return (
      <div className="mb-3 space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900 sm:ml-12">
        <p>{item.message ?? "Submit was pressed, but nothing says whether it arrived. Look for a confirmation email."}</p>
        <ArrivedButtons job={item.job} url={item.open ? null : item.url} onSaid={(arrived) => arrived && onSubmitted()} />
        {item.open && (
          <button type="button" className="btn btn-sm" onClick={() => void send({ type: "colddoor-show", job: item.job })}>
            Look at the page
          </button>
        )}
      </div>
    );

  return (
    <div className="mb-3 space-y-3 rounded-xl border border-line bg-canvas/60 p-3.5 text-sm sm:ml-12">
      <Stages item={item} />
      {item.message && <p className={["page", "failed", "blocked"].includes(item.status) ? "text-amber-800" : "text-muted"}>{item.message}</p>}
      {filled && (
        <p className="text-muted">
          Filled {item.filled} field{item.filled === 1 ? "" : "s"}
          {item.resume === "attached" ? ` and attached ${item.resumeName ?? "your résumé"}` : item.resume === "kept" ? " (a file was attached already)" : ""}
          {(item.step ?? 1) > 1 || item.steps ? ` on step ${item.step ?? 1}` : ""}.
        </p>
      )}
      {written.length > 0 && (
        <div className="rounded-lg border border-blue-100 bg-blue-50/60 px-3 py-2.5">
          <p className="text-xs font-semibold text-blue-800">Answered for you. Read each one before you submit:</p>
          <ul className="mt-2 divide-y divide-blue-100">
            {written.map((a, i) => (
              <Answer key={a.id ?? i} a={a} by={item.by ?? "the AI"} sure={!unsure.has(a.id ?? "")} value={a.id ? typed[a.id] : undefined} onEdit={(v) => a.id && type(a.id, v)} />
            ))}
          </ul>
        </div>
      )}
      {need.length > 0 && (
        <div className="space-y-2.5">
          <p className="font-medium text-amber-800">ColdDoor doesn&apos;t know {need.length === 1 ? "this one" : "these"} for sure. Say {need.length === 1 ? "it" : "them"} once:</p>
          {need.map((m) => (
            <Field key={m.id} m={m} value={valueOf(m)} onChange={(v) => type(m.id, v)} />
          ))}
        </div>
      )}
      {offered.length > 0 && (
        <div className="space-y-2.5">
          <p className="font-medium text-amber-800">Optional, but ColdDoor isn&apos;t sure of {offered.length === 1 ? "this one" : "these"}. Keep, change or clear {offered.length === 1 ? "it" : "them"}:</p>
          {offered.map((m) => (
            <Field key={m.id} m={m} value={valueOf(m)} onChange={(v) => type(m.id, v)} />
          ))}
        </div>
      )}
      {optional.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-muted">
            {optional.length} optional field{optional.length === 1 ? "" : "s"} left empty
          </summary>
          <div className="mt-2 space-y-2.5">
            {optional.map((m) => (
              <Field key={m.id} m={m} value={valueOf(m)} onChange={(v) => type(m.id, v)} />
            ))}
          </div>
        </details>
      )}
      {yours.length > 0 && (
        <div>
          <p className="text-xs font-medium text-amber-800">Left for you on the page:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-muted">
            {yours.slice(0, 8).map((c) => (
              <li key={c.label}>
                {c.label}: {c.why}
              </li>
            ))}
          </ul>
        </div>
      )}
      {rest.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-muted">Everything else that was filled ({rest.length})</summary>
          <ul className="mt-2 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
            {rest.map((x) => (
              <li key={x.id} className="min-w-0 text-xs">
                <button type="button" className="font-medium text-ink hover:text-brand-700 hover:underline" title="Show it on the page" onClick={() => void send({ type: "colddoor-field", job: item.job, id: x.id })}>
                  {x.label}
                </button>
                : <span className="break-words text-muted">{x.value}</span> <span className={x.sure === false ? "text-amber-800" : "text-faint"}>({[FROM[x.from], x.why].filter(Boolean).join(". ")})</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {(item.missing.length > 0 || Object.keys(typed).length > 0) && filled && (
        <label className="flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" className="accent-brand-600" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          Remember these for the next forms (Profile → Answers for application forms)
        </label>
      )}
      {item.captcha && <p className="text-xs text-amber-800">This form has a CAPTCHA, so the last step is yours: open the page, solve it and press Submit there.</p>}
      <ItemLog item={item} />
      {problem && (
        <p role="alert" className="text-xs text-red-700">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {filled && item.steps && (
          <button type="button" className="btn btn-sm btn-primary" disabled={!canGo} aria-busy={busy === "step" || undefined} onClick={() => void run("step")}>
            {busy === "step" && <Spinner />}
            {busy === "step" ? "Going on…" : left.length ? `Next step (${left.length} left to answer)` : "Next step"}
          </button>
        )}
        {filled && !item.steps && (
          <button type="button" className="btn btn-sm btn-primary" disabled={!canGo || item.captcha} aria-busy={busy === "submit" || undefined} onClick={() => void run("submit")}>
            {busy === "submit" && <Spinner />}
            {busy === "submit" ? "Submitting…" : left.length ? `Submit (${left.length} left to answer)` : "Submit this application"}
          </button>
        )}
        {filled && answers().length > 0 && (
          <button type="button" className="btn btn-sm" disabled={busy !== null} aria-busy={busy === "fill" || undefined} onClick={() => void run("fill")}>
            {busy === "fill" && <Spinner />}
            Fill these in
          </button>
        )}
        {canRetry(item) && (
          <button type="button" className="btn btn-sm btn-primary" disabled={busy !== null} aria-busy={busy === "again" || undefined} onClick={() => void run("again")}>
            {busy === "again" && <Spinner />}
            Try again
          </button>
        )}
        {item.open ? (
          <button type="button" className="btn btn-sm" onClick={() => void send({ type: "colddoor-show", job: item.job })}>
            Open the page <Icon name="external" className="h-3 w-3" />
          </button>
        ) : (
          !WORKING.has(item.status) &&
          /^https?:/i.test(item.url) && (
            <a className="btn btn-sm" href={item.url} target="_blank" rel="noreferrer">
              Open the page <Icon name="external" className="h-3 w-3" />
            </a>
          )
        )}
        {!WORKING.has(item.status) && (
          <button type="button" className="btn btn-sm btn-ghost text-muted" onClick={() => void send({ type: "colddoor-drop", job: item.job })}>
            Remove
          </button>
        )}
      </div>
    </div>
  );
}
