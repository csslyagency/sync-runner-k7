import Link from "@/components/Link";
import { SourceBook } from "@/components/SourceBook";
import { PageHeader } from "@/components/ui";
import { sourceStates } from "@/lib/health";
import { JOB_SOURCES } from "@/lib/job-sources";
import { secretSource, type SecretName } from "@/lib/secrets";
import { requireUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";

export const metadata = { title: "Job sources" };

const link = (href: string, words: string) => (
  <Link href={href} className="text-xs font-medium text-brand-600 hover:underline">
    {words}
  </Link>
);

const keyOn = (key: SecretName) => {
  const from = secretSource(key);
  return from !== null && from !== "unreadable";
};

/** Where Regular Jobs finds roles, and why it doesn't read the other sites. */
export default async function JobSourcesPage() {
  const me = await requireUser();
  const owner = !me || me.role === "admin"; // the job APIs' keys are the owner's: they read for everybody
  const alerts = getSettings().linkedin_alert_emails;
  const health = me ? sourceStates("jobs") : undefined;
  const adzuna = keyOn("adzuna_app_id");
  const jooble = owner ? keyOn("jooble_api_key") : Boolean(health?.has("jooble"));
  const google = owner ? keyOn("jsearch_api_key") : Boolean(health?.has("jsearch"));
  const list = JOB_SOURCES.map((s) => ((s.id === "jooble" && jooble) || (s.id === "jsearch" && google) || (s.id === "linkedinalerts" && alerts) ? { ...s, status: "integrated" as const } : s));
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Regular Jobs"
        title="Job sources"
        subtitle="Where ColdDoor finds permanent roles, and what each platform allows, from its own pages. It keeps software roles only, for now."
      />
      <SourceBook
        sources={list}
        health={health}
        searches={{ href: "/daily", page: "Daily searches" }}
        extra={{
          linkedinalerts: link("/settings#connections", alerts ? "On: change it in Settings" : "Switch it on in Settings"),
          jooble: owner ? link("/settings#sources", jooble ? "Your key is in Settings" : "Add the free key in Settings") : null,
          jsearch: owner ? link("/settings#sources", google ? "Your key is in Settings" : "Add the free key in Settings") : null,
          adzuna: owner ? link("/settings#sources", adzuna ? "A key is in use: see the note in Settings" : "See the note in Settings first") : null,
        }}
      />
    </div>
  );
}
