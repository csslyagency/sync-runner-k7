import Link from "@/components/Link";
import { AuthShell, authCard, authInput } from "@/components/AuthShell";
import { PendingButton } from "@/components/PendingButton";
import { CODE_MINUTES } from "@/lib/password-reset";
import { multiUser } from "@/lib/tenant";

export const metadata = { title: "Forgot password" };

const ERRORS: Record<string, string> = {
  email: "Enter a valid email address.",
  mail: "The email with your code couldn't be sent right now. Try again in a few minutes, or ask the owner to reset your password.",
  other: "Something went wrong. Try again in a minute.",
};

export default async function ForgotPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  if (!multiUser()) {
    return (
      <AuthShell title="Forgot password" subtitle="This ColdDoor uses one password.">
        <div className={authCard}>
          <p className="text-sm text-white/75">The password is APP_PASSWORD in the Vercel project&apos;s Environment Variables. Change it there and redeploy.</p>
          <Link href="/login" className="btn btn-light w-full">
            Back to sign in
          </Link>
        </div>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Forgot your password?" subtitle={`We'll email you a 6-digit code. It works for ${CODE_MINUTES} minutes.`}>
      <form action="/api/forgot" method="post" className={authCard}>
        <label className="block">
          <span className="mb-1.5 block text-[14px] font-semibold text-white/70">Email</span>
          <input name="email" type="email" required autoFocus autoComplete="email" className={`input ${authInput}`} placeholder="you@example.com" />
        </label>
        {sp.error && <p className="text-sm text-rose-300">{ERRORS[sp.error] ?? ERRORS.other}</p>}
        <PendingButton className="btn btn-light w-full" pendingText="Sending the code…">
          Email me a code
        </PendingButton>
        <p className="text-center text-sm text-white/55">
          Remembered it?{" "}
          <Link href="/login" className="font-semibold text-white underline decoration-white/30 underline-offset-4 hover:decoration-white">
            Sign in
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
