import { after } from "next/server";
import { AppChrome } from "@/components/AppChrome";
import { Comparing } from "@/components/Comparing";
import { authEnabled } from "@/lib/auth";
import { myWhoCode } from "@/lib/extension-keys";
import { compareDueFor } from "@/lib/freshness";
import { senderReady } from "@/lib/freelance/mailbox";
import { replyBadge } from "@/lib/freelance/replies";
import { discoveryStale } from "@/lib/scheduler";
import { chromeStatus } from "@/lib/secrets";
import { signedIn } from "@/lib/session";
import { smtpConfig } from "@/lib/settings";
import { frameReady, runAs } from "@/lib/tenant";
import { workspacesOf } from "@/lib/workspaces";

/** Everything behind sign-in: the person comes first, then their own data. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await signedIn();
  // One small query: no network calls to AI or email services on every page view.
  const st = chromeStatus();
  // client work: the address its letters go from, whichever one was chosen (nothing stands in for it)
  const mail = me?.workspace ? senderReady() : st.sender.via === "gmail" ? st.sender.ok : st.brevo || Boolean(smtpConfig());
  const workspaces = me ? workspacesOf(me.userId).map(({ id, kind, mode, name }) => ({ id, kind, mode, name })) : [];
  // the jobs wait to be compared with what was just saved; a server that stopped halfway with it is taken over from
  const due = me?.workspace ? null : compareDueFor();
  if (due !== null && due > 60_000 && me) after(async () => runAs(me, (await import("@/lib/score")).compareWhatsDue).then(() => undefined, () => undefined));
  frameReady(); // the page's own queries can start
  return (
    <>
    {/* A page's answer arrives in one go, and is painted once, finished. Without this a slow phone paints the outline first and
        React then holds the page back for 0.3 s. It waits for a mark that never comes, so until the answer has been read; browsers
        that don't know the hint ignore it. */}
    <link rel="expect" href="#read-to-the-end" blocking="render" />
    <AppChrome
      ai={st.gemini}
      mail={mail}
      mailLabel={st.sender.via === "gmail" ? "Gmail" : "Brevo"}
      toReview={st.toReview}
      signOut={authEnabled() || Boolean(me)}
      autopilot={st.autopilot}
      aiProblem={st.aiProblem}
      stale={me ? discoveryStale(me.workspace?.kind ?? "jobs") : null}
      unreadReplies={me?.workspace ? replyBadge().unread : st.unreadReplies}
      who={myWhoCode()}
      account={me ? { name: me.name, email: me.email, admin: me.role === "admin" } : undefined}
      workspace={me ? { id: me.workspace?.id ?? 0, kind: me.workspace?.kind ?? "jobs", mode: me.workspace?.mode ?? null, name: me.workspace?.name ?? "Regular Jobs" } : undefined}
      workspaces={workspaces}
    >
      {due !== null && <Comparing />}
      {children}
    </AppChrome>
    </>
  );
}
