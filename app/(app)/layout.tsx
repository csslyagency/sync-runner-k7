import { AppChrome } from "@/components/AppChrome";
import { authEnabled } from "@/lib/auth";
import { chromeStatus } from "@/lib/secrets";
import { requireUser } from "@/lib/session";
import { smtpConfig } from "@/lib/settings";

/** Everything behind sign-in: the person comes first, then their own data. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireUser();
  // One small query: no network calls to AI or email services on every page view.
  const st = chromeStatus();
  return (
    <AppChrome
      ai={st.gemini}
      mail={st.sender.via === "gmail" ? st.sender.ok : st.brevo || Boolean(smtpConfig())}
      mailLabel={st.sender.via === "gmail" ? "Gmail" : "Brevo"}
      toReview={st.toReview}
      signOut={authEnabled() || Boolean(me)}
      autopilot={st.autopilot}
      aiProblem={st.aiProblem}
      unreadReplies={st.unreadReplies}
      account={me ? { name: me.name, email: me.email, admin: me.role === "admin" } : undefined}
    >
      {children}
    </AppChrome>
  );
}
