import { WorkspacePage } from "@/components/WorkspacePage";
import { SOURCE_STATUS_LABEL, SOURCES, type SourceStatus } from "@/lib/freelance/sources";
import { requireFreelance } from "@/lib/session";
import { getSecret } from "@/lib/secrets";
import { baseOf } from "@/lib/workspace-types";
import Link from "@/components/Link";

export const metadata = { title: "Job sources" };

const ORDER: SourceStatus[] = ["integrated", "credentials", "manual", "restricted"];
const TONE: Record<SourceStatus, string> = {
  integrated: "border-emerald-200 bg-emerald-50 text-emerald-700",
  credentials: "border-sky-200 bg-sky-50 text-sky-700",
  manual: "border-line bg-stone-50 text-muted",
  restricted: "border-rose-200 bg-rose-50 text-rose-700",
};
const INTRO: Record<SourceStatus, string> = {
  integrated: "Read automatically, each no more often than it asks (from every hour to twice a day), the way its terms allow: its own link on every listing and its name as the source.",
  credentials: "Possible only with your own account or key, and sometimes a fee. Not switched on.",
  manual: "No feed ColdDoor reads. Look there yourself; ColdDoor can still help you write to them.",
  restricted: "Their terms forbid reading them automatically (or the access is closing), so ColdDoor doesn't.",
};

/** Which platforms this workspace reads, and why the others aren't. */
export default async function SourcesPage() {
  const w = (await requireFreelance()).workspace;
  const jsearchOn = Boolean(getSecret("jsearch_api_key"));
  // Google for Jobs is read with this workspace's own key: listed as read automatically once it's added
  const list = SOURCES.map((s) => (s.id === "jsearch" && jsearchOn ? { ...s, status: "integrated" as const } : s));
  return (
    <WorkspacePage w={w} title="Job sources" subtitle={`Where ${w.mode === "contractor" ? "contract" : w.mode === "freelance" ? "freelance" : "freelance and contract"} work is found, and what each platform allows. Checked on 22 December 2026.`}>
      {ORDER.map((st) => (
        <section key={st} className="card p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`chip ${TONE[st]}`}>{SOURCE_STATUS_LABEL[st]}</span>
            <p className="text-sm text-muted">{INTRO[st]}</p>
          </div>
          <ul className="mt-3 divide-y divide-line">
            {list.filter((s) => s.status === st).map((s) => (
              <li key={s.id} className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr]">
                <a href={s.site} target="_blank" rel="noopener" className="font-semibold text-ink underline decoration-line underline-offset-4 hover:decoration-ink">
                  {s.name}
                </a>
                <div className="text-sm">
                  <p>{s.offers}</p>
                  <p className="text-muted">{s.access}</p>
                  <p className="text-xs text-faint">Applying: {s.apply}</p>
                  {s.id === "jsearch" && (
                    <Link href={`${baseOf(w.mode)}/settings#jsearch`} className="text-xs font-medium text-brand-600 hover:underline">
                      {jsearchOn ? "Search settings and requests used" : "Add your free key in Settings"}
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </WorkspacePage>
  );
}
