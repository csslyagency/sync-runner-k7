import { getFile } from "@/lib/files";
import { resumeVersions } from "@/lib/resume-versions";
import { getSettings } from "@/lib/settings";
import { withUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Opens a resume: a version (?version=ai), a preview (?name=preview-job-12) or your main resume (?name=default). */
async function handle(req: Request) {
  const q = new URL(req.url).searchParams;
  const name = q.get("name") ?? "";
  const version = q.get("version") ?? "";
  let ref: string | null = null;
  if (/^(fullstack|frontend|ai|backend)$/.test(version)) ref = resumeVersions()[version as "ai"]?.ref ?? null;
  else if (name === "default") ref = getSettings().resume_path || null;
  else if (/^[a-z0-9-]{1,80}$/.test(name)) ref = `db:resumes/${name}.pdf`;
  const file = getFile(ref);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.bytes), {
    headers: { "Content-Type": file.mime, "Content-Disposition": "inline; filename=resume.pdf", "Cache-Control": "no-store" },
  });
}

/** Runs as the signed-in person (their database only). */
export async function GET(req: Request) {
  return withUser(() => handle(req));
}
