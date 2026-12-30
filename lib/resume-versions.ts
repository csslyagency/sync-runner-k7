import { db, now, parseJson } from "./db";
import { getFile, putFile } from "./files";
import { pickVariant, type Variant } from "./resume";
import { getSettings, putSetting, setting } from "./settings";
import { mainResume } from "./resumes-here";
import { pickFor, wantsNoFiles } from "./tailored";
import type { DraftRow } from "./types";

/**
 * Your own resume versions (a PDF per role type: full-stack, frontend, AI, backend).
 * A first email attaches the version that fits the role; backend roles fall back to the
 * full-stack version. Per draft you can pick another version, the tailored one-page
 * resume, your main resume, or none. Every attachment is named like your main resume
 * (e.g. Firstname_Lastname_Resume.pdf), so founders see one clean file name.
 */

export const VERSIONS: Variant[] = ["fullstack", "frontend", "ai", "backend"];
export const VERSION_LABELS: Record<Variant, string> = { fullstack: "Full-stack", frontend: "Frontend", ai: "AI", backend: "Backend" };

export interface ResumeVersion {
  ref: string; // db:resume/versions/<variant>.pdf
  filename: string; // as you uploaded it
  pages: number;
  uploaded_at: string;
}

export type ResumeChoice = "auto" | Variant | "tailored" | "default" | "none";
export const CHOICE_LABELS: Record<Exclude<ResumeChoice, "auto">, string> = {
  fullstack: "Full-stack version",
  frontend: "Frontend version",
  ai: "AI version",
  backend: "Backend version",
  tailored: "Tailored one-page",
  default: "Main resume",
  none: "No attachment",
};

export function resumeVersions(): Partial<Record<Variant, ResumeVersion>> {
  return parseJson<Partial<Record<Variant, ResumeVersion>>>(setting("resume_versions"), {});
}

export function saveResumeVersion(v: Variant, bytes: Uint8Array, filename: string, pages: number): ResumeVersion {
  const ref = putFile(`resume/versions/${v}.pdf`, bytes);
  const all = resumeVersions();
  all[v] = { ref, filename, pages, uploaded_at: now() };
  putSetting("resume_versions", JSON.stringify(all));
  return all[v]!;
}

export function removeResumeVersion(v: Variant) {
  const all = resumeVersions();
  delete all[v];
  putSetting("resume_versions", JSON.stringify(all));
  db().prepare("DELETE FROM files WHERE name = ?").run(`resume/versions/${v}.pdf`);
}

/** The version that fits a role: its own type, else full-stack, else any you have. */
export function versionForRole(title: string, text: string): { variant: Variant; version: ResumeVersion } | null {
  const all = resumeVersions();
  const want = pickVariant(title || "", text || "");
  for (const v of [want, "fullstack", "frontend", "ai", "backend"] as Variant[]) if (all[v]) return { variant: v, version: all[v]! };
  return null;
}

export interface AttachmentPlan {
  label: string; // e.g. "AI version (fits the role)"
  ref: string | null; // file to attach, null = nothing
  href: string | null; // where to open it in the app
}

/** Decides what a first email attaches (used for sending, the Outbox label and the "open PDF" link). */
export function attachmentPlan(
  d: Pick<DraftRow, "id" | "job_id" | "company_id" | "resume_path"> & { resume_variant?: string | null; job_title?: string | null; job_text?: string | null },
): AttachmentPlan {
  const s = getSettings();
  const choice = (d.resume_variant || "auto") as ResumeChoice;
  if (!s.attach_resume || choice === "none") return { label: "No resume attached", ref: null, href: null };
  if (choice === "auto" && d.job_id && wantsNoFiles(d.job_text ?? postOf(d.job_id))) return { label: "No resume attached: the post asks for no attachments", ref: null, href: null };
  const all = resumeVersions();
  const own1 = mainResume();
  const main: AttachmentPlan = own1 && own1.id !== "main" ? { label: `${own1.label} version (there's no main resume)`, ref: own1.ref, href: `/api/resume-file?version=${own1.id}` } : { label: "Main resume", ref: own1?.ref ?? (s.resume_path || null), href: "/api/resume-file?name=default" };
  const tailored: AttachmentPlan | null = d.resume_path ? { label: "Tailored one-page resume", ref: d.resume_path, href: `/api/resume/${d.id}` } : null;
  const asVersion = (v: Variant, why: string): AttachmentPlan => ({ label: `${VERSION_LABELS[v]} version${why}`, ref: all[v]!.ref, href: `/api/resume-file?version=${v}` });

  if (VERSIONS.includes(choice as Variant) && all[choice as Variant]) return asVersion(choice as Variant, "");
  if (choice === "tailored") return tailored ?? main;
  if (choice === "default") return main;

  // auto: the one made for this very role, where there is one
  const own = d.job_id ? pickFor("job", d.job_id) : null;
  if (own?.use === "tailored") return { label: "Tailored to this role by Claude", ref: own.file.ref, href: `/api/tailored?job=${d.job_id}` };
  const plan = usual();
  return own?.use === "wait" ? { ...plan, label: `${plan.label} (${own.why})` } : plan;

  function usual(): AttachmentPlan {
    if (s.resume_mode === "versions") {
      const job =
        d.job_title !== undefined
          ? { title: d.job_title, text: d.job_text ?? "" }
          : d.job_id
            ? (db().prepare("SELECT title, substr(COALESCE(text, ''), 1, 4000) AS text FROM jobs WHERE id = ?").get(d.job_id) as { title: string | null; text: string } | undefined)
            : undefined;
      const pick = versionForRole(job?.title ?? "", job?.text ?? "");
      if (pick) return asVersion(pick.variant, " (fits the role)");
    }
    if (s.resume_mode !== "default" && tailored) return tailored;
    return main;
  }
}

const postOf = (jobId: number): string => (db().prepare("SELECT COALESCE(text, '') AS text FROM jobs WHERE id = ?").get(jobId) as { text: string } | undefined)?.text ?? "";

/** The actual file for a draft's attachment, named like your main resume. */
export function attachmentFile(d: Parameters<typeof attachmentPlan>[0]): { filename: string; content: Buffer; contentType: string; label: string } | null {
  const plan = attachmentPlan(d);
  const file = getFile(plan.ref) ?? (plan.ref ? null : null);
  if (!file) return null;
  const filename = setting("resume_filename") || "Resume.pdf";
  return { filename, content: file.bytes, contentType: "application/pdf", label: plan.label };
}
