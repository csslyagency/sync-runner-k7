import { getUser } from "@/lib/accounts";
import { db } from "@/lib/db";
import { myData } from "@/lib/my-data";
import { signedIn, withUser } from "@/lib/session";
import { multiUser, runAs } from "@/lib/tenant";
import { openableWorkspace, tenantIn } from "@/lib/workspaces";

export const dynamic = "force-dynamic";

function csv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    let s = v === null || v === undefined ? "" : String(v);
    // a spreadsheet runs a cell that starts like this as a formula, and job posts are written by strangers
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
}

/** CSV of drafts (for a mail-merge tool) or of matched startups (for a tracker). */
async function handle(req: Request) {
  const type = new URL(req.url).searchParams.get("type") ?? "drafts";
  const rows =
    type === "startups"
      ? (db()
          .prepare(
            `SELECT c.name AS company, c.website, c.batch, c.one_liner, COALESCE(c.ai_score, c.best_score) AS score, c.ai_reason,
                    (SELECT title FROM jobs j WHERE j.company_id = c.id ORDER BY rule_score DESC LIMIT 1) AS role,
                    (SELECT COALESCE(remote, location) FROM jobs j WHERE j.company_id = c.id ORDER BY rule_score DESC LIMIT 1) AS location,
                    (SELECT url FROM jobs j WHERE j.company_id = c.id ORDER BY rule_score DESC LIMIT 1) AS post_url,
                    (SELECT group_concat(full_name || ' <' || COALESCE(email, '') || '> [' || email_status || ']', '; ') FROM people p WHERE p.company_id = c.id) AS contacts,
                    c.status
             FROM companies c WHERE c.best_score IS NOT NULL ORDER BY score DESC`,
          )
          .all() as Record<string, unknown>[])
      : (db()
          .prepare(
            `SELECT d.id, c.name AS company, d.to_name, d.to_email, d.subject, d.body, d.kind, d.status, d.sent_at, d.generated_by
             FROM drafts d JOIN companies c ON c.id = d.company_id ORDER BY d.id`,
          )
          .all() as Record<string, unknown>[]);
  return new Response(csv(rows), { headers: headersFor(`colddoor-${type === "startups" ? "startups" : "drafts"}`, "csv") });
}

const headersFor = (name: string, kind: "csv" | "json") => ({
  "Content-Type": kind === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8",
  "Content-Disposition": `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.${kind}"`,
  "Cache-Control": "private, no-store",
});

/** ?type=everything&w=<workspace, 0 for Regular Jobs>: all of one workspace, only for someone who may open it. */
async function everything(id: number): Promise<Response> {
  const file = () => new Response(myData(), { headers: headersFor("colddoor-my-data", "json") });
  if (!multiUser()) return file();
  const me = await signedIn();
  const user = me && getUser(me.userId);
  const w = user && openableWorkspace(user.id, id);
  if (!user || !w) return new Response("No such workspace", { status: 404 });
  return runAs(tenantIn(user, w), file);
}

/** Runs as the signed-in person (their database only). */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  if (q.get("type") === "everything") return everything(Number(q.get("w") ?? 0));
  return withUser(() => handle(req));
}
