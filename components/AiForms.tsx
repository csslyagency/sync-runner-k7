"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { connectClaudeAction, disconnectAiAction, saveClaudeAction, saveGeminiAction, testAiAction } from "@/app/actions";
import { ServerButton } from "./Connections";
import { Field } from "./Field";
import { KeepForm } from "./KeepForm";
import { PasswordInput } from "./PasswordInput";
import { Select } from "./Select";
import { Icon, Spinner } from "./ui";
import { useHere } from "./workspace-here";

/** The answer of a form: green when it was saved, red when it wasn't. */
function Answer({ message, ok }: { message: string | null; ok: boolean }) {
  if (!message) return null;
  return (
    <p role="status" className={`text-sm ${ok ? "text-emerald-700" : "text-red-700"}`}>
      {message}
    </p>
  );
}

function Save({ label, pending }: { label: string; pending: boolean }) {
  return (
    <button className="btn btn-primary" disabled={pending} aria-busy={pending || undefined}>
      {pending && <Spinner />}
      {label}
    </button>
  );
}

const Money = ({ name, value, max, min = 0 }: { name: string; value: number; max: number; min?: number }) => (
  <span className="flex items-center gap-2">
    <span aria-hidden className="text-sm text-muted">
      US$
    </span>
    <input name={name} type="number" min={min} max={max} step={0.05} defaultValue={value} required inputMode="decimal" className="input" />
  </span>
);

export interface ModelChoice {
  id: string;
  name: string;
  note: string;
  free: boolean;
  /** an email's rough cost on the paid plan, in US cents */
  cents: number;
  ends?: string;
}

const cents = (n: number) => (n < 0.095 ? "under 0.1" : n.toFixed(1).replace(/\.0$/, ""));

/** One of the two plans: a choice, with what it means under it. */
function Plan({ value, title, facts, saved, picked, onPick }: { value: "free" | "paid"; title: string; facts: string[]; saved: boolean; picked: boolean; onPick: () => void }) {
  return (
    <div className={`rounded-xl border p-3.5 transition ${picked ? "border-brand-200 bg-brand-50" : "border-line bg-white"}`}>
      <label className="flex cursor-pointer items-center gap-2.5 text-sm font-semibold">
        <input type="radio" name="plan" value={value} defaultChecked={saved} onChange={onPick} className="accent-brand-600" />
        {title}
      </label>
      <ul className="mt-2 list-disc space-y-1 pl-9 text-xs leading-relaxed text-muted">
        {facts.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
    </div>
  );
}

/** Gemini's plan, its spending limits and the two models. */
export function GeminiPlanForm({
  plan,
  day,
  month,
  dayMax,
  monthMax,
  main,
  second,
  models,
}: {
  plan: "free" | "paid";
  day: number;
  month: number;
  dayMax: number;
  monthMax: number;
  main: string;
  second: string;
  models: ModelChoice[];
}) {
  const here = useHere();
  const [message, action, pending] = useActionState(saveGeminiAction.bind(null, here.id), null);
  const [picked, setPicked] = useState<"free" | "paid" | null>(null); // not saved yet
  const now = picked ?? plan;
  const ok = Boolean(message?.startsWith("Saved"));
  const price = (id: string) => cents(models.find((m) => m.id === id)?.cents ?? 0);
  const options = models.map((m) => (
    <option key={m.id} value={m.id} disabled={now === "free" && !m.free}>
      {m.name}
      {m.note ? ` · ${m.note}` : ""}
      {now === "paid" ? ` · about ${cents(m.cents)} US cents an email` : m.free ? "" : " · paid plan only"}
      {m.ends ? ` · Google ends it on ${m.ends}` : ""}
    </option>
  ));
  return (
    <KeepForm action={action} saved={ok && !pending} onReset={() => setPicked(null)} className="space-y-4">
      <fieldset>
        <legend className="label">Your Gemini plan</legend>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
          <Plan
            value="free"
            title="Free plan"
            saved={plan === "free"}
            picked={now === "free"}
            onPick={() => setPicked("free")}
            facts={[
              "Costs nothing.",
              "Google sets how much each model may do a minute and a day, and can change it. When one is used up, the second model takes over.",
              "Google may use what's sent (your profile, the posts) to improve its products.",
            ]}
          />
          <Plan
            value="paid"
            title="Paid plan"
            saved={plan === "paid"}
            picked={now === "paid"}
            onPick={() => setPicked("paid")}
            facts={[
              `Google bills you for what's used: about ${price(main)} US cents an email with your main model.`,
              "Higher limits, so writing doesn't have to wait. How high depends on your Google account.",
              "Google doesn't use what's sent to improve its products.",
              "It doesn't send more email: the sending limits stay the same.",
            ]}
          />
        </div>
      </fieldset>
      {now === "paid" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Stop after, in any 24 hours" hint={`Up to $${dayMax}. 0: no limit.`}>
            <Money name="day" value={day} max={dayMax} />
          </Field>
          <Field label="Stop after, each month" hint={`Up to $${monthMax}. 0: no limit.`}>
            <Money name="month" value={month} max={monthMax} />
          </Field>
        </div>
      )}
      {now === "paid" && plan !== "paid" && (
        <label className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
          <input type="checkbox" name="agree" className="mt-0.5 accent-brand-600" />
          <span>
            <strong>Yes, use my paid Gemini project, up to these limits.</strong> Billing has to be on for the key&apos;s project in Google AI Studio, and Google charges you, not ColdDoor.
          </span>
        </label>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
        <Field label="Main model">
          <Select name="gemini_model" defaultValue={main} className="input">
            {options}
          </Select>
        </Field>
        <Field label="Second model" hint="For small jobs, and when the main one can't answer.">
          <Select name="gemini_fallback_model" defaultValue={second} className="input">
            {options}
          </Select>
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Save label="Save Gemini" pending={pending} />
        <Answer message={message} ok={ok} />
      </div>
    </KeepForm>
  );
}

/** Whether Claude may step in, its model, and how much it may cost. */
export function ClaudeForm({ backup, day, month, dayMax, monthMax, model, models }: { backup: boolean; day: number; month: number; dayMax: number; monthMax: number; model: string; models: { id: string; label: string }[] }) {
  const here = useHere();
  const [message, action, pending] = useActionState(saveClaudeAction.bind(null, here.id), null);
  const ok = Boolean(message?.startsWith("Saved"));
  return (
    <KeepForm action={action} saved={ok && !pending} className="space-y-4">
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3.5 transition hover:bg-canvas/60">
        <input type="checkbox" name="backup" defaultChecked={backup} className="mt-0.5 h-4 w-4 accent-brand-600" />
        <span>
          <span className="block text-sm font-medium">Write with Claude when Gemini can&apos;t</span>
          <span className="mt-0.5 block text-xs text-muted">Paid by use, within the limits below. Off: Claude never steps in.</span>
        </span>
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Stop after, in any 24 hours" hint={`From $0.05 to $${dayMax}.`}>
          <Money name="day" value={day} max={dayMax} min={0.05} />
        </Field>
        <Field label="Stop after, each month" hint={`Up to $${monthMax}. 0: only the limit for 24 hours.`}>
          <Money name="month" value={month} max={monthMax} />
        </Field>
        <Field label="Model" className="sm:col-span-2">
          <Select name="model" defaultValue={model} className="input">
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Save label="Save Claude" pending={pending} />
        <Answer message={message} ok={ok} />
      </div>
    </KeepForm>
  );
}

/** A Claude key, and whether it may be used from now on. */
export function ConnectClaudeForm({ first, day, month }: { /** no key is here yet: it's asked whether Claude may step in */ first: boolean; day: number; month: number }) {
  const here = useHere();
  const [message, action, pending] = useActionState(connectClaudeAction.bind(null, here.id), null);
  const ok = Boolean(message?.startsWith("Connected"));
  return (
    <KeepForm action={action} saved={ok && !pending} className="space-y-3">
      {first && (
        <label className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
          <input type="checkbox" name="backup" className="mt-0.5 accent-brand-600" />
          <span>
            <strong>Write with Claude when Gemini can&apos;t.</strong> Paid by use on your own Anthropic account, up to ${day.toFixed(2)} in any 24 hours{month > 0 ? ` and $${month.toFixed(2)} a month` : ""}. Without this tick
            the key is saved but not used.
          </span>
        </label>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <PasswordInput name="key" required placeholder={first ? "Paste your Claude API key (sk-ant-…)" : "Paste a new Claude key to replace it"} className="font-mono" ariaLabel="Claude API key" />
        <button className="btn btn-primary shrink-0" disabled={pending} aria-busy={pending || undefined}>
          {pending ? <Spinner /> : <Icon name="link" />}
          {pending ? "Checking…" : "Connect"}
        </button>
      </div>
      <Answer message={message} ok={ok} />
    </KeepForm>
  );
}

const NAME = { gemini: "Gemini", claude: "Claude" };

/** Asks the provider one small question. What it says goes on a line of its own under the row the button is in (a wrapping one). */
export function TestAiButton({ provider }: { provider: "gemini" | "claude" }) {
  const here = useHere();
  const [pending, start] = useTransition();
  const [said, setSaid] = useState<string | null>(null);
  const test = () =>
    start(async () => {
      try {
        setSaid(await testAiAction(here.id, provider));
      } catch (e) {
        unstable_rethrow(e); // the page moved to another workspace
        setSaid("Didn't work: no answer from ColdDoor. Try again in a moment.");
      }
    });
  return (
    <>
      <button type="button" className="btn btn-sm" disabled={pending} aria-busy={pending || undefined} onClick={test}>
        {pending && <Spinner />}
        {pending ? "Testing…" : `Test ${NAME[provider]}`}
      </button>
      {said && (
        <p role="status" className={`basis-full text-xs ${said.startsWith("Didn't") ? "text-red-700" : "text-emerald-700"}`}>
          {said}
        </p>
      )}
    </>
  );
}

export function DisconnectAiButton({ provider, confirmText }: { provider: "gemini" | "claude"; confirmText: string }) {
  const here = useHere();
  return <ServerButton action={disconnectAiAction.bind(null, here.id, provider)} label={`Disconnect ${NAME[provider]}`} className="btn btn-ghost btn-danger btn-sm" confirmText={confirmText} />;
}
