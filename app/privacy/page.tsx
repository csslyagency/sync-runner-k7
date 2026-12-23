import Link from "@/components/Link";
import { Logo } from "@/components/Logo";

export const metadata = { title: "Privacy policy" };

/** Who to write to about this policy (also the support email on Google's sign-in screen). */
const CONTACT = "cssly.agency@gmail.com";
const UPDATED = "23 December 2026";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-9">
      <h2 className="text-[17px] font-semibold tracking-tight">{title}</h2>
      <div className="mt-2.5 space-y-3 text-[15px] leading-relaxed text-ink/80">{children}</div>
    </section>
  );
}

const List = ({ children }: { children: React.ReactNode }) => <ul className="list-disc space-y-1.5 pl-5 marker:text-ink/30">{children}</ul>;

/** Public (no sign-in): Google's sign-in setup links here. Keep it true to what the code does. */
export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-canvas">
      <main className="mx-auto max-w-2xl px-5 py-10 sm:py-14">
        <div className="flex items-center justify-between gap-4">
          <Link href="/login" aria-label="ColdDoor sign-in">
            <Logo size={32} />
          </Link>
          <Link href="/login" className="text-sm font-medium text-brand-600 hover:underline">
            Sign in
          </Link>
        </div>

        <h1 className="mt-10 text-[32px] font-semibold leading-tight tracking-tight">Privacy policy</h1>
        <p className="mt-2 text-sm text-muted">Last updated {UPDATED}</p>
        <p className="mt-6 text-[15px] leading-relaxed text-ink/80">
          ColdDoor (colddoor.vercel.app) is a tool for finding work. It finds startups that are hiring, helps you write to their founders from your own Gmail, helps you
          fill in job applications, and helps contractors and freelancers find projects and write proposals. It is run by its owner for a small group of people. This page
          says what ColdDoor keeps, why, and who else handles it.
        </p>

        <Section title="What ColdDoor keeps about you">
          <List>
            <li>
              <strong>Your account:</strong> name, email address, a scrypt hash of your password (never the password itself), when you last signed in and how many wrong
              passwords were tried. If you use Sign in with Google, also your Google account ID and its email address. While you reset a password, a hashed one-time code.
            </li>
            <li>
              <strong>What you add:</strong> your profile (experience, skills, links, location, job preferences), the standard answers you save for applications (for
              example phone number, notice period or expected salary), résumés and LinkedIn PDFs you upload, the emails ColdDoor drafts and sends for you, and how you
              mark jobs (saved, applied, hidden).
            </li>
            <li>
              <strong>Contractor and freelance workspaces,</strong> if you make them: your business profile and services, the listings you keep, your proposals and the
              emails sent with them, and the clients, contacts, notes and dates you write down.
            </li>
            <li>
              <strong>Replies:</strong> if you connect Gmail, the sender, subject, date and reply headers of answers from people you emailed, the first lines of each
              answer as a short preview, and bounce notices. The rest of a message is read to tell what kind of answer it is, and is not kept. In client work, reading is
              off until you switch it on, and previews are deleted after 180 days unless you choose another time.
            </li>
            <li>
              <strong>Keys you connect</strong> (Gemini, Claude, Brevo, a Gmail app password, a job-search key, your Apps Script link, a Telegram bot token): stored
              encrypted with AES-256-GCM, and never shown again in full.
            </li>
          </List>
          <p>
            Each person&apos;s data lives in a database of their own (each contractor or freelance workspace too), and ColdDoor&apos;s pages never show it to anyone else. The owner, who runs the service, sees each
            account&apos;s name, email and last sign-in on the Admin page and, as the operator, has technical access to the databases; that access is used only to run
            and fix ColdDoor.
          </p>
        </Section>

        <Section title="Signing in with Google">
          <p>
            ColdDoor asks Google only for basic sign-in details: your name, email address, profile picture and Google account ID (the scopes openid, email and profile).
            It keeps the account ID and email to recognise you, uses your name when it creates a new account, and doesn&apos;t keep the picture. Signing in with Google
            gives ColdDoor no access to your Gmail, Drive, contacts or anything else in your Google account.
          </p>
          <p>
            ColdDoor&apos;s use of information received from Google APIs adheres to the{" "}
            <a className="font-medium text-brand-600 hover:underline" href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">
              Google API Services User Data Policy
            </a>
            , including the Limited Use requirements.
          </p>
        </Section>

        <Section title="Things you can connect (only if you do)">
          <List>
            <li>
              <strong>Gmail</strong> (with a Google app password you create): ColdDoor sends the emails you approve through your Gmail, and opens your mail read-only to
              spot replies and bounces (nothing is marked read, moved or deleted). It opens the messages that answer something you sent, bounce notices, and job
              alerts if you ask it to read those. Password-reset codes are emailed from your connected Gmail, or else from
              the owner&apos;s.
            </li>
            <li>
              <strong>Google Apps Script</strong> (a script you install in your own Google account): sends your planned emails from your Gmail at their set times. Queued
              emails wait in a Drive folder of yours, and before a follow-up the script checks whether that person has written to you.
            </li>
            <li>
              <strong>Gemini</strong> (your own API key): your profile, the job post and company details are sent to Google&apos;s Gemini API to write emails, cover
              letters, proposals and interview prep. On Gemini&apos;s free tier, Google may use what is sent to improve its products.
            </li>
            <li>
              <strong>Claude</strong> (your own API key, and only once you&apos;ve switched it on as a paid backup): the same text goes to Anthropic&apos;s API when
              Gemini can&apos;t answer.
            </li>
            <li>
              <strong>A job-search service</strong> (your own key): it receives the roles, skills and places you search for, not who you are.
            </li>
            <li>
              <strong>Brevo</strong> (your own key): sends the emails you approve.
            </li>
            <li>
              <strong>Telegram</strong> (a bot you make yourself): ColdDoor sends job alerts to your chat with it, so Telegram receives those job details. The bot
              token is stored encrypted; the list of companies you watch and the filters you set stay in your database.
            </li>
            <li>
              <strong>The browser extension:</strong> works on an application page when you press Fill, or when you open a job or start your list from ColdDoor. It
              sends ColdDoor the page&apos;s address and title and the form&apos;s questions, fills the form from your profile and saved answers and attaches your résumé.
              Submit is yours, unless you switch on submitting by itself. For each time Submit is pressed, ColdDoor keeps the answers that went out, the site&apos;s own
              confirmation and the page&apos;s address; what you type about gender, health and the like is kept for the next forms only with &ldquo;Remember these&rdquo;
              ticked, and never goes to the AI. In your browser it holds a key for ColdDoor, which you can end in Settings, the list of jobs it&apos;s filling and, until the
              browser closes, what those forms were filled with. It never holds your password or your AI keys.
            </li>
          </List>
        </Section>

        <Section title="Who else handles data">
          <List>
            <li>
              <strong>Vercel</strong> runs the website and a daily scheduled run. It keeps short-lived request logs (such as IP address and page) to operate the site.
            </li>
            <li>
              <strong>Turso</strong> hosts the databases (Mumbai region).
            </li>
            <li>
              <strong>GitHub</strong> runs the scheduled job refreshes, which update each account&apos;s job list and run its scheduled tasks (reply checks, and the
              autopilot when it&apos;s on).
            </li>
            <li>
              <strong>Google</strong>, and <strong>Brevo</strong> and <strong>Telegram</strong> if you connect them, as described above.
            </li>
          </List>
          <p>ColdDoor doesn&apos;t sell data, doesn&apos;t show ads and uses no analytics or advertising trackers.</p>
        </Section>

        <Section title="Companies and founders">
          <p>
            ColdDoor collects public job postings and the work contact details that companies and founders publish (careers pages, job boards, company websites) to
            suggest who to write to. If you are listed and want to be removed, write to the address below.
          </p>
        </Section>

        <Section title="Cookies">
          <p>
            One cookie keeps you signed in (for up to 30 days), others remember which workspace you were in, and short-lived ones are used during Google sign-in and password resets. Your browser also keeps the
            look you chose (light or dark) and whether keyboard shortcuts are on. None are for ads or tracking.
          </p>
        </Section>

        <Section title="Keeping and deleting your data">
          <p>
            Your data stays until you remove it. Disconnecting a key in Settings deletes it, and so does removing a résumé, a saved answer or a draft. On the Account page you can
            download everything ColdDoor keeps in each of your workspaces, except your keys. To delete your whole account and its databases, ask the owner or write to the
            address below; it is removed for good.
          </p>
        </Section>

        <Section title="Security">
          <p>
            Passwords are hashed with scrypt, connected keys are encrypted, every page is served over HTTPS and each workspace has its own database. Changing your password
            signs you out everywhere else, and so does a button on the Account page.
          </p>
        </Section>

        <Section title="Changes and contact">
          <p>If this policy changes, the date at the top changes with it.</p>
          <p>
            Questions, data requests or removal:{" "}
            <a className="font-medium text-brand-600 hover:underline" href={`mailto:${CONTACT}`}>
              {CONTACT}
            </a>
          </p>
        </Section>

        <p className="mt-12 border-t border-line pt-6 text-sm text-muted">
          <Link href="/login" className="font-medium text-brand-600 hover:underline">
            Back to ColdDoor
          </Link>
        </p>
      </main>
    </div>
  );
}
