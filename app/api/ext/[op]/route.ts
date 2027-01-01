import { sayResumes } from "@/lib/resumes-here";
import { pickFor, tailorQueued, tailorSettings } from "@/lib/tailored";
import { after } from "next/server";
import { aiReady } from "@/lib/ai";
import { appliedCounts, applyPerDay, applyToday, nextOnApplyList, toApply } from "@/lib/apply-list";
import { lastAttempt, unconfirmedAttempts } from "@/lib/apply-attempts";
import { claudeConnected, claudeReady } from "@/lib/claude";
import { cleanQuestions } from "@/lib/extension";
import { desk } from "@/lib/extension-desk";
import { json, preflight, redeemCode, withCors, withExtensionKey, type Caller } from "@/lib/extension-keys";
import type { Permission } from "@/lib/extension-permissions";
import { answerForm, canAsk } from "@/lib/form-answers";
import { listSavedAnswers, saveAnswer, savedFor, type SavedFor } from "@/lib/saved-answers";
import { getSettings } from "@/lib/settings";
import { learnTime, profileVersion } from "@/lib/skill-facts";
import { mayDo, siteOf } from "@/lib/apply-sites";
import { currentTenant } from "@/lib/tenant";
import manifest from "@/extension/manifest.json";

/**
 * The browser extension's API. Every call but `connect` carries the extension's key (Authorization:
 * Bearer …) and the workspace it's for (X-ColdDoor-Workspace); lib/extension-keys.ts checks both, and
 * the call runs in that workspace's own database:
 *   POST connect         {code, browser} → the extension's key, once per code (made on a signed-in page)
 *   POST renew           a new key for the old one; POST leave ends this browser's key
 *   GET  me              who the key belongs to, its workspaces and permissions, and what's ready
 *   POST context         {urls, title, job?} → the values to fill, the matching job, its letter, what the site allows
 *   GET  search?q=       open jobs by company or title (when the page wasn't recognised)
 *   GET  resume?job=     the PDF for that role
 *   POST kit             {job, fresh?} → cover letter and answers (written once per job)
 *   POST answers         {job?, questions, fresh?} → answers to the form's own questions, with where each is from
 *   POST claim           {job, auto, answers, host, again?} → may Submit be pressed? It's written down first
 *   POST settle          {job, attempt, result, proof, evidence} → what became of it
 *   GET  unconfirmed     presses nobody confirmed; POST confirm {job, arrived} settles one in your words
 *   POST save-answers    {job?, answers} → what you typed, kept for the next forms
 *   POST next            {skip?} → the next role on today's apply list, and its application address
 *   POST applied         {job, applied} → marks the job applied (or takes it back)
 * Nothing here opens or submits anything on another site: the extension does, in your browser.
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

const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const inJobs = () => !currentTenant()?.workspace;

/** What each call needs the browser to be allowed (null: any connected browser). */
const NEEDS: Record<string, Permission | null> = {
  me: null, renew: null, leave: null, search: "fill", context: "fill", answers: "fill", next: "fill", daily: "fill", unconfirmed: "fill",
  resume: "files", kit: "ai", claim: "submit", settle: "submit", "save-answers": "save", applied: "save", confirm: "save",
};

/** The saved answers for this company's form, for the version of the profile there is now. */
const saved = (company: string | null): SavedFor => savedFor(company, profileVersion(), listSavedAnswers());
const counts = () => (inJobs() ? { applied: appliedCounts(), perDay: applyPerDay() } : { applied: { today: 0, total: 0 }, perDay: 0 });

export function OPTIONS() {
  return preflight();
}

export async function GET(req: Request, { params }: Ctx) {
  const { op } = await params;
  return withExtensionKey(req, NEEDS[op] ?? null, async (who) => {
    const q = new URL(req.url).searchParams;
    const d = desk();
    if (op === "me") {
      const v = d.values();
      return json({
        name: v.full_name || currentTenant()?.name || "",
        email: v.email || currentTenant()?.email || "",
        ...people(who),
        latest: manifest.version,
        gemini: aiReady(), // "an AI can write" (the name older extensions read)
        claude: claudeReady(),
        resume: Boolean(d.resume(null)),
        resumes: inJobs() ? sayResumes() : null,
        unconfirmed: unconfirmedAttempts().length,
        ...counts(),
      });
    }
    if (op === "search") return json({ jobs: d.search(q.get("q") ?? "") });
    if (op === "unconfirmed") {
      return json({ list: unconfirmedAttempts().flatMap((a) => (d.job(a.job_id) ? [{ job: d.job(a.job_id), at: a.started_at, host: a.host, signs: a.evidence?.signs ?? [] }] : [])) });
    }
    if (op === "daily") {
      // "Apply every day": the extension asks now and then; it starts the list once a day, from your hour
      const s = getSettings();
      if (!inJobs() || !s.apply_daily) return json({ on: false });
      const jobs = toApply().filter((i) => i.fills === "list").map((i) => ({ job: i.id, url: i.apply, title: i.title, company: i.company }));
      return json({ on: true, day: applyToday().day, hour: s.apply_daily_hour, submit: s.auto_submit && who.permissions.includes("submit"), jobs });
    }
    if (op === "resume") {
      const job = idOf(q.get("job"));
      if (job && !d.job(job)) return json({ error: "Job not found." }, 404);
      // a form being filled is a listing you've chosen: its own version first, where you want one
      if (job && tailorSettings().auto) {
        const kind = d.kind === "jobs" ? "job" : "work";
        const done = await inTime(tailorQueued(kind, job).then((why) => ({ why })));
        const file = pickFor(kind, job);
        if (!done) return json({ error: "Your tailored resume is still being made. In a minute, choose Fill again.", code: "making" }, 503);
        if (file.use === "wait") return json({ error: `No file was attached: ${file.why}`, code: "untailored" }, 409);
      }
      const pick = d.resume(job);
      if (!pick) return json({ error: d.kind === "jobs" ? "No résumé yet. Upload one on the Best fit page." : "This workspace has no PDF yet. Add one in its Settings." }, 404);
      return withCors(
        new Response(new Uint8Array(pick.bytes), {
          headers: {
            "Content-Type": "application/pdf",
            "Cache-Control": "no-store",
            "X-Resume-Filename": encodeURIComponent(pick.filename),
            "X-Resume-Label": encodeURIComponent(pick.label),
            "X-Resume-Job": String(job ?? ""), // …and for which listing
            "X-ColdDoor-Workspace": String(who.workspace), // so the extension can tell whose file it is before attaching it
            "Access-Control-Expose-Headers": "X-Resume-Filename, X-Resume-Label, X-Resume-Job, X-ColdDoor-Workspace",
          },
        }),
      );
    }
    return json({ error: "Unknown request" }, 404);
  });
}

const people = (c: Caller) => ({ who: c.who, workspace: c.workspace, workspaces: c.workspaces, permissions: c.permissions, renew: c.renew });

export async function POST(req: Request, { params }: Ctx) {
  const { op } = await params;
  if (op === "connect") {
    const b = await body(req, 2_000).catch(() => ({}) as Record<string, unknown>);
    const made = redeemCode(b.code, b.browser, req);
    return made ? json(made) : json({ error: "That code has been used or has run out. Press Connect in ColdDoor → Settings → Browser extension for a new one.", code: "code-ended" }, 401);
  }
  return withExtensionKey(req, NEEDS[op] ?? null, async (who) => {
    let b: Record<string, unknown>;
    try {
      b = await body(req, op === "answers" || op === "claim" || op === "save-answers" ? 80_000 : 20_000); // a long form's questions and options
    } catch (e) {
      return json({ error: (e as Error).message }, 413);
    }
    const d = desk();
    if (op === "renew") return json(who.rotate());
    if (op === "leave") {
      who.leave();
      return json({ ok: true });
    }
    if (op === "context") {
      const urls = (Array.isArray(b.urls) ? b.urls : []).filter((u): u is string => typeof u === "string" && u.length < 2000).slice(0, 8);
      const title = typeof b.title === "string" ? b.title.slice(0, 300) : "";
      const chosen = idOf(b.job);
      const m = chosen ? { job: d.job(chosen), candidates: [], how: "chosen" as const } : d.match(urls, title);
      const id = m.job?.id ?? null;
      const resume = who.permissions.includes("files") ? d.resume(id) : null;
      const letter = id ? d.letter(id) : { kit: null, note: null };
      const mine = saved(m.job?.company ?? null);
      const last = id ? lastAttempt(id) : null;
      const s = getSettings();
      return json({
        values: d.values(),
        job: m.job,
        candidates: m.candidates,
        how: m.how,
        kit: letter.kit,
        kitNote: letter.note,
        history: id ? d.history(id) : null,
        attempt: last && last.state !== "failed" ? { state: last.state === "pressed" ? "unknown" : last.state, at: last.started_at } : null,
        saved: mine.fill,
        suggest: mine.suggest, // may have changed, or was said to another company: offered, never filled
        site: siteOf(urls),
        autoConsent: s.auto_consent, // "choose for me": privacy boxes, "I confirm", "prefer not to say"
        claudeForms: s.forms_by_claude && claudeConnected(),
        gemini: aiReady() && who.permissions.includes("ai"), // "an AI can write" (the name older extensions read)
        claude: claudeReady() && who.permissions.includes("ai"),
        aiAnswers: s.ai_form_answers && who.permissions.includes("ai") && canAsk(),
        resume: resume ? { filename: resume.filename, label: resume.label } : null,
        resumes: inJobs() ? sayResumes() : null,
        ...people(who),
        ...counts(),
      });
    }
    if (op === "kit") {
      const id = idOf(b.job);
      if (!id || !d.job(id)) return json({ error: "Pick the job first." }, 400);
      try {
        const kit = await inTime(d.write(id, b.fresh === true));
        return kit ? json({ kit }) : json({ error: STILL_WRITING }, 503);
      } catch (e) {
        return json({ error: (e as Error).message || "Gemini couldn't write it just now. Try again in a minute." }, 502);
      }
    }
    if (op === "answers") {
      const id = idOf(b.job);
      if (id && !d.job(id)) return json({ error: "Job not found." }, 404);
      const questions = cleanQuestions(b.questions);
      if (!questions.length) return json({ answers: {} });
      const ai = getSettings().ai_form_answers && who.permissions.includes("ai");
      try {
        const out = await inTime(answerForm(d.form(id), questions, { fresh: b.fresh === true, ai }));
        return out ? json({ ...out, ...(!ai && { off: true }) }) : json({ error: STILL_WRITING }, 503);
      } catch (e) {
        return json({ error: (e as Error).message || "The AI couldn't answer just now. Try again in a minute." }, 502);
      }
    }
    if (op === "claim") {
      // before Submit is pressed: may it go, and what goes out (kept as your record)
      const id = idOf(b.job);
      if (!id || !d.job(id)) return json({ error: "Pick the job first." }, 400);
      const host = str(b.host, 120);
      const site = host ? siteOf([`https://${host}/`]) : null;
      // an extension from before 1.4.0 doesn't say which site it's on, so nobody can tell whether it may
      if (!site && b.auto === true) return json({ ok: false, code: "not-here", why: "Not submitted by itself: update the ColdDoor extension first (Settings → Browser extension). You can still press Submit yourself." });
      if (site && !mayDo(site, b.auto === true ? "submit" : "press")) return json({ ok: false, code: "not-here", why: site.why });
      const answers = (Array.isArray(b.answers) ? b.answers : []).slice(0, 60).flatMap((a) => {
        const o = (a && typeof a === "object" ? a : {}) as Record<string, unknown>;
        return typeof o.label === "string" && typeof o.answer === "string" ? [{ label: o.label.slice(0, 700), answer: o.answer.slice(0, 5000) }] : [];
      });
      return json(d.claim(id, { auto: b.auto === true, answers, by: str(b.by, 40), host, resume: str(b.resume, 120), again: b.again === true }));
    }
    if (op === "settle") {
      const id = idOf(b.job);
      if (!id || !d.job(id)) return json({ error: "Pick the job first." }, 400);
      const result = b.result === "submitted" || b.result === "unknown" ? b.result : "not-sent";
      const attempt = idOf(b.attempt);
      const state = d.settle(id, { result, proof: str(b.proof, 300), evidence: b.evidence, attempt: attempt && lastAttempt(id)?.id === attempt ? attempt : null });
      return json({ ok: true, state, ...counts() });
    }
    if (op === "confirm") {
      const id = idOf(b.job);
      if (!id || !d.job(id)) return json({ error: "Pick the job first." }, 400);
      d.byHand(id, b.arrived === true);
      return json({ ok: true, ...counts() });
    }
    if (op === "save-answers") {
      // what you typed for a form's questions, kept for the next forms (consent and legal ones never are)
      const list = (Array.isArray(b.answers) ? b.answers : []).slice(0, 40);
      const id = idOf(b.job);
      const company = (id ? d.job(id)?.company : null) ?? str(b.company, 120);
      const version = profileVersion();
      let kept = 0;
      for (const a of list) {
        const o = (a && typeof a === "object" ? a : {}) as Record<string, unknown>;
        if (typeof o.question !== "string" || typeof o.value !== "string") continue;
        // "how many years of Java?": what you say goes into your skills, for every wording of it
        if (o.value.trim() && learnTime(o.question, o.value)) kept++;
        else if (saveAnswer(o.question.slice(0, 500), o.value.slice(0, 5000), { company, type: str(o.type, 20), version })) kept++;
      }
      const mine = saved(company ?? null);
      return json({ kept, saved: mine.fill, suggest: mine.suggest });
    }
    if (op === "next") {
      if (!inJobs()) return json({ job: null, ...counts() });
      const skip = (Array.isArray(b.skip) ? b.skip : []).map(idOf).filter((n): n is number => n !== null).slice(0, 200);
      const item = nextOnApplyList(skip);
      const job = item ? d.job(item.id) : null;
      return json(item && job ? { job, url: item.apply, ...counts() } : { job: null, ...counts() });
    }
    if (op === "applied") {
      const id = idOf(b.job);
      if (!id || !d.job(id)) return json({ error: "Pick the job first." }, 400);
      return json({ mark: d.mark(id, b.applied !== false), ...counts() });
    }
    return json({ error: "Unknown request" }, 404);
  });
}
