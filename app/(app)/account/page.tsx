import Link from "@/components/Link";
import { signOutOthersAction, unlinkMyGoogleAction } from "@/app/actions";
import { ChangePasswordForm } from "@/components/AccountForms";
import { ServerButton } from "@/components/Connections";
import { GoogleButton, GoogleMark } from "@/components/GoogleButton";
import { Card, Icon, PageHeader } from "@/components/ui";
import { ThemeSwitch } from "@/components/ThemeSwitch";
import { getUser, hasPassword } from "@/lib/accounts";
import { GOOGLE_MESSAGES, googleReady } from "@/lib/google-auth";
import { requireUser } from "@/lib/session";
import { workspacesOf } from "@/lib/workspaces";

export const metadata = { title: "Account" };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const me = await requireUser({ workspace: "any" }); // the account: from either workspace
  const sp = await searchParams;
  const u = me ? getUser(me.userId) : undefined;
  const pw = u ? hasPassword(u) : true;
  const showGoogle = Boolean(u) && (googleReady() || Boolean(u?.google_sub));
  const note =
    sp.google === "connected"
      ? { ok: true, text: "Google connected: you can sign in with it now." }
      : sp.google
        ? { ok: false, text: (GOOGLE_MESSAGES as Record<string, string>)[sp.google] ?? "Couldn't connect Google. Try again." }
        : null;
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Account" title={me?.name ?? "Your account"} subtitle={me?.email ?? ""} />
      <Card className="p-5 sm:p-6">
        <h2 className="font-semibold">Look</h2>
        <p className="mt-0.5 text-sm text-muted">Light or dark, for this browser.</p>
        <div className="mt-3">
          <ThemeSwitch />
        </div>
      </Card>
      <Card className="p-5 sm:p-6">
        <h2 className="font-semibold">{pw ? "Password" : "Set a password"}</h2>
        <p className="mt-1 text-sm text-muted">
          {pw ? "Changing it signs you out on your other devices." : "You sign in with Google. Add a password too, to sign in with your email without Google."}
        </p>
        <div className="mt-4">
          <ChangePasswordForm hasPassword={pw} />
        </div>
      </Card>
      {me && (
        <Card className="p-5 sm:p-6">
          <h2 className="font-semibold">Other devices</h2>
          <p className="mt-1 text-sm text-muted">
            A sign-in lasts up to 30 days. End all the others if you lost a phone or used someone else&apos;s computer. The browser extension keeps its own connection: end that one in Settings.
          </p>
          <div className="mt-4">
            <ServerButton action={signOutOthersAction} label="Sign out everywhere else" busy="Signing out…" className="btn btn-sm" />
          </div>
        </Card>
      )}
      {showGoogle && (
        <Card className="p-5 sm:p-6">
          <h2 className="flex items-center gap-2 font-semibold">
            <GoogleMark className="h-4 w-4" /> Google
          </h2>
          {u?.google_sub ? (
            <>
              <p className="mt-1 text-sm text-muted">
                Connected to <strong className="font-medium text-ink">{u.google_email}</strong>: you can sign in with Continue with Google.
              </p>
              <div className="mt-4">
                {pw ? (
                  <ServerButton action={unlinkMyGoogleAction} label="Disconnect Google" className="btn btn-sm" confirmText="Disconnect Google? You'll sign in with your email and password." />
                ) : (
                  <p className="text-sm text-muted">To disconnect it, set a password first (above).</p>
                )}
              </div>
            </>
          ) : (
            <>
              <p className="mt-1 text-sm text-muted">Sign in with one click using a Google account of your choice.</p>
              <div className="mt-4 max-w-xs">
                <GoogleButton href="/api/auth/google?from=account" label="Connect Google" dark={false} />
              </div>
            </>
          )}
          {note && <p className={`mt-3 rounded-xl px-3.5 py-2.5 text-sm ${note.ok ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>{note.text}</p>}
        </Card>
      )}
      {!showGoogle && note && <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">{note.text}</p>}
      <Card className="p-5 sm:p-6">
        <h2 className="font-semibold">Your data</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          Your profile, resume, emails, replies, settings and keys live in a database of your own. Nobody else using this ColdDoor can see them; keys are
          stored encrypted. Job listings are found once for everyone and copied into your database, so your matches use your profile.{" "}
          <Link href="/privacy" className="font-medium text-brand-600 hover:underline">
            Privacy policy
          </Link>
        </p>
        <h3 className="mt-5 text-sm font-semibold">Take a copy</h3>
        <p className="mt-1 text-sm text-muted">
          One file for each workspace: what you wrote, what was sent and answered, and your settings. Your keys aren&apos;t in it, and your PDFs open from Profile.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {(me ? workspacesOf(me.userId) : [{ id: 0, name: "Everything" }]).map((w) => (
            <a key={w.id} className="btn btn-sm" href={`/api/export?type=everything&w=${w.id}`} download>
              <Icon name="download" /> {w.name}
            </a>
          ))}
        </div>
        <p className="mt-5 text-sm text-muted">
          To have your account and its databases deleted for good, ask the person who runs this ColdDoor (Admin, Accounts, Delete), or write to the address in the privacy policy.
        </p>
      </Card>
    </div>
  );
}
