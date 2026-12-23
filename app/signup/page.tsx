import Link from "@/components/Link";
import { redirect } from "next/navigation";
import { AuthShell, authCard, authInput } from "@/components/AuthShell";
import { GoogleButton, OrLine } from "@/components/GoogleButton";
import { PasswordInput } from "@/components/PasswordInput";
import { PendingButton } from "@/components/PendingButton";
import { SIGNUP_MESSAGES, seatLimit, setupCodeNeeded, signupsOpen, userCount } from "@/lib/accounts";
import { GOOGLE_MESSAGES, googleReady } from "@/lib/google-auth";
import { multiUser } from "@/lib/tenant";

export const metadata = { title: "Create your account" };

export const dynamic = "force-dynamic";

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!multiUser()) redirect("/login");
  const sp = await searchParams;
  const count = userCount();
  const needCode = setupCodeNeeded();
  const full = count >= seatLimit() && !needCode;
  const closed = count > 0 && !signupsOpen() && !needCode;
  const error = sp.error
    ? ((SIGNUP_MESSAGES as Record<string, string>)[sp.error] ?? (GOOGLE_MESSAGES as Record<string, string>)[sp.error] ?? "Couldn't create the account. Try again in a minute.")
    : null;
  const google = !needCode && googleReady();
  return (
    <AuthShell title="Create your account" subtitle="Your own private ColdDoor: your profile, your emails, your keys.">
      {full || closed ? (
        <div className={authCard}>
          <p className="text-sm text-white/80">{full ? "ColdDoor is full right now." : "New sign-ups are closed."} Ask the owner to let you in.</p>
          <Link href="/login" className="btn btn-light w-full">
            Back to sign in
          </Link>
        </div>
      ) : (
        <form action="/api/signup" method="post" className={authCard}>
          {google && (
            <>
              <GoogleButton href="/api/auth/google?from=signup" label="Sign up with Google" />
              <OrLine />
            </>
          )}
          <label className="block">
            <span className="mb-1.5 block text-[14px] font-semibold text-white/70">Your name</span>
            <input name="name" required autoFocus={!google} autoComplete="name" maxLength={80} className={`input ${authInput}`} placeholder="Full name" />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[14px] font-semibold text-white/70">Email</span>
            <input name="email" type="email" required autoComplete="email" className={`input ${authInput}`} placeholder="you@example.com" />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[14px] font-semibold text-white/70">Password</span>
            <PasswordInput name="password" required dark autoComplete="new-password" ariaLabel="Password (at least 10 characters)" className={authInput} />
            <span className="mt-1.5 block text-xs text-white/65">At least 10 characters.</span>
          </label>
          {needCode && (
            <label className="block">
              <span className="mb-1.5 block text-[14px] font-semibold text-white/70">Setup code {count > 0 ? "(owner only)" : ""}</span>
              <input name="code" autoComplete="off" spellCheck={false} className={`input ${authInput}`} placeholder={count > 0 ? "Leave empty to join" : "From the person who set up ColdDoor"} />
            </label>
          )}
          {error && <p className="text-sm text-rose-300">{error}</p>}
          <PendingButton className="btn btn-light w-full" pendingText="Setting up your private database…">
            Create account
          </PendingButton>
          <p className="text-center text-sm text-white/65">
            Already have one?{" "}
            <Link href="/login" className="font-semibold text-white underline decoration-white/30 underline-offset-4 hover:decoration-white">
              Sign in
            </Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}
