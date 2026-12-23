import { cookies } from "next/headers";
import { openWorkspaceAction } from "@/app/actions";
import { AutoOpenSwitch } from "@/components/WorkspaceChooser";
import { PendingButton } from "@/components/PendingButton";
import { Icon } from "@/components/ui";
import { WORKSPACE_AUTO_COOKIE } from "@/lib/session";
import type { Tenant } from "@/lib/tenant";
import { areaOf, productOf, WORKSPACE_ICON } from "@/lib/workspace-types";
import { workspacesOf } from "@/lib/workspaces";

/** Settings: switch between your workspaces (the same as the menu's switch and the chooser). */
export async function WorkspaceSwitch({ me }: { me: Tenant }) {
  const all = workspacesOf(me.userId);
  const current = me.workspace?.id ?? 0;
  const auto = (await cookies()).get(WORKSPACE_AUTO_COOKIE)?.value === "1";
  const name = (w: (typeof all)[number]) => (w.kind === "jobs" ? "Regular Jobs" : `${w.name} (${productOf(w)})`);
  return (
    <section id="workspace" className="card scroll-mt-24 space-y-3 p-5 sm:p-6">
      <div>
        <h2 className="font-semibold">Workspace</h2>
        <p className="mt-1 text-sm text-muted">Regular Jobs is your job search; Contractor and Freelance are client work. Each keeps its own data, email and settings.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {all.map((w) =>
          w.id === current ? (
            <span key={w.id} className="inline-flex min-h-8 items-center gap-2 rounded-[10px] border border-brand-200 bg-brand-50 px-3 py-1 text-sm font-medium leading-tight text-brand-700">
              <Icon name={WORKSPACE_ICON[areaOf(w)]} className="h-4 w-4 shrink-0" />
              {name(w)}: you&apos;re here
            </span>
          ) : (
            <form key={w.id} action={openWorkspaceAction.bind(null, w.id, undefined)}>
              <PendingButton className="btn btn-sm" pendingText="Switching…">
                <Icon name={WORKSPACE_ICON[areaOf(w)]} className="h-4 w-4" />
                Switch to {name(w)}
              </PendingButton>
            </form>
          ),
        )}
        <a href="/start?choose=1" className="btn btn-sm btn-ghost">
          All workspaces
        </a>
      </div>
      <AutoOpenSwitch on={auto} light />
    </section>
  );
}
