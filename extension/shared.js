// Settings, the ColdDoor API, and one fill from start to finish. Used by the background worker
// (popup clicks, the keyboard shortcut) and the options page.
import { colddoorPage } from "./form.js";
import { colddoorPanel } from "./panel.js";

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
export async function inFrames(tabId, func, args) {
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
  return { ctx, pageTitle: title, fields, resumeInputs, askable, needsKit: scans.some((s) => s.needsKit), autofillBox: scans.some((s) => s.autofillBox), captcha: scans.some((s) => s.captcha) };
}

/** Whether the page has a form yet, without asking ColdDoor (for filling as soon as it appears). */
export async function scanTab(tab) {
  if (!fillable(tab?.url)) return null;
  const scans = (await inFrames(tab.id, colddoorPage, ["scan"])).map((r) => r.result).filter(Boolean);
  return {
    fields: scans.reduce((n, s) => n + s.fields, 0),
    resumeInputs: scans.reduce((n, s) => n + s.resumeInputs, 0),
    askable: scans.reduce((n, s) => n + (s.askable ?? 0), 0),
    answered: scans.reduce((n, s) => n + (s.answered ?? 0), 0),
    captcha: scans.some((s) => s.captcha),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** After a site reads your résumé to fill its form: wait until it has stopped filling (10 s at most). */
async function settled(tab) {
  let last = -1;
  let same = 0;
  for (let i = 0; i < 14 && same < 3; i++) {
    await sleep(700);
    const n = (await scanTab(tab).catch(() => null))?.answered ?? last;
    same = n === last ? same + 1 : 0;
    last = n;
  }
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
  missing: reports.flatMap((r) => r.missing ?? []),
  check: reports.flatMap((r) => r.check ?? []),
  ai: reports.flatMap((r) => r.ai ?? []),
  ticked: reports.flatMap((r) => r.ticked ?? []),
  questions: reports.flatMap((r) => r.questions ?? []),
  idNumber: reports.some((r) => r.idNumber),
  resume: reports.find((r) => r.resume === "attached")?.resume ?? reports.find((r) => r.resume === "failed")?.resume ?? reports.find((r) => r.resume === "kept")?.resume ?? "none",
  kept: reports.reduce((n, r) => n + (r.kept ?? 0), 0),
});
/**
 * A page that shows its own pop-up message (Keka does when it can't read a résumé) stops everything
 * on it until the message is closed: wait that long at most, then say so and go on with the next job.
 */
const PAGE_WAIT_MS = 100_000;
const inTime = (job, ms = PAGE_WAIT_MS) => {
  let timer;
  const late = new Promise((_, no) => {
    timer = setTimeout(() => no(new Error("The page stopped answering. It may be showing a message: open that tab, close the message, then use the ColdDoor icon there.")), ms);
  });
  return Promise.race([job, late]).finally(() => clearTimeout(timer));
};
const run = async (tab, mode, payload) => (await inTime(inFrames(tab.id, colddoorPage, [mode, payload]))).map((r) => r.result).filter(Boolean);

/**
 * Asks ColdDoor for something the AI writes. ColdDoor answers within 26 seconds; when the AI needs
 * longer it says so (503) and finishes on its own, so asking again a little later gets the result.
 */
async function written(path, body, { tries = 4, wait = 7000, onWait } = {}) {
  for (let i = 0; ; i++) {
    try {
      return await api(path, { method: "POST", body });
    } catch (e) {
      if (e.status !== 503 || i >= tries - 1) throw e;
      onWait?.(i);
      await sleep(wait);
    }
  }
}

/**
 * One fill: look at the page, fill what ColdDoor knows for sure, have the AI answer everything else in
 * one go (Claude or Gemini, as chosen in ColdDoor), then the questions that only appear once others are
 * answered, then the résumé. Progress shows in the page's corner box, so it carries on if the popup
 * closes. Nothing is submitted here.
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
  const writer = ctx.claudeForms ? "Claude" : ctx.gemini ? "the AI" : "ColdDoor";
  const show = (busy, r = {}) => panel(tab.id, { job, filled: r.filled, resume: r.resume, check: r.check, busy });
  step("Filling the form…");
  await show("Filling the form…");

  let resume = null;
  let resumeNote = null;
  if (look.resumeInputs && ctx.resume) {
    try {
      resume = await resumeBase64(job?.id);
    } catch (e) {
      resumeNote = e.message;
    }
  }
  // "Upload your resume and we'll fill the form" is the only résumé box: it goes first, and the rest
  // is filled once the site has read it (what the site filled in stays)
  let resumeDone = "none";
  if (resume && look.autofillBox) {
    step("Attaching your résumé…");
    await show("Attaching your résumé, and letting the site read it…");
    resumeDone = sum(await run(tab, "attach", { resume, first: true })).resume;
    if (resumeDone === "attached") await settled(tab);
  }
  const kitLater = Boolean(look.needsKit && job && (ctx.kit || ctx.gemini || ctx.claudeForms));
  const kitWhy = !job ? "Pick the job in the ColdDoor popup to have it written" : "Connect Gemini or Claude in ColdDoor → Settings to have it written";
  const ask = Boolean(ctx.aiAnswers); // the form's own questions go to the AI (ColdDoor → Settings → Browser extension)
  const base = { values: ctx.values, saved: ctx.saved ?? [], choose: ctx.autoConsent === true, kitLater, kitWhy, ask };
  const all = { filled: 0, missing: [], check: [], ai: [], ticked: [], kept: 0, idNumber: false };
  const merge = (r) => {
    all.filled += r.filled;
    all.missing.push(...r.missing);
    all.check.push(...r.check);
    all.ai.push(...r.ai);
    all.ticked.push(...r.ticked);
    all.kept += r.kept;
    all.idNumber ||= r.idNumber;
  };
  let by = null;
  let aiNote = null;
  let kitNote = null;
  // the cover letter is written alongside the first answers (Claude or Gemini, once per job)
  const kitJob = kitLater && !ctx.kit ? written("kit", { job: job.id }, { tries: 3 }).then((r) => r.kit, (e) => ((kitNote = `Cover letter not written: ${e.message}`), null)) : Promise.resolve(ctx.kit ?? null);
  for (let round = 0; round < 3; round++) {
    const r = sum(await run(tab, "fill", { ...base, again: round > 0 }));
    merge(r);
    if (!r.questions.length) break;
    const n = r.questions.length;
    step(`Answering ${n} of the form's questions…`);
    await show(`${writer === "ColdDoor" ? "The AI" : writer} is answering ${n} of the form's question${n === 1 ? "" : "s"} (about 15 seconds)…`, { filled: all.filled, check: all.check });
    let answers = {};
    let basis = {};
    let error = null;
    try {
      const a = await written("answers", { job: job?.id, questions: r.questions }, { onWait: () => void show("Still writing the answers, a few more seconds…", { filled: all.filled, check: all.check }) });
      answers = a.answers ?? {};
      basis = a.basis ?? {};
      by = a.by ?? by;
    } catch (e) {
      error = e.message || "no answer";
      aiNote = `The AI couldn't answer the form's questions: ${error}`;
    }
    const t = sum(await run(tab, "answer", { answers, basis, error: error ? error.slice(0, 120) : null, values: ctx.values }));
    merge(t);
    // each question in the list says why, but one you can type into here shows as a box without it
    if (error && t.check.length && !t.missing.some((m) => m.required)) aiNote = null;
    if (error) break;
  }
  if (kitLater) {
    const kit = await kitJob;
    const k = sum(await run(tab, "fill", kit ? { values: { cover_letter: kit.cover_letter }, only: ["cover_letter"] } : { values: {}, only: ["cover_letter"], flagMissing: true, kitWhy: "It couldn't be written: write it yourself" }));
    merge(k);
  } else if (look.needsKit) kitNote = job ? "Connect Gemini or Claude in ColdDoor → Settings to have the cover letter written for you." : "Pick the job in the ColdDoor popup to have its cover letter written.";
  if (kitNote && all.check.some((c) => c.why === kitWhy)) kitNote = null; // the list already says why
  // the résumé last: the page has had time to get ready for uploads
  if (resume && resumeDone !== "attached") {
    step("Attaching your résumé…");
    resumeDone = sum(await run(tab, "attach", { resume })).resume;
  }

  const note = [resumeNote && `Résumé: ${resumeNote}`, resumeDone === "failed" && "The résumé didn't go in: drop it into its box yourself.", kitNote, aiNote].filter(Boolean).join(" ") || null;
  const seen = new Set();
  const answered = new Set(all.ai.map((x) => x.label));
  const missing = all.missing.filter((m) => !seen.has(m.id) && seen.add(m.id) && !(answered.has(m.label) && !m.suggested));
  const checkSeen = new Set();
  const check = all.check.filter((c) => !checkSeen.has(`${c.label}|${c.why}`) && checkSeen.add(`${c.label}|${c.why}`) && (missing.some((m) => m.label === c.label) || !answered.has(c.label)));
  const summary = { job, filled: all.filled, missing, check, ai: all.ai, kept: all.kept, resume: resumeDone, captcha: look.captcha, resumeBox: Boolean(look.resumeInputs), pageTitle: look.pageTitle, ticked: all.ticked, idNumber: all.idNumber, by, resumeWanted: Boolean(ctx.resume), note, done: true, applied: Boolean(job?.mark && job.mark !== "saved") };
  await panel(tab.id, summary);
  await keepSummary(tab.id, summary);
  return { ...summary, ctx };
}

// ------------------------------------------------------------ what you type for the missing ones

/** The last fill of each tab, so typing answers (in the page's box or in ColdDoor) can carry on from it. */
async function keepSummary(tabId, summary) {
  const { summaries = {} } = await chrome.storage.session.get("summaries");
  const { ctx: _ctx, ...s } = summary;
  summaries[tabId] = s;
  const ids = Object.keys(summaries);
  for (const id of ids.slice(0, Math.max(0, ids.length - 40))) delete summaries[id];
  await chrome.storage.session.set({ summaries });
}
export async function summaryOf(tabId) {
  return (await chrome.storage.session.get("summaries")).summaries?.[tabId] ?? null;
}

/**
 * Puts what you typed into the form, ticks the consent boxes you ticked (for this form only) and,
 * if you left "remember" on, keeps the typed answers in ColdDoor for the next forms.
 */
export async function setMissing(tab, { answers = [], keep = true }) {
  const typed = answers.filter((a) => a.type !== "consent" && String(a.value ?? "").trim());
  const ticks = answers.filter((a) => a.type === "consent" && a.value).map((a) => a.id);
  let note = null;
  if (keep && typed.length) {
    try {
      await api("save-answers", { method: "POST", body: { answers: typed.map(({ question, value }) => ({ question, value: String(value) })) } });
    } catch (e) {
      note = `Not remembered: ${e.message}`;
    }
  }
  const reports = [
    ...(typed.length ? await inFrames(tab.id, colddoorPage, ["set", { answers: Object.fromEntries(typed.map((a) => [a.id, String(a.value)])) }]) : []),
    ...(ticks.length ? await inFrames(tab.id, colddoorPage, ["tick", { ids: ticks }]) : []),
  ].map((r) => r.result).filter(Boolean);
  const done = new Set(reports.flatMap((r) => r.done ?? []));
  const failed = reports.flatMap((r) => r.failed ?? []).length;
  const before = (await summaryOf(tab.id)) ?? { missing: [], filled: 0, check: [] };
  const missing = before.missing.filter((m) => !done.has(m.id));
  const stillLabels = new Set(missing.map((m) => m.label));
  const summary = { ...before, missing, filled: before.filled + done.size, check: before.check.filter((c) => stillLabels.has(c.label) || !before.missing.some((m) => m.label === c.label)), note: note ?? before.note, done: true };
  await panel(tab.id, summary);
  await keepSummary(tab.id, summary);
  return { ...summary, failed };
}

// ------------------------------------------------------------ Submit, when you press it in ColdDoor

/** The frame that holds the application form (it's often inside another page). */
async function formFrame(tabId) {
  const scans = (await inFrames(tabId, colddoorPage, ["scan"])).filter((r) => r.result);
  scans.sort((a, b) => b.result.fields + b.result.resumeInputs - (a.result.fields + a.result.resumeInputs));
  return scans[0] && scans[0].result.fields + scans[0].result.resumeInputs + scans[0].result.answered > 0 ? scans[0].frameId : null;
}
const oneFrame = async (tabId, frameId, args) =>
  (await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, func: colddoorPage, args, world: "ISOLATED" }))[0]?.result ?? null;

/**
 * Presses the form's own Submit once, for one application: because you pressed Submit for it in
 * ColdDoor, or by itself when you switched that on. Nothing required may be empty and no CAPTCHA may
 * wait. Then watches (up to 25 s) for the site to confirm it. Anything else (an error, another step,
 * a sign-in, a CAPTCHA that shows up now) comes back to you. `pressed`: something may have gone out.
 */
export async function submitTab(tab) {
  const frameId = await formFrame(tab.id);
  if (frameId === null) return { state: "no-form", message: "There's no form on that page any more. Open the page and check." };
  const before = await oneFrame(tab.id, frameId, ["check"]);
  const r = await oneFrame(tab.id, frameId, ["submit"]);
  if (!r) return { state: "failed", message: "Couldn't press Submit there. Open the page and submit it yourself." };
  if (r.state === "missing") return { state: "missing", missing: r.missing, message: `Still empty: ${r.empty.slice(0, 5).join(", ")}` };
  if (r.state !== "clicked") {
    const why = {
      captcha: "This form has a CAPTCHA. Open the page, solve it and press Submit there.",
      steps: "This form has more steps. Open the page to carry on (the ColdDoor icon fills each step).",
      "no-button": "Couldn't find the Submit button. Open the page and submit it yourself.",
      disabled: "The site's Submit button is switched off (it's waiting for something). Open the page to see what.",
    }[r.state];
    return { state: r.state, message: why ?? "Open the page and submit it yourself." };
  }
  for (let i = 0; i < 25; i++) {
    await sleep(1000);
    const now = (await inFrames(tab.id, colddoorPage, ["check"]).catch(() => [])).map((x) => x.result).filter(Boolean);
    if (!now.length) continue; // the page is changing
    const scan = await scanTab(await chrome.tabs.get(tab.id)).catch(() => null);
    const formGone = scan && !scan.fields && !scan.resumeInputs;
    if (now.some((c) => c.confirmed) && (!before?.confirmed || formGone)) return { state: "submitted", pressed: true, button: r.button, proof: now.find((c) => c.proof)?.proof ?? null };
    if (i < 2) continue;
    const wrong = now.flatMap((c) => [...c.invalid.map((l) => `${l}`), ...c.errors]);
    if (wrong.length) return { state: "errors", pressed: true, message: `The site asks to fix: ${[...new Set(wrong)].slice(0, 4).join("; ")}` };
    if (now.some((c) => c.captcha)) return { state: "captcha", pressed: true, message: "The site wants a CAPTCHA solved. Open the page to finish." };
    if (now.some((c) => c.signIn) && formGone) return { state: "sign-in", pressed: true, message: "The site wants you to sign in. Open the page to finish." };
  }
  return { state: "unsure", pressed: true, message: "Pressed Submit, but the site didn't say it went through. Open the page to check." };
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
