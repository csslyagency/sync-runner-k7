// Settings, the ColdDoor API, and one fill from start to finish. Used by the background worker
// (popup clicks, the keyboard shortcut) and the options page.
import { colddoorDialogs } from "./dialogs.js";
import { colddoorPage } from "./form.js";
import { colddoorPanel } from "./panel.js";
import { colddoorWatch } from "./watch.js";
import { NOT_YET, RECEIVED } from "./received.js";
import { mayDo, siteForAll } from "./sites.js";
import { signsOf, verdict } from "./states.js";
import { saidAtFirst } from "./tabs.js";

export const DEFAULT_SERVER = "https://colddoor.vercel.app";
const REGULAR = { id: 0, name: "Regular Jobs", mode: null };
/** What stands for "it arrived", given to the page along with the question (form.js can't import). */
const WORDS = { received: RECEIVED.source, notYet: NOT_YET.source };

/** This browser's connection: its key, whose it is (a code, not a name), and what it may do and open. */
const CONNECTION = ["key", "who", "permissions", "workspaces", "workspace"];
export async function getConfig() {
  const c = await chrome.storage.local.get(["server", "ended", ...CONNECTION]);
  const workspaces = Array.isArray(c.workspaces) && c.workspaces.length ? c.workspaces : [REGULAR];
  return {
    server: (c.server || DEFAULT_SERVER).replace(/\/+$/, ""),
    key: c.key || "",
    who: c.who ?? null,
    permissions: c.permissions ?? null, // null: a connection from before permissions
    workspaces,
    workspace: workspaces.some((w) => w.id === c.workspace) ? c.workspace : workspaces[0].id,
    ended: c.ended ?? null, // why it isn't connected any more
  };
}

export async function setConfig(next) {
  await chrome.storage.local.set(next);
}

export async function forgetConnection(why = null) {
  await chrome.storage.local.remove(CONNECTION);
  await chrome.storage.local.set({ ended: why });
}

export class ApiError extends Error {
  constructor(message, status, code = null) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Calls ColdDoor with this browser's key, for one workspace (the one picked in the popup, unless said otherwise). */
export async function api(path, { method = "GET", body, raw = false, config, workspace } = {}) {
  const c = config ?? (await getConfig());
  if (!c.key && path !== "connect") throw new ApiError(c.ended || "Connect the extension first: ColdDoor → Settings → Browser extension → Connect.", 401, "not-connected");
  const at = workspace ?? c.workspace ?? 0;
  let res;
  try {
    res = await fetch(`${c.server}/api/ext/${path}`, {
      method,
      headers: {
        ...(c.key ? { Authorization: `Bearer ${c.key}`, "X-ColdDoor-Workspace": String(at) } : {}),
        "X-ColdDoor-Version": chrome.runtime.getManifest().version,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new ApiError(`Couldn't reach ColdDoor at ${c.server}. Check your connection.`, 0, "offline");
  }
  if (raw && res.ok) return res;
  let data = null;
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) {
    const e = new ApiError(data?.error || `ColdDoor answered ${res.status}.`, res.status, data?.code ?? null);
    if (!config) await refused(e, at);
    throw e;
  }
  if (!config && path !== "renew") await keepUp(data);
  return data;
}

/** ColdDoor said no: a key that ended is forgotten; a workspace that's gone is dropped from the list. */
async function refused(e, workspace) {
  if (e.code === "key-ended" || e.code === "account-closed") await forgetConnection(e.message);
  if (e.code === "workspace-gone" || e.code === "workspace-not-allowed") {
    const { workspaces } = await getConfig();
    const left = workspaces.filter((w) => w.id !== workspace);
    if (left.length) await setConfig({ workspaces: left, workspace: left[0].id });
  }
}

/** What ColdDoor says about this connection may have changed (you ticked something in Settings), and a week-old key is swapped. */
async function keepUp(data) {
  if (!data || !Array.isArray(data.workspaces) || !Array.isArray(data.permissions)) return;
  await setConfig({ who: data.who, permissions: data.permissions, workspaces: data.workspaces, ...(data.latest ? { latest: data.latest } : {}) });
  if (data.renew) void renewKey();
}
let renewing = null;
export function renewKey() {
  return (renewing ??= api("renew", { method: "POST" })
    .then((made) => made?.key && setConfig({ key: made.key }))
    .catch(() => undefined)
    .finally(() => (renewing = null)));
}

/** Swaps the code from ColdDoor's Settings for this browser's own key. An older key to the same place goes along, to be ended. */
export async function connect(server, code) {
  const was = await getConfig();
  const brave = Boolean(await navigator.brave?.isBrave?.().catch(() => false));
  const os = /Mac/.test(navigator.userAgent) ? "Mac" : /Windows/.test(navigator.userAgent) ? "Windows" : /CrOS/.test(navigator.userAgent) ? "Chromebook" : "Linux";
  const made = await api("connect", { method: "POST", body: { code, browser: `${brave ? "Brave" : /Edg\//.test(navigator.userAgent) ? "Edge" : "Chrome"} on ${os}` }, config: { server, key: was.server === server ? was.key : "", workspace: 0 } });
  await chrome.storage.local.remove(["ended", ...CONNECTION]);
  await setConfig({ server, key: made.key, who: made.who, permissions: made.permissions, workspaces: made.workspaces, workspace: made.workspaces[0]?.id ?? 0 });
  return made;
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

/** Holds the page's own pop-up messages back, reads what they said, or gives them back (dialogs.js). Never stops a fill. */
async function dialogs(tabId, mode) {
  try {
    const run = chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: colddoorDialogs, args: [mode], world: "MAIN" });
    return (await inTime(run, 10_000)).flatMap((r) => r.result ?? []);
  } catch {
    return [];
  }
}
const asSaid = (said) => said.map((x) => (x.kind === "alert" ? x.text : `asked “${x.text}”`));

async function panel(tabId, summary) {
  try {
    await inTime(chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, func: colddoorPanel, args: [summary] }), 10_000);
  } catch {}
}

/** Looks at the page: which frames have form fields, which ColdDoor job it is, and what the site allows. */
export async function lookAt(tab, { jobId, workspace } = {}) {
  if (!fillable(tab?.url)) return { error: "Open a job application page, then click the ColdDoor icon." };
  // on a site that doesn't allow tools nothing is read or changed: only its address says which job it is
  const scans = siteForAll([tab.url]).mode === "hand" ? [] : (await inTime(inFrames(tab.id, colddoorPage, ["scan"]), LOOK_MS)).map((r) => r.result).filter(Boolean);
  const top = scans.find((s) => s.top) ?? scans[0];
  const urls = [tab.url, ...scans.map((s) => s.url)];
  const title = [top?.heading, tab.title].filter(Boolean).join(" | ");
  const ctx = await api("context", { method: "POST", workspace, body: { urls, title, job: jobId ?? undefined } });
  const count = (k) => scans.reduce((n, s) => n + (s[k] ?? 0), 0);
  return {
    ctx,
    site: siteForAll(urls),
    workspace: ctx.workspace ?? workspace ?? 0,
    pageTitle: title,
    fields: count("fields"),
    resumeInputs: count("resumeInputs"),
    askable: count("askable"),
    needsKit: scans.some((s) => s.needsKit),
    autofillBox: scans.some((s) => s.autofillBox),
    captcha: scans.some((s) => s.captcha),
    account: isAccount(scans),
  };
}

/** A sign-in or sign-up page, and no frame of it holds an application form as well. */
const isAccount = (scans) => scans.some((s) => s.account) && !scans.some((s) => !s.account && (s.resumeInputs || s.fields > 2));
export const signInFirst = (url) => {
  const host = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "This site";
    }
  })();
  return `${host} shows its application only to people with an account there. Open the page and sign in yourself (ColdDoor never fills a sign-up form), then fill it again.`;
};

/** Whether the page has a form yet, without asking ColdDoor (for filling as soon as it appears). */
export async function scanTab(tab) {
  if (!fillable(tab?.url)) return null;
  const scans = (await inTime(inFrames(tab.id, colddoorPage, ["scan"]), LOOK_MS)).map((r) => r.result).filter(Boolean);
  return {
    reading: scans.some((s) => s.reading),
    fields: scans.reduce((n, s) => n + s.fields, 0),
    resumeInputs: scans.reduce((n, s) => n + s.resumeInputs, 0),
    askable: scans.reduce((n, s) => n + (s.askable ?? 0), 0),
    answered: scans.reduce((n, s) => n + (s.answered ?? 0), 0),
    captcha: scans.some((s) => s.captcha),
    account: isAccount(scans),
    steps: scans.some((s) => s.steps),
    submit: scans.some((s) => s.submit),
    step: scans.map((s) => s.step).filter(Boolean).join("||"),
    stepNow: scans.map((s) => s.stepNow).find(Boolean) ?? null,
    stepsAll: scans.map((s) => s.stepsAll).find(Boolean) ?? null,
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** After a site reads your résumé to fill its form: wait until it has stopped filling (10 s at most; 35 s while it says it's still reading). */
async function settled(tab) {
  let last = -1;
  let same = 0;
  for (let i = 0; i < 50 && same < 3; i++) {
    await sleep(700);
    const now = await scanTab(tab).catch(() => null);
    const n = now?.answered ?? last;
    same = n === last && !now?.reading ? same + 1 : 0;
    last = n;
    if (i >= 13 && !now?.reading) return;
  }
}

async function resumeBase64(jobId, workspace) {
  const ask = () => api(`resume${jobId ? `?job=${jobId}` : ""}`, { raw: true, workspace });
  let res;
  // one made for this very job can take a minute: ask again until it's there, a few times at most
  for (let i = 0; !res; i++) {
    try {
      res = await ask();
    } catch (e) {
      if (e.code !== "making" || i >= 4) throw e;
      await sleep(1500);
    }
  }
  // never another workspace's file: the server says whose it is
  const from = res.headers.get("X-ColdDoor-Workspace");
  if (from !== null && Number(from) !== workspace) throw new Error("the file that came belongs to another workspace.");
  // …nor one made for another job
  const made = res.headers.get("X-Resume-Job");
  if (made && Number(made) !== Number(jobId)) throw new Error("the file that came is for another job.");
  const buf = new Uint8Array(await res.arrayBuffer());
  if (String.fromCharCode(...buf.subarray(0, 5)) !== "%PDF-") throw new Error("the file that came isn't a PDF.");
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
  list: reports.flatMap((r) => r.list ?? []),
  resumeWhy: reports.map((r) => r.resumeWhy).find(Boolean) ?? null,
  resumeRequired: reports.map((r) => r.resumeRequired).find((x) => x !== undefined),
  resume: reports.find((r) => r.resume === "attached")?.resume ?? reports.find((r) => r.resume === "failed")?.resume ?? reports.find((r) => r.resume === "kept")?.resume ?? "none",
  kept: reports.reduce((n, r) => n + (r.kept ?? 0), 0),
});
/**
 * A page that shows its own pop-up message (Keka does when it can't read a résumé) stops everything
 * on it until the message is closed: wait that long at most, then say so and go on with the next job.
 */
const PAGE_WAIT_MS = 100_000;
const LOOK_MS = 20_000; // a look at the page takes a moment, unless a message stands in the way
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
async function written(path, body, { tries = 4, wait = 7000, onWait, workspace } = {}) {
  for (let i = 0; ; i++) {
    try {
      return await api(path, { method: "POST", body, workspace });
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
 *
 * how: "press" when you pressed Fill on this page, "list" when it fills by itself (opened from ColdDoor,
 * or your list in the background). Some sites allow only the first, and some neither (sites.js).
 */
const onIt = new Map(); // tab → the fill that's on it: a second one waits for the same result
export function fillTab(tab, o = {}) {
  const now = onIt.get(tab?.id);
  if (now) return now;
  const work = (async () => {
    await dialogs(tab.id, "hold");
    try {
      return await fillOnce(tab, o);
    } finally {
      await dialogs(tab.id, "release");
    }
  })().finally(() => onIt.delete(tab.id));
  onIt.set(tab.id, work);
  return work;
}
async function fillOnce(tab, { jobId, workspace, profileOnly = false, how = "press", onStep } = {}) {
  const step = (s) => onStep?.(s);
  const look = await lookAt(tab, { jobId: profileOnly ? undefined : jobId, workspace });
  if (look.error) return look;
  const { ctx, site } = look;
  const job = profileOnly ? null : ctx.job;
  if (!mayDo(site, how)) return { error: site.mode === "press" ? `On ${site.name}, open the form and press Fill in the ColdDoor popup yourself (or Alt+Shift+F).` : site.why, terms: true, site, ctx };
  const here = look.workspace;
  if (look.account) return { error: signInFirst(tab.url), signIn: true, site, ctx };
  if (!look.fields && !look.resumeInputs && !look.askable) {
    return { error: "No application form on this page yet. Open the Apply step (the page with the form), then try again.", ctx };
  }
  const writer = ctx.claudeForms ? "Claude" : ctx.gemini ? "the AI" : "ColdDoor";
  const place = ctx.workspaces?.find((w) => w.id === here);
  const show = (busy, r = {}) => panel(tab.id, { job, place: here ? (place?.name ?? null) : null, filled: r.filled, resume: r.resume, check: r.check, busy });
  step("Filling the form…");
  await show("Filling the form…");

  let resume = null;
  let resumeNote = null;
  if (look.resumeInputs && ctx.resume) {
    try {
      resume = await resumeBase64(job?.id, here);
    } catch (e) {
      resumeNote = e.message;
    }
  }
  const said1 = []; // what the page's own pop-ups said while it was being filled
  const tellPage = async () => {
    const said = asSaid(await dialogs(tab.id, "read"));
    for (const t of said) if (!said1.includes(t)) said1.push(t);
    return said;
  };
  const all = { filled: 0, missing: [], check: [], ai: [], ticked: [], list: [], kept: 0, idNumber: false };
  // "Upload your resume and we'll fill the form" is the only résumé box: it goes first, and the rest
  // is filled once the site has read it (what the site filled in stays)
  let resumeDone = "none";
  let resumeWhy = null;
  let resumeRequired;
  const attach = async (first) => {
    await tellPage();
    const r = sum(await run(tab, "attach", { resume, first }));
    [resumeDone, resumeWhy, resumeRequired] = [r.resume, r.resumeWhy, r.resumeRequired];
    // "Failed to upload the file.": some sites say so only in a pop-up
    const bad = (await tellPage()).find((t) => /\b(fail|error|corrupt|unable|invalid|not supported|too large|could ?n[o']t)/i.test(t));
    if (bad) [resumeDone, resumeWhy] = ["failed", `The site said: “${bad}”`];
    all.list.push(...r.list);
  };
  if (resume && look.autofillBox) {
    step(`Attaching ${resume.filename}…`);
    await show(`Attaching ${resume.filename}, and letting the site read it…`);
    await attach(true);
    if (resumeDone === "attached") await settled(tab);
  }
  const holdOn = () => dialogs(tab.id, "hold"); // three minutes more: a long form can take that
  const kitLater = Boolean(look.needsKit && job && (ctx.kit || ctx.gemini || ctx.claudeForms));
  const kitWhy = ctx.kitNote ?? (!job ? "Pick the job in the ColdDoor popup to have it written" : "Connect Gemini or Claude in ColdDoor → Settings to have it written");
  // the form's own questions go to ColdDoor: the sums ("how many years of Java?") always, the rest to the AI if that's on
  const ask = Boolean(ctx.aiAnswers || ctx.permissions);
  const offered = ctx.suggest ?? []; // answers of yours that may be out of date: shown for you to confirm
  const base = { values: ctx.values, saved: ctx.saved ?? [], suggest: offered, choose: ctx.autoConsent === true, kitLater, kitWhy, ask };
  const merge = (r) => {
    all.list.push(...r.list);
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
  let askFailed = false; // questions stand empty because nothing could answer them
  let kitNote = null;
  // the cover letter is written alongside the first answers (Claude or Gemini, once per job)
  const kitJob = kitLater && !ctx.kit ? written("kit", { job: job.id }, { tries: 3, workspace: here }).then((r) => r.kit, (e) => ((kitNote = `Cover letter not written: ${e.message}`), null)) : Promise.resolve(ctx.kit ?? null);
  for (let round = 0; round < 3; round++) {
    await holdOn();
    const r = sum(await run(tab, "fill", { ...base, again: round > 0 }));
    merge(r);
    if (!r.questions.length) break;
    const n = r.questions.length;
    step(`Answering ${n} of the form's questions…`);
    await show(ctx.aiAnswers ? `${writer === "ColdDoor" ? "The AI" : writer} is answering ${n} of the form's question${n === 1 ? "" : "s"} (about 15 seconds)…` : "Working out what your dates say…", { filled: all.filled, check: all.check });
    let answers = {};
    let basis = {};
    let fields = {};
    let off = false;
    let error = null;
    try {
      const a = await written("answers", { job: job?.id, questions: r.questions }, { workspace: here, onWait: () => void show("Still writing the answers, a few more seconds…", { filled: all.filled, check: all.check }) });
      answers = a.answers ?? {};
      basis = a.basis ?? {};
      fields = a.fields ?? {};
      off = a.off === true;
      by = a.by ?? by;
    } catch (e) {
      error = e.message || "no answer";
      askFailed = true;
      aiNote = `The AI couldn't answer the form's questions: ${error}`;
    }
    await holdOn();
    const t = sum(await run(tab, "answer", { answers, basis, fields, off, suggest: offered, error: error ? error.slice(0, 120) : null, values: ctx.values }));
    merge(t);
    // each question in the list says why, but one you can type into here shows as a box without it
    if (error && t.check.length && !t.missing.some((m) => m.required)) aiNote = null;
    if (error) break;
  }
  if (kitLater) {
    const kit = await kitJob;
    const k = sum(await run(tab, "fill", kit ? { values: { cover_letter: kit.cover_letter }, only: ["cover_letter"] } : { values: {}, only: ["cover_letter"], flagMissing: true, kitWhy: "It couldn't be written: write it yourself" }));
    merge(k);
  } else if (look.needsKit) kitNote = ctx.kitNote ?? (job ? "Connect Gemini or Claude in ColdDoor → Settings to have the cover letter written for you." : "Pick the job in the ColdDoor popup to have its cover letter written.");
  if (kitNote && all.check.some((c) => c.why === kitWhy)) kitNote = null; // the list already says why
  // the résumé last: the page has had time to get ready for uploads
  if (resume && resumeDone !== "attached") {
    step(`Attaching ${resume.filename}…`);
    await attach(false);
  }
  const mayAttach = !ctx.permissions || ctx.permissions.includes("files");
  if (look.resumeInputs && !mayAttach) resumeNote = "this browser may not attach files (ColdDoor → Settings → Browser extension). Attach it yourself.";

  await tellPage();
  const popped = said1.filter((t) => !/already (added|exists?|selected)|duplicate/i.test(t) && !resumeWhy?.includes(t)).slice(0, 2).map((t) => `The page said: ${t}`).join(" ") || null;
  const note = [resumeNote && `Nothing attached: ${resumeNote}`, resumeDone === "failed" && `${resumeWhy ?? "The file didn't go in"}: attach it yourself.`, kitNote, aiNote, popped].filter(Boolean).join(" ") || null;
  const seen = new Set();
  const answered = new Set(all.ai.map((x) => x.label));
  const missing = all.missing.filter((m) => !seen.has(m.id) && seen.add(m.id) && !(answered.has(m.label) && !m.suggested));
  const checkSeen = new Set();
  const check = all.check.filter((c) => !checkSeen.has(`${c.label}|${c.why}`) && checkSeen.add(`${c.label}|${c.why}`) && (missing.some((m) => m.label === c.label) || !answered.has(c.label)));
  // the last line about a field is the one that counts; that it was filled already says nothing new about it
  const lines = new Map();
  for (const x of all.list) if (x.from !== "kept" || !lines.has(x.id)) lines.set(x.id, x);
  const list = [...lines.values()];
  const now = await scanTab(await chrome.tabs.get(tab.id)).catch(() => null);
  const before = await summaryOf(tab.id);
  const said = (await looks(tab.id)).flatMap((c) => c.said ?? []);
  void watch(tab.id);
  // a form with steps: what was answered on the steps before belongs to the same application. Filling a step
  // again, or starting over, goes back to where that step was
  const past = before?.job?.id === job?.id && before?.workspace === here && before?.sig && now?.step ? [...(before.trail ?? []), { sig: before.sig, answers: answersOf(before) }] : [];
  const again = past.findIndex((s) => s.sig === now?.step);
  const trail = (again < 0 ? past : past.slice(0, again)).slice(-20);
  const summary = {
    job,
    workspace: here,
    place: here ? (place?.name ?? null) : null,
    filled: all.filled,
    missing,
    check,
    ai: all.ai,
    askFailed,
    list,
    kept: all.kept,
    resume: resumeDone,
    resumeRequired,
    resumeName: resumeDone === "attached" ? (resume?.filename ?? null) : null,
    resumeUsed: resumeDone === "attached" && resume ? [resume.filename, resume.label].filter(Boolean).join(" · ").slice(0, 160) : null,
    captcha: now?.captcha ?? look.captcha,
    resumeBox: Boolean(look.resumeInputs),
    pageTitle: look.pageTitle,
    ticked: all.ticked,
    idNumber: all.idNumber,
    by,
    resumeWanted: Boolean(ctx.resume),
    note,
    site,
    url: tab.url,
    said, // what it already said about applications before anything was sent
    attempt: ctx.attempt ?? null,
    steps: Boolean(now?.steps),
    stepNow: now?.stepNow ?? null,
    stepsAll: now?.stepsAll ?? null,
    step: trail.length + 1,
    sig: now?.step ?? null,
    trail,
    done: true,
    applied: Boolean(job?.mark && job.mark !== "saved"),
  };
  await panel(tab.id, summary);
  await keepSummary(tab.id, summary);
  await saidAtFirst(tab.id, said);
  return { ...summary, ctx };
}

/** What went into a form that you may want to read back later: the written answers and the boxes ticked. */
export const answersOf = (s) => [...[...(s?.ai ?? []), ...(s?.yours ?? [])].map(({ label, answer }) => ({ label, answer })), ...(s?.ticked ?? []).map((label) => ({ label, answer: "Ticked" }))];
/** The same for the whole application, with the steps before this one. */
export const allAnswers = (s) => [...(s?.trail ?? []).flatMap((x) => x.answers), ...answersOf(s)].slice(0, 60);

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
export async function setMissing(tab, { answers = [], keep = true, job, workspace } = {}) {
  const before = (await summaryOf(tab.id)) ?? { missing: [], filled: 0, check: [], list: [] };
  const here = workspace ?? before.workspace;
  const given = answers.filter((a) => a.type !== "consent"); // "" empties the field
  const typed = given.filter((a) => String(a.value ?? "").trim());
  const ticks = answers.filter((a) => a.type === "consent" && a.value).map((a) => a.id);
  let note = null;
  if (keep && typed.length) {
    try {
      await api("save-answers", { method: "POST", workspace: here, body: { job: job ?? before.job?.id, answers: typed.map(({ question, value, type }) => ({ question, value: String(value), type })) } });
    } catch (e) {
      note = `Not remembered: ${e.message}`;
    }
  }
  const reports = [
    ...(given.length ? await inFrames(tab.id, colddoorPage, ["set", { answers: Object.fromEntries(given.map((a) => [a.id, String(a.value ?? "")])) }]) : []),
    ...(ticks.length ? await inFrames(tab.id, colddoorPage, ["tick", { ids: ticks }]) : []),
  ].map((r) => r.result).filter(Boolean);
  const done = new Set(reports.flatMap((r) => r.done ?? []));
  const failed = reports.flatMap((r) => r.failed ?? []).length;
  const missing = before.missing.filter((m) => !done.has(m.id));
  const stillLabels = new Set(missing.map((m) => m.label));
  // a question's id and its field's id differ: what you said about one is said about the other
  const field = Object.assign({}, ...reports.map((r) => r.into ?? {}));
  const value = new Map(given.filter((a) => done.has(a.id)).map((a) => [field[a.id] ?? a.id, String(a.value ?? "").trim()]));
  const lines = new Map([...(before.list ?? []), ...reports.flatMap((r) => r.list ?? [])].map((x) => [x.id, x]));
  const ai = (before.ai ?? []).map((a) => (value.has(a.id) ? { ...a, answer: value.get(a.id), from: "typed", basis: "known", why: null } : a)).filter((a) => a.answer);
  // for your record of what was sent; personal questions stay out of it
  const answered = before.missing.filter((m) => done.has(m.id));
  const yours = new Map((before.yours ?? []).map((x) => [x.id, x]));
  for (const m of answered) {
    const id = field[m.id] ?? m.id;
    if (m.type !== "consent" && !m.personal && !ai.some((a) => a.id === id)) yours.set(id, { id, label: m.label, answer: value.get(id) ?? "" });
  }
  for (const [id, x] of yours) if (value.has(id)) yours.set(id, { ...x, answer: value.get(id) });
  const summary = {
    ...before,
    missing,
    list: [...lines.values()],
    ai,
    yours: [...yours.values()].filter((x) => x.answer),
    ticked: [...(before.ticked ?? []), ...answered.filter((m) => m.type === "consent").map((m) => m.question)],
    filled: before.filled + answered.length,
    check: before.check.filter((c) => stillLabels.has(c.label) || !before.missing.some((m) => m.label === c.label)),
    note: note ?? before.note,
    done: true,
  };
  await panel(tab.id, summary);
  await keepSummary(tab.id, summary);
  return { ...summary, failed };
}

// ------------------------------------------------------------ Submit, when you press it in ColdDoor

/** The frame that holds the application form (it's often inside another page). last: a last step may hold only the résumé that's in already, or only the Submit button. */
async function formFrame(tabId, last = false) {
  const scans = (await inFrames(tabId, colddoorPage, ["scan"])).filter((r) => r.result);
  const size = ({ result: r }) => r.fields + r.resumeInputs + r.answered;
  scans.sort((a, b) => size(b) - size(a));
  if (scans[0] && size(scans[0]) > 0) return scans[0].frameId;
  return last ? (scans.find((s) => s.result.submit)?.frameId ?? null) : null;
}
const oneFrame = async (tabId, frameId, args) =>
  (await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, func: colddoorPage, args, world: "ISOLATED" }))[0]?.result ?? null;

/** Every frame of the tab as it looks now, for what happened after a press. */
const looks = async (tabId) => (await inFrames(tabId, colddoorPage, ["check", { words: WORDS }]).catch(() => [])).map((x) => x.result).filter(Boolean);

/**
 * Presses the form's own Submit once, for one application: because you pressed Submit for it in
 * ColdDoor, or by itself when you switched that on. Nothing required may be empty and no CAPTCHA may
 * wait. Then watches (up to 25 s) for the site to say it arrived, in its own words. An error, another
 * step, a sign-in or a CAPTCHA that shows up now comes back to you, and so does silence: "unsure".
 * `pressed`: something may have gone out.
 */
export async function submitTab(tab, o = {}) {
  await dialogs(tab.id, "hold");
  try {
    return await submitOnce(tab, o);
  } finally {
    await dialogs(tab.id, "release");
  }
}
/** What the page's pop-ups said after a press, read like the page's own words: that it arrived, or what's wrong. */
const heard = (said) => {
  if (!said.length) return [];
  const got = said.filter((x) => x.kind === "alert" && RECEIVED.test(x.text) && !NOT_YET.test(x.text.slice(0, RECEIVED.exec(x.text).index)));
  return [{ said: got.map((x) => x.text), errors: said.filter((x) => !got.includes(x)).map((x) => (x.kind === "alert" ? x.text : `it asks “${x.text}”: press Submit on the page yourself`)) }];
};
async function submitOnce(tab) {
  let frameId = null;
  let saidBefore;
  try {
    frameId = await formFrame(tab.id, true);
    if (frameId === null) return { state: "no-form", message: "There's no form on that page any more. Open the page and check." };
    const before = await oneFrame(tab.id, frameId, ["check", { words: WORDS }]);
    saidBefore = { ...before, said: (await looks(tab.id)).flatMap((c) => c.said ?? []) };
  } catch {
    // before anything was pressed: nothing can have gone out
    return { state: "failed", message: "The page didn't answer, so Submit wasn't pressed. Open the page and submit it yourself." };
  }
  const r = await oneFrame(tab.id, frameId, ["submit"]);
  if (!r) return { state: "failed", message: "Couldn't press Submit there. Open the page and submit it yourself." };
  if (r.state === "missing") return { state: "missing", missing: r.missing, message: `Still empty: ${r.empty.slice(0, 5).join(", ")}` };
  if (r.state !== "clicked") {
    const why = {
      captcha: "This form has a CAPTCHA. Open the page, solve it and press Submit there.",
      steps: "This form has more steps. Go to the next step first.",
      "no-button": "Couldn't find the Submit button. Open the page and submit it yourself.",
      disabled: "The site's Submit button is switched off (it's waiting for something). Open the page to see what.",
    }[r.state];
    return { state: r.state, message: why ?? "Open the page and submit it yourself." };
  }
  // from here on something may have gone out: whatever goes wrong now, it isn't pressed again by itself
  let last = [];
  let gone = false;
  const told = [];
  try {
    for (let i = 1; i <= 25; i++) {
      await sleep(1000);
      told.push(...(await dialogs(tab.id, "read")));
      const seen = await looks(tab.id);
      const now = seen.length ? [...seen, ...heard(told)] : seen;
      const t = await chrome.tabs.get(tab.id).catch(() => null);
      if (!t) break; // the page was closed
      if (!now.length) continue; // the page is changing
      const scan = await scanTab(t).catch(() => null);
      [last, gone] = [now, Boolean(scan) && !scan.fields && !scan.resumeInputs];
      const v = verdict(saidBefore, now, { gone, seconds: i });
      if (v) return { ...v, pressed: true, evidence: evidence(t, saidBefore, now, gone, v) };
    }
  } catch {
    // the page or the browser went away while it was being watched
  }
  const t = await chrome.tabs.get(tab.id).catch(() => null);
  return {
    state: "unsure",
    pressed: true,
    evidence: evidence(t, saidBefore, last, gone, {}),
    message: t ? "Pressed Submit, but the site didn't say it arrived. Open the page, or look for a confirmation email, then say what happened." : "The page was closed right after Submit was pressed. Look for a confirmation email, then say what happened.",
  };
}
const evidence = (tab, before, now, gone, v) => ({ page: tab?.url ?? null, title: tab?.title ?? null, signs: tab ? signsOf(before, now, { gone }) : ["The page was closed right after Submit was pressed"], reference: v.reference ?? null, errors: v.errors ?? [] });

/** Whether the page now says, in its own words, that the application arrived; `before` is what it said earlier. */
export async function saidOn(tab, before = []) {
  const now = await looks(tab.id);
  const v = verdict({ said: before }, now);
  return v ? { ...v, evidence: evidence(tab, null, now, false, v) } : null;
}

/** What the page says about applications right now; from here on it tells us when that changes. */
export async function wordsOn(tabId) {
  const said = (await looks(tabId)).flatMap((c) => c.said ?? []);
  void watch(tabId);
  return said;
}

/** Has the page tell us when its text changes to say that something was received (you may press Submit there yourself). */
async function watch(tabId) {
  await inFrames(tabId, colddoorWatch, [WORDS]).catch(() => undefined);
}

/**
 * On a form with steps: goes to the next one when nothing required is empty, because you pressed Next step
 * (or switched that on for your list). It never presses Submit. Some sites send the application with their
 * last "Continue": when the site then says it arrived, that comes back as "submitted"; when the form just
 * went away it may have been sent, so that's "unsure".
 */
export async function nextStep(tab) {
  const frameId = await formFrame(tab.id);
  if (frameId === null) return { state: "no-form", message: "There's no form on that page any more. Open the page and check." };
  const was = (await scanTab(tab))?.step;
  const before = { said: (await looks(tab.id)).flatMap((c) => c.said ?? []) };
  const r = await oneFrame(tab.id, frameId, ["next"]);
  if (r?.state !== "moved") {
    const why = {
      last: "This is the last step: check it and submit.",
      "no-next": "Couldn't find this form's Next button. Open the page to carry on.",
      missing: `Still empty: ${(r?.empty ?? []).slice(0, 5).join(", ")}`,
      captcha: "This step has a CAPTCHA. Open the page, solve it and carry on there.",
      disabled: "The site's Next button is switched off (it's waiting for something). Open the page to see what.",
    }[r?.state];
    return { state: r?.state ?? "failed", missing: r?.missing, message: why ?? "Couldn't go to the next step. Open the page to carry on." };
  }
  let away = null; // how the page looked once the form was gone
  for (let i = 1; i <= 15; i++) {
    await sleep(1000);
    const t = await chrome.tabs.get(tab.id).catch(() => null);
    if (!t) return { state: "closed", message: "Its page was closed." };
    const scan = await scanTab(t).catch(() => null);
    const now = await looks(tab.id);
    if (!scan || !now.length) continue; // the page is changing
    const gone = !scan.fields && !scan.resumeInputs && !scan.askable;
    away = gone ? evidence(t, before, now, gone, {}) : null;
    const v = verdict(before, now, { gone, seconds: i });
    if (v?.state === "submitted") return { ...v, evidence: evidence(t, before, now, gone, v) };
    if (!gone && scan.step !== was) return { state: "moved", stepNow: scan.stepNow, stepsAll: scan.stepsAll };
    if (gone && scan.submit) return { state: "moved", review: true }; // "check and send": nothing to fill there
    if (v) return { state: v.state, message: v.message };
  }
  if (away) return { state: "unsure", evidence: away, message: "The form went away after “Continue”, and the site didn't say whether your application was sent. Open the page, or look for a confirmation email, then say what happened." };
  return { state: "stuck", message: "The form didn't go to its next step. Open the page to see why." };
}

/** Scrolls the page to one field of the list. */
export async function showField(tabId, id) {
  await inFrames(tabId, colddoorPage, ["show", { id }]);
}

export async function closePanel(tabId) {
  await panel(tabId, null);
}
/** Draws the page's box again with what's changed. */
export async function redraw(tabId, change) {
  const s = await summaryOf(tabId);
  if (!s) return;
  const next = { ...s, ...change };
  await panel(tabId, next);
  await keepSummary(tabId, next);
}

// ------------------------------------------------------------ opening jobs that fill themselves

/** Tabs waiting to be filled when their page loads: {tabId: {job, at}} (only for this browser session). */
export async function pendingFills() {
  const { pending = {} } = await chrome.storage.session.get("pending");
  return pending;
}

/** Fill this tab for that job when its page (or its Apply step) loads, for the next 20 minutes. */
export async function expectFill(tabId, jobId, workspace = 0) {
  const pending = await pendingFills();
  pending[tabId] = { job: jobId, workspace, at: Date.now() };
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
export async function openNextJob(tabId, currentJob, before = null) {
  const { opened = [] } = await chrome.storage.session.get("opened");
  const skip = [...new Set([currentJob, ...opened].filter(Boolean))].slice(-150);
  const r = await api("next", { method: "POST", workspace: 0, body: { skip } }); // the list is Regular Jobs'
  if (!r.job || !r.url) return { job: null, message: "That's everything on today's list. Add more on ColdDoor's Dashboard." };
  await chrome.storage.session.set({ opened: [...skip, r.job.id].slice(-150) });
  await before?.(r);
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
