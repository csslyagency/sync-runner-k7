import { ConnectKeyForm } from "@/components/Connections";
import { ArchiveWorkspace, WorkspaceNameForm } from "@/components/WorkspaceSettings";
import { Dot, PageHeader } from "@/components/ui";
import { secretHint, secretSource } from "@/lib/secrets";
import { requireFreelance } from "@/lib/session";

export const metadata = { title: "Freelance settings" };

/** Settings of one Freelance & Contractor workspace: kept in its own database, apart from Regular Jobs. */
export default async function FreelanceSettingsPage() {
  const me = await requireFreelance();
  const w = me.workspace!;
  const key = (name: "gemini_api_key" | "anthropic_api_key") => ({ on: Boolean(secretSource(name)), hint: secretHint(name) });
  const gemini = key("gemini_api_key");
  const claude = key("anthropic_api_key");
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Freelance & Contractor"
        title="Settings"
        subtitle="Everything here belongs to this workspace only: its keys and limits are never used by Regular Jobs, and Regular Jobs' are never used here."
      />
      <section className="card space-y-4 p-5 sm:p-6">
        <h2 className="font-semibold">Workspace</h2>
        <WorkspaceNameForm name={w.name} profileType={w.profileType} />
      </section>

      <section id="connections" className="card space-y-5 p-5 sm:p-6">
        <div>
          <h2 className="font-semibold">AI for proposals</h2>
          <p className="mt-1 text-sm text-muted">
            This workspace&apos;s own keys. A key you added in Regular Jobs isn&apos;t used here, so each workspace&apos;s AI costs stay apart. Keys are stored
            encrypted and never shown again in full.
          </p>
        </div>
        <div className="space-y-2">
          <Dot ok={gemini.on} label={gemini.on ? `Gemini connected${gemini.hint ? ` (${gemini.hint})` : ""}` : "Gemini not connected"} />
          <ConnectKeyForm service="gemini" placeholder={gemini.on ? "Paste a new Gemini key to replace it" : "Paste your Gemini API key"} />
          <p className="text-xs text-muted">Free keys come from Google AI Studio (aistudio.google.com → Get API key). A paid key is used only if its project has billing on.</p>
        </div>
        <div className="space-y-2 border-t border-line pt-4">
          <Dot ok={claude.on} label={claude.on ? `Claude connected${claude.hint ? ` (${claude.hint})` : ""}` : "Claude not connected (optional, paid by use)"} />
          <ConnectKeyForm service="claude" placeholder="Paste your Claude API key (sk-ant-…)" />
        </div>
      </section>

      <section className="card space-y-3 p-5 sm:p-6">
        <h2 className="font-semibold">Sending email</h2>
        <p className="text-sm text-muted">
          This workspace will send from its own business mailbox, never from your Regular Jobs address. Connecting a mailbox here comes with proposals and client
          emails; until then nothing is sent from this workspace.
        </p>
      </section>

      {w && (
        <section className="card space-y-3 p-5 sm:p-6">
          <h2 className="font-semibold">Archive</h2>
          <ArchiveWorkspace name={w.name} />
        </section>
      )}
    </div>
  );
}
