import { db } from "@/lib/db";
import { getFile } from "@/lib/files";
import { attachmentPlan } from "@/lib/resume-versions";
import type { DraftRow } from "@/lib/types";
import { withUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Opens exactly the resume a draft will attach (its version, tailored one-pager or main resume). */
async function handle(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = db().prepare("SELECT id, job_id, company_id, resume_path, resume_variant FROM drafts WHERE id = ?").get(Number(id)) as
    | (Pick<DraftRow, "id" | "job_id" | "company_id" | "resume_path"> & { resume_variant: string | null })
    | undefined;
  if (!d) return new Response("Draft not found", { status: 404 });
  const file = getFile(attachmentPlan(d).ref);
  if (!file) return new Response("No resume will be attached to this email", { status: 404 });
  return new Response(new Uint8Array(file.bytes), {
    headers: { "Content-Type": file.mime, "Content-Disposition": "inline; filename=resume.pdf", "Cache-Control": "no-store" },
  });
}

/** Runs as the signed-in person (their database only). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return withUser(() => handle(req, ctx));
}
