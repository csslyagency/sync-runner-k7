import { HealthView } from "@/app/(app)/health/view";
import { HereProvider } from "@/components/workspace-here";
import { requireFreelance } from "@/lib/session";

export const metadata = { title: "Health" };
export const dynamic = "force-dynamic";

/** The same page as Regular Jobs' Health, about this workspace. */
export default async function WorkspaceHealthPage() {
  const me = await requireFreelance();
  return (
    <HereProvider here={{ id: me.workspace.id, mode: me.workspace.mode }}>
      <HealthView me={me} />
    </HereProvider>
  );
}
