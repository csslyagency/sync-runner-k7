import { db } from "@/lib/db";
import { withUser } from "@/lib/session";

export const dynamic = "force-dynamic";

function csv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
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
  return new Response(csv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="founderline-${type}-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}

/** Runs as the signed-in person (their database only). */
export async function GET(req: Request) {
  return withUser(() => handle(req));
}
