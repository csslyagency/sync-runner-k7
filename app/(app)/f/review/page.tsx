import { keepBothAction } from "@/app/actions";
import Link from "@/components/Link";
import { PendingButton } from "@/components/PendingButton";
import { SaveForm } from "@/components/SaveForm";
import { WorkPicker } from "@/components/WorkPicker";
import { WorkspacePage } from "@/components/WorkspacePage";
import { WorkspaceModeForm } from "@/components/WorkspaceSettings";
import { review } from "@/lib/freelance/review";
import type { WorkCounts } from "@/lib/freelance/store";
import { requireFreelance } from "@/lib/session";
import { baseOf, MODES } from "@/lib/workspace-types";
import { openableWorkspace } from "@/lib/workspaces";

export const metadata = { title: "Contractor or freelance?" };

/** What's in this workspace by kind of work, the ones only you can sort, and what to do about it. */
export default async function ReviewPage() {
  const me = await requireFreelance();
  const w = me.workspace;
  const words = MODES[w.mode];
  const at = baseOf(w.mode);
  const r = review();
  const owner = openableWorkspace(me.userId, w.id)?.role === "owner";
  const rows: { label: string; n: WorkCounts; href?: (work: string) => string }[] = [
    { label: "Opportunities to look at", n: r.waiting, href: (x) => `${at}/opportunities?age=all&work=${x}` },
    { label: "Saved", n: r.saved, href: (x) => `${at}/opportunities?view=saved&work=${x}` },
    { label: "Applied", n: r.applied, href: (x) => `${at}/opportunities?view=applied&work=${x}` },
    { label: `${words.Pieces}, drafts`, n: r.drafts },
    { label: `${words.Pieces}, sent`, n: r.sent },
    { label: "Clients", n: r.clients },
  ];
  const cell = (n: number, href?: string) =>
    n && href && w.mode === "combined" ? (
      <Link href={href} className="underline decoration-line underline-offset-4 hover:decoration-ink">
        {n.toLocaleString("en")}
      </Link>
    ) : (
      n.toLocaleString("en")
    );
  return (
    <WorkspacePage
      w={w}
      title="Contractor or freelance?"
      subtitle="Each listing says what kind of work it is, and that decides which this is. Where a post doesn't say it clearly, it's left as unclear, for you. Looking at this page, or sorting something on it, moves and sends nothing."
    >
      <section className="card overflow-x-auto p-0">
        <table className="w-full min-w-[520px] text-sm">
          <thead className="border-b border-line text-left text-xs text-muted">
            <tr>
              <th className="px-5 py-3 font-medium">In this workspace</th>
              <th className="px-4 py-3 text-right font-medium">Contractor</th>
              <th className="px-4 py-3 text-right font-medium">Freelance</th>
              <th className="px-5 py-3 text-right font-medium">Unclear</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line tabular-nums">
            {rows.map((x) => (
              <tr key={x.label}>
                <th scope="row" className="px-5 py-2.5 text-left font-medium">
                  {x.label}
                </th>
                <td className="px-4 py-2.5 text-right">{cell(x.n.contractor, x.href?.("contractor"))}</td>
                <td className="px-4 py-2.5 text-right">{cell(x.n.freelance, x.href?.("freelance"))}</td>
                <td className="px-5 py-2.5 text-right">{cell(x.n.unclear, x.href?.("unclear"))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {r.unclearTotal > 0 && (
        <section className="card p-5 sm:p-6">
          <h2 className="font-semibold">Only you can say</h2>
          <p className="mt-1 text-sm text-muted">
            {r.unclearTotal} you&apos;ve worked on {r.unclearTotal === 1 ? "doesn't" : "don't"} say clearly enough which kind {r.unclearTotal === 1 ? "it is" : "they are"}. {words.Pieces} follow their client or listing. Leaving them unclear is fine too.
          </p>
          <ul className="mt-3 divide-y divide-line">
            {r.unclear.map((x) => (
              <li key={`${x.what}${x.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="font-medium">
                    {x.what === "client" ? (
                      <Link href={`${at}/clients/${x.id}`} className="hover:underline">
                        {x.title}
                      </Link>
                    ) : (
                      x.title
                    )}{" "}
                    <span className="font-normal text-muted">{x.about}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-muted">{x.belongs.why}</p>
                </div>
                <WorkPicker what={x.what} id={x.id} belongs={x.belongs} />
              </li>
            ))}
          </ul>
          {r.unclearTotal > r.unclear.length && <p className="mt-3 text-sm text-muted">And {r.unclearTotal - r.unclear.length} more, once these are sorted.</p>}
        </section>
      )}

      {owner && (
        <section className="card space-y-4 p-5 sm:p-6">
          <div>
            <h2 className="font-semibold">{w.mode === "combined" ? "Keep them together, or apart" : "What this workspace is for"}</h2>
            <p className="mt-1 text-sm text-muted">
              To have them apart, make this workspace what most of it is; then a separate one can be set up for the other kind, and starts empty. {words.Pieces} already sent stay here with their clients and
              replies: they&apos;re never copied, moved or sent again.
            </p>
          </div>
          {w.mode === "combined" && (
            <SaveForm action={keepBothAction.bind(null, w.id)} done="">
              <PendingButton className="btn btn-primary" pendingText="Saving…">
                Keep both together
              </PendingButton>
              <span className="ml-3 text-sm text-muted">Nothing changes, and this stops asking.</span>
            </SaveForm>
          )}
          <WorkspaceModeForm key={w.mode} id={w.id} mode={w.mode} />
        </section>
      )}
    </WorkspacePage>
  );
}
