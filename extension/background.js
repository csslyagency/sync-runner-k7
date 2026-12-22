// The extension's background worker: does the work for the popup, the keyboard shortcut and the
// box in the page, accepts the one-click connect from ColdDoor's Settings page, fills a job's form
// by itself when you opened that job from ColdDoor (Dashboard → Apply, or Next job), and fills your
// whole apply list in background tabs when you press "Fill these for me". It submits an application
// when you press Submit for it in ColdDoor, or by itself if you switched that on there: only when
// nothing is missing and there's no CAPTCHA, and never twice for the same job (ColdDoor keeps count).
import { api, expectFill, fillTab, forgetFill, getConfig, lookAt, openNextJob, pendingFills, scanTab, setConfig, setMissing, showNote, showProblem, submitTab, summaryOf } from "./shared.js";

// Sites allowed to hand the extension a key (also listed under externally_connectable in the manifest)
const COLDDOOR_ORIGINS = [/^https:\/\/colddoor\.vercel\.app$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];
const FILL_WITHIN_MS = 20 * 60_000; // a job opened from ColdDoor fills itself for 20 minutes (its Apply step may come later)

const reply = (promise, sendResponse) => {
  promise.then(
    (data) => sendResponse(data ?? { ok: true }),
    (e) => sendResponse({ error: e?.message || String(e), status: e?.status }),
  );
  return true; // answering later
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  switch (msg?.type) {
    case "look":
      return reply(
        chrome.tabs.get(msg.tabId).then(async (tab) => lookAt(tab, msg.job ?? (await pendingFills())[tab.id]?.job ?? Object.values((await getBatch()).items).find((i) => i.tabId === tab.id)?.job)),
        sendResponse,
      );
    case "fill":
      return reply(
        chrome.tabs.get(msg.tabId).then((tab) => fillTab(tab, { jobId: msg.job, profileOnly: msg.profileOnly })),
        sendResponse,
      );
    case "applied":
      return reply(
        api("applied", { method: "POST", body: { job: msg.job, applied: msg.applied !== false } }).then(async (r) => {
          if (msg.applied !== false && (await getBatch()).items[msg.job]) await patchItem(msg.job, { status: "submitted", message: "You submitted it" });
          return r;
        }),
        sendResponse,
      );
    case "set-missing": {
      // from the box in the page: what you typed for the questions ColdDoor didn't know
      const tabId = msg.tabId ?? sender.tab?.id;
      if (!tabId) return false;
      return reply(
        chrome.tabs.get(tabId).then(async (tab) => {
          const r = await setMissing(tab, { answers: msg.answers ?? [], keep: msg.keep !== false });
          const item = Object.values((await getBatch()).items).find((i) => i.tabId === tabId);
          if (item) await patchItem(item.job, statusOf(r));
          return { ok: true, failed: r.failed };
        }),
        sendResponse,
      );
    }
    case "next": {
      // from the popup (it says which tab) or from the box in the page (its own tab)
      const tabId = msg.tabId ?? sender.tab?.id;
      if (!tabId) return false;
      return reply(openNextJob(tabId, msg.job), sendResponse);
    }
    case "search":
      return reply(api(`search?q=${encodeURIComponent(msg.q ?? "")}`), sendResponse);
    case "me":
      return reply(api("me"), sendResponse);
    default:
      return false;
  }
});

/** A web address the extension may open for you: http(s) only. */
function openable(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

// ColdDoor's own pages (Settings → Connect, Dashboard → Apply) talk to the extension.
chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  const origin = sender.origin ?? (sender.url ? new URL(sender.url).origin : "");
  if (!COLDDOOR_ORIGINS.some((re) => re.test(origin))) return false;
  if (msg?.type === "colddoor-ping") {
    getConfig().then((c) => sendResponse({ installed: true, connected: Boolean(c.key) && c.server === origin, version: chrome.runtime.getManifest().version }));
    return true;
  }
  if (msg?.type === "colddoor-connect" && typeof msg.key === "string" && /^cdx_[A-Za-z0-9_-]{20,100}$/.test(msg.key)) {
    const config = { server: origin, key: msg.key };
    return reply(
      api("me", { config }).then(async (me) => {
        await setConfig(config);
        return { ok: true, name: me.name };
      }),
      sendResponse,
    );
  }
  // Dashboard → Apply: open the job's application page in a new tab and fill it when it loads
  if (msg?.type === "colddoor-open" && Number.isInteger(msg.job) && msg.job > 0 && typeof msg.url === "string" && openable(msg.url)) {
    return reply(
      getConfig().then(async (c) => {
        if (!c.key || c.server !== origin) return { error: "Connect the extension to this ColdDoor first." };
        const tab = await chrome.tabs.create({ url: msg.url, active: true });
        if (tab.id) await expectFill(tab.id, msg.job);
        return { ok: true };
      }),
      sendResponse,
    );
  }
  // Dashboard → "Fill these for me", and what you do there with each one
  if (msg?.type === "colddoor-batch" || msg?.type === "colddoor-answers" || msg?.type === "colddoor-submit" || msg?.type === "colddoor-show" || msg?.type === "colddoor-drop" || msg?.type === "colddoor-stop" || msg?.type === "colddoor-state") {
    return reply(
      getConfig().then(async (c) => {
        if (!c.key || c.server !== origin) return { error: "Connect the extension to this ColdDoor first." };
        const job = Number.isInteger(msg.job) && msg.job > 0 ? msg.job : null;
        if (msg.type === "colddoor-batch") return addToBatch(Array.isArray(msg.jobs) ? msg.jobs : [], msg.submit === true);
        if (msg.type === "colddoor-stop") return stopBatch();
        if (msg.type === "colddoor-state") return batchView();
        if (!job) return { error: "Which job?" };
        if (msg.type === "colddoor-show") return showItem(job);
        if (msg.type === "colddoor-drop") return dropItem(job);
        if (msg.type === "colddoor-answers") return answerItem(job, Array.isArray(msg.answers) ? msg.answers.slice(0, 60) : [], msg.keep !== false);
        return submitItem(job);
      }),
      sendResponse,
    );
  }
  return false;
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------ filling your whole list

const TOGETHER = 2; // jobs filled at the same time
const STUCK_MS = 3 * 60_000; // a fill that stopped (Chrome put the extension to sleep) is picked up again
// their terms don't allow application tools: you apply there yourself
const NOT_HERE = /(^|\.)(linkedin\.com|my\.greenhouse\.io|indeed\.[a-z.]+|naukri\.com|glassdoor\.[a-z.]+|seek\.com(\.au)?|jobstreet\.[a-z.]+|wellfound\.com|angel\.co|foundit\.in|monster\.[a-z.]+)$/i;
const OPEN_STATES = new Set(["opening", "filling"]);

async function getBatch() {
  const { batch } = await chrome.storage.session.get("batch");
  return batch ?? { order: [], items: {} };
}
let writing = Promise.resolve();
/** Changes one item (one write at a time, so two fills never overwrite each other). */
function patchItem(job, patch) {
  writing = writing.then(async () => {
    const b = await getBatch();
    if (!b.items[job]) return;
    b.items[job] = { ...b.items[job], ...patch, at: Date.now() };
    await chrome.storage.session.set({ batch: b });
  }, () => undefined);
  return writing;
}

const statusOf = (r) => ({
  missing: r.missing ?? [],
  check: (r.check ?? []).slice(0, 30),
  ai: (r.ai ?? []).slice(0, 30),
  by: r.by ?? null,
  filled: r.filled ?? 0,
  resume: r.resume ?? "none",
  captcha: Boolean(r.captcha),
  note: r.note ?? null,
  status: (r.missing ?? []).some((m) => m.required) || (r.resumeBox && !["attached", "kept"].includes(r.resume)) ? "needs" : "ready",
  message: r.resumeBox && !["attached", "kept"].includes(r.resume) ? "Your résumé didn't go in: open the page and attach it." : null,
});

/** What ColdDoor shows: every job on the run, in order (no tab ids, nothing of the pages themselves). */
async function batchView() {
  const b = await getBatch();
  return { items: b.order.map((id) => b.items[id]).filter(Boolean).map(({ tabId, ...i }) => ({ ...i, open: Boolean(tabId) })) };
}

/** Stop: nothing more is opened, and nothing more submits itself (one being submitted right now finishes). */
async function stopBatch() {
  writing = writing.then(async () => {
    const b = await getBatch();
    for (const i of Object.values(b.items)) {
      i.auto = false;
      if (i.status === "queued") Object.assign(i, { status: "closed", message: "Stopped before it was opened." });
    }
    await chrome.storage.session.set({ batch: b });
  }, () => undefined);
  await writing;
  return batchView();
}

async function addToBatch(jobs, submit) {
  const add = jobs
    .slice(0, 25)
    .filter((j) => j && Number.isInteger(j.job) && j.job > 0 && typeof j.url === "string" && openable(j.url))
    .map((j) => ({ job: j.job, url: j.url, title: String(j.title ?? "").slice(0, 200), company: String(j.company ?? "").slice(0, 120) }));
  writing = writing.then(async () => {
    const b = await getBatch();
    for (const j of add) {
      const had = b.items[j.job];
      if (had && !["failed", "closed", "blocked"].includes(had.status)) continue;
      const blocked = NOT_HERE.test(new URL(j.url).hostname);
      b.items[j.job] = { ...j, auto: submit, tabId: null, status: blocked ? "blocked" : "queued", reason: blocked ? "terms" : null, message: blocked ? "This site doesn't allow application tools: open it and apply there yourself." : null, missing: [], check: [], ai: [], filled: 0, at: Date.now() };
      if (!b.order.includes(j.job)) b.order.push(j.job);
    }
    await chrome.storage.session.set({ batch: b });
  }, () => undefined);
  await writing;
  await chrome.alarms.create("batch", { periodInMinutes: 0.5 });
  void runBatch();
  return batchView();
}

/** Starts the next queued jobs, a few at a time; picks up ones that stopped halfway. */
async function runBatch() {
  const list = async () => {
    const b = await getBatch();
    return b.order.map((id) => b.items[id]).filter(Boolean);
  };
  for (const i of await list()) if (OPEN_STATES.has(i.status) && Date.now() - i.at > STUCK_MS) await patchItem(i.job, { status: "queued" });
  // stopped while Submit was being pressed: it may have gone out, so it's never pressed again by itself
  for (const i of await list())
    if (i.status === "submitting" && Date.now() - i.at > STUCK_MS) await patchItem(i.job, { status: "page", auto: false, message: "Submit was pressed, but ColdDoor couldn't see what happened. Open the page, or check your email for a confirmation." });
  const items = await list();
  const active = items.filter((i) => OPEN_STATES.has(i.status)).length;
  const next = items.filter((i) => i.status === "queued").slice(0, Math.max(0, TOGETHER - active));
  for (const i of next) void fillItem(i.job);
  if (!active && !next.length && !items.some((i) => i.status === "submitting")) await chrome.alarms.clear("batch");
}
chrome.alarms?.onAlarm.addListener((a) => {
  if (a.name === "batch") void runBatch();
  if (a.name === "daily") void dailyStart();
});

// ---------------------------------------------------------------- "Apply every day"
/** Your own day in this browser (2026-12-22). */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/**
 * Once a day, from the hour you chose in ColdDoor, today's list starts by itself while the browser is
 * open, with your switches: every job is filled, and submitted by itself only when you switched that
 * on and nothing is missing and there's no CAPTCHA. The rest wait for you on the Dashboard.
 */
async function dailyStart() {
  if ((await chrome.storage.local.get("dailyDay")).dailyDay === today()) return;
  if (!(await getConfig()).key) return;
  const d = await api("daily").catch(() => null);
  if (!d?.on || new Date().getHours() < (Number.isInteger(d.hour) ? d.hour : 10)) return;
  await chrome.storage.local.set({ dailyDay: today() });
  const jobs = Array.isArray(d.jobs) ? d.jobs : [];
  if (jobs.length) await addToBatch(jobs, d.submit === true);
}
// asked every 20 minutes; alarms can be lost when the browser restarts, so they're set again then
const keepDaily = () => chrome.alarms?.create("daily", { delayInMinutes: 1, periodInMinutes: 20 });
chrome.runtime.onStartup?.addListener(() => void keepDaily());

/** Waits for a tab to finish loading (30 s at most). */
async function loaded(tabId) {
  for (let i = 0; i < 60; i++) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t) return null;
    if (t.status === "complete") return t;
    await sleep(500);
  }
  return chrome.tabs.get(tabId).catch(() => null);
}

/** On a job description page: opens its Apply step (one plain "Apply" link or button). */
function pressApply() {
  const text = (e) => (e.innerText || e.value || e.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().toLowerCase();
  const ok = /^(apply|apply now|apply here|apply online|apply for (this )?(job|role|position)|apply to (this )?(job|role|position)|start (your )?application|i'?m interested|apply with resume)$/;
  const e = [...document.querySelectorAll("a, button, [role='button'], input[type='button']")].find((x) => {
    const r = x.getBoundingClientRect();
    return ok.test(text(x)) && r.width > 5 && r.height > 5 && !/linkedin|indeed|google|facebook|seek/i.test(`${x.href ?? ""} ${x.className}`);
  });
  if (!e) return false;
  if (e.tagName === "A") e.removeAttribute("target"); // stay in this tab
  e.click();
  return true;
}

async function fillItem(job) {
  await patchItem(job, { status: "opening", message: null });
  const item = (await getBatch()).items[job];
  if (!item) return;
  const fail = async (status, message, reason = null) => {
    await patchItem(job, { status, message, reason });
    void runBatch();
  };
  try {
    let tab = item.tabId ? await chrome.tabs.get(item.tabId).catch(() => null) : null;
    if (!tab) {
      tab = await chrome.tabs.create({ url: item.url, active: false });
      await patchItem(job, { tabId: tab.id });
    }
    tab = await loaded(tab.id);
    if (!tab?.url) return fail("failed", "The page didn't open. Try again, or open it yourself.");
    if (!(await chrome.permissions.contains({ origins: [`${new URL(tab.url).origin}/*`] })))
      return fail("blocked", "Chrome doesn't let the extension fill this site yet: in the extension's settings, press “Allow on every site”. Or open it yourself.", "permission");
    let form = null;
    let pressed = false;
    for (let i = 0; i < 12 && !form; i++) {
      const scan = await scanTab(await chrome.tabs.get(tab.id)).catch(() => null);
      if (scan && (scan.fields || scan.resumeInputs || scan.askable)) form = scan;
      else if (i === 2 && !pressed) {
        pressed = Boolean((await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: pressApply }).catch(() => []))[0]?.result);
        if (pressed) await loaded(tab.id);
      } else await sleep(1500);
    }
    if (!form) return fail("failed", "No application form found on that page. Open it and press its Apply button; the extension fills the form there.");
    await patchItem(job, { status: "filling" });
    const r = await fillTab(await chrome.tabs.get(tab.id), { jobId: job });
    if (r.error) return fail("failed", r.error);
    await patchItem(job, statusOf(r));
    const now = (await getBatch()).items[job];
    if (now?.auto && now.status === "ready" && !now.captcha) {
      const hold = await whyHold(tab.id, item, r, pressed);
      if (hold) await patchItem(job, { message: hold });
      else await submitItem(job, { auto: true });
    }
  } catch (e) {
    // once Submit may have been pressed, it's yours to check: never filled and sent again by itself
    if ((await getBatch()).items[job]?.status === "submitting") await patchItem(job, { status: "page", auto: false, message: "Submit was pressed, but something stopped after it. Open the page, or check your email for a confirmation." });
    else await patchItem(job, { status: "failed", message: e?.message || "Couldn't fill this one. Open it and use the ColdDoor icon there." });
  }
  void runBatch();
}

/** Why a filled form should wait for you instead of submitting itself (null: it may go). */
async function whyHold(tabId, item, r, pressedApply) {
  if (r.idNumber) return "It asks for an ID or bank number. Check the company is real, then submit it yourself.";
  // on another page than the job's own (a redirect, or an Apply button): make sure it's the same job
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const where = (u) => {
    try {
      const x = new URL(u);
      return `${x.hostname}${x.pathname}`.replace(/\/+$/, "").toLowerCase();
    } catch {
      return "";
    }
  };
  const same = tab?.url && where(tab.url).startsWith(where(item.url));
  if (!same || pressedApply) {
    const words = (t) => new Set(String(t ?? "").toLowerCase().split(/[^\p{L}\p{N}+#]+/u).filter((w) => w.length > 1 && !/^(the|and|for|of|in|at|to|with|or|remote|hybrid|india|full|time)$/.test(w)));
    const wanted = [...words(item.title)];
    const page = words(`${r.pageTitle ?? ""} ${tab?.title ?? ""}`);
    if (!wanted.length || wanted.filter((w) => page.has(w)).length / wanted.length < 0.6) return "The form opened on a different page. Check it's the right job, then submit it.";
  }
  return null;
}

async function withItem(job, fn) {
  const item = (await getBatch()).items[job];
  if (!item) return { error: "That job isn't on the list any more. Fill it again." };
  const tab = item.tabId ? await chrome.tabs.get(item.tabId).catch(() => null) : null;
  if (!tab) {
    await patchItem(job, { status: "closed", message: "Its page was closed. Fill it again to reopen it." });
    return { error: "Its page was closed. Fill it again to reopen it." };
  }
  return fn(tab, item);
}

const showItem = (job) =>
  withItem(job, async (tab) => {
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
    return { ok: true };
  });

async function dropItem(job) {
  const item = (await getBatch()).items[job];
  if (item?.tabId) await chrome.tabs.remove(item.tabId).catch(() => undefined);
  writing = writing.then(async () => {
    const b = await getBatch();
    delete b.items[job];
    b.order = b.order.filter((id) => id !== job);
    await chrome.storage.session.set({ batch: b });
  }, () => undefined);
  await writing;
  return batchView();
}

const answerItem = (job, answers, keep) =>
  withItem(job, async (tab) => {
    const clean = answers
      .filter((a) => a && typeof a.id === "string" && typeof a.value === "string")
      .map((a) => ({ id: a.id, question: String(a.question ?? "").slice(0, 700), type: String(a.type ?? "text"), value: a.value.slice(0, 5000) }));
    const r = await setMissing(tab, { answers: clean, keep });
    await patchItem(job, statusOf(r));
    return { ...(await batchView()), failed: r.failed };
  });

const submitItem = (job, { auto = false } = {}) =>
  withItem(job, async (tab, item) => {
    // ColdDoor writes it down before anything is pressed; if it says no (or can't be reached), nothing is
    const what = (await summaryOf(tab.id)) ?? item;
    const answers = [...(what.ai ?? []).map(({ label, answer }) => ({ label, answer })), ...(what.ticked ?? []).map((label) => ({ label, answer: "Ticked" }))];
    const claim = await api("claim", { method: "POST", body: { job, auto, answers, by: what.by ?? null } }).catch((e) => ({ ok: false, why: `Not submitted: ${e.message}` }));
    if (!claim.ok) {
      await patchItem(job, { auto: false, message: claim.why ?? "Not submitted." });
      return { ...(await batchView()), error: claim.why };
    }
    if (auto && !(await getBatch()).items[job]?.auto) {
      await api("settle", { method: "POST", body: { job, result: "not-sent" } }).catch(() => null); // you pressed Stop meanwhile
      return batchView();
    }
    await patchItem(job, { status: "submitting", message: null });
    const r = await submitTab(tab);
    if (r.state === "submitted") {
      await patchItem(job, { status: "submitted", message: r.proof ? `The site said: “${r.proof}”` : "The site confirmed it.", sentByItself: auto });
      const mark = await api("settle", { method: "POST", body: { job, result: "submitted", proof: r.proof ?? null } }).catch(() => null);
      if (auto) {
        await patchItem(job, { tabId: null });
        await chrome.tabs.remove(tab.id).catch(() => undefined); // confirmed and written down: its page isn't needed
      }
      return { ...(await batchView()), applied: mark?.applied ?? null };
    }
    if (!r.pressed) await api("settle", { method: "POST", body: { job, result: "not-sent" } }).catch(() => null);
    const missing = r.missing?.length ? [...item.missing.filter((m) => !r.missing.some((x) => x.id === m.id)), ...r.missing] : item.missing;
    await patchItem(job, { status: r.state === "missing" ? "needs" : "page", missing, message: r.message ?? "Open the page and finish it there." });
    return batchView();
  });

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const item = Object.values((await getBatch()).items).find((i) => i.tabId === tabId);
  if (item && item.status !== "submitted") await patchItem(item.job, { status: "closed", tabId: null, message: "Its page was closed." });
});
const filling = new Set(); // tabs being filled right now

/**
 * A tab you opened from ColdDoor has loaded: fill it as soon as its form appears. Needs access to
 * the site: careers services (Greenhouse, Lever, Ashby…) always; a company's own site once you
 * allow "every site" in the extension's settings (otherwise click the icon there, as usual).
 */
async function autoFill(tabId) {
  const pending = (await pendingFills())[tabId];
  if (!pending || filling.has(tabId)) return;
  if (Date.now() - pending.at > FILL_WITHIN_MS) return forgetFill(tabId);
  const { autoFill: on = true } = await chrome.storage.local.get("autoFill");
  if (!on) return;
  let tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab?.url || !/^https?:/i.test(tab.url)) return; // no access to this site: the icon or Alt+Shift+F works there
  if (!(await chrome.permissions.contains({ origins: [`${new URL(tab.url).origin}/*`] }))) return;
  filling.add(tabId);
  try {
    for (let i = 0; i < 8; i++) {
      // the form often appears a moment after the page has loaded
      const scan = await scanTab(tab).catch(() => null);
      if (scan && (scan.fields || scan.resumeInputs || scan.askable)) {
        await forgetFill(tabId); // once per job: "Fill again" in the popup does it again
        const r = await fillTab(tab, { jobId: pending.job });
        if (r?.error) await showProblem(tabId, r.error);
        return;
      }
      await sleep(1500);
      tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab?.url) return;
    }
    // a job description page: the form comes with its Apply step, and this tab is still waiting for it
    await showNote(tabId, "When you open the Apply step, ColdDoor fills the form for you (or press Alt+Shift+F).");
  } catch (e) {
    await showProblem(tabId, e?.message || "Couldn't fill this page. Click the ColdDoor icon instead.");
  } finally {
    filling.delete(tabId);
  }
}

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === "complete") void autoFill(tabId);
  else if (info.url) setTimeout(() => void autoFill(tabId), 2000); // an Apply step that changes the page without loading a new one
});

chrome.tabs.onRemoved.addListener((tabId) => void forgetFill(tabId));

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== "fill-form") return;
  const target = tab ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (!target) return;
  try {
    const r = await fillTab(target, { jobId: (await pendingFills())[target.id]?.job });
    if (r?.error) await showProblem(target.id, r.error);
  } catch (e) {
    await showProblem(target.id, e?.message || "Something went wrong. Try the ColdDoor icon instead.");
  }
});

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  void keepDaily();
  if (reason !== "install") return;
  const { key } = await getConfig();
  if (!key) chrome.runtime.openOptionsPage();
});
