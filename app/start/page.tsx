import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { openWorkspaceAction } from "@/app/actions";
import { Logo } from "@/components/Logo";
import { PendingButton } from "@/components/PendingButton";
import { AutoOpenSwitch, NewWorkspace } from "@/components/WorkspaceChooser";
import { Icon } from "@/components/ui";
import { signedIn, WORKSPACE_AUTO_COOKIE } from "@/lib/session";
import { multiUser } from "@/lib/tenant";
import { homeOf, productOf, WORKSPACE_ICON } from "@/lib/workspace-types";
import { MAX_FREELANCE_WORKSPACES, workspacesOf, type Workspace } from "@/lib/workspaces";

export const metadata = { title: "Choose a workspace" };

const POINTS = {
  jobs: ["Full-time roles from startups' job boards, YC and Hacker News", "Your résumé, applications and the browser extension", "Emails to founders, recruiter replies and analytics"],
  contractor: ["Contracts, fixed-term, part-time, B2B and consulting roles", "Applications written from your own skills and experience", "Its own sender, clients and limits"],
  freelance: ["Projects, agency work and retainers", "Proposals written from your profile, portfolio and rates", "Your business email, a client CRM and revenue"],
};
const TONE = { jobs: "bg-[#5b42f3]/30 text-[#c4b8ff]", contractor: "bg-[#b45309]/30 text-[#fcd9a5]", freelance: "bg-[#0e7490]/35 text-[#a5f3fc]" };

function Card({ area, title, current, children }: { area: "jobs" | "contractor" | "freelance"; title: string; current: boolean; children: React.ReactNode }) {
  return (
    <section
      className={`rise relative flex flex-col rounded-3xl border p-6 backdrop-blur-xl transition sm:p-7 lg:p-6 xl:p-7 ${
        current ? "border-white/30 bg-white/[0.09] shadow-[0_30px_80px_-30px_rgba(0,0,0,0.8)]" : "border-white/10 bg-white/[0.05] hover:border-white/20"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <span className={`grid h-12 w-12 place-items-center rounded-2xl border border-white/10 ${TONE[area]}`}>
          <Icon name={WORKSPACE_ICON[area]} className="h-6 w-6" />
        </span>
        {current && <span className="rounded-full border border-white/20 px-2.5 py-0.5 text-[11.5px] font-medium text-white/65">You were here</span>}
      </div>
      <h2 className="mt-5 text-[22px] font-semibold tracking-tight">{title}</h2>
      <ul className="mt-3 flex-1 space-y-2">
        {POINTS[area].map((p) => (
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
    <form action={openWorkspaceAction.bind(null, w.id, undefined)}>
      <PendingButton className="btn btn-light w-full" pendingText="Opening…">
        <span className="truncate">{label}</span>
        <Icon name="chevron" className="h-4 w-4 shrink-0" />
      </PendingButton>
    </form>
  );
}

/**
 * Right after signing in: Regular Jobs, Contractor or Freelance, each its own workspace with its own
 * data. Remembers the last one; opens it straight away only if you ask for that. A workspace from
 * before contractor and freelance work were apart is listed as it is, with both kinds in it.
 */
export default async function StartPage({ searchParams }: { searchParams: Promise<{ choose?: string; error?: string; archived?: string; new?: string }> }) {
  if (!multiUser()) redirect("/");
  const me = await signedIn();
  if (!me) redirect("/login");
  const sp = await searchParams;
  const jar = await cookies();
  const auto = jar.get(WORKSPACE_AUTO_COOKIE)?.value === "1";
  const currentId = me.workspace?.id ?? 0;
  if (auto && !sp.choose && !sp.error && !sp.archived) redirect(homeOf(me.workspace ?? { kind: "jobs", mode: null }));

  const all = workspacesOf(me.userId);
  const jobs = all.find((w) => w.kind === "jobs")!;
  const of = (mode: string) => all.filter((w) => w.mode === mode);
  const both = of("combined");
  const more = all.filter((w) => w.kind === "freelance" && w.role === "owner").length < MAX_FREELANCE_WORKSPACES;
  return (
    <div className="aurora-auth min-h-screen text-white">
      <main className="relative mx-auto flex min-h-screen max-w-6xl flex-col px-4 py-8 sm:px-8 sm:py-12">
        <Logo dark size={36} />
        <div className="rise mt-10 max-w-2xl sm:mt-14">
          <p className="text-[13px] font-semibold uppercase tracking-[0.16em] text-white/65">Signed in as {me.name || me.email}</p>
          <h1 className="mt-2 text-[32px] font-semibold leading-tight tracking-tight sm:text-[40px]">What are you working on?</h1>
          <p className="mt-2 text-[15.5px] leading-relaxed text-white/60">
            Three separate workspaces. Each has its own profile, email, AI keys, history and automation, and nothing passes between them.
          </p>
        </div>
        {sp.error === "gone" && <p className="mt-6 rounded-xl border border-rose-300/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">That workspace isn&apos;t open to you any more, so nothing was done.</p>}
        {sp.archived && <p className="mt-6 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-3 text-sm text-white/70">The workspace was archived. Its data is kept.</p>}
        {both.map((w) => (
          <section key={w.id} className={`rise mt-8 flex flex-col gap-4 rounded-3xl border p-6 backdrop-blur-xl sm:flex-row sm:items-center ${w.id === currentId ? "border-white/30 bg-white/[0.09]" : "border-white/10 bg-white/[0.05]"}`}>
            <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-white/10 ${TONE.freelance}`}>
              <Icon name={WORKSPACE_ICON.freelance} className="h-6 w-6" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[19px] font-semibold tracking-tight">
                {w.name} <span className="font-normal text-white/65">· {productOf(w)}</span>
              </h2>
              <p className="mt-1 text-[14.5px] leading-snug text-white/65">Holds both kinds of client work, as you set it up. It stays as it is until you say otherwise.</p>
            </div>
            <div className="flex shrink-0 flex-col gap-2 sm:w-72">
              <EnterButton w={w} label={both.length > 1 ? `Enter ${w.name}` : "Enter Freelance & Contractor"} />
              <form action={openWorkspaceAction.bind(null, w.id, "review")}>
                <PendingButton className="w-full rounded-xl px-3 py-1.5 text-[13px] font-medium text-white/60 transition hover:bg-white/[0.07] hover:text-white" pendingText="Opening…">
                  See what&apos;s in it, or split it
                </PendingButton>
              </form>
            </div>
          </section>
        ))}
        <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          <Card area="jobs" title="Regular Jobs" current={currentId === 0}>
            <EnterButton w={jobs} label="Enter Regular Jobs" />
          </Card>
          {(["contractor", "freelance"] as const).map((mode) => {
            const mine = of(mode);
            const title = mode === "contractor" ? "Contractor" : "Freelance";
            return (
              <Card key={mode} area={mode} title={title} current={mine.some((w) => w.id === currentId)}>
                {mine.map((w) => (
                  <EnterButton key={w.id} w={w} label={mine.length > 1 ? `Enter ${w.name}` : `Enter ${title}`} />
                ))}
                {more ? (
                  <NewWorkspace mode={mode} first={mine.length === 0} open={sp.new === mode} defaultName={mine.length ? "" : me.name} />
                ) : (
                  mine.length === 0 && <p className="text-[13px] text-white/65">You have {MAX_FREELANCE_WORKSPACES} workspaces besides Regular Jobs, the most one account can have. Archive one to make room.</p>
                )}
              </Card>
            );
          })}
        </div>
        <div className="mt-8">
          <AutoOpenSwitch on={auto} />
        </div>
      </main>
    </div>
  );
}
