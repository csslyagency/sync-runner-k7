// Settings, the ColdDoor API, and one fill from start to finish. Used by the background worker
// (popup clicks, the keyboard shortcut) and the options page.
import { colddoorPage, colddoorPanel } from "./fill.js";

export const DEFAULT_SERVER = "https://colddoor.vercel.app";

export async function getConfig() {
  const { server, key } = await chrome.storage.local.get(["server", "key"]);
  return { server: (server || DEFAULT_SERVER).replace(/\/+$/, ""), key: key || "" };
}

export async function setConfig(next) {
  await chrome.storage.local.set(next);
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** Calls ColdDoor with your extension key. */
export async function api(path, { method = "GET", body, raw = false, config } = {}) {
  const { server, key } = config ?? (await getConfig());
  if (!key) throw new ApiError("Connect the extension first: paste your key from ColdDoor → Settings → Browser extension.", 401);
  let res;
  try {
    res = await fetch(`${server}/api/ext/${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new ApiError(`Couldn't reach ColdDoor at ${server}. Check your connection.`, 0);
  }
  if (raw && res.ok) return res;
  let data = null;
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) throw new ApiError(data?.error || `ColdDoor answered ${res.status}.`, res.status);
  return data;
}

const fillable = (url) => /^https?:/i.test(url || "") && !/^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com)/i.test(url);

/** Runs a function in every frame of the tab we're allowed into (the form is often in an iframe). */
async function inFrames(tabId, func, args) {
  try {
    return await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func, args, world: "ISOLATED" });
  } catch {
    // a frame we may not enter can fail the whole call: fall back to the page itself
    return chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, func, args, world: "ISOLATED" });
  }
}

async function panel(tabId, summary) {
  try {
    await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, func: colddoorPanel, args: [summary] });
  } catch {}
}

/** Looks at the page: which frames have form fields, and which ColdDoor job it is. */
export async function lookAt(tab, jobId) {
  if (!fillable(tab?.url)) return { error: "Open a job application page, then click the ColdDoor icon." };
  const scans = (await inFrames(tab.id, colddoorPage, ["scan"])).map((r) => r.result).filter(Boolean);
  const top = scans.find((s) => s.top) ?? scans[0];
  const urls = [tab.url, ...scans.map((s) => s.url)];
  const title = [top?.heading, tab.title].filter(Boolean).join(" | ");
  const ctx = await api("context", { method: "POST", body: { urls, title, job: jobId ?? undefined } });
  const fields = scans.reduce((n, s) => n + s.fields, 0);
  const resumeInputs = scans.reduce((n, s) => n + s.resumeInputs, 0);
  const askable = scans.reduce((n, s) => n + (s.askable ?? 0), 0);
  return { ctx, fields, resumeInputs, askable, needsKit: scans.some((s) => s.needsKit) };
}

/** Whether the page has a form yet, without asking ColdDoor (for filling as soon as it appears). */
export async function scanTab(tab) {
  if (!fillable(tab?.url)) return null;
  const scans = (await inFrames(tab.id, colddoorPage, ["scan"])).map((r) => r.result).filter(Boolean);
  return {
    fields: scans.reduce((n, s) => n + s.fields, 0),
    resumeInputs: scans.reduce((n, s) => n + s.resumeInputs, 0),
    askable: scans.reduce((n, s) => n + (s.askable ?? 0), 0),
  };
}

async function resumeBase64(jobId) {
  const res = await api(`resume${jobId ? `?job=${jobId}` : ""}`, { raw: true });
  const buf = new Uint8Array(await res.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return {
    base64: btoa(bin),
    filename: decodeURIComponent(res.headers.get("X-Resume-Filename") || "Resume.pdf"),
    label: decodeURIComponent(res.headers.get("X-Resume-Label") || "Résumé"),
  };
}

const sum = (reports) => ({
  filled: reports.reduce((n, r) => n + r.filled.length, 0),
  check: reports.flatMap((r) => r.check),
  ai: reports.flatMap((r) => r.ai ?? []),
  resume: reports.find((r) => r.resume === "attached")?.resume ?? reports.find((r) => r.resume === "failed")?.resume ?? reports.find((r) => r.resume === "kept")?.resume ?? "none",
  kept: reports.reduce((n, r) => n + r.kept, 0),
});

/**
 * One fill: look at the page, get your details and the right résumé, fill every frame, then (if the
 * form asks for a cover letter or "why us") get the job's apply kit and fill those too, then (if
 * it's switched on in ColdDoor) have the AI answer the form's own questions in one go. Progress is
 * shown in the page's corner box, so it carries on if the popup closes. Nothing is submitted.
 */
export async function fillTab(tab, { jobId, profileOnly = false, onStep } = {}) {
  const step = (s) => onStep?.(s);
  const look = await lookAt(tab, profileOnly ? undefined : jobId);
  if (look.error) return look;
  const { ctx } = look;
  const job = profileOnly ? null : ctx.job;
  if (!look.fields && !look.resumeInputs && !look.askable) {
    return { error: "No application form on this page yet. Open the Apply step (the page with the form), then try again.", ctx };
  }
  step("Filling the form…");
  await panel(tab.id, { job, busy: "Filling the form…" });

  let resume = null;
  let resumeNote = null;
  if (look.resumeInputs && ctx.resume) {
    try {
      resume = await resumeBase64(job?.id);
    } catch (e) {
      resumeNote = e.message;
    }
  }
  // cover letter, "why us", short pitch come from the job's apply kit (Gemini writes it once per job)
  const KIT = ["cover_letter", "why_company", "pitch"];
  const kitLater = Boolean(look.needsKit && job && (ctx.kit || ctx.gemini));
  const kitWhy = !job ? "Pick the job in the ColdDoor popup to have it written" : "Connect Gemini in ColdDoor → Settings to have it written";
  const ask = Boolean(ctx.aiAnswers); // the form's own questions go to the AI (ColdDoor → Settings → Browser extension)
  const first = (await inFrames(tab.id, colddoorPage, ["fill", { values: ctx.values, resume, kitLater, kitWhy, ask }])).map((r) => r.result).filter(Boolean);
  let result = sum(first);
  const questions = first.flatMap((r) => r.questions ?? []);

  let kitNote = null;
  if (kitLater) {
    let kit = ctx.kit;
    if (!kit) {
      step("Writing your cover letter and answers (about 15 seconds)…");
      await panel(tab.id, { job, filled: result.filled, resume: result.resume, check: result.check, busy: "Writing your cover letter and answers with Gemini (about 15 seconds)…" });
      try {
        kit = (await api("kit", { method: "POST", body: { job: job.id } })).kit;
      } catch (e) {
        kitNote = `Cover letter not written: ${e.message}`;
      }
    }
    const payload = kit
      ? { values: { cover_letter: kit.cover_letter, why_company: kit.why_company, pitch: kit.pitch }, only: KIT }
      : { values: {}, only: KIT, flagMissing: true, kitWhy: "Gemini couldn't write it: write it yourself" };
    const second = sum((await inFrames(tab.id, colddoorPage, ["fill", payload])).map((r) => r.result).filter(Boolean));
    result = { ...result, filled: result.filled + second.filled, check: [...result.check, ...second.check] };
  } else if (look.needsKit && job) kitNote = "Connect Gemini in ColdDoor → Settings to have the cover letter and answers written for you.";
  else if (look.needsKit) kitNote = "Pick the job in the ColdDoor popup to have its cover letter written.";

  if (kitNote && result.check.some((c) => c.why === kitWhy)) kitNote = null; // the list already says why

  // the form's own questions: one AI call for all of them (answers are saved per job in ColdDoor)
  let by = null;
  let aiNote = null;
  if (questions.length) {
    const n = questions.length;
    step(`Answering ${n} of the form's questions…`);
    await panel(tab.id, { job, filled: result.filled, resume: result.resume, check: result.check, busy: `Writing answers to ${n} of the form's question${n === 1 ? "" : "s"} (about 15 seconds)…` });
    let answers = {};
    let error = null;
    try {
      const r = await api("answers", { method: "POST", body: { job: job?.id, questions } });
      answers = r.answers ?? {};
      by = r.by ?? null;
    } catch (e) {
      error = e.message || "no answer";
      aiNote = `The AI couldn't answer the form's questions: ${error}`;
    }
    const third = sum((await inFrames(tab.id, colddoorPage, ["answer", { answers, error: error ? error.slice(0, 120) : null }])).map((r) => r.result).filter(Boolean));
    result = { ...result, kept: result.kept + third.kept, check: [...result.check, ...third.check], ai: third.ai };
    if (error && third.check.length) aiNote = null; // each question already says why
  }

  const note = [resumeNote && `Résumé: ${resumeNote}`, kitNote, aiNote].filter(Boolean).join(" ") || null;
  const summary = { job, ...result, by, resumeWanted: Boolean(ctx.resume), note, done: true, applied: Boolean(job?.mark && job.mark !== "saved") };
  await panel(tab.id, summary);
  return { ...summary, ctx };
}

export async function closePanel(tabId) {
  await panel(tabId, null);
}

// ------------------------------------------------------------ opening jobs that fill themselves

/** Tabs waiting to be filled when their page loads: {tabId: {job, at}} (only for this browser session). */
export async function pendingFills() {
  const { pending = {} } = await chrome.storage.session.get("pending");
  return pending;
}

/** Fill this tab for that job when its page (or its Apply step) loads, for the next 20 minutes. */
export async function expectFill(tabId, jobId) {
  const pending = await pendingFills();
  pending[tabId] = { job: jobId, at: Date.now() };
  await chrome.storage.session.set({ pending });
}

export async function forgetFill(tabId) {
  const pending = await pendingFills();
  if (!(tabId in pending)) return;
  delete pending[tabId];
  await chrome.storage.session.set({ pending });
}

/**
 * Opens the next role on today's apply list in this tab (Dashboard order, roles you skipped with
 * Next left out), and fills it when it loads. You still check the form and press Submit there.
 */
export async function openNextJob(tabId, currentJob) {
  const { opened = [] } = await chrome.storage.session.get("opened");
  const skip = [...new Set([currentJob, ...opened].filter(Boolean))].slice(-150);
  const r = await api("next", { method: "POST", body: { skip } });
  if (!r.job || !r.url) return { job: null, message: "That's everything on today's list. Add more on ColdDoor's Dashboard." };
  await chrome.storage.session.set({ opened: [...skip, r.job.id].slice(-150) });
  await expectFill(tabId, r.job.id);
  await chrome.tabs.update(tabId, { url: r.url });
  return { job: r.job };
}

/** Shows a problem in the page's corner box (for the keyboard shortcut, which has no popup). */
export async function showProblem(tabId, message) {
  await panel(tabId, { error: message });
}

/** Shows a note (not a problem) in the page's corner box. */
export async function showNote(tabId, message) {
  await panel(tabId, { busy: message });
}
