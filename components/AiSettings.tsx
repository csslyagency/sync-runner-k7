import { bases, PER_DAY_MAX, tailorSettings } from "@/lib/tailored";
import { TailoringForm } from "./Tailored";
import { cache, type ReactNode } from "react";
import { GEMINI_DAY_MAX, GEMINI_MONTH_MAX } from "@/lib/ai-budget";
import { aiChanges, claudeView, geminiView } from "@/lib/ai-settings";
import { aiFailing, aiSpendView, type AiHealth } from "@/lib/ai-usage";
import { CLAUDE_LIMIT_MAX, CLAUDE_MONTHLY_MAX } from "@/lib/claude";
import { ClaudeForm, ConnectClaudeForm, DisconnectAiButton, GeminiPlanForm, TestAiButton } from "./AiForms";
import { ConnectKeyForm, LocalTime } from "./Connections";
import { LocalWhen } from "./LocalWhen";
import { Card, Dot, Icon, Meter } from "./ui";

/**
 * Settings → AI, the same for Regular Jobs and for every workspace of client work: Gemini (its key,
 * plan, limits, models and what it has done) and Claude as its paid backup. It shows and changes the
 * account or workspace you're in, and no other.
 */

/** Read once for both cards. */
const spent = cache(aiSpendView);

const tokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M tokens` : n >= 1e3 ? `${Math.round(n / 1e3)}k tokens` : `${n} tokens`);
const usd = (n: number) => `$${n > 0 && n < 0.1 ? n.toFixed(3) : n.toFixed(2)}`;
const answers = (n: number) => `${n.toLocaleString()} answer${n === 1 ? "" : "s"}`;
const out = "font-medium text-brand-600 hover:underline";

/** How a provider is doing: its latest good answer, or its latest error. */
function HealthLine({ h, name }: { h: AiHealth; name: string }) {
  if (!h.okAt && !h.errorAt) return <p className="text-xs text-muted">Not used yet.</p>;
  const failing = aiFailing(h);
  return (
    <p className={`rounded-xl px-3 py-2 text-xs ${failing ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`} role="status">
      {failing ? (
        <>
          {name}&apos;s last try failed <LocalTime iso={h.errorAt} />: {h.error}
        </>
      ) : (
        <>
          {name} is working: last answer <LocalTime iso={h.okAt} />.
        </>
      )}
      {!failing && h.errorAt && (
        <span className="mt-0.5 block opacity-75">
          Last error <LocalTime iso={h.errorAt} />: {h.error}
        </span>
      )}
    </p>
  );
}

/** What was used in a stretch of time: against its limit when there's one, otherwise just the amount. */
function Used({ label, spent, limit, note }: { label: string; spent: number | null; limit: number; note: string }) {
  if (spent !== null && limit > 0)
    return (
      <div>
        <Meter label={label} used={spent} limit={limit} fmt={usd} />
        <p className="mt-1 px-1 text-xs text-muted">{note}</p>
      </div>
    );
  return (
    <div className="rounded-xl bg-canvas p-3">
      <p className="text-[12px] text-muted">{label}</p>
      <p className="mt-0.5 text-sm font-medium tabular-nums">{spent === null ? note : usd(spent)}</p>
      <p className="mt-0.5 text-xs text-muted">{spent === null ? "Free plan: no cost." : note}</p>
    </div>
  );
}

function Head({ tone, title, ok, status, children }: { tone: string; title: string; ok: boolean; status: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br text-white shadow-lg ${tone}`}>
        <Icon name="sparkles" className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{title}</h2>
          <Dot ok={ok} label={status} />
        </div>
        <p className="mt-0.5 text-sm text-muted">{children}</p>
      </div>
    </div>
  );
}

function KeyLine({ hint, source }: { hint: string | null; source: string | null }) {
  return (
    <p className="text-sm">
      Key <code className="rounded-md bg-canvas px-1.5 py-0.5 font-mono text-xs">{hint}</code>
      {source === "environment" ? " (from the server's environment)" : ""}
    </p>
  );
}

const Unreadable = () => <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">A saved key can&apos;t be read here (it was saved for a different database). Paste it again.</p>;

function Steps({ steps }: { steps: ReactNode[] }) {
  return (
    <ol className="space-y-2 text-sm">
      {steps.map((s, i) => (
        <li key={i} className="flex gap-2">
          <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand-50 text-[12px] font-bold text-brand-700">{i + 1}</span>
          <span>{s}</span>
        </li>
      ))}
    </ol>
  );
}

function GeminiCard({ does, tall }: { does: string; tall: boolean }) {
  const g = geminiView(spent().gemini);
  const paid = g.paid;
  const total = g.purposes.reduce((n, p) => n + p.calls, 0);
  return (
    <Card className={`p-5 sm:p-6 ${tall ? "lg:row-span-2" : ""}`}>
      <Head tone="from-sky-500 to-indigo-600 shadow-indigo-500/20" title="Google Gemini" ok={g.on} status={g.on ? `Connected, ${paid ? "paid" : "free"} plan` : "Not connected"}>
        {does}
      </Head>
      {g.source === "unreadable" && <Unreadable />}
      {!g.on ? (
        <div className="mt-5 space-y-4">
          <Steps
            steps={[
              <>
                Open{" "}
                <a className={out} href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
                  Google AI Studio → API keys
                </a>{" "}
                and create a key (free, no card).
              </>,
              "Paste it here. It's checked with Google, then saved encrypted.",
            ]}
          />
          <ConnectKeyForm service="gemini" placeholder="Paste your Gemini API key" />
        </div>
      ) : (
        <div className="mt-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <KeyLine hint={g.hint} source={g.source} />
            <TestAiButton provider="gemini" />
          </div>
          <HealthLine h={g.health} name="Gemini" />
          {g.quota.length > 0 && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {g.quota.map((q, i) => (
                <span key={q.model}>
                  {i > 0 && " · "}
                  {q.model}: today&apos;s allowance is used up until <LocalWhen iso={q.until} />
                </span>
              ))}
            </p>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            <Used label="Last 24 hours" spent={paid ? g.day.usd : null} limit={g.money.day.limit} note={`${answers(g.day.calls)}, ${tokens(g.day.tokens)}`} />
            <Used label="This month" spent={paid ? g.month.usd : null} limit={g.money.month.limit} note={`${answers(g.month.calls)}, ${tokens(g.month.tokens)}`} />
          </div>
          <GeminiPlanForm
            plan={paid ? "paid" : "free"}
            day={g.dayStart}
            month={g.money.month.limit}
            dayMax={GEMINI_DAY_MAX}
            monthMax={GEMINI_MONTH_MAX}
            main={g.main}
            second={g.second}
            models={g.models.map(({ id, name, note, free, cents, ends }) => ({
              id,
              name,
              note,
              free,
              cents,
              ends: ends && new Date(`${ends}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }),
            }))}
          />
          <div className="space-y-2">
            {(total > 0 || g.reused > 0) && (
              <details className="rounded-xl border border-line p-3 text-xs text-muted">
                <summary className="cursor-pointer font-medium text-ink">What it was used for this month</summary>
                {total > 0 && (
                  <table className="mt-2 w-full text-left">
                    <thead>
                      <tr>
                        <th className="py-1 pr-2 font-medium">For</th>
                        <th className="py-1 pr-2 text-right font-medium">Answers</th>
                        <th className="py-1 pr-2 text-right font-medium">Tokens</th>
                        {paid && <th className="py-1 text-right font-medium">Cost</th>}
                      </tr>
                    </thead>
                    <tbody className="text-ink">
                      {g.purposes.map((p) => (
                        <tr key={p.purpose} className="border-t border-line">
                          <td className="py-1 pr-2">{p.purpose}</td>
                          <td className="py-1 pr-2 text-right tabular-nums">{p.calls.toLocaleString()}</td>
                          <td className="py-1 pr-2 text-right tabular-nums">{tokens(p.tokens).replace(" tokens", "")}</td>
                          {paid && <td className="py-1 text-right tabular-nums">{usd(p.usd)}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {g.reused > 0 && <p className="mt-2">{answers(g.reused)} from the last 30 days {g.reused === 1 ? "was" : "were"} used again instead of asking twice.</p>}
              </details>
            )}
            <details className="rounded-xl border border-line p-3 text-xs leading-relaxed text-muted">
              <summary className="cursor-pointer font-medium text-ink">How limits and costs work</summary>
              <ul className="mt-2 list-disc space-y-1 pl-4">
                <li>
                  Google counts requests for each model, a minute and a day, over everything in the key&apos;s project. See yours in{" "}
                  <a className={out} href="https://aistudio.google.com/rate-limit" target="_blank" rel="noreferrer">
                    Google AI Studio
                  </a>
                  . A day starts at midnight Pacific time.
                </li>
                <li>On the paid plan each answer&apos;s cost is worked out from Google&apos;s price list, and one that would pass a limit isn&apos;t asked for. Google&apos;s bill is what counts.</li>
                <li>When neither model can answer, emails wait, or Claude writes them if you allowed that. Nothing is sent because an answer is missing.</li>
              </ul>
            </details>
          </div>
          {g.source === "app" && (
            <details className="text-xs text-muted">
              <summary className="cursor-pointer font-medium text-ink">Replace or remove the key</summary>
              <div className="mt-3 space-y-3">
                <ConnectKeyForm service="gemini" placeholder="Paste a new Gemini key to replace it" />
                <DisconnectAiButton provider="gemini" confirmText="Take the Gemini key out? Nothing is written with Gemini until you connect one again." />
              </div>
            </details>
          )}
        </div>
      )}
    </Card>
  );
}

function ClaudeCard() {
  const c = claudeView(spent().claude);
  return (
    <Card className="p-5 sm:p-6">
      <Head tone="from-amber-500 to-orange-600 shadow-orange-500/20" title="Claude (backup)" ok={c.on && c.backup} status={c.on ? (c.backup ? "Ready to step in" : "Connected, switched off") : "Not connected (optional)"}>
        Writes only when Gemini can&apos;t: no key, its allowance or your limit used up, or Google refusing it. Paid by use on your own Anthropic account, never past the limits you set.
      </Head>
      {c.source === "unreadable" && <Unreadable />}
      {!c.on ? (
        <div className="mt-5 space-y-4">
          <Steps
            steps={[
              <>
                Open{" "}
                <a className={out} href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">
                  Anthropic Console → API keys
                </a>{" "}
                and create a key. The API is paid by use, from credit you add under Billing there. A Claude.ai subscription is separate.
              </>,
              "Paste it here. It's checked with Anthropic (free), then saved encrypted.",
            ]}
          />
          <ConnectClaudeForm first day={c.dayLimit} month={c.monthLimit} />
        </div>
      ) : (
        <div className="mt-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <KeyLine hint={c.hint} source={c.source} />
            <TestAiButton provider="claude" />
          </div>
          <HealthLine h={c.health} name="Claude" />
          <div className="grid gap-2 sm:grid-cols-2">
            <Used label="Last 24 hours" spent={c.day.usd} limit={c.dayLimit} note={answers(c.day.calls)} />
            <Used label="This month" spent={c.month.usd} limit={c.monthLimit} note={answers(c.month.calls)} />
          </div>
          <ClaudeForm backup={c.backup} day={c.dayLimit} month={c.monthLimit} dayMax={CLAUDE_LIMIT_MAX} monthMax={CLAUDE_MONTHLY_MAX} model={c.model} models={c.models} />
          <div className="space-y-2">
            {c.recent.length > 0 && (
              <details className="rounded-xl border border-line p-3 text-xs text-muted" open>
                <summary className="cursor-pointer font-medium text-ink">When Claude stepped in, and why</summary>
                <ul className="mt-2 space-y-1.5">
                  {c.recent.map((u, i) => (
                    <li key={i}>
                      <LocalTime iso={u.at} /> · {u.purpose ?? "writing"} · {usd(u.usd)}
                      {u.reason ? <span className="block text-faint">{u.reason}</span> : null}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <p className="text-xs leading-relaxed text-muted">Ranking and news never use Claude: they wait for Gemini. Every Claude call counts towards the limits, tests too.</p>
          </div>
          {c.source === "app" && (
            <details className="text-xs text-muted">
              <summary className="cursor-pointer font-medium text-ink">Replace or remove the key</summary>
              <div className="mt-3 space-y-3">
                <ConnectClaudeForm first={false} day={c.dayLimit} month={c.monthLimit} />
                <DisconnectAiButton provider="claude" confirmText="Take the Claude key out? Gemini keeps writing; nothing steps in when it can't." />
              </div>
            </details>
          )}
        </div>
      )}
      <div id="tailoring" className="mt-5 space-y-3 border-t border-line pt-4">
        <h3 className="font-medium">Tailored resumes</h3>
        <TailoringForm s={tailorSettings()} bases={bases()} connected={c.on} most={PER_DAY_MAX} />
      </div>
    </Card>
  );
}

/** Who changed what: plans, limits, models and keys. */
function Changes() {
  const list = aiChanges();
  if (!list.length) return null;
  return (
    <details className="card p-4 text-xs text-muted lg:col-span-2">
      <summary className="cursor-pointer text-sm font-medium text-ink">Latest changes to these AI settings</summary>
      <ul className="mt-2 space-y-1.5">
        {list.map((c, i) => (
          <li key={i}>
            <LocalTime iso={c.at} />
            {c.who ? ` · ${c.who}` : ""} · {c.what}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Both cards and their history, for a two-column grid. `does`: what Gemini writes here. */
/** Two cards for a grid of two columns. A third one (children) goes under Claude's, beside Gemini's tall one. */
export function AiSettings({ does, children }: { does: string; children?: ReactNode }) {
  return (
    <>
      <GeminiCard does={does} tall={Boolean(children)} />
      <ClaudeCard />
      {children}
      <Changes />
    </>
  );
}
