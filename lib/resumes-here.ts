import { db, parseJson } from "./db";
import type { Variant } from "./resume";
import { getSettings, setting } from "./settings";

/**
 * The résumés this job search has, in one place (30 Dec 2026). Pages used to look for themselves: some only
 * at the main résumé, some only at the versions per role, so with one kind uploaded others said there was
 * none. Every page, email, form and tailored copy asks here now, and what counts is the file itself: an
 * entry whose file is gone or isn't a PDF is shown as broken, never as there.
 */
export interface HeldResume {
  id: "main" | Variant;
  label: string;
  /** as you uploaded it */
  filename: string;
  ref: string;
  /** its file is in the database and is a PDF */
  ok: boolean;
}
const ORDER: Variant[] = ["fullstack", "frontend", "ai", "backend"];
const LABELS: Record<Variant, string> = { fullstack: "Full-stack", frontend: "Frontend", ai: "AI", backend: "Backend" };

export function heldResumes(): HeldResume[] {
  const versions = parseJson<Partial<Record<Variant, { ref: string; filename: string }>>>(setting("resume_versions"), {});
  const main = getSettings().resume_path;
  const list = [
    ...(main ? [{ id: "main" as const, label: "Main", filename: setting("resume_filename") || main.replace(/^db:|.*\//g, ""), ref: main }] : []),
    ...ORDER.filter((v) => versions[v]?.ref).map((v) => ({ id: v, label: LABELS[v], filename: versions[v]!.filename, ref: versions[v]!.ref })),
  ];
  if (!list.length) return [];
  // only the first bytes: enough to know it's a PDF without reading every file
  const rows = db()
    .prepare("SELECT name, hex(substr(bytes, 1, 5)) AS head FROM files WHERE name IN (SELECT value FROM json_each(?))")
    .all(JSON.stringify(list.map((r) => r.ref.replace(/^db:/, "")))) as { name: string; head: string }[];
  const pdf = new Set(rows.filter((r) => r.head === "255044462D").map((r) => `db:${r.name}`));
  return list.map((r) => ({ ...r, ok: pdf.has(r.ref) || !r.ref.startsWith("db:") }));
}

export const usableResumes = (): HeldResume[] => heldResumes().filter((r) => r.ok);

/** The one that goes along when nothing else is chosen: your main résumé, else the first version there is. */
export const mainResume = (): HeldResume | null => usableResumes()[0] ?? null;

/** "5 resumes: Main, Full-stack, Frontend, AI and Backend", or what's wrong. */
export function sayResumes(list = heldResumes()): string {
  const good = list.filter((r) => r.ok).map((r) => r.label);
  const bad = list.filter((r) => !r.ok).map((r) => r.label);
  const names = good.length > 1 ? `${good.slice(0, -1).join(", ")} and ${good.at(-1)}` : (good[0] ?? "");
  return [good.length ? `${good.length} resume${good.length === 1 ? "" : "s"}: ${names}.` : "No resume yet.", bad.length ? `${bad.join(" and ")} can't be read any more: upload ${bad.length === 1 ? "it" : "them"} again.` : ""].filter(Boolean).join(" ");
}
