import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { openWorkspaceAction } from "@/app/actions";
import { Logo } from "@/components/Logo";
import { PendingButton } from "@/components/PendingButton";
import { AutoOpenSwitch, NewFreelanceWorkspace } from "@/components/WorkspaceChooser";
import { Icon, type IconName } from "@/components/ui";
import { signedIn, WORKSPACE_AUTO_COOKIE } from "@/lib/session";
import { multiUser } from "@/lib/tenant";
import { homeOf } from "@/lib/workspace-actions";
import { MAX_FREELANCE_WORKSPACES, PROFILE_TYPES, workspacesOf, type Workspace } from "@/lib/workspaces";

export const metadata = { title: "Choose a workspace" };

const JOBS_POINTS = ["Full-time roles from startups' job boards, YC and Hacker News", "Your résumé, applications and the browser extension", "Emails to founders, recruiter replies and analytics"];
const FREELANCE_POINTS = ["Projects, contracts, consulting and agency work", "Proposals written from your business profile", "Your business email, a client CRM and revenue"];

function Card({
  icon,
  title,
  points,
  current,
  children,
  tone,
}: {
  icon: IconName;
  title: string;
  points: string[];
  current?: boolean;
  children: React.ReactNode;
  tone: "violet" | "cyan";
}) {
  return (
    <section
      className={`rise relative flex flex-col rounded-3xl border p-6 backdrop-blur-xl transition sm:p-7 ${
        current ? "border-white/30 bg-white/[0.09] shadow-[0_30px_80px_-30px_rgba(0,0,0,0.8)]" : "border-white/10 bg-white/[0.05] hover:border-white/20"
      }`}
    >
      <span
        className={`grid h-12 w-12 place-items-center rounded-2xl border border-white/10 ${tone === "violet" ? "bg-[#5b42f3]/30 text-[#c4b8ff]" : "bg-[#0e7490]/35 text-[#a5f3fc]"}`}
      >
        <Icon name={icon} className="h-6 w-6" />
      </span>
      <h2 className="mt-5 text-[22px] font-semibold tracking-tight">
        {title}
        {current && <span className="ml-2 rounded-full border border-white/20 px-2 py-0.5 align-middle text-[11px] font-medium text-white/60">You were here</span>}
      </h2>
      <ul className="mt-3 flex-1 space-y-2">
        {points.map((p) => (
          <li key={p} className="flex gap-2.5 text-[14.5px] leading-snug text-white/65">
            <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300/80" />
            {p}
          </li>
        ))}
      </ul>
      <div className="mt-6 space-y-2.5">{children}</div>
    </section>
  );
}

function EnterButton({ w, label }: { w: Workspace; label: string }) {
  return (
    <form action={openWorkspaceAction.bind(null, w.id)}>
      <PendingButton className="btn btn-light w-full" pendingText="Opening…">
        {label}
        <Icon name="chevron" className="h-4 w-4" />
      </PendingButton>
    </form>
  );
}

/**
 * Right after signing in: Regular Jobs or Freelance & Contractor, each its own workspace with its
 * own data. Remembers the last one; opens it straight away only if you ask for that.
 */
export default async function StartPage({ searchParams }: { searchParams: Promise<{ choose?: string; error?: string; archived?: string }> }) {
  if (!multiUser()) redirect("/");
  const me = await signedIn();
  if (!me) redirect("/login");
  const sp = await searchParams;
  const jar = await cookies();
  const auto = jar.get(WORKSPACE_AUTO_COOKIE)?.value === "1";
  const currentId = me.workspace?.id ?? 0;
  if (auto && !sp.choose && !sp.error && !sp.archived) redirect(homeOf({ kind: me.workspace?.kind ?? "jobs" }));

  const all = workspacesOf(me.userId);
  const jobs = all.find((w) => w.kind === "jobs")!;
  const freelance = all.filter((w) => w.kind === "freelance");
  const owned = freelance.filter((w) => w.role === "owner").length;
  return (
    <div className="aurora-auth min-h-screen text-white">
      <div className="relative mx-auto flex min-h-screen max-w-5xl flex-col px-4 py-8 sm:px-8 sm:py-12">
        <Logo dark size={36} />
        <div className="rise mt-10 max-w-2xl sm:mt-14">
          <p className="text-[13px] font-semibold uppercase tracking-[0.16em] text-white/40">Signed in as {me.name || me.email}</p>
          <h1 className="mt-2 text-[32px] font-semibold leading-tight tracking-tight sm:text-[40px]">What are you working on?</h1>
          <p className="mt-2 text-[15.5px] leading-relaxed text-white/60">
            Two separate workspaces. Each has its own profile, email, AI keys, history and automation, and nothing passes between them.
          </p>
        </div>
        {sp.error === "gone" && <p className="mt-6 rounded-xl border border-rose-300/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">That workspace isn&apos;t open to you any more.</p>}
        {sp.archived && <p className="mt-6 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-3 text-sm text-white/70">The workspace was archived. Its data is kept.</p>}
        <div className="mt-8 grid gap-5 md:grid-cols-2">
          <Card icon="target" title="Regular Jobs" points={JOBS_POINTS} current={currentId === 0} tone="violet">
            <EnterButton w={jobs} label="Enter Regular Jobs" />
          </Card>
          <Card icon="briefcase" title="Freelance & Contractor" points={FREELANCE_POINTS} current={freelance.some((w) => w.id === currentId)} tone="cyan">
            {freelance.map((w) => (
              <div key={w.id} className="space-y-1.5">
                {freelance.length > 1 && (
                  <p className="text-[13px] text-white/55">
                    {w.name} · {w.profile_type ? PROFILE_TYPES[w.profile_type] : "Freelance"}
                  </p>
                )}
                <EnterButton w={w} label={freelance.length > 1 ? `Enter ${w.name}` : "Enter Freelance & Contractor"} />
              </div>
            ))}
            {owned < MAX_FREELANCE_WORKSPACES && <NewFreelanceWorkspace first={freelance.length === 0} defaultName={me.name} />}
          </Card>
        </div>
        <div className="mt-8">
          <AutoOpenSwitch on={auto} />
        </div>
      </div>
    </div>
  );
}
