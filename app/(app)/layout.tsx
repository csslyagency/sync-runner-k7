import { AppChrome } from "@/components/AppChrome";
import { authEnabled } from "@/lib/auth";
import { discoveryStale } from "@/lib/scheduler";
import { chromeStatus } from "@/lib/secrets";
import { signedIn } from "@/lib/session";
import { smtpConfig } from "@/lib/settings";
import { frameReady } from "@/lib/tenant";
import { workspacesOf } from "@/lib/workspaces";

/** Everything behind sign-in: the person comes first, then their own data. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await signedIn();
  // One small query: no network calls to AI or email services on every page view.
  const st = chromeStatus();
  const smtp = Boolean(smtpConfig());
  const workspaces = me ? workspacesOf(me.userId).map(({ id, kind, mode, name }) => ({ id, kind, mode, name })) : [];
  frameReady(); // the page's own queries can start
  return (
    <AppChrome
      ai={st.gemini}
      mail={st.sender.via === "gmail" ? st.sender.ok : st.brevo || smtp}
      mailLabel={st.sender.via === "gmail" ? "Gmail" : "Brevo"}
      toReview={st.toReview}
      signOut={authEnabled() || Boolean(me)}
      autopilot={st.autopilot}
      aiProblem={st.aiProblem}
      stale={me ? discoveryStale(me.workspace?.kind ?? "jobs") : null}
      unreadReplies={st.unreadReplies}
      account={me ? { name: me.name, email: me.email, admin: me.role === "admin" } : undefined}
      workspace={me ? { id: me.workspace?.id ?? 0, kind: me.workspace?.kind ?? "jobs", mode: me.workspace?.mode ?? null, name: me.workspace?.name ?? "Regular Jobs" } : undefined}
      workspaces={workspaces}
    >
      {children}
    </AppChrome>
  );
}
