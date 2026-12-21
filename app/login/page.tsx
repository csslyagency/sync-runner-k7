import Link from "@/components/Link";
import { AuthShell, authCard, authInput } from "@/components/AuthShell";
import { GoogleButton, OrLine } from "@/components/GoogleButton";
import { PasswordInput } from "@/components/PasswordInput";
import { PendingButton } from "@/components/PendingButton";
import { GOOGLE_MESSAGES, googleReady } from "@/lib/google-auth";
import { multiUser } from "@/lib/tenant";

export const metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  "1": "That password isn't right.",
  invalid: "That email and password don't match an account.",
  disabled: "This account is switched off. Ask the owner.",
  expired: "You were signed out. Sign in again.",
  locked: "Too many wrong passwords. Wait 15 minutes, or use Forgot password.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string; created?: string }> }) {
  const sp = await searchParams;
  const accounts = multiUser();
  const google = accounts && googleReady();
  const error = sp.error ? (ERRORS[sp.error] ?? (GOOGLE_MESSAGES as Record<string, string>)[sp.error] ?? "Couldn't sign you in. Try again.") : null;
  return (
    <AuthShell title={accounts ? "Welcome back" : "ColdDoor"} subtitle={accounts ? "Sign in to your ColdDoor." : "Startups hiring now, and the founder to write to."}>
      <form action="/api/login" method="post" className={authCard}>
        <input type="hidden" name="next" value={sp.next ?? "/"} />
        {google && (
          <>
            <GoogleButton href={`/api/auth/google?from=login${sp.next ? `&next=${encodeURIComponent(sp.next)}` : ""}`} />
            <OrLine />
          </>
        )}
        {accounts && (
          <label className="block">
            <span className="mb-1.5 block text-[14px] font-semibold text-white/70">Email</span>
            <input name="email" type="email" required autoFocus autoComplete="email" className={`input ${authInput}`} placeholder="you@example.com" />
          </label>
        )}
        <label className="block">
          <span className="mb-1.5 flex items-baseline justify-between gap-3">
            <span className="text-[14px] font-semibold text-white/70">Password</span>
            {accounts && (
              <Link href="/forgot" className="text-[13px] font-medium text-white/55 underline decoration-white/20 underline-offset-4 hover:text-white hover:decoration-white">
                Forgot password?
              </Link>
            )}
          </span>
          <PasswordInput name="password" autoFocus={!accounts} required dark autoComplete="current-password" ariaLabel="Password" className={authInput} />
        </label>
        {error && <p className="text-sm text-rose-300">{error}</p>}
        <PendingButton className="btn btn-light w-full" pendingText="Signing in…">
          Sign in
        </PendingButton>
        {accounts ? (
          <p className="text-center text-sm text-white/55">
            New here?{" "}
            <Link href="/signup" className="font-semibold text-white underline decoration-white/30 underline-offset-4 hover:decoration-white">
              Create an account
            </Link>
          </p>
        ) : (
          <p className="text-center text-xs text-white/40">Private: it holds your profile, resume and drafts.</p>
        )}
      </form>
    </AuthShell>
  );
}
