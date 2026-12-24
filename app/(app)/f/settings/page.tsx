import { AiSettings } from "@/components/AiSettings";
import { ConnectGmailForm, LocalTime } from "@/components/Connections";
import { ExtensionSetup } from "@/components/ExtensionSetup";
import { ExtensionSites } from "@/components/ExtensionSites";
import { JSearchForm } from "@/components/JSearchForm";
import { LocalWhen } from "@/components/LocalWhen";
import { JSEARCH_COUNTRIES, jsearchSettings, jsearchUsage } from "@/lib/freelance/jsearch";
import { UseMailbox } from "@/components/MailboxChoice";
import { AnswerSettings, ReadingWords, ReadMailbox } from "@/components/ReadingForms";
import { IdentityForm, WorkFileForm } from "@/components/SenderForms";
import manifest from "@/extension/manifest.json";
import { connectedBrowsers, offeredWorkspaces } from "@/lib/extension-keys";
import { getAutomation } from "@/lib/freelance/work-settings";
import { identity, mailboxes, type Mailbox } from "@/lib/freelance/mailbox";
import { hasPreviews } from "@/lib/freelance/replies";
import { KEEP_CHOICES, readingView } from "@/lib/freelance/reply-settings";
import { hasResume, workFile } from "@/lib/freelance/work-file";
import { PreferencesCard } from "@/components/PreferencesCard";
import { getWorkSearch, saySearch } from "@/lib/freelance/search";
import { collectedKinds, sortedWork } from "@/lib/freelance/store";
import Link from "@/components/Link";
import { WorkspacePage } from "@/components/WorkspacePage";
import { ArchiveWorkspace, KindsForm, WorkspaceModeForm, WorkspaceNameForm } from "@/components/WorkspaceSettings";
import { Dot } from "@/components/ui";
import { FILE_MAX_MB } from "@/lib/freelance/file-limit";
import { GMAIL_MAX } from "@/lib/mailer";
import { secretHint, secretSource } from "@/lib/secrets";
import { requireFreelance } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { WorkspaceSwitch } from "@/components/WorkspaceSwitch";
import { baseOf, MODES } from "@/lib/workspace-types";
import { openableWorkspace } from "@/lib/workspaces";

export const metadata = { title: "Workspace settings" };

/** Why nothing can be sent from it just now, if that's so. */
function MailboxNote({ m }: { m: Mailbox }) {
  if (m.blocked) return <p className="text-xs text-red-700">A blocked (work) address: nothing is sent from it.</p>;
  if (m.pausedUntil)
    return (
      <p className="text-xs text-amber-800">
        Gmail&apos;s sending limit was reached: it can send again after <LocalWhen iso={new Date(m.pausedUntil).toISOString()} />.
      </p>
    );
  return null;
}

/** Settings of one workspace of client work: kept in its own database, apart from every other. */
export default async function WorkspaceSettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const me = await requireFreelance();
  const { saved } = await searchParams;
  const w = me.workspace;
  const words = MODES[w.mode];
  const owner = openableWorkspace(me.userId, w.id)?.role === "owner";
  const box = mailboxes();
  const who = identity();
  const file = workFile();
  const auto = getAutomation();
  const byItself = auto.mode === "auto" && !auto.stoppedAt;
  const from = box.chosen && !box.someoneElses ? (box[box.chosen]?.address ?? null) : null;
  const reading = readingView();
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

      <PreferencesCard href={`${baseOf(w.mode)}/searches`} said={saySearch(getWorkSearch())} of={sortedWork()} />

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

      <section id="connections" className="scroll-mt-24 space-y-4">
        <div>
          <h2 className="font-semibold">AI for {words.pieces}</h2>
          <p className="mt-1 text-sm text-muted">
            This workspace&apos;s own keys, plan and limits. A key you added in another workspace isn&apos;t used here, so each one&apos;s AI costs stay apart. Keys are stored encrypted and never shown again in full.
          </p>
        </div>
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <AiSettings does={`Writes this workspace's ${words.pieces}.`} />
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
            Where {words.pieces} are sent from. It can differ from the address you sign in with, and one address never stands in for the other.{" "}
            {byItself ? "Some go by themselves, as you allowed under " : "Nothing goes until you approve it, unless you allow it under "}
            <Link href={`${baseOf(w.mode)}/automation`} className="underline underline-offset-4">
              Automation
            </Link>
            .
          </p>
        </div>
        {box.someoneElses && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Another member of this workspace chose their own Gmail here, and only they can send from it. Choosing one below changes that for everyone in this workspace.</p>
        )}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2 rounded-xl border border-line p-4">
            <h3 className="text-sm font-semibold">Your personal Gmail</h3>
            {box.personal ? (
              <>
                <Dot ok={box.personal.ready && !box.personal.blocked} label={`${box.personal.address} (connected in Regular Jobs)`} />
                <p className="text-xs text-muted">
                  Shared with your job search if you choose it: one daily limit ({box.personal.sent24} of {GMAIL_MAX} sent in the last 24 hours, everything together), and nobody hears from it twice, whichever of the two wrote.
                </p>
                <MailboxNote m={box.personal} />
                {box.personal.ready && !box.personal.blocked && <UseMailbox kind="personal" chosen={box.chosen === "personal" && !box.someoneElses} />}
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
            {box.business && (
              <>
                <Dot ok={box.business.ready && !box.business.blocked} label={`${box.business.address} (this workspace): ${box.business.sent24} of ${GMAIL_MAX} sent in the last 24 hours`} />
                <MailboxNote m={box.business} />
              </>
            )}
            {box.business?.ready && !box.business.blocked && <UseMailbox kind="business" chosen={box.chosen === "business"} />}
            <ConnectGmailForm defaultAddress={box.business?.address ?? ""} stacked />
          </div>
        </div>
        <div className="space-y-3 border-t border-line pt-4">
          <h3 className="text-sm font-semibold">Who it&apos;s from</h3>
          <IdentityForm name={who.name} replyTo={who.replyTo} from={from} />
        </div>
        <div id="file" className="scroll-mt-24 space-y-3 border-t border-line pt-4">
          <div>
            <h3 className="text-sm font-semibold">A PDF to send along</h3>
            <p className="mt-1 text-sm text-muted">
              {w.mode === "contractor" ? "Your CV" : "A one-page introduction or a CV"}, up to {FILE_MAX_MB} MB. It goes with every email from here, unless you leave it off that one. It&apos;s this workspace&apos;s own: your job search&apos;s résumé is never
              attached here by itself.
            </p>
          </div>
          <WorkFileForm file={file && { name: file.name, kb: Math.max(1, Math.round(file.size / 1024)) }} hasResume={hasResume()} />
        </div>
      </section>

      <section id="answers" className="card scroll-mt-24 space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="font-semibold">Looking for answers</h2>
          <p className="mt-1 text-sm text-muted">
            ColdDoor can look for answers to what you send from here and show them under{" "}
            <Link href={`${baseOf(w.mode)}/replies`} className="underline underline-offset-4">
              Replies
            </Link>
            . It&apos;s off until you allow it, one mailbox at a time.
          </p>
        </div>
        <ReadingWords keep={reading.keep} />
        {reading.boxes.length ? (
          <div className="grid gap-3 lg:grid-cols-2">
            {reading.boxes.map((b) => (
              <ReadMailbox key={b.address} box={b} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted">Connect a mailbox above first.</p>
        )}
        <p className="text-xs text-muted">Only Gmail and Google Workspace mailboxes can be read. Answers that arrive anywhere else can be added by hand under Replies.</p>
        <div className="border-t border-line pt-4">
          <AnswerSettings keep={reading.keep} choices={KEEP_CHOICES} ai={getSettings().ai_classify_replies} previews={hasPreviews()} />
        </div>
      </section>

      <section id="extension" className="card scroll-mt-24 space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="font-semibold">Browser extension</h2>
          <p className="mt-1 text-sm text-muted">
            Fills a listing&apos;s own form from this workspace&apos;s profile: your {words.piece} as the letter, this workspace&apos;s PDF, and answers with where each is from. Your job search&apos;s details and résumé are never used here. You check the form
            and press Submit yourself, always. One extension serves all your workspaces: tick the ones it may work in.
          </p>
        </div>
        <ExtensionSetup browsers={connectedBrowsers()} workspaces={offeredWorkspaces()} here={w.id} latest={manifest.version} />
        <div className="border-t border-line pt-4">
          <ExtensionSites />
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
