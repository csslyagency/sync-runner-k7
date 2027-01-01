import Link from "@/components/Link";
import type { ReactNode } from "react";
import { Card, Icon, PageHeader, type IconName } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { multiUser } from "@/lib/tenant";

export const metadata = { title: "Guides" };

const A = ({ href, children }: { href: string; children: ReactNode }) => (
  <a className="font-medium text-brand-600 hover:underline" href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);

interface Guide {
  id: string;
  title: string;
  /** in the list beside the guides, where the title is too long for it */
  short?: string;
  icon: IconName;
  what: ReactNode;
  facts: string[]; // cost, time, where
  steps: ReactNode[];
  tips?: ReactNode[];
  open?: { href: string; label: string };
  ownerOnly?: boolean;
}

function guides(accounts: boolean): Guide[] {
  return [
    {
      id: "start",
      title: "Getting started",
      icon: "bolt",
      what: "ColdDoor finds startups hiring for roles like yours, finds the founder to write to, drafts a personal email with Gemini and sends it from your Gmail at a good hour in their time zone. Five steps, about 20 minutes in all.",
      facts: ["Free", "About 20 minutes", "Once"],
      steps: [
        <>
          Fill in your <Link className="font-medium text-brand-600 hover:underline" href="/profile">Profile</Link>: name, location, links, and the roles and places you want.
          Matching and every email start from it.
        </>,
        <>
          Upload your resume PDF (and, if you like, your LinkedIn PDF) on <Link className="font-medium text-brand-600 hover:underline" href="/fit">Best fit</Link>. It&apos;s
          attached to first emails and used to tailor each one.
        </>,
        <>Connect Google Gemini (the guide below) so emails are written for you, for free.</>,
        <>Connect Gmail with an app password (below) so emails go out from your own address and replies are spotted.</>,
        <>
          Set up the Google sender (below) so each email goes out at its planned time, then choose <em>Send automatically</em> under Settings → Sending, or review each
          email yourself in the <Link className="font-medium text-brand-600 hover:underline" href="/outbox">Outbox</Link>.
        </>,
      ],
      tips: [
        accounts
          ? "New jobs are picked up for everyone through the day; your autopilot runs right after, so nothing needs to stay open."
          : "The refresh and the autopilot run on a schedule; nothing needs to stay open.",
        "The Dashboard shows what went out, what came back and what's planned next.",
      ],
      open: { href: "/welcome", label: "Open the checklist" },
    },
    {
      id: "gemini",
      title: "Google Gemini (writes your emails)",
      icon: "sparkles",
      what: "Gemini reads your profile and each job, ranks the startups that fit you best and writes every email and follow-up in your voice.",
      facts: ["Free plan", "2 minutes", "Settings → Connections"],
      steps: [
        <>
          Open <A href="https://aistudio.google.com/apikey">Google AI Studio → API keys</A> and sign in with any Google account.
        </>,
        <>
          Press <em>Create API key</em> (pick or create a project if asked) and copy the key.
        </>,
        <>
          In ColdDoor open <Link className="font-medium text-brand-600 hover:underline" href="/settings#connections">Settings → Google Gemini</Link>, paste it and press{" "}
          <em>Connect</em>. It&apos;s checked with Google, then stored encrypted in your own database.
        </>,
      ],
      tips: [
        "The free plan limits requests per minute and per day. ColdDoor paces itself and switches between free models; if the day's allowance runs out, the rest waits for the next run.",
        "“API key not valid”: copy the key again, without spaces. To stop it at any time, delete the key in AI Studio.",
      ],
      open: { href: "/settings#connections", label: "Connect Gemini" },
    },
    {
      id: "gmail",
      title: "Gmail (sends your emails, spots replies)",
      icon: "mail",
      what: "Emails go out from your own Gmail as plain text, so they read like a personal note and land in the main inbox. ColdDoor also reads the headers of replies from people you wrote to, so nobody who answered gets a follow-up.",
      facts: ["Free", "5 minutes", "Settings → Gmail"],
      steps: [
        <>
          Turn on <A href="https://myaccount.google.com/signinoptions/twosv">2-Step Verification</A> for your Google account, if it isn&apos;t on already. Google
          only offers app passwords with it.
        </>,
        <>
          Open <A href="https://myaccount.google.com/apppasswords">App passwords</A>, name it <em>ColdDoor</em> and press <em>Create</em>. Copy the 16 letters (Google
          shows them once).
        </>,
        <>
          In <Link className="font-medium text-brand-600 hover:underline" href="/settings#connections">Settings → Gmail</Link>, enter your Gmail address and the app
          password and press <em>Connect</em>. ColdDoor signs in once to check, then looks for replies.
        </>,
        <>
          Under <Link className="font-medium text-brand-600 hover:underline" href="/settings#sending">Settings → Sending</Link>, choose <em>Your Gmail</em>.
        </>,
      ],
      tips: [
        "ColdDoor sends at most 100 emails a day through Gmail, well inside Google's limits. A new sender starts at 20 and gets 10 more each day; you can set a lower number.",
        "No “App passwords” page? 2-Step Verification is off, or (for a work account) your administrator turned app passwords off.",
        "Reading is read-only: the sender, subject and date of messages from people you emailed, and a short preview of the ones that answer you. Revoke the app password on the same Google page at any time.",
      ],
      open: { href: "/settings#connections", label: "Connect Gmail" },
    },
    {
      id: "google-sender",
      title: "Google sender (sends at the planned time)",
      icon: "clock",
      what: accounts
        ? "A small script in your own Google account sends each email at its planned hour, from Google's servers. Without it, emails go out only when a scheduled run comes by."
        : "A small script in your own Google account sends each email at its planned hour, from Google's servers, even when your computer is off.",
      facts: ["Free", "5–10 minutes", "Settings → Gmail → Google sender"],
      steps: [
        <>
          In <Link className="font-medium text-brand-600 hover:underline" href="/settings#connections">Settings → Gmail</Link>, press <em>Show the script to paste</em> and
          copy it. It holds a private token, so keep it to yourself.
        </>,
        <>
          Open <A href="https://script.google.com/home/projects/create">a new Apps Script project</A> (signed in as the same Gmail), delete what&apos;s there, paste the
          script and save (Ctrl or ⌘ + S).
        </>,
        <>
          In the left bar, next to <em>Services</em>, press <em>+</em>, pick <em>Gmail API</em> and press <em>Add</em>.
        </>,
        <>
          In the toolbar choose the <em>setup</em> function and press <em>Run</em>, then allow access. Google warns the app isn&apos;t verified because it&apos;s your own
          script: <em>Advanced → Go to … (unsafe)</em> → <em>Allow</em>.
        </>,
        <>
          <em>Deploy → New deployment</em> → gear → <em>Web app</em>. Execute as <em>Me</em>, Who has access <em>Anyone</em> → <em>Deploy</em>. Copy the Web app URL (it
          ends in <code>/exec</code>).
        </>,
        <>Paste the URL in Settings and press Connect.</>,
      ],
      tips: [
        "The + next to Services does nothing? Save the project first, then reload the page.",
        "Connecting can take up to a minute the first time while Google starts the script.",
        "“Anyone” only means the script answers requests that carry its private token; it can only send what ColdDoor hands it, from your Gmail.",
        <>
          To stop it: <em>Stop Google sending</em> in Settings, then delete the project at <A href="https://script.google.com/home">script.google.com</A> and its access
          at <A href="https://myaccount.google.com/permissions">Google account → Third-party access</A>.
        </>,
      ],
      open: { href: "/settings#connections", label: "Set up the Google sender" },
    },
    {
      id: "brevo",
      title: "Brevo (optional, instead of Gmail)",
      icon: "send",
      what: "Brevo sends from its own address with replies to your Gmail. Gmail is the better choice for job outreach: Brevo's acceptable-use rules don't allow bulk job applications, and its free plan may add a footer.",
      facts: ["Free plan: 300 a day", "10 minutes", "Settings → Brevo"],
      steps: [
        <>
          Sign in or create a free account at <A href="https://app.brevo.com">app.brevo.com</A>. New accounts are reviewed before they can send.
        </>,
        <>
          Open <em>SMTP &amp; API → API keys</em>, press <em>Generate a new API key</em> and copy it (Brevo shows it once).
        </>,
        <>
          Open <em>Security → Authorized IPs</em> and turn off <em>Block unknown IP addresses</em>: this website&apos;s servers change address all the time.
        </>,
        <>
          Paste the key in <Link className="font-medium text-brand-600 hover:underline" href="/settings#connections">Settings → Brevo</Link>, press Connect, then add and
          verify the address you send from.
        </>,
      ],
      open: { href: "/settings#connections", label: "Connect Brevo" },
    },
    {
      id: "job-apis",
      title: "Google for Jobs, Jooble and Adzuna (more job listings)",
      icon: "search",
      ownerOnly: accounts,
      what: accounts
        ? "Three job-search APIs that add more roles, many of them in India. With accounts, the owner connects them once and they feed everyone's job catalogue."
        : "Three job-search APIs that add more roles, many of them in India. Each needs a free key of your own.",
      facts: ["Free keys", "5 minutes each", "Settings → More job sources"],
      steps: [
        <>
          Adzuna: sign up at <A href="https://developer.adzuna.com/signup">developer.adzuna.com</A>, then copy the Application ID and Key from your dashboard.
        </>,
        <>
          Jooble: request a key at <A href="https://in.jooble.org/api/about">in.jooble.org/api/about</A>; it arrives by email.
        </>,
        <>
          Google for Jobs: subscribe to the free Basic plan of <A href="https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch/pricing">JSearch on RapidAPI</A> and copy your X-RapidAPI-Key.
        </>,
        <>Paste them under Settings → More job sources. New listings appear under Jobs after the next refresh.</>,
      ],
      open: { href: "/settings", label: "Open Settings" },
    },
    {
      id: "resume",
      title: "Your resume and LinkedIn",
      icon: "file",
      what: "Your resume PDF is attached to first emails (renamed to a clean file name) and its text is used to tailor each email; your LinkedIn PDF helps Gemini describe your work.",
      facts: ["2 minutes", "Best fit"],
      steps: [
        <>
          On <Link className="font-medium text-brand-600 hover:underline" href="/fit">Best fit</Link>, upload your resume as a PDF.
        </>,
        <>Optional: on LinkedIn open your profile → More → Save to PDF, and upload that file too.</>,
        <>Best fit then shows what to change for the roles you&apos;re after, and the versions it keeps for different kinds of jobs.</>,
      ],
      open: { href: "/fit", label: "Open Best fit" },
    },
    {
      id: "extension",
      title: "Apply on careers pages with the browser extension",
      short: "Browser extension",
      icon: "bolt",
      what: "Emails reach founders; many roles also want an application on their careers page. The ColdDoor extension for Brave or Chrome fills those forms for you: your details and standard answers from your Profile, a cover letter and “why us” from the job's apply kit, and the résumé version that fits the role. Each answer says where it's from. You check it and press Submit.",
      facts: ["Free", "About 3 minutes to set up", "Brave or Chrome"],
      steps: [
        <>
          Fill in your standard answers once (phone, notice period, CTC, start date, work authorisation) on{" "}
          <Link className="font-medium text-brand-600 hover:underline" href="/profile#answers">Profile</Link>, upload your résumé on{" "}
          <Link className="font-medium text-brand-600 hover:underline" href="/fit">Best fit</Link>, and look through{" "}
          <Link className="font-medium text-brand-600 hover:underline" href="/profile#skills">Skills and how long</Link>: forms that ask for years are answered from there.
        </>,
        <>
          In <Link className="font-medium text-brand-600 hover:underline" href="/settings#extension">Settings → Browser extension</Link>, download the extension and unzip it.
        </>,
        <>Open brave://extensions (or chrome://extensions), switch on Developer mode, click Load unpacked and choose the colddoor-extension folder. Pin it from the puzzle-piece menu.</>,
        <>Back in Settings, tick what it may do and press Connect.</>,
        <>
          Open a role from the Dashboard&apos;s <em>Apply today</em> list (or any careers page), click the ColdDoor icon or press Alt+Shift+F, then <em>Fill this form</em>. Check
          it, answer what&apos;s marked amber and press Submit. When the site says it got your application, the job is marked applied; when it doesn&apos;t say, the Dashboard asks you
          whether it arrived.
        </>,
      ],
      tips: [
        "Submit is yours unless you switch on “Submit by itself” on the Dashboard. Even then it only submits on sites whose terms leave room for it, when nothing is missing, and never past a CAPTCHA.",
        "Gender, date of birth, disability and the like are filled only from what you typed yourself and never go to the AI. Visa, legal and consent questions always wait for you.",
        "It never overwrites what you typed, and skips hidden fields, which are often traps for bots.",
        "On sites whose terms rule tools out (LinkedIn, Indeed, Upwork and others) it fills nothing: its popup has your details there, to copy.",
        "Each browser has its own key: see them all in Settings and disconnect any of them. Changing your password disconnects all of them.",
      ],
      open: { href: "/settings#extension", label: "Set it up" },
    },
    {
      id: "autopilot",
      title: "Autopilot and sending rules",
      icon: "refresh",
      what: "How much goes out, when, and to whom. Everything is under Settings → Sending.",
      facts: ["Settings → Sending"],
      steps: [
        <>
          <strong>I review each email</strong>: Gemini drafts, nothing is sent until you approve it in the Outbox. <strong>Send automatically</strong>: the autopilot
          writes new emails after each refresh and plans the safe ones (addresses founders published, not guessed ones unless you allow them).
        </>,
        <>
          <strong>Emails per day</strong> and <strong>Warm up a new sender</strong>: a new sender starts low and climbs each day, so mailbox providers learn to trust you.
        </>,
        <>
          <strong>Send from / until</strong> (their local hour) and <strong>Weekdays only</strong>: each email lands in the founder&apos;s working hours, in their time zone.
        </>,
        <>
          <strong>Follow up after (days)</strong>: one polite follow-up to anyone who hasn&apos;t replied; never to someone who answered or whose address bounced.
        </>,
      ],
      tips: ["Pause everything at any time with the Autopilot switch in the sidebar (or Settings on a phone)."],
      open: { href: "/settings#sending", label: "Open Sending settings" },
    },
    {
      id: "privacy",
      title: "Your data and privacy",
      icon: "shield",
      what: accounts
        ? "Every account has a database of its own: your profile, resume, emails, replies, settings and keys live there and nowhere else, and no page ever shows one person's data to another."
        : "Everything lives in your own database.",
      facts: ["Encrypted keys", "Your own database"],
      steps: [
        <>Keys (Gemini, Gmail app password, Google sender token) are stored encrypted (AES-256-GCM) and are only used for your own account.</>,
        <>ColdDoor reads only reply headers in Gmail, never message text, and changes nothing in your mailbox.</>,
        accounts ? (
          <>
            The person who runs this ColdDoor manages the databases (on Turso) and can technically reach them; to leave, ask them to delete your account, which
            deletes your database completely.
          </>
        ) : (
          <>Delete the database to remove everything.</>
        ),
      ],
      open: accounts ? { href: "/account", label: "Your account" } : undefined,
    },
  ];
}

export default async function GuidesPage() {
  const me = await requireUser(); // signed-in people only
  const accounts = multiUser();
  const list = guides(accounts).filter((g) => !g.ownerOnly || me?.role === "admin");
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Guides" title="Set up every connection" subtitle="Step-by-step guides for each integration: what it does, what it costs, and exactly where to click." />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_1fr]">
        <nav className="lg:sticky lg:top-8 lg:self-start" aria-label="Guides">
          <ul className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:gap-1 lg:overflow-visible">
            {list.map((g) => (
              <li key={g.id} className="shrink-0">
                <a href={`#${g.id}`} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-muted transition hover:translate-x-0.5 hover:bg-white hover:text-ink hover:shadow-[0_4px_12px_-6px_rgba(46,31,140,0.25)]">
                  <Icon name={g.icon} className="h-4 w-4 shrink-0" />
                  <span className="whitespace-nowrap lg:whitespace-normal">{g.short ?? g.title.split(" (")[0]}</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="space-y-5">
          {list.map((g) => (
            <Card key={g.id} className="card-lift scroll-mt-24 p-5 sm:p-6" as="article">
              <div id={g.id} className="scroll-mt-24" />
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600">
                    <Icon name={g.icon} className="h-[18px] w-[18px]" />
                  </span>
                  <h2 className="text-lg font-semibold leading-tight">{g.title}</h2>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {g.facts.map((f) => (
                    <span key={f} className="chip">
                      {f}
                    </span>
                  ))}
                </div>
              </div>
              <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted">{g.what}</p>
              <ol className="mt-4 space-y-2.5">
                {g.steps.map((s, i) => (
                  <li key={i} className="flex gap-3 text-sm leading-relaxed">
                    <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-canvas text-xs font-semibold tabular-nums text-ink">{i + 1}</span>
                    <span className="min-w-0">{s}</span>
                  </li>
                ))}
              </ol>
              {g.tips && g.tips.length > 0 && (
                <div className="mt-4 space-y-1.5 rounded-xl bg-canvas/70 p-3.5">
                  {g.tips.map((t, i) => (
                    <p key={i} className="flex gap-2 text-xs leading-relaxed text-muted">
                      <Icon name="check" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-500" />
                      <span>{t}</span>
                    </p>
                  ))}
                </div>
              )}
              {g.open && (
                <div className="mt-4">
                  <Link href={g.open.href} className="btn btn-sm">
                    {g.open.label} <Icon name="chevron" className="h-3.5 w-3.5" />
                  </Link>
                </div>
              )}
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
