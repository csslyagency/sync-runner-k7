import { ConnectGmailForm, ConnectKeyForm, LocalTime } from "@/components/Connections";
import { JSearchForm } from "@/components/JSearchForm";
import { LocalWhen } from "@/components/LocalWhen";
import { JSEARCH_COUNTRIES, jsearchSettings, jsearchUsage } from "@/lib/freelance/jsearch";
import { UseMailbox } from "@/components/MailboxChoice";
import { mailboxes } from "@/lib/freelance/mailbox";
import { collectedKinds } from "@/lib/freelance/store";
import Link from "@/components/Link";
import { WorkspacePage } from "@/components/WorkspacePage";
import { ArchiveWorkspace, KindsForm, WorkspaceModeForm, WorkspaceNameForm } from "@/components/WorkspaceSettings";
import { Dot } from "@/components/ui";
import { secretHint, secretSource } from "@/lib/secrets";
import { requireFreelance } from "@/lib/session";
import { WorkspaceSwitch } from "@/components/WorkspaceSwitch";
import { baseOf, MODES } from "@/lib/workspace-types";
import { openableWorkspace } from "@/lib/workspaces";

export const metadata = { title: "Workspace settings" };

/** Settings of one workspace of client work: kept in its own database, apart from every other. */
export default async function WorkspaceSettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const me = await requireFreelance();
  const { saved } = await searchParams;
  const w = me.workspace;
  const words = MODES[w.mode];
  const owner = openableWorkspace(me.userId, w.id)?.role === "owner";
  const key = (name: "gemini_api_key" | "anthropic_api_key") => ({ on: Boolean(secretSource(name)), hint: secretHint(name) });
  const gemini = key("gemini_api_key");
  const box = mailboxes();
  const claude = key("anthropic_api_key");
  const js = { on: Boolean(secretSource("jsearch_api_key")), hint: secretHint("jsearch_api_key"), usage: jsearchUsage(), search: jsearchSettings() };
  return (
    <WorkspacePage w={w} title="Settings" subtitle="Everything here belongs to this workspace only: its keys and limits are never used by your other workspaces, and theirs are never used here.">
      <WorkspaceSwitch me={me} />
      {owner && (
        <section className="card space-y-4 p-5 sm:p-6">
          <h2 className="font-semibold">This workspace&apos;s name</h2>
          <WorkspaceNameForm id={w.id} name={w.name} />
        </section>
      )}

      <section id="purpose" className="card scroll-mt-24 space-y-5 p-5 sm:p-6">
        {saved === "mode" && (
          <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            Changed. This workspace now looks for {w.mode === "combined" ? "both kinds of" : words.name.toLowerCase()} work; everything that was here still is.{" "}
            {w.mode !== "combined" && (
              <Link href={`/start?choose=1&new=${w.mode === "contractor" ? "freelance" : "contractor"}`} className="font-medium underline underline-offset-4">
                Set up a separate workspace for {w.mode === "contractor" ? "freelance" : "contractor"} work
              </Link>
            )}
          </p>
        )}
        {owner && (
          <div className="space-y-3">
            <div>
              <h2 className="font-semibold">What this workspace is for</h2>
              <p className="mt-1 text-sm text-muted">
                You can change this at any time, and back. <Link href={`${baseOf(w.mode)}/review`} className="underline underline-offset-4">See what&apos;s in it by kind</Link> first if you like.
              </p>
            </div>
            <WorkspaceModeForm key={w.mode} id={w.id} mode={w.mode} />
          </div>
        )}
        <div className={`space-y-3 ${owner ? "border-t border-line pt-5" : ""}`}>
          <div>
            <h2 className="font-semibold">Kinds of work it looks for</h2>
            <p className="mt-1 text-sm text-muted">Listings of other kinds aren&apos;t added. Ones already here are kept, under &ldquo;other kinds&rdquo; on Opportunities.</p>
          </div>
          <KindsForm kinds={collectedKinds()} />
        </div>
      </section>

      <section id="connections" className="card space-y-5 p-5 sm:p-6">
        <div>
          <h2 className="font-semibold">AI for {words.pieces}</h2>
          <p className="mt-1 text-sm text-muted">
            This workspace&apos;s own keys. A key you added in another workspace isn&apos;t used here, so each one&apos;s AI costs stay apart. Keys are stored
            encrypted and never shown again in full.
          </p>
        </div>
        <div className="space-y-2">
          <Dot ok={gemini.on} label={gemini.on ? `Gemini connected${gemini.hint ? ` (${gemini.hint})` : ""}` : "Gemini not connected"} />
          <ConnectKeyForm service="gemini" placeholder={gemini.on ? "Paste a new Gemini key to replace it" : "Paste your Gemini API key"} />
          <p className="text-xs text-muted">Free keys come from Google AI Studio (aistudio.google.com → Get API key). A paid key is used only if its project has billing on.</p>
        </div>
        <div className="space-y-2 border-t border-line pt-4">
          <Dot ok={claude.on} label={claude.on ? `Claude connected${claude.hint ? ` (${claude.hint})` : ""}` : "Claude not connected (optional, paid by use)"} />
          <ConnectKeyForm service="claude" placeholder="Paste your Claude API key (sk-ant-…)" />
        </div>
      </section>

      <section id="jsearch" className="card scroll-mt-24 space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="font-semibold">Google for Jobs (JSearch)</h2>
          <p className="mt-1 text-sm text-muted">
            Contract and part-time roles from Google for Jobs, which lists jobs posted on LinkedIn, Naukri, Indeed and companies&apos; own sites. LinkedIn
            doesn&apos;t allow its jobs to be read automatically, so this reads them through Google, with your own free key for the JSearch API on RapidAPI. It
            searches twice a day and never goes past the free plan&apos;s 200 requests a month (it uses about 124).
          </p>
        </div>
        <div className="space-y-1">
          <Dot ok={js.on} label={js.on ? `JSearch connected${js.hint ? ` (${js.hint})` : ""}` : "JSearch not connected"} />
          {js.on && (
            <p className="text-xs text-muted">
              {js.usage.month} of {js.usage.limit} requests used this month, {js.usage.today} today · last search <LocalTime iso={js.usage.lastAt} />
              {js.usage.remaining !== null && js.usage.resetAt && (
                <>
                  {" "}
                  · RapidAPI: {js.usage.remaining} left until <LocalWhen iso={js.usage.resetAt} dateOnly />
                </>
              )}
            </p>
          )}
          {js.usage.error && <p className="text-xs text-red-700">Last search: {js.usage.error}</p>}
        </div>
        <JSearchForm connected={js.on} words={js.search.words} defaultWords={js.search.defaultWords} turns={js.search.turns} country={js.search.country} countries={JSEARCH_COUNTRIES} />
        <details className="text-xs text-muted">
          <summary className="cursor-pointer font-medium text-ink">How to get the free key (no card)</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>
              Sign in at RapidAPI and open{" "}
              <a className="font-medium text-brand-600 hover:underline" href="https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch/pricing" target="_blank" rel="noreferrer">
                JSearch&apos;s pricing page
              </a>
              .
            </li>
            <li>Subscribe to the Basic plan: $0, 200 requests a month, hard-limited, no card needed.</li>
            <li>Open the playground, copy the X-RapidAPI-Key value and paste it above. It&apos;s stored encrypted in this workspace and never shown again in full.</li>
          </ol>
          <p className="mt-2">Connecting runs the first search straight away (2 requests). Paid JSearch plans are never needed or switched on here.</p>
        </details>
      </section>

      <section id="mailbox" className="card scroll-mt-24 space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="font-semibold">Sending email</h2>
          <p className="mt-1 text-sm text-muted">
            Where {words.pieces} are sent from when you press Send. It can differ from the address you sign in with. Nothing is ever sent by itself, and nothing goes while Gmail&apos;s limit pause is on.
          </p>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2 rounded-xl border border-line p-4">
            <h3 className="text-sm font-semibold">Your personal Gmail</h3>
            {box.personal ? (
              <>
                <Dot ok={box.personal.ready} label={`${box.personal.address} (connected in Regular Jobs)`} />
                <p className="text-xs text-muted">Shares that Gmail&apos;s daily limit with your job search: {box.personal.sent24} sent in the last 24 hours.</p>
                {box.personal.ready && <UseMailbox kind="personal" chosen={box.chosen === "personal"} />}
              </>
            ) : (
              <p className="text-sm text-muted">Not connected. Connect Gmail in Regular Jobs&apos; Settings (Replies), then choose it here.</p>
            )}
          </div>
          <div className="space-y-2 rounded-xl border border-line p-4">
            <h3 className="text-sm font-semibold">{w.mode === "contractor" ? "Another address" : "A business address"}</h3>
            <p className="text-xs text-muted">
              A Google Workspace or Gmail address for this workspace only (for example {w.mode === "contractor" ? "you@yourname.dev" : "you@yourstudio.com"}), with its own daily limit. Google shows the 16-letter app
              password under Google Account → Security → App passwords (2-step verification must be on).
            </p>
            {box.business && <Dot ok={box.business.ready} label={`${box.business.address} (this workspace)`} />}
            {box.business?.ready && <UseMailbox kind="business" chosen={box.chosen === "business"} />}
            <ConnectGmailForm defaultAddress={box.business?.address ?? ""} stacked />
          </div>
        </div>
      </section>

      {owner && (
        <section className="card space-y-3 p-5 sm:p-6">
          <h2 className="font-semibold">Archive</h2>
          <ArchiveWorkspace id={w.id} name={w.name} />
        </section>
      )}
    </WorkspacePage>
  );
}
