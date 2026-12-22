"use client";

import { useCallback, useEffect, useState } from "react";
import { askExtension } from "./extension-bridge";
import { Icon, Spinner } from "./ui";

/** A field the extension couldn't fill: you type it here (or tick it), and it goes into the form. */
interface Missing {
  id: string;
  label: string;
  question: string;
  type: "text" | "long" | "number" | "date" | "select" | "radio" | "checkbox" | "multi" | "combo" | "consent" | "file";
  options?: string[];
  required: boolean;
  personal: boolean;
  /** what the AI would answer, though it isn't sure: shown filled in, for you to check */
  suggested?: string;
}

export interface BatchItem {
  job: number;
  title: string;
  company: string;
  url: string;
  /** why it's blocked: the site's terms, or Chrome's permission (that one can be tried again) */
  reason?: "terms" | "permission" | null;
  status: "queued" | "opening" | "filling" | "ready" | "needs" | "blocked" | "failed" | "closed" | "submitting" | "submitted" | "page";
  message: string | null;
  missing: Missing[];
  check: { label: string; why: string }[];
  ai: { label: string; answer: string }[];
  by?: string | null;
  filled: number;
  resume?: string;
  captcha?: boolean;
  open?: boolean;
  /** submits itself once it's filled (your switch was on when it started) */
  auto?: boolean;
  sentByItself?: boolean;
  /** privacy boxes ticked because you allowed it once for all */
  ticked?: string[];
}

const WORKING = new Set<BatchItem["status"]>(["queued", "opening", "filling", "submitting"]);

/** The extension's version understands "fill my whole list" from 1.2.0 on. */
/** The extension is at least 1.<minor> (1.2 fills lists in the background, 1.3 also starts by itself each day). */
export const canBatch = (version?: string, minor = 2) => {
  const [a = 0, b = 0] = (version ?? "").split(".").map(Number);
  return a > 1 || (a === 1 && b >= minor);
};

/** The list the extension is filling in the background: asked while it works, then now and then. */
export function useBatch(enabled: boolean) {
  const [items, setItems] = useState<Record<number, BatchItem>>({});
  const take = (r: { items?: BatchItem[] } | null) => {
    if (r?.items) setItems(Object.fromEntries(r.items.map((i) => [i.job, i])));
  };
  const refresh = useCallback(async () => take(await askExtension<{ items?: BatchItem[] }>({ type: "colddoor-state" }, 4000)), []);
  const busy = Object.values(items).some((i) => WORKING.has(i.status));
  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const t = setInterval(() => void refresh(), busy ? 2500 : 15_000);
    return () => clearInterval(t);
  }, [enabled, busy, refresh]);
  const send = useCallback(async (msg: Record<string, unknown>) => {
    const r = await askExtension<{ items?: BatchItem[]; error?: string; applied?: { today: number } | null; failed?: number }>(msg, 60_000);
    take(r);
    return r;
  }, []);
  return { items, busy, send, refresh };
}

export function StatusChip({ item }: { item: BatchItem }) {
  const need = item.missing.filter((m) => m.required).length;
  const [text, tone] =
    item.status === "queued"
      ? ["Waiting its turn", "muted"]
      : item.status === "opening"
        ? ["Opening the page…", "muted"]
        : item.status === "filling"
          ? ["Filling…", "muted"]
          : item.status === "submitting"
            ? ["Submitting…", "muted"]
            : item.status === "submitted"
              ? ["Submitted ✓", "good"]
              : item.status === "ready"
                ? [item.captcha ? "Filled: solve the CAPTCHA" : "Filled: check and submit", item.captcha ? "warn" : "good"]
                : item.status === "needs"
                  ? [need ? `Needs ${need} answer${need === 1 ? "" : "s"}` : "Needs you", "warn"]
                  : item.status === "page"
                    ? ["Finish it on the page", "warn"]
                    : item.status === "closed"
                      ? ["Page closed", "muted"]
                      : ["Couldn't fill it", "warn"];
  const tones: Record<string, string> = {
    muted: "border-stone-200 bg-stone-100 text-stone-600",
    good: "border-emerald-200 bg-emerald-50 text-emerald-700",
    warn: "border-amber-200 bg-amber-50 text-amber-800",
  };
  return (
    <span className={`chip inline-flex items-center gap-1.5 ${tones[tone]}`}>
      {WORKING.has(item.status) && <Spinner />}
      {text}
    </span>
  );
}

/** Several choices are sent as one line: "A; B". */
const MANY = "; ";

function Field({ m, value, onChange }: { m: Missing; value: string; onChange: (v: string) => void }) {
  const unsure = m.suggested !== undefined && value === m.suggested;
  if (m.type === "multi" && m.options?.length) {
    const picked = new Set(value ? value.split(MANY) : []);
    const flip = (o: string, on: boolean) => {
      const next = m.options!.filter((x) => (x === o ? on : picked.has(x)));
      onChange(next.join(MANY));
    };
    return (
      <fieldset>
        <legend className="label">
          {m.question}
          {m.required && <span className="text-red-600"> *</span>}
          <span className="ml-1.5 font-normal text-faint">choose any</span>
          {unsure && <span className="ml-1.5 font-normal text-amber-700">the AI&apos;s guess: check it</span>}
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
  if (m.type === "consent" || m.type === "checkbox")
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
        {m.required && <span className="text-red-600"> *</span>}
        {m.personal && <span className="ml-1.5 font-normal text-faint">personal: never sent to the AI</span>}
        {unsure && <span className="ml-1.5 font-normal text-amber-700">the AI&apos;s guess: check it</span>}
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
          value={value}
          placeholder={m.type === "combo" ? "Typed, then picked from their list" : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </label>
  );
}

/** One filled application: what goes out, what's still missing (typed here), and its own Submit. */
export function BatchPanel({ item, send, onSubmitted }: { item: BatchItem; send: ReturnType<typeof useBatch>["send"]; onSubmitted: () => void }) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState<"fill" | "submit" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const need = item.missing.filter((m) => m.required && m.type !== "file");
  const optional = item.missing.filter((m) => !m.required && m.type !== "file");
  // the AI's unsure guesses start filled in; what you type replaces them
  const valueOf = (m: Missing) => typed[m.id] ?? m.suggested ?? "";
  const left = need.filter((m) => !valueOf(m).trim());
  const answers = () =>
    item.missing.filter((m) => valueOf(m).trim()).map((m) => ({ id: m.id, question: m.question, type: m.type, value: valueOf(m) }));

  const fillIn = async () => {
    const a = answers();
    if (!a.length) return true;
    const r = await send({ type: "colddoor-answers", job: item.job, answers: a, keep });
    if (!r || r.error) {
      setProblem(r?.error ?? "The extension didn't answer. Is it switched on in this browser?");
      return false;
    }
    if (r.failed) {
      setProblem(`${r.failed} answer${r.failed === 1 ? "" : "s"} didn't fit the form. Open the page to check.`);
      return false;
    }
    setTyped({});
    return true;
  };
  const run = async (what: "fill" | "submit") => {
    setBusy(what);
    setProblem(null);
    try {
      if (!(await fillIn())) return;
      if (what === "fill") return;
      const r = await send({ type: "colddoor-submit", job: item.job });
      const now = r?.items?.find((i) => i.job === item.job);
      if (now?.status === "submitted") onSubmitted();
      else setProblem(r?.error ?? now?.message ?? "The extension didn't answer. Open the page to check.");
    } finally {
      setBusy(null);
    }
  };
  const canSubmit = !item.captcha && (item.status === "ready" || item.status === "needs" || item.status === "page") && !left.length;
  return (
    <div className="mb-3 space-y-3 rounded-xl border border-line bg-canvas/60 p-3.5 text-sm sm:ml-12">
      {item.message && <p className={item.status === "page" || item.status === "failed" || item.status === "blocked" ? "text-amber-800" : "text-muted"}>{item.message}</p>}
      {(item.status === "ready" || item.status === "needs" || item.status === "page") && (
        <p className="text-muted">
          Filled {item.filled} field{item.filled === 1 ? "" : "s"}
          {item.resume === "attached" || item.resume === "kept" ? " and attached your résumé" : ""}.
        </p>
      )}
      {item.ai.length > 0 && (
        <div className="rounded-lg border border-blue-100 bg-blue-50/60 px-3 py-2.5">
          <p className="text-xs font-semibold text-blue-800">{item.by ?? "The AI"} wrote these for you. Read each one before you submit:</p>
          <dl className="mt-1.5 space-y-2">
            {item.ai.map((a) => (
              <div key={a.label}>
                <dt className="text-xs text-muted">{a.label}</dt>
                <dd className="whitespace-pre-line">{a.answer}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {need.length > 0 && (
        <div className="space-y-2.5">
          <p className="font-medium text-amber-800">ColdDoor doesn&apos;t know {need.length === 1 ? "this one" : "these"}. Type {need.length === 1 ? "it" : "them"} once:</p>
          {need.map((m) => (
            <Field key={m.id} m={m} value={valueOf(m)} onChange={(v) => setTyped((t) => ({ ...t, [m.id]: v }))} />
          ))}
        </div>
      )}
      {optional.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-muted">
            {optional.length} optional field{optional.length === 1 ? "" : "s"}
          </summary>
          <div className="mt-2 space-y-2.5">
            {optional.map((m) => (
              <Field key={m.id} m={m} value={valueOf(m)} onChange={(v) => setTyped((t) => ({ ...t, [m.id]: v }))} />
            ))}
          </div>
        </details>
      )}
      {item.missing.length > 0 && (
        <label className="flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" className="accent-brand-600" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          Remember these for the next forms (Profile → Answers for application forms)
        </label>
      )}
      {item.captcha && <p className="text-xs text-amber-800">This form has a CAPTCHA, so the last step is yours: open the page, solve it, press Submit there, then “I submitted it” in the ColdDoor box.</p>}
      {problem && <p className="text-xs text-red-700">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        {(item.status === "ready" || item.status === "needs" || item.status === "page") && (
          <button type="button" className="btn btn-sm btn-primary" disabled={!canSubmit || busy !== null} aria-busy={busy === "submit" || undefined} onClick={() => void run("submit")}>
            {busy === "submit" && <Spinner />}
            {busy === "submit" ? "Submitting…" : left.length ? `Submit (${left.length} left to answer)` : "Submit this application"}
          </button>
        )}
        {answers().length > 0 && (
          <button type="button" className="btn btn-sm" disabled={busy !== null} aria-busy={busy === "fill" || undefined} onClick={() => void run("fill")}>
            {busy === "fill" && <Spinner />}
            Fill these in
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
