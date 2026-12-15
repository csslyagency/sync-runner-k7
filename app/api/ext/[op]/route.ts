import { aiReady } from "@/lib/ai";
import { appliedCounts, applyPerDay } from "@/lib/apply-list";
import { cachedKit, extJob, fillValues, json, kitForJob, markApplied, matchPage, preflight, resumeFor, searchJobs, withCors, withExtensionKey } from "@/lib/extension";
import { getProfile } from "@/lib/profile";
import { currentTenant } from "@/lib/tenant";

/**
 * The browser extension's API. Every call carries the extension key (Authorization: Bearer …)
 * and runs as that person, in their own database:
 *   GET  me              who the key belongs to, and what's ready
 *   POST context         {urls, title, job?} → the values to fill, the matching job, its cached apply kit
 *   GET  search?q=       open jobs by company or title (when the page wasn't recognised)
 *   GET  resume?job=     the résumé PDF for that role
 *   POST kit             {job, fresh?} → cover letter and answers (Gemini writes them once per job)
 *   POST applied         {job, applied} → marks the job applied (or takes it back)
 * Nothing here submits an application: the extension fills the form and you press Submit.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60; // writing an apply kit takes Gemini a few seconds

type Ctx = { params: Promise<{ op: string }> };

const idOf = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

async function body(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > 20_000) throw new Error("Request too large");
  try {
    const v = JSON.parse(text || "{}");
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function OPTIONS() {
  return preflight();
}

export async function GET(req: Request, { params }: Ctx) {
  const { op } = await params;
  return withExtensionKey(req, async () => {
    const q = new URL(req.url).searchParams;
    if (op === "me") {
      const p = getProfile();
      return json({
        name: p.name || currentTenant()?.name || "",
        email: p.email || currentTenant()?.email || "",
        gemini: aiReady(),
        resume: Boolean(resumeFor(null)),
        applied: appliedCounts(),
        perDay: applyPerDay(),
      });
    }
    if (op === "search") return json({ jobs: searchJobs(q.get("q") ?? "") });
    if (op === "resume") {
      const pick = resumeFor(idOf(q.get("job")));
      if (!pick) return json({ error: "No résumé yet. Upload one on the Best fit page." }, 404);
      return withCors(
        new Response(new Uint8Array(pick.bytes), {
          headers: {
            "Content-Type": "application/pdf",
            "Cache-Control": "no-store",
            "X-Resume-Filename": encodeURIComponent(pick.filename),
            "X-Resume-Label": encodeURIComponent(pick.label),
            "Access-Control-Expose-Headers": "X-Resume-Filename, X-Resume-Label",
          },
        }),
      );
    }
    return json({ error: "Unknown request" }, 404);
  });
}

export async function POST(req: Request, { params }: Ctx) {
  const { op } = await params;
  return withExtensionKey(req, async () => {
    let b: Record<string, unknown>;
    try {
      b = await body(req);
    } catch (e) {
      return json({ error: (e as Error).message }, 413);
    }
    if (op === "context") {
      const urls = (Array.isArray(b.urls) ? b.urls : []).filter((u): u is string => typeof u === "string" && u.length < 2000).slice(0, 8);
      const title = typeof b.title === "string" ? b.title.slice(0, 300) : "";
      const chosen = idOf(b.job);
      const m = chosen ? { job: extJob(chosen), candidates: [], how: "chosen" as const } : matchPage(urls, title);
      const resume = resumeFor(m.job?.id ?? null);
      return json({
        values: fillValues(),
        job: m.job,
        candidates: m.candidates,
        how: m.how,
        kit: m.job ? cachedKit(m.job.id) : null,
        gemini: aiReady(),
        resume: resume ? { filename: resume.filename, label: resume.label } : null,
        applied: appliedCounts(),
        perDay: applyPerDay(),
      });
    }
    if (op === "kit") {
      const id = idOf(b.job);
      if (!id || !extJob(id)) return json({ error: "Pick the job first." }, 400);
      try {
        const kit = await kitForJob(id, b.fresh === true);
        return json({ kit });
      } catch (e) {
        return json({ error: (e as Error).message || "Gemini couldn't write it just now. Try again in a minute." }, 502);
      }
    }
    if (op === "applied") {
      const id = idOf(b.job);
      if (!id || !extJob(id)) return json({ error: "Pick the job first." }, 400);
      const mark = markApplied(id, b.applied !== false);
      return json({ mark, applied: appliedCounts(), perDay: applyPerDay() });
    }
    return json({ error: "Unknown request" }, 404);
  });
}
