import { cookies } from "next/headers";
import { openWorkspaceAction } from "@/app/actions";
import { AutoOpenSwitchLight } from "@/components/WorkspaceChooser";
import { PendingButton } from "@/components/PendingButton";
import { Icon } from "@/components/ui";
import { WORKSPACE_AUTO_COOKIE } from "@/lib/session";
import type { Tenant } from "@/lib/tenant";
import { workspacesOf } from "@/lib/workspaces";

/** Settings: switch between Regular Jobs and Freelance & Contractor (the same as the chooser). */
export async function WorkspaceSwitch({ me }: { me: Tenant }) {
  const all = workspacesOf(me.userId);
  const current = me.workspace?.id ?? 0;
  const auto = (await cookies()).get(WORKSPACE_AUTO_COOKIE)?.value === "1";
  return (
    <section id="workspace" className="card scroll-mt-24 space-y-3 p-5 sm:p-6">
      <div>
        <h2 className="font-semibold">Workspace</h2>
        <p className="mt-1 text-sm text-muted">Regular Jobs is your job search; Freelance & Contractor is client work. Each keeps its own data, email and settings.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {all.map((w) =>
          w.id === current ? (
            <span key={w.id} className="inline-flex items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-sm font-medium text-brand-700">
              <Icon name={w.kind === "freelance" ? "briefcase" : "target"} className="h-4 w-4" />
              {w.kind === "freelance" ? w.name : "Regular Jobs"} (you're here)
            </span>
          ) : (
            <form key={w.id} action={openWorkspaceAction.bind(null, w.id)}>
              <PendingButton className="btn btn-sm" pendingText="Switching…">
                <Icon name={w.kind === "freelance" ? "briefcase" : "target"} className="h-4 w-4" />
                Switch to {w.kind === "freelance" ? w.name : "Regular Jobs"}
              </PendingButton>
            </form>
          ),
        )}
        {!all.some((w) => w.kind === "freelance") && (
          <a href="/start?choose=1" className="btn btn-sm">
            <Icon name="plus" className="h-4 w-4" /> Set up Freelance & Contractor
          </a>
        )}
      </div>
      <AutoOpenSwitchLight on={auto} />
    </section>
  );
}
