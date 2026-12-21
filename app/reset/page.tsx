import Link from "@/components/Link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AuthShell, authCard, authInput } from "@/components/AuthShell";
import { PasswordInput } from "@/components/PasswordInput";
import { PendingButton } from "@/components/PendingButton";
import { RESET_EMAIL_COOKIE, RESET_MESSAGES } from "@/lib/password-reset";
import { multiUser } from "@/lib/tenant";

export const metadata = { title: "Set a new password" };

export const dynamic = "force-dynamic";

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ error?: string; sent?: string; wait?: string }> }) {
  if (!multiUser()) redirect("/forgot");
  const sp = await searchParams;
  const email = (await cookies()).get(RESET_EMAIL_COOKIE)?.value ?? "";
  const error =
    sp.error === "weak"
      ? "Use at least 10 characters that aren't easy to guess."
      : sp.error
        ? ((RESET_MESSAGES as Record<string, string>)[sp.error] ?? "Couldn't change the password. Try again.")
        : null;
  return (
    <AuthShell title="Check your email" subtitle="Enter the 6-digit code we sent you and pick a new password.">
      <form action="/api/reset" method="post" className={authCard}>
        {sp.sent && !error && (
          <p className="rounded-xl bg-white/[0.07] px-3.5 py-2.5 text-sm text-white/80">
            If there&apos;s a ColdDoor account for {email ? <strong className="text-white">{email}</strong> : "that email"}, a code is on its way. Check Spam too.
          </p>
        )}
        {sp.wait && !error && (
          <p className="rounded-xl bg-white/[0.07] px-3.5 py-2.5 text-sm text-white/80">A code was sent a moment ago. Use that one, or wait a minute before asking again.</p>
        )}
        <label className="block">
          <span className="mb-1.5 block text-[14px] font-semibold text-white/70">Email</span>
          <input name="email" type="email" required defaultValue={email} autoFocus={!email} autoComplete="email" className={`input ${authInput}`} placeholder="you@example.com" />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[14px] font-semibold text-white/70">6-digit code</span>
          <input
            name="code"
            required
            autoFocus={Boolean(email)}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\s*\d{3}\s?\d{3}\s*"
            maxLength={8}
            title="The 6 digits from the email"
            className={`input ${authInput} font-mono tracking-[0.3em]`}
            placeholder="123 456"
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[14px] font-semibold text-white/70">New password</span>
          <PasswordInput name="password" required dark autoComplete="new-password" ariaLabel="New password (at least 10 characters)" className={authInput} />
          <span className="mt-1.5 block text-xs text-white/45">At least 10 characters. You&apos;ll be signed out everywhere else.</span>
        </label>
        {error && <p className="text-sm text-rose-300">{error}</p>}
        <PendingButton className="btn btn-light w-full" pendingText="Saving your new password…">
          Set new password and sign in
        </PendingButton>
        <p className="text-center text-sm text-white/55">
          No email?{" "}
          <Link href="/forgot" className="font-semibold text-white underline decoration-white/30 underline-offset-4 hover:decoration-white">
            Send a new code
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
