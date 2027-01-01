import { heldResumes, sayResumes } from "@/lib/resumes-here";
import Link from "@/components/Link";
import {
  checkRepliesAction,
  disconnectBrevoAction,
  disconnectGasAction,
  disconnectGmailAction,
  syncGasAction,
  refreshBrevoAction,
  runScheduledNowAction,
  saveSettingsAction,
  setHourlyAction,
  setScheduleAction,
} from "@/app/actions";
import { AiSettings } from "@/components/AiSettings";
import { AddSenderForm, ConnectGmailForm, ConnectKeyForm, LocalTime, MakeDefaultButton, ServerButton, VerifySenderForm } from "@/components/Connections";
import { LocalWhen } from "@/components/LocalWhen";
import { SaveForm } from "@/components/SaveForm";
import { Select } from "@/components/Select";
import { SourceKeyForm } from "@/components/SourceKeys";
import { GasSetup } from "@/components/GasSetup";
import { ExtensionSetup } from "@/components/ExtensionSetup";
import { ExtensionSites } from "@/components/ExtensionSites";
import manifest from "@/extension/manifest.json";
import { connectedBrowsers, offeredWorkspaces } from "@/lib/extension-keys";
import { applyPerDay } from "@/lib/apply-list";
import { gasStatus } from "@/lib/gas";
import { SubmitButton } from "@/components/SubmitButton";
import { PendingButton } from "@/components/PendingButton";
import { Card, Dot, Icon, PageHeader } from "@/components/ui";
import { PipelineForm } from "@/components/PipelineForm";
import { PreferencesCard } from "@/components/PreferencesCard";
import { sortedJobs } from "@/lib/jobs";
import { getProfile } from "@/lib/profile";
import { sayWishes } from "@/lib/wishes";
import { CapacityPanel } from "@/components/CapacityPanel";
import { sendingCapacity } from "@/lib/capacity";
import { pipelinePrefs } from "@/lib/pipeline";
import { cachedAccount, cachedSenders } from "@/lib/brevo";
import { fileExists } from "@/lib/files";
import { isHosted } from "@/lib/hosted";
import { dailyAllowance, sendingProvider } from "@/lib/mailer";
import { latestRuns } from "@/lib/runner";
import { hourlyStatus, scheduleStatus } from "@/lib/schedule";
import { replyStatus } from "@/lib/gmail";
import { secretHint, secretSource } from "@/lib/secrets";
import { multiUser } from "@/lib/tenant";
import { ycPagesAllowed } from "@/lib/ingest/names";
import { getSettings, isWorkAddress, setting, smtpConfig } from "@/lib/settings";
import { requireUser } from "@/lib/session";
import { WorkspaceSwitch } from "@/components/WorkspaceSwitch";

export const metadata = { title: "Settings" };

function fields(...keys: string[]) {
  return <input type="hidden" name="_fields" value={keys.join(",")} />;
}

function Toggle({ name, checked, label, hint }: { name: string; checked: boolean; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 transition hover:bg-canvas/60">
      <input type="checkbox" name={name} defaultChecked={checked} className="mt-0.5 h-4 w-4 accent-[#5b42f3]" />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export default async function SettingsPage() {
  const me = await requireUser(); // this person's own data only
  const s = getSettings();
  const accounts = multiUser(); // several people, each with their own data; no Mac in the loop
  const yc = ycPagesAllowed(); // without YC's permission its pages aren't read, so there is nothing to set
  const owner = !accounts || me?.role === "admin";
  const hosted = isHosted() || accounts;
  const runs = latestRuns(10);
  const sched = hosted ? { on: false, time: null } : await scheduleStatus();
  const hourly = hosted ? false : await hourlyStatus();
  const lastRefresh = runs.find((r) => r.kind === "ingest");
  const resumes = heldResumes();
  const resumeOk = resumes.some((r) => r.ok);

  const brevo = { source: secretSource("brevo_api_key"), hint: secretHint("brevo_api_key") };
  const gmail = { ...replyStatus(), source: secretSource("gmail_app_password") };
  const gmailGuess = /@(gmail|googlemail)\.com$/i.test(s.sender_email) ? s.sender_email : "";
  const adzunaOn = secretSource("adzuna_app_id") !== null && secretSource("adzuna_app_id") !== "unreadable";
  const googleOn = secretSource("jsearch_api_key") !== null && secretSource("jsearch_api_key") !== "unreadable";
  const joobleOn = secretSource("jooble_api_key") !== null && secretSource("jooble_api_key") !== "unreadable";
  const account = cachedAccount();
  const senders = cachedSenders();
  const provider = sendingProvider();
  const smtp = smtpConfig();
  const allowance = dailyAllowance();
  const senderChoices =
    provider === "brevo" ? senders.filter((x) => x.active).map((x) => x.email) : provider === "gmail" ? [gmail.address] : smtp ? [smtp.user.toLowerCase()] : [];
  const gmailSendError = setting("gmail_send_error") || "";
  const gas = gasStatus();
  const gmailSender = (s.sender_email || "").match(/@(gmail|googlemail|yahoo|outlook|hotmail|icloud)\./i);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Settings" title="Connections and sending" subtitle="Connect Gemini to write personal emails, and Gmail (or Brevo) to send them. Your keys are stored encrypted in your own database." />
      {me && <WorkspaceSwitch me={me} />}
      <PreferencesCard href="/preferences" said={sayWishes(getProfile().preferences.wishes)} of={sortedJobs()} />

      <div id="connections" className="grid scroll-mt-24 grid-cols-1 gap-4 lg:grid-cols-2">
        <AiSettings does="Writes every email, ranks startups and reads your profile.">
          {/* Brevo */}
          <Card className="p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/20">
                <Icon name="send" className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-semibold">Brevo</h2>
                  <Dot ok={brevo.source === "app" || brevo.source === "environment"} label={brevo.source === "app" || brevo.source === "environment" ? "Connected" : "Not connected"} />
                </div>
                <p className="mt-0.5 text-sm text-muted">
                  Sends your approved emails, scheduled into each founder&apos;s working hours. Free plan: 300 a day.{" "}
                  <Link className="font-medium text-brand-600 hover:underline" href="/guides#brevo">
                    Guide
                  </Link>
                </p>
              </div>
            </div>

            {brevo.source === "unreadable" && (
              <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">A saved key can&apos;t be read here (it was saved for a different database). Paste it again.</p>
            )}
            {brevo.source && brevo.source !== "unreadable" ? (
              <div className="mt-5 space-y-4">
                <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
                  <div className="rounded-xl bg-canvas p-3">
                    <p className="text-[12px] text-muted">Account</p>
                    <p className="truncate font-medium">{account?.email ?? "—"}</p>
                  </div>
                  <div className="rounded-xl bg-canvas p-3">
                    <p className="text-[12px] text-muted">Plan</p>
                    <p className="font-medium capitalize">{account?.plan ?? "—"}</p>
                  </div>
                  <div className="col-span-2 rounded-xl bg-canvas p-3 sm:col-span-1">
                    <p className="text-[12px] text-muted">Credits Brevo reports</p>
                    <p className="font-medium tabular-nums">{account?.credits ?? "—"}</p>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold">Senders</h3>
                    <ServerButton action={refreshBrevoAction} label="Refresh from Brevo" busy="Refreshing…" className="btn btn-sm btn-ghost" />
                  </div>
                  <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
                    {senders.length === 0 && <li className="p-3 text-sm text-muted">No senders yet. Add the address you want founders to see.</li>}
                    {senders.map((x) => (
                      <li key={x.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">
                            {x.name} <span className="font-normal text-muted">&lt;{x.email}&gt;</span>
                          </p>
                          <p className="mt-0.5 flex flex-wrap gap-1.5">
                            {x.active ? (
                              <span className="chip border-emerald-200 bg-emerald-50 text-emerald-700">Verified</span>
                            ) : (
                              <span className="chip border-amber-200 bg-amber-50 text-amber-700">Waiting for code</span>
                            )}
                            {s.sender_email === x.email && <span className="chip border-brand-200 bg-brand-50 text-brand-700">Default</span>}
                            {isWorkAddress(x.email) && <span className="chip border-red-200 bg-red-50 text-red-700">Blocked (work)</span>}
                          </p>
                        </div>
                        {x.active ? s.sender_email !== x.email && !isWorkAddress(x.email) && <MakeDefaultButton email={x.email} /> : <VerifySenderForm id={x.id} />}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3">
                    <AddSenderForm defaultName={s.sender_name} />
                  </div>
                </div>

                {gmailSender && (
                  <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
                    <strong>Heads-up:</strong> Brevo can&apos;t send as a @{gmailSender[1]} address, so it swaps in its own address and keeps your name; replies still come to{" "}
                    {s.sender_email}. A sender on your own domain (verified in Brevo with DKIM and DMARC) looks far more personal.
                  </p>
                )}
                <p className="rounded-xl bg-canvas px-3 py-2 text-xs leading-relaxed text-muted">
                  Brevo&apos;s acceptable use policy lists bulk job applications to companies among the uses it refuses, and it can suspend accounts without notice. Keep
                  volume modest and write only to addresses founders published for applications.
                </p>
                {brevo.source === "app" && (
                  <ServerButton action={disconnectBrevoAction} label="Disconnect Brevo" className="btn btn-ghost btn-danger" confirmText="Remove the Brevo key? Scheduled emails stay scheduled in Brevo." />
                )}
              </div>
            ) : (
              <div className="mt-5 space-y-4">
                <ol className="space-y-2 text-sm">
                  <li className="flex gap-2">
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-50 text-[12px] font-bold text-emerald-700">1</span>
                    <span>
                      Sign in or create a free account at{" "}
                      <a className="font-medium text-brand-600 hover:underline" href="https://app.brevo.com" target="_blank" rel="noreferrer">
                        app.brevo.com
                      </a>
                      .
                    </span>
                  </li>
                  <li className="flex gap-2">
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-50 text-[12px] font-bold text-emerald-700">2</span>
                    <span>
                      Open{" "}
                      <a className="font-medium text-brand-600 hover:underline" href="https://app.brevo.com/settings/keys/api" target="_blank" rel="noreferrer">
                        SMTP &amp; API → API keys
                      </a>
                      , press <em>Generate a new API key</em> and copy it (Brevo shows it once).
                    </span>
                  </li>
                  <li className="flex gap-2">
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-50 text-[12px] font-bold text-emerald-700">3</span>
                    <span>
                      Open{" "}
                      <a className="font-medium text-brand-600 hover:underline" href="https://app.brevo.com/security/authorised_ips" target="_blank" rel="noreferrer">
                        Security → Authorized IPs
                      </a>{" "}
                      and turn off <em>Block unknown IP addresses</em>. New Brevo accounts have it on, and this website&apos;s servers change address all the time.
                    </span>
                  </li>
                  <li className="flex gap-2">
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-50 text-[12px] font-bold text-emerald-700">4</span>
                    <span>Paste the key here and press Connect. Your account and senders load straight away.</span>
                  </li>
                </ol>
                <ConnectKeyForm service="brevo" placeholder="xkeysib-…" />
                <p className="text-xs text-muted">
                  Brevo approves new accounts before they can send, and its free plan may add a small Brevo footer.
                </p>
              </div>
            )}
          </Card>
        </AiSettings>
        {/* Gmail replies */}
        <Card className="p-5 sm:p-6 lg:col-span-2">
          <div className="flex items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-rose-500 to-orange-500 text-white shadow-lg shadow-rose-500/20">
              <Icon name="mail" className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">Gmail</h2>
                <Dot ok={gmail.connected} label={gmail.connected ? "Connected" : "Not connected"} />
              </div>
              <p className="mt-0.5 text-sm text-muted">
                Sends your emails from your own Gmail (choose it under Sending), and spots replies: those emails are marked Replied and their follow-ups called off,
                so follow-ups can go out by themselves to everyone else.{" "}
                <Link className="font-medium text-brand-600 hover:underline" href="/guides#gmail">
                  Step-by-step guide
                </Link>
              </p>
            </div>
          </div>
          {gmail.source === "unreadable" && (
            <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">A saved app password can&apos;t be read here (it was saved for a different database). Connect again.</p>
          )}
          {gmail.connected ? (
            <div className="mt-5 space-y-3">
              <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
                <div className="min-w-0 rounded-xl bg-canvas p-3">
                  <p className="text-[12px] text-muted">Reading</p>
                  <p className="truncate font-medium">{gmail.address}</p>
                </div>
                <div className="rounded-xl bg-canvas p-3">
                  <p className="text-[12px] text-muted">Last checked</p>
                  <p className="font-medium">
                    <LocalTime iso={gmail.okAt} />
                  </p>
                </div>
                <div className="rounded-xl bg-canvas p-3">
                  <p className="text-[12px] text-muted">Replies found</p>
                  <p className="font-medium tabular-nums">{gmail.replied}</p>
                </div>
              </div>
              {gmail.error && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">{gmail.error}</p>}
              <p className="text-xs leading-relaxed text-muted">
                {accounts
                  ? "Replies are checked at every update, before any follow-up is written, and whenever you press the button."
                  : "Replies are checked every hour on your Mac before any follow-up is written, and whenever you press the button."}{" "}
                Reading is read-only: ColdDoor looks at the sender, subject, date and reply headers of messages from people you emailed (and Gmail&apos;s bounce notices), opens
                only the ones that answer you, and keeps a short preview of those. It changes nothing in your mailbox. Sending uses the same app password through Gmail&apos;s own servers. You can revoke it at any time in your Google account.
              </p>
              <GasSetup connected={gas.connected} syncedAt={gas.syncedAt} waiting={gas.waiting} error={gas.error} outdated={gas.outdated} accounts={accounts} />
              {gas.connected && (
                <div className="flex flex-wrap gap-2">
                  <ServerButton action={syncGasAction} label="Sync with Google now" busy="Syncing…" className="btn btn-sm" />
                  <ServerButton
                    action={disconnectGasAction}
                    label="Stop Google sending"
                    className="btn btn-sm btn-ghost btn-danger"
                    confirmText={
                      accounts
                        ? "Stop sending through Google? Emails waiting there are planned again and go out at the next refreshes instead. Also delete the Apps Script project in your Google account."
                        : "Stop sending through Google? Emails waiting there are planned again and sent from your Mac (only while it's awake). Also delete the Apps Script project in your Google account."
                    }
                  />
                </div>
              )}
              <SaveForm action={saveSettingsAction} className="space-y-2">
                {fields("ai_classify_replies", "linkedin_alert_emails")}
                <Toggle
                  name="ai_classify_replies"
                  checked={s.ai_classify_replies}
                  label="Sort unclear replies with Gemini"
                  hint="Rules sort most replies (interview, rejection, out of office…). The rest can go to Gemini's light model: a few hundred tokens each, never Claude."
                />
                <Toggle
                  name="linkedin_alert_emails"
                  checked={s.linkedin_alert_emails}
                  label="List the jobs in my LinkedIn job-alert emails"
                  hint="Reads only LinkedIn's alert emails, read-only, and lists their jobs on Daily searches. LinkedIn itself is never read."
                />
                <SubmitButton label="Save" />
              </SaveForm>
              <div className="flex flex-wrap gap-2">
                <ServerButton action={checkRepliesAction} label="Check replies now" busy="Reading Gmail…" className="btn btn-sm" />
                <Link href="/replies" className="btn btn-sm btn-ghost">
                  Open Replies
                </Link>
                {gmail.source === "app" && (
                  <ServerButton
                    action={disconnectGmailAction}
                    label="Disconnect Gmail"
                    className="btn btn-sm btn-ghost btn-danger"
                    confirmText="Stop reading replies? Automatic follow-ups wait until Gmail is connected again."
                  />
                )}
              </div>
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              <ol className="space-y-2 text-sm">
                <li className="flex gap-2">
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-rose-50 text-[12px] font-bold text-rose-700">1</span>
                  <span>
                    Turn on{" "}
                    <a className="font-medium text-brand-600 hover:underline" href="https://myaccount.google.com/signinoptions/twosv" target="_blank" rel="noreferrer">
                      2-Step Verification
                    </a>{" "}
                    for your Google account, if it isn&apos;t on already (Google requires it for app passwords).
                  </span>
                </li>
                <li className="flex gap-2">
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-rose-50 text-[12px] font-bold text-rose-700">2</span>
                  <span>
                    Open{" "}
                    <a className="font-medium text-brand-600 hover:underline" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">
                      App passwords
                    </a>
                    , name it <em>ColdDoor</em>, press Create and copy the 16 letters (Google shows them once).
                  </span>
                </li>
                <li className="flex gap-2">
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-rose-50 text-[12px] font-bold text-rose-700">3</span>
                  <span>Paste them here with the Gmail address your replies go to, and press Connect. ColdDoor signs in once to check, then looks for replies straight away.</span>
                </li>
              </ol>
              <ConnectGmailForm defaultAddress={gmail.address || gmailGuess} />
              <p className="text-xs leading-relaxed text-muted">
                Reading is read-only: the sender, subject and date of messages from people you emailed, and a short preview of the ones that answer you. Nothing in Gmail is
                changed. If you choose Gmail under Sending, the same password sends your emails through Gmail. It&apos;s stored encrypted, like your other keys.
              </p>
            </div>
          )}
        </Card>
      </div>

      {/* Browser extension: fills careers-page forms, you submit */}
      <Card className="scroll-mt-24 p-5 sm:p-6">
        <div id="extension" className="scroll-mt-24" />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <h2 className="font-semibold">Browser extension: apply on careers pages faster</h2>
            <p className="mt-1 text-sm text-muted">
              Fills application forms (Greenhouse, Lever, Ashby, Keka, Workable and most careers sites) with your Profile details, attaches the résumé that fits the
              role, writes the cover letter and answers the form&apos;s own questions, and says where each answer comes from. On the Dashboard, <strong>Fill these for
              me</strong> does your whole list in background tabs: you read each one and submit it with one click. What it doesn&apos;t know, you type once and it&apos;s
              remembered (Profile → Answers for application forms). Where a site&apos;s terms leave room for it, you can let it submit complete forms by itself; a
              CAPTCHA, a legal statement or an answer nobody is sure of always waits for you. Gender, date of birth and the like are filled only from what you typed
              yourself.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <span className="chip">Free</span>
            <span className="chip">Brave or Chrome</span>
            <span className="chip">About 3 minutes</span>
          </div>
        </div>
        <div className="mt-4">
          <ExtensionSetup browsers={connectedBrowsers()} workspaces={offeredWorkspaces()} latest={manifest.version} perDay={applyPerDay()} />
        </div>
        <div className="mt-4 border-t border-line pt-4">
          <ExtensionSites />
        </div>
        <SaveForm action={saveSettingsAction} className="mt-4 space-y-3 border-t border-line pt-4">
          {fields("ai_form_answers")}
          <Toggle
            name="ai_form_answers"
            checked={s.ai_form_answers}
            label="Answer the form's own questions with AI"
            hint="Questions ColdDoor has no stored answer for (a project you're proud of, current company, yes/no skill questions). Gemini writes them, Claude if Gemini can't, only from your profile; each answer is saved per job, so filling again costs nothing. “How many years” is always counted from your dates, never by the AI."
          />
          <SubmitButton label="Save" />
        </SaveForm>
      </Card>

      {/* More job sources: with accounts, the owner's keys read jobs for everyone's catalogue */}
      {owner && (
      <Card className="scroll-mt-24 p-5 sm:p-6">
        <div id="sources" className="scroll-mt-24" />
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-semibold">More job sources (optional, free keys)</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted">
              ColdDoor already reads Hacker News (YC startups&apos; job ads too), remote boards and companies&apos; own careers pages with no keys. These three job-search APIs add more roles,
              many of them in India; each needs a free key of your own, and they appear under Jobs after the next refresh.
              {accounts ? " As the owner, your keys read these jobs once for everyone; nobody else sees the keys." : ""}{" "}
              <Link href="/sources" className="font-medium text-brand-600 hover:underline">
                Every source, and what each allows
              </Link>
              .
            </p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-line p-4">
            <p className="text-sm font-semibold">Adzuna</p>
            <p className="mt-0.5 mb-3 text-xs text-muted">
              India listings from many boards (shown with an Adzuna label, as its terms ask). Sign up free at{" "}
              <a className="font-medium text-brand-600 hover:underline" href="https://developer.adzuna.com/signup" target="_blank" rel="noreferrer">
                developer.adzuna.com
              </a>
              , then copy the Application ID and Key.
            </p>
            <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Adzuna&apos;s terms ask for its commercial licence when its listings are shown behind a sign-in, as they are here. Agree that with Adzuna before you add a key.
            </p>
            <SourceKeyForm which="adzuna" connected={adzunaOn} />
          </div>
          <div className="rounded-2xl border border-line p-4">
            <p className="text-sm font-semibold">Jooble</p>
            <p className="mt-0.5 mb-3 text-xs text-muted">
              A large aggregator with India coverage. Request a free key at{" "}
              <a className="font-medium text-brand-600 hover:underline" href="https://in.jooble.org/api/about" target="_blank" rel="noreferrer">
                in.jooble.org/api/about
              </a>
              ; it arrives by email.
            </p>
            <SourceKeyForm which="jooble" connected={joobleOn} />
          </div>
          <div className="rounded-2xl border border-line p-4">
            <p className="text-sm font-semibold">Google for Jobs (JSearch)</p>
            <p className="mt-0.5 mb-3 text-xs text-muted">
              Full-time roles posted on LinkedIn, Naukri, Indeed and companies&apos; own sites, as Google lists them. Subscribe to the free Basic plan on{" "}
              <a className="font-medium text-brand-600 hover:underline" href="https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch/pricing" target="_blank" rel="noreferrer">
                RapidAPI
              </a>{" "}
              and copy the X-RapidAPI-Key. ColdDoor makes two searches twice a day, about 124 a month. Connecting uses one. A key that a Contractor or Freelance workspace uses too shares its month with this.
            </p>
            <SourceKeyForm which="jsearch" connected={googleOn} />
          </div>
        </div>
      </Card>
      )}

      {/* Sending */}
      <SaveForm id="sending" action={saveSettingsAction} className="card scroll-mt-24 space-y-5 p-5 sm:p-6">
        {fields(
          "sender_email",
          "sender_name",
          "signature",
          "daily_cap",
          "warmup",
          "send_mode",
          "auto_drafts_per_day",
          "send_timing",
          "send_window_start",
          "send_window_end",
          "weekdays_only",
          "allow_guessed",
          "attach_resume",
          "bcc_me",
          "resume_mode",
          "followup_days",
          "auto_followups",
          "send_via",
        )}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">Sending</h2>
            <p className="mt-1 text-sm text-muted">
              {provider === "gmail"
                ? `From your Gmail (${gmail.address}), each planned into the founder's working hours and sent ${gas.connected ? "by Google at that time" : accounts ? "by the next scheduled run" : "by your Mac's hourly run (only while it's awake)"}, so they show in your Sent folder. Today: ${allowance.used} of ${allowance.cap}${allowance.warming ? " (warming up: the limit grows by 10 a day until it reaches yours)" : ""}.`
                : provider === "brevo"
                  ? `Through Brevo. Today: ${allowance.used} of ${allowance.cap} used${allowance.warming ? " (warming up: the limit grows by 30 a day until it reaches yours)" : ""}.`
                  : provider === "smtp"
                    ? `Through your own mailbox (${smtp?.host}). Today: ${allowance.used} of ${allowance.cap}.`
                    : s.send_via === "gmail"
                      ? "Sending is set to your Gmail: connect it above (Gmail card). Until then approved emails wait."
                      : "Connect Brevo above to send from the app. Until then, use Open in Gmail on each email."}
            </p>
          </div>
        </div>

        <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label>
            <span className="label">Send from (default)</span>
            {senderChoices.length ? (
              <Select name="sender_email" defaultValue={senderChoices.includes(s.sender_email) ? s.sender_email : senderChoices[0]} className="input">
                {senderChoices.map((e) => (
                  <option key={e} value={e}>
                    {e}
                  </option>
                ))}
              </Select>
            ) : (
              <input name="sender_email" defaultValue={s.sender_email} className="input" placeholder="you@gmail.com" />
            )}
          </label>
          <label>
            <span className="label">Your name, as founders see it</span>
            <input name="sender_name" defaultValue={s.sender_name} className="input" />
          </label>
          <label className="sm:col-span-2">
            <span className="label">Signature (added to every email)</span>
            <textarea name="signature" defaultValue={s.signature} className="input min-h-[5rem]" />
          </label>
        </fieldset>

        <div>
          <span className="label">How emails go out</span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50/50">
              <input type="radio" name="send_mode" value="review" defaultChecked={s.send_mode === "review" || !s.send_mode} className="mt-0.5 accent-[#5b42f3]" />
              <span>
                <span className="block text-sm font-medium">I review each email</span>
                <span className="mt-0.5 block text-xs text-muted">Gemini drafts; nothing is sent until you approve it. Recommended.</span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50/50">
              <input type="radio" name="send_mode" value="auto" defaultChecked={s.send_mode === "auto"} className="mt-0.5 accent-[#5b42f3]" />
              <span>
                <span className="block text-sm font-medium">Send automatically</span>
                <span className="mt-0.5 block text-xs text-muted">
                  Every morning the app writes new emails and schedules the ones to addresses founders published (never guessed ones unless allowed below).
                </span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50/50">
              <input type="radio" name="send_mode" value="draft" defaultChecked={s.send_mode === "draft"} className="mt-0.5 accent-[#5b42f3]" />
              <span>
                <span className="block text-sm font-medium">Drafts only</span>
                <span className="mt-0.5 block text-xs text-muted">Gemini drafts; ColdDoor never sends anything, even what you approve. Copy them into Gmail yourself.</span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50/50">
              <input type="radio" name="send_mode" value="dryrun" defaultChecked={s.send_mode === "dryrun"} className="mt-0.5 accent-[#5b42f3]" />
              <span>
                <span className="block text-sm font-medium">Dry run (testing)</span>
                <span className="mt-0.5 block text-xs text-muted">Does everything automatic mode would, then lists what it would send, in order. Nothing is approved or sent.</span>
              </span>
            </label>
          </div>
          <p className="mt-2 text-xs text-muted">Switching modes doesn&apos;t take back emails already planned: use Pause on the autopilot card for that.</p>
        </div>

        <div>
          <h3 className="mb-2 text-sm font-semibold">What decides how many go out a day</h3>
          <CapacityPanel c={sendingCapacity()} />
        </div>

        <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label>
            <span className="label">{s.send_via === "gmail" ? "Most emails a day (Gmail: 100)" : "Most emails a day (Brevo: 300)"}</span>
            <input type="number" name="daily_cap" min={1} max={300} defaultValue={s.daily_cap} className="input" />
          </label>
          <label>
            <span className="label">New emails a day (autopilot)</span>
            <input type="number" name="auto_drafts_per_day" min={0} max={300} defaultValue={s.auto_drafts_per_day} className="input" />
          </label>
          <label>
            <span className="label">Send from (their local hour)</span>
            <input type="number" name="send_window_start" min={0} max={23} defaultValue={s.send_window_start} className="input" />
          </label>
          <label>
            <span className="label">Until (their local hour)</span>
            <input type="number" name="send_window_end" min={1} max={24} defaultValue={s.send_window_end} className="input" />
          </label>
          <label>
            <span className="label">Follow up after (days)</span>
            <input type="number" name="followup_days" min={2} max={30} defaultValue={s.followup_days} className="input" />
          </label>
        </fieldset>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 transition hover:bg-canvas/60">
            <input type="radio" name="send_timing" value="smart" defaultChecked={s.send_timing !== "immediate"} className="mt-0.5 accent-[#5b42f3]" />
            <span>
              <span className="block text-sm font-medium">Smart timing</span>
              <span className="mt-0.5 block text-xs text-muted">
                In the founder&apos;s working hours (the hours above) when the company or the role says where they are. When it doesn&apos;t, as soon as the day&apos;s
                limit allows: ColdDoor doesn&apos;t guess a location.
              </span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 transition hover:bg-canvas/60">
            <input type="radio" name="send_timing" value="immediate" defaultChecked={s.send_timing === "immediate"} className="mt-0.5 accent-[#5b42f3]" />
            <span>
              <span className="block text-sm font-medium">Send right away</span>
              <span className="mt-0.5 block text-xs text-muted">Every approved email goes as soon as the day&apos;s limit and spacing allow, whatever the time where the founder is.</span>
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Toggle name="warmup" checked={s.warmup} label="Warm up a new sender" hint={`Starts low and adds ${s.send_via === "gmail" ? 10 : 30} a day up to your limit, so mailbox providers learn to trust you.`} />
          <Toggle name="weekdays_only" checked={s.weekdays_only} label="Weekdays only" hint="No emails land on a founder's Saturday or Sunday." />
          <Toggle
            name="auto_followups"
            checked={s.auto_followups}
            label="Follow up automatically"
            hint={
              gmail.connected
                ? `One short follow-up, written by Gemini, to anyone who hasn't replied after ${s.followup_days} days. Gmail is checked first, so nobody who answered gets one.`
                : "Waits for Gmail replies to be connected above, so nobody who answered gets a follow-up."
            }
          />
          <Toggle
            name="attach_resume"
            checked={s.attach_resume}
            label="Attach my resume to first emails"
            hint={resumeOk ? `Only on first emails; follow-ups go without it. You have ${sayResumes(resumes)}` : "Upload a resume PDF on Best fit first."}
          />
          <Toggle
            name="bcc_me"
            checked={s.bcc_me}
            label="Send me a copy of each email"
            hint={`Brevo sends a hidden copy (BCC) to ${s.sender_email || "your sender address"}, so every email also lands in your inbox. Each copy counts toward Brevo's 300 a day.`}
          />
        </div>
        <div>
          <span className="label">Send through</span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(
              [
                ["gmail", "Your Gmail (recommended)", `From ${gmail.address || "your Gmail address"} itself, as plain text: reads like a person's email, shows in your Sent folder, follow-ups stay in the thread. At most 100 in any 24 hours.${accounts ? "" : " Sent while your Mac is on."}`],
                ["brevo", "Brevo", "Brevo sends from its own address (yours@…brevosend.com) with replies to your Gmail. More likely to land in Promotions or Spam."],
              ] as const
            ).map(([value, label, hint]) => (
              <label
                key={value}
                className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 has-[:checked]:border-brand-400 has-[:checked]:bg-brand-50/50"
              >
                <input type="radio" name="send_via" value={value} defaultChecked={s.send_via === value} className="mt-0.5 accent-[#5b42f3]" />
                <span>
                  <span className="block text-sm font-medium">{label}</span>
                  <span className="mt-0.5 block text-xs text-muted">{hint}</span>
                </span>
              </label>
            ))}
          </div>
          {s.send_via === "gmail" && !gmail.connected && (
            <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">Connect Gmail in the Gmail card above; until then approved emails wait.</p>
          )}
          {gmailSendError && <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">{gmailSendError}</p>}
        </div>
        <div>
          <span className="label">Which resume first emails attach</span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {(
              [
                ["versions", "The version that fits the role", "AI, Frontend or Full-stack, from your resume versions on Best fit."],
                ["tailored", "A tailored one-page resume", "Printed for each role from your resume data, bullets reordered."],
                ["default", "Always my main resume", "The PDF you uploaded as your resume."],
              ] as const
            ).map(([value, label, hint]) => (
              <label
                key={value}
                className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 has-[:checked]:border-brand-400 has-[:checked]:bg-brand-50/50"
              >
                <input type="radio" name="resume_mode" value={value} defaultChecked={s.resume_mode === value} className="mt-0.5 accent-[#5b42f3]" />
                <span>
                  <span className="block text-sm font-medium">{label}</span>
                  <span className="mt-0.5 block text-xs text-muted">{hint}</span>
                </span>
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">Any draft can override this in the Outbox. Founders always see one clean file name.</p>
        </div>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <input type="checkbox" name="allow_guessed" defaultChecked={s.allow_guessed} className="mt-0.5 h-4 w-4 accent-amber-600" />
          <span>
            Also send to <strong>guessed</strong> addresses (first@company.com). They&apos;re right most of the time at small startups, but every bounce hurts your
            sender&apos;s reputation. Safer: confirm each one on the startup&apos;s page first.
          </span>
        </label>
        <SubmitButton label="Save sending settings" />
      </SaveForm>

      <Card className="scroll-mt-24 p-5 sm:p-6" as="section">
        <h2 className="font-semibold" id="latest-first">
          Latest jobs first
        </h2>
        <p className="mt-1 text-sm text-muted">How the Jobs page opens, the order new emails are written and sent in, how old a role may be, and the checks before an address is used.</p>
        <div className="mt-4">
          <PipelineForm prefs={pipelinePrefs()} minScore={s.min_score} maxDays={s.job_max_age_days} />
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Matching and sources */}
        <SaveForm action={saveSettingsAction} className="card space-y-4 p-5 sm:p-6">
          {accounts ? fields("min_score") : fields("min_score", "hn_threads", ...(yc ? ["yc_max_age_days", "yc_max_companies"] : []), "board_max_age_days")}
          <div>
            <h2 className="font-semibold">{accounts ? "Matching" : "Matching and sources"}</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Companies&apos; careers boards come from their websites, the{" "}
              <a className="font-medium text-brand-600 hover:underline" href="https://lastroundai.com/blog/salary-transparency-study-2026" target="_blank" rel="noopener">
                LastRound AI ATS Company Directory
              </a>{" "}
              (CC BY 4.0),{" "}
              <a className="font-medium text-brand-600 hover:underline" href="https://github.com/ConorsCode/open-jobs-data" target="_blank" rel="noopener">
                open-jobs-data
              </a>{" "}
              (MIT), the Common Crawl index and{" "}
              <a className="font-medium text-brand-600 hover:underline" href="https://github.com/kalil0321/ats-scrapers" target="_blank" rel="noopener">
                Stapply&apos;s board directory
              </a>{" "}
              (CC0). They are read a slice at a time: boards with relevant roles about daily, the rest every two weeks. VC portfolio job boards (Accel, Insight, Battery, Khosla, General Catalyst, Redpoint, Notable, Craft, Point
              Nine, Techstars) point to more companies&apos; boards.
            </p>
          </div>
          <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label>
              <span className="label">&ldquo;Best matches&rdquo; minimum score</span>
              <input type="number" name="min_score" min={0} max={100} defaultValue={s.min_score} className="input" />
            </label>
            {!accounts && (<>
            <label>
              <span className="label">HN threads to read (months)</span>
              <input type="number" name="hn_threads" min={1} max={4} defaultValue={s.hn_threads} className="input" />
            </label>
            {yc && (<>
            <label>
              <span className="label">Ignore YC posts older than (days)</span>
              <input type="number" name="yc_max_age_days" min={7} max={180} defaultValue={s.yc_max_age_days} className="input" />
            </label>
            <label>
              <span className="label">YC companies to read</span>
              <input type="number" name="yc_max_companies" min={50} max={3000} defaultValue={s.yc_max_companies} className="input" />
            </label>
            </>)}
            <label className="sm:col-span-2">
              <span className="label">Ignore remote-board posts older than (days)</span>
              <input type="number" name="board_max_age_days" min={3} max={90} defaultValue={s.board_max_age_days} className="input" />
            </label>
            </>)}
          </fieldset>
          <SubmitButton label="Save" />
        </SaveForm>

        {/* Daily refresh */}
        <Card className="space-y-3 p-5 text-sm sm:p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Daily refresh and autopilot</h2>
            <span className={`chip ${sched.on || accounts ? "border-emerald-200 bg-emerald-50 text-emerald-700" : ""}`}>
              {accounts ? "Automatic" : hosted ? "Runs on your Mac" : sched.on ? `On · ${sched.time}` : "Off"}
            </span>
          </div>
          {accounts ? (
            <p className="text-muted">
              ColdDoor checks for new jobs every {s.fetch_minutes} minutes (and reads every source in full at 6:00 India time), scores the new openings against your profile and
              looks up founders&apos; emails for your best matches. Your autopilot runs right after
              {s.auto_drafts_per_day > 0
                ? `: it checks replies, writes up to ${s.auto_drafts_per_day} new emails${s.send_mode === "auto" ? " and plans the safe ones into each founder's working hours" : " for you to review"}`
                : ""}
              . Nothing to switch on, and no computer needs to stay on.
            </p>
          ) : hosted ? (
            <p className="text-muted">
              Every morning your Mac pulls the latest openings from every source (about 20 minutes, longer than Vercel allows) into this same database
              {s.auto_drafts_per_day > 0
                ? `, then Gemini writes up to ${s.auto_drafts_per_day} new emails${s.send_mode === "auto" ? " and schedules the safe ones through Brevo" : " for you to review"}`
                : ""}
              . Change the time in the Mac app&apos;s Settings.
            </p>
          ) : (
            <>
              <p className="text-muted">
                {sched.on
                  ? `Every day at ${sched.time} the Mac pulls the latest openings, closes the ones that disappeared and looks for new founder emails${
                      s.auto_drafts_per_day > 0
                        ? `, then Gemini writes up to ${s.auto_drafts_per_day} new emails${s.send_mode === "auto" ? " and schedules the safe ones" : " for you to review"}`
                        : ""
                    }. If the Mac is asleep then, it runs when it wakes.`
                  : "Turn it on to pull the latest openings each morning, even when this app isn't open."}
              </p>
              <SaveForm action={setScheduleAction} done="" className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="on" value="1" />
                <input type="time" name="time" defaultValue={sched.time ?? "07:30"} className="input w-36" />
                <PendingButton className="btn btn-primary">{sched.on ? "Change time" : "Turn on"}</PendingButton>
              </SaveForm>
              <div className="flex flex-wrap gap-2">
                {sched.on && (
                  <SaveForm action={setScheduleAction} done="">
                    <input type="hidden" name="on" value="0" />
                    <PendingButton className="btn">Turn off</PendingButton>
                  </SaveForm>
                )}
                <SaveForm action={runScheduledNowAction} done="">
                  <PendingButton className="btn btn-ghost">Run it now</PendingButton>
                </SaveForm>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-canvas/60 p-3">
                <div className="min-w-0">
                  <p className="font-medium">Every hour: fresh jobs</p>
                  <p className="text-xs text-muted">Hacker News, remote boards, job APIs and funding news, then the autopilot. Log: data/logs/hourly-refresh.log</p>
                </div>
                <SaveForm action={setHourlyAction} done="">
                  <input type="hidden" name="on" value={hourly ? "0" : "1"} />
                  <PendingButton className={hourly ? "btn btn-sm" : "btn btn-sm btn-primary"}>{hourly ? "Turn off" : "Turn on"}</PendingButton>
                </SaveForm>
              </div>
              <p className="text-xs text-faint">Log: data/logs/daily-refresh.log</p>
            </>
          )}
          {lastRefresh && (
            <p className="text-xs text-muted">
              Last refresh: {lastRefresh.status} · <LocalTime iso={lastRefresh.finished_at ?? lastRefresh.started_at} />
              {lastRefresh.message ? ` · ${lastRefresh.message}` : ""}
              {accounts && " · next check within about " + s.fetch_minutes + " minutes"}
            </p>
          )}
          {accounts && owner && (
            <SaveForm action={saveSettingsAction} className="flex flex-wrap items-end gap-2">
              {fields("fetch_minutes")}
              <label>
                <span className="label">Check for new jobs every</span>
                <Select name="fetch_minutes" defaultValue={String(s.fetch_minutes)} className="input w-44">
                  <option value="20">20 minutes</option>
                  <option value="30">30 minutes</option>
                  <option value="60">hour</option>
                </Select>
              </label>
              <SubmitButton label="Save" />
              <p className="w-full text-xs text-muted">
                Every account is updated when new jobs come in, and fully once an hour. Checking every 20 minutes reads about three times as many database rows as
                hourly. Turso&apos;s free plan allows 500 million a month and stops past it: Health shows how many are used, and the refresh slows down by itself when a month&apos;s
                reads head past the plan. How often it really runs depends on the outside clock (cron-job.org); Health shows that too.
              </p>
            </SaveForm>
          )}
          <p className="text-xs text-muted">
            Your resume PDF and LinkedIn upload live on{" "}
            <Link className="font-medium text-brand-600 hover:underline" href="/fit">
              Best fit
            </Link>
            .
          </p>
        </Card>
      </div>

      <Card className="p-5 sm:p-6">
        <h2 className="font-semibold">Recent activity</h2>
        <ul className="mt-3 divide-y divide-line">
          {runs.length === 0 && <li className="py-2 text-sm text-muted">Nothing yet.</li>}
          {runs.map((r) => (
            <li key={r.id} className="flex flex-col gap-0.5 py-2.5 text-sm sm:flex-row sm:items-baseline sm:gap-3">
              <span className="flex items-center gap-2">
                <span className={`h-2 w-2 shrink-0 rounded-full ${r.status === "failed" ? "bg-red-500" : r.status === "running" ? "animate-pulse bg-brand-500" : "bg-emerald-500"}`} />
                <span className="font-medium capitalize">{r.kind}</span>
              </span>
              <span className="text-xs text-faint">
                <LocalWhen iso={r.started_at} />
              </span>
              {r.message && <span className="min-w-0 truncate text-xs text-muted sm:flex-1">{r.message}</span>}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
