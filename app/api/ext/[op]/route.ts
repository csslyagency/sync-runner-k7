import { after } from "next/server";
import { aiReady } from "@/lib/ai";
import { appliedCounts, applyPerDay, applyToday, nextOnApplyList } from "@/lib/apply-list";
import { claudeConnected, claudeReady } from "@/lib/claude";
import {
  answersFor,
  cachedKit,
  cleanQuestions,
  companyHistory,
  extJob,
  fillValues,
  json,
  kitForJob,
  markApplied,
  matchPage,
  preflight,
  resumeFor,
  searchJobs,
  withCors,
  withExtensionKey,
  claimApplication,
  settleApplication,
} from "@/lib/extension";
import { getProfile } from "@/lib/profile";
import { getSettings } from "@/lib/settings";
import { currentTenant } from "@/lib/tenant";
import { listSavedAnswers, saveAnswer } from "@/lib/saved-answers";

/**
 * The browser extension's API. Every call carries the extension key (Authorization: Bearer …)
 * and runs as that person, in their own database:
 *   GET  me              who the key belongs to, and what's ready
 *   POST context         {urls, title, job?} → the values to fill, the matching job, its cached apply kit
 *   GET  search?q=       open jobs by company or title (when the page wasn't recognised)
 *   GET  resume?job=     the résumé PDF for that role
 *   POST kit             {job, fresh?} → cover letter and answers (Gemini writes them once per job, Claude if Gemini can't)
 *   POST answers         {job?, questions, fresh?} → answers to the form's own questions (saved per job)
 *   POST next            {skip?} → the next role on today's apply list, and its application address
 *   POST applied         {job, applied} → marks the job applied (or takes it back)
 * Nothing here submits an application: the extension fills the form and you press Submit.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 120; // the AI may go on writing after the reply (inTime)

type Ctx = { params: Promise<{ op: string }> };

/** The browser stops an extension that waits longer than 30 seconds for a reply, so it always gets one before. */
const REPLY_MS = 26_000;
/** read after "the AI couldn't:" and "Cover letter not written:" */
const STILL_WRITING = "it's still writing. In a minute, press the ColdDoor icon on the page and choose Fill again";

/** What the AI writes, or null when it needs longer: it then finishes after the reply, and is saved for the next try. */
async function inTime<T extends object>(work: Promise<T>): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), REPLY_MS)));
  try {
    const done = await Promise.race([work, late]);
    if (!done) after(() => work.then(() => undefined, () => undefined));
    return done;
  } finally {
    clearTimeout(timer);
  }
}

const idOf = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

async function body(req: Request, max = 20_000): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > max) throw new Error("Request too large");
  try {
    const v = JSON.parse(text || "{}");
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const savedList = () => listSavedAnswers().map((s) => ({ key: s.question_key, value: s.value }));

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
        gemini: aiReady(), // "an AI can write" (the name older extensions read)
        claude: claudeReady(),
        resume: Boolean(resumeFor(null)),
        applied: appliedCounts(),
        perDay: applyPerDay(),
      });
    }
    if (op === "search") return json({ jobs: searchJobs(q.get("q") ?? "") });
    if (op === "daily") {
      // "Apply every day": the extension asks now and then; it starts the list once a day, from your hour
      const s = getSettings();
      if (!s.apply_daily) return json({ on: false });
      const t = applyToday();
      const jobs = t.items
        .filter((i) => i.apply && /^https?:\/\//i.test(i.apply) && (!i.mark || i.mark === "saved"))
        .map((i) => ({ job: i.id, url: i.apply, title: i.title, company: i.company }));
      return json({ on: true, day: t.day, hour: s.apply_daily_hour, submit: s.auto_submit, jobs });
    }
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
      b = await body(req, op === "answers" || op === "claim" || op === "save-answers" ? 80_000 : 20_000); // a long form's questions and options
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
        history: m.job ? companyHistory(m.job.id) : null,
        saved: savedList(),
        autoConsent: getSettings().auto_consent, // "choose for me": privacy boxes, "I confirm", "prefer not to say"
        claudeForms: getSettings().forms_by_claude && claudeConnected(),
        gemini: aiReady(), // "an AI can write" (the name older extensions read)
        claude: claudeReady(),
        aiAnswers: getSettings().ai_form_answers && (aiReady() || (getSettings().forms_by_claude && claudeConnected())),
        resume: resume ? { filename: resume.filename, label: resume.label } : null,
        applied: appliedCounts(),
        perDay: applyPerDay(),
      });
    }
    if (op === "kit") {
      const id = idOf(b.job);
      if (!id || !extJob(id)) return json({ error: "Pick the job first." }, 400);
      try {
        const kit = await inTime(kitForJob(id, b.fresh === true));
        return kit ? json({ kit }) : json({ error: STILL_WRITING }, 503);
      } catch (e) {
        return json({ error: (e as Error).message || "Gemini couldn't write it just now. Try again in a minute." }, 502);
      }
    }
    if (op === "answers") {
      const id = idOf(b.job);
      if (id && !extJob(id)) return json({ error: "Job not found." }, 404);
      if (!getSettings().ai_form_answers) return json({ answers: {}, off: true });
      const questions = cleanQuestions(b.questions);
      if (!questions.length) return json({ answers: {} });
      try {
        const out = await inTime(answersFor(id, questions, b.fresh === true));
        return out ? json(out) : json({ error: STILL_WRITING }, 503);
      } catch (e) {
        return json({ error: (e as Error).message || "The AI couldn't answer just now. Try again in a minute." }, 502);
      }
    }
    if (op === "claim") {
      // before Submit is pressed: may it go, and what goes out (kept as your record)
      const id = idOf(b.job);
      if (!id || !extJob(id)) return json({ error: "Pick the job first." }, 400);
      const answers = (Array.isArray(b.answers) ? b.answers : []).slice(0, 60).flatMap((a) => {
        const o = (a && typeof a === "object" ? a : {}) as Record<string, unknown>;
        return typeof o.label === "string" && typeof o.answer === "string" ? [{ label: o.label.slice(0, 700), answer: o.answer.slice(0, 5000) }] : [];
      });
      return json(claimApplication(id, b.auto === true, answers, typeof b.by === "string" ? b.by.slice(0, 40) : null));
    }
    if (op === "settle") {
      const id = idOf(b.job);
      if (!id || !extJob(id)) return json({ error: "Pick the job first." }, 400);
      const done = b.result === "submitted";
      settleApplication(id, done ? "submitted" : "not-sent", typeof b.proof === "string" ? b.proof.slice(0, 300) : null);
      if (done) markApplied(id, true);
      return json({ ok: true, applied: appliedCounts(), perDay: applyPerDay() });
    }
    if (op === "save-answers") {
      // what you typed for a form's questions, kept for the next forms (consent and legal ones never are)
      const list = (Array.isArray(b.answers) ? b.answers : []).slice(0, 40);
      let kept = 0;
      for (const a of list) {
        const o = (a && typeof a === "object" ? a : {}) as Record<string, unknown>;
        if (typeof o.question === "string" && typeof o.value === "string" && saveAnswer(o.question.slice(0, 500), o.value.slice(0, 5000))) kept++;
      }
      return json({ kept, saved: savedList() });
    }
    if (op === "next") {
      const skip = (Array.isArray(b.skip) ? b.skip : []).map(idOf).filter((n): n is number => n !== null).slice(0, 200);
      const item = nextOnApplyList(skip);
      const job = item ? extJob(item.id) : null;
      if (!item || !job) return json({ job: null, applied: appliedCounts(), perDay: applyPerDay() });
      return json({ job, url: item.apply, applied: appliedCounts(), perDay: applyPerDay() });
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
