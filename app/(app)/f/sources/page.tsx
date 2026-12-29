import Link from "@/components/Link";
import { SourceBook } from "@/components/SourceBook";
import { WorkspacePage } from "@/components/WorkspacePage";
import { LocalTime } from "@/components/Connections";
import { funnels, sayFunnel } from "@/lib/freelance/funnel";
import { SOURCES } from "@/lib/freelance/sources";
import { sourceStates } from "@/lib/health";
import { roleLinks } from "@/lib/search-links";
import { getSecret } from "@/lib/secrets";
import { requireFreelance } from "@/lib/session";
import { baseOf } from "@/lib/workspace-types";

export const metadata = { title: "Job sources" };

/** Which platforms this workspace reads, and why the others aren't. */
export default async function SourcesPage() {
  const w = (await requireFreelance()).workspace;
  const base = baseOf(w.mode);
  const jsearchOn = Boolean(getSecret("jsearch_api_key"));
  // Google for Jobs is read with this workspace's own key: listed as read automatically once it's added
  const list = SOURCES.map((s) => (s.id === "jsearch" && jsearchOn ? { ...s, status: "integrated" as const } : s));
  const linked = roleLinks("x", { mode: w.mode, phrases: [], place: "", remoteOnly: false }).links.map((l) => l.site);
  const sites = new Set(list.filter((s) => linked.some((site) => s.name === site || s.name.startsWith(`${site} (`))).map((s) => s.id));
  const went = funnels();
  const last = Object.fromEntries(
    Object.entries(went).map(([id, f]) => [
      id,
      <p key={id} className="text-xs text-muted">
        Last read <LocalTime iso={f.at} />: {f.read} listings ({sayFunnel(f)}), {f.added} new here.
      </p>,
    ]),
  );
  return (
    <WorkspacePage
      w={w}
      title="Job sources"
      subtitle={`Where ${w.mode === "contractor" ? "contract" : w.mode === "freelance" ? "freelance" : "freelance and contract"} work is found, and what each platform allows, from its own pages.`}
    >
      <SourceBook
        sources={list}
        health={sourceStates("freelance")}
        searches={{ sites, href: `${base}/searches`, page: "What you look for" }}
        extra={{
          ...last,
          jsearch: (
            <Link href={`${base}/settings#jsearch`} className="text-xs font-medium text-brand-600 hover:underline">
              {jsearchOn ? "Search settings and requests used" : "Add your free key in Settings"}
            </Link>
          ),
        }}
      />
    </WorkspacePage>
  );
}
