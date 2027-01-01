// The extension's background worker: does the work for the popup, the keyboard shortcut and the box in
// the page; connects to ColdDoor with the code from its Settings page; fills a job's form by itself when
// you opened that job from ColdDoor (Dashboard → Apply, or Next job); and fills your whole apply list in
// background tabs when you press "Fill these for me". It submits an application when you press Submit for
// it in ColdDoor, or by itself if you switched that on there: only where the site's terms leave room for
// it (sites.js), when nothing is missing and there's no CAPTCHA, and never twice for the same job.
//
// The browser stops and starts this worker as it likes, so whatever matters is written down before it
// happens: the list, that Submit is about to be pressed, and what ColdDoor still has to be told.
import {
  allAnswers, answersOf, api, connect, DEFAULT_SERVER, expectFill, fillTab, forgetFill, getConfig, lookAt, nextStep, openNextJob, pendingFills, redraw, saidOn, scanTab,
  setConfig, setMissing, showField, signInFirst, showNote, showProblem, submitTab, summaryOf, wordsOn,
} from "./shared.js";
import { mayDo, siteFor } from "./sites.js";
import { closeDue, finishTabs, follow, followerOf, forgetTab, forgetTabs, formIn, own, ownedBy, saidAtFirst, siteOf } from "./tabs.js";
import { afterFill, canStart, move, restored, resultOf, slim } from "./states.js";

// ColdDoor's own pages, which may talk to the extension (also listed under externally_connectable in the manifest)
const COLDDOOR_ORIGINS = [/^https:\/\/colddoor\.vercel\.app$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];
const FILL_WITHIN_MS = 20 * 60_000; // a job opened from ColdDoor fills itself for 20 minutes (its Apply step may come later)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hostOf = (url) => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
};

const reply = (promise, sendResponse) => {
  promise.then(
    (data) => sendResponse(data ?? { ok: true }),
    (e) => sendResponse({ error: e?.message || String(e), status: e?.status, code: e?.code }),
  );
  return true; // answering later
};

// ------------------------------------------------------------ the popup, and the box in the page

/** The job (and workspace) a tab is about, from having been opened or filled for it. */
async function about(tab) {
  const waiting = (await pendingFills())[tab.id];
  if (waiting) return { jobId: waiting.job, workspace: waiting.workspace ?? 0 };
  const item = await itemOn(tab.id);
  if (item) return { jobId: item.job, workspace: 0 };
  const s = await summaryOf(tab.id);
  if (!s || !hostOf(s.url) || hostOf(s.url) !== hostOf(tab.url)) return {};
  const samePage = s.steps || s.step > 1 || s.url.split(/[?#]/)[0] === tab.url.split(/[?#]/)[0];
  return { workspace: s.workspace, ...(samePage && s.job && { jobId: s.job.id }) };
}

/** What the box in a page may ask for, about its own tab only. */
const FROM_PAGES = new Set(["applied", "set-missing", "next", "step", "show-field", "said", "page-says"]);

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  const inPage = Boolean(sender.tab) && !String(sender.url ?? "").startsWith(chrome.runtime.getURL(""));
  if (inPage && !FROM_PAGES.has(msg?.type)) return false;
  const tabId = inPage ? sender.tab.id : msg?.tabId;
  const work = fromInside(msg ?? {}, tabId, inPage);
  return work ? reply(work, sendResponse) : false;
});

function fromInside(msg, tabId, inPage) {
  const tab = () => chrome.tabs.get(tabId);
  // the box in a page only speaks for the job that page was filled for
  const which = async () => {
    const s = tabId ? await summaryOf(tabId) : null;
    return inPage ? { job: s?.job?.id, workspace: s?.workspace ?? 0 } : { job: msg.job, workspace: msg.workspace ?? s?.workspace };
  };
  switch (msg.type) {
    case "look":
      return tab().then(async (t) => {
        const known = await about(t);
        const r = await lookAt(t, { jobId: msg.job ?? known.jobId, workspace: msg.workspace ?? known.workspace });
        const s = await summaryOf(t.id);
        return { ...r, last: s?.done && !r.error && s.job?.id === r.ctx?.job?.id && s.url === t.url ? s : null };
      });
    case "fill":
      return tab().then(async (t) => {
        const r = await fillTab(t, { jobId: msg.job, workspace: msg.workspace ?? (await about(t)).workspace, profileOnly: msg.profileOnly });
        const item = await itemOn(t.id);
        if (item && !r.error) await patchItem(item.job, afterFill(r));
        if (!r.error) for (const id of [t.id, ...(await formIn(t.id, t.url))]) await forgetFill(id);
        return r;
      });
    case "step":
      return tabId ? nextOn(tabId) : null;
    case "show-field":
      return tabId ? showField(tabId, String(msg.id ?? "")) : null;
    case "applied":
      return which().then(({ job, workspace }) => sayApplied(job, workspace, msg.applied !== false, tabId));
    case "said":
      return which().then(({ job, workspace }) => sayArrived(job, workspace, msg.arrived === true, tabId));
    case "page-says":
      return noticeArrived(tabId).then(() => ({ ok: true }));
    case "set-missing":
      // what you typed for the questions ColdDoor didn't know, or over an answer you changed
      return tabId
        ? tab().then(async (t) => {
            const r = await setMissing(t, { answers: cleanAnswers(msg.answers), keep: msg.keep !== false });
            const item = await itemOn(tabId);
            if (item) await patchItem(item.job, afterFill(r));
            return { ok: true, failed: r.failed, summary: r };
          })
        : null;
    case "next":
      return tabId ? which().then(({ job, workspace }) => goNext(tabId, workspace ? undefined : job)) : null;
    case "search":
      return api(`search?q=${encodeURIComponent(msg.q ?? "")}`, { workspace: msg.workspace });
    case "me":
      return api("me");
    case "workspace":
      return setConfig({ workspace: msg.id });
    default:
      return null;
  }
}

/** The next role of today's list in this same tab: if ColdDoor opened the tab, it's that role's from now on. */
async function goNext(tabId, job) {
  const mine = await ownedBy(tabId);
  const r = await openNextJob(tabId, job, (next) => mine && own(tabId, { job: next.job.id, url: next.url, dash: mine.dash }));
  return r;
}

const cleanAnswers = (list) =>
  (Array.isArray(list) ? list : [])
    .slice(0, 60)
    .filter((a) => a && typeof a.id === "string" && typeof a.value === "string")
    .map((a) => ({ id: a.id, question: String(a.question ?? "").slice(0, 700), type: String(a.type ?? "text"), value: a.value.slice(0, 5000) }));

/** You sent it (or take that back): ColdDoor marks the job. */
async function sayApplied(job, workspace, applied, tabId) {
  if (!job) throw new Error("Which job is this? Click the ColdDoor icon and pick it.");
  const r = await api("applied", { method: "POST", workspace, body: { job, applied } });
  if (!workspace) await patchItem(job, applied ? { status: "submitted", message: "You submitted it." } : { status: "closed", message: "You took “applied” back." });
  if (tabId) await redraw(tabId, { applied, ...(applied && { attempt: null }) });
  if (applied) await finishTabs({ tabId, job, workspace });
  return r;
}

/** Submit was pressed and nobody confirmed it: you looked, and say what happened. */
async function sayArrived(job, workspace, arrived, tabId) {
  if (!job) throw new Error("Which job is this? Click the ColdDoor icon and pick it.");
  const r = await api("confirm", { method: "POST", workspace, body: { job, arrived } });
  if (!workspace) await saidHere(job, arrived);
  if (tabId) await redraw(tabId, { attempt: null, applied: arrived });
  if (arrived) await finishTabs({ tabId, job, workspace });
  return r;
}
const saidHere = (job, arrived) => patchItem(job, arrived ? { status: "submitted", message: "You said it arrived." } : { status: "closed", message: "You said it didn't arrive. Fill it again to send it once more." });

// ------------------------------------------------------------ ColdDoor's own pages

/** A web address the extension may open for you: http(s) only. */
const openable = (url) => {
  try {
    return /^https?:$/.test(new URL(url).protocol);
  } catch {
    return false;
  }
};

chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  const origin = sender.origin ?? (sender.url ? new URL(sender.url).origin : "");
  if (!COLDDOOR_ORIGINS.some((re) => re.test(origin)) || typeof msg?.type !== "string") return false;
  if (msg.type === "colddoor-ping") {
    return reply(
      getConfig().then((c) => {
        const here = Boolean(c.key) && c.server === origin;
        return { installed: true, connected: here, version: chrome.runtime.getManifest().version, ...(here && { who: c.who, permissions: c.permissions, workspaces: c.workspaces }), ended: c.ended };
      }),
      sendResponse,
    );
  }
  if (msg.type === "colddoor-connect") return reply(connectTo(origin, msg), sendResponse);
  if (!/^colddoor-(open|batch|answers|submit|step|show|field|drop|skip|pause|resume|stop|state|said|applied)$/.test(msg.type)) return false;
  return reply(fromColdDoor(msg, origin, sender.tab?.id ?? null), sendResponse);
});

/** Settings → Connect. The page gives a code that works once; the key it's swapped for never touches a page. */
async function connectTo(origin, msg) {
  const was = await getConfig();
  if (was.key && was.server !== origin && origin !== DEFAULT_SERVER) return { error: `This extension is connected to ${was.server}. Disconnect it in its own settings first.` };
  let who = null;
  if (typeof msg.code === "string" && /^cdc_[A-Za-z0-9_-]{40,60}$/.test(msg.code)) who = (await connect(origin, msg.code)).who;
  else if (typeof msg.key === "string" && /^cdx_[A-Za-z0-9_-]{20,100}$/.test(msg.key)) {
    // a ColdDoor from before codes hands over a key
    const config = { server: origin, key: msg.key };
    who = (await api("me", { config })).who ?? null;
    await chrome.storage.local.remove(["ended", "who", "permissions", "workspaces", "workspace"]);
    await setConfig(config);
  } else return { error: "That isn't a code from ColdDoor. Press Connect again." };
  if (!was.who || was.who !== who) await change((b) => Object.assign(b, { order: [], items: {} })); // somebody else's list isn't yours
  return { ok: true, who };
}

/** Everything else a ColdDoor page asks for: only for the account it's signed in to. */
async function fromColdDoor(msg, origin, from) {
  const c = await getConfig();
  if (!c.key || c.server !== origin) return { error: c.ended ?? "Connect the extension to this ColdDoor first.", code: "not-connected" };
  if (typeof msg.who === "string") {
    const who = c.who ?? (await api("me")).who ?? null;
    if (who && who !== msg.who) return { error: "The extension in this browser is connected to another ColdDoor account. Connect it again in Settings → Browser extension.", code: "other-account" };
  }
  const job = Number.isInteger(msg.job) && msg.job > 0 ? msg.job : null;
  // opens the job's application page in a new tab and fills it when it loads
  if (msg.type === "colddoor-open") {
    if (!job || typeof msg.url !== "string" || !openable(msg.url)) return { error: "There's no application page to open for this one." };
    const workspace = Number.isInteger(msg.workspace) ? msg.workspace : 0;
    if (!c.workspaces.some((w) => w.id === workspace)) return { error: "This browser isn't connected to this workspace. Tick it in Settings → Browser extension.", code: "workspace-not-allowed" };
    const tab = await chrome.tabs.create({ url: msg.url, active: true });
    if (tab.id) {
      await own(tab.id, { job, workspace, url: msg.url, dash: from });
      await expectFill(tab.id, job, workspace);
    }
    return { ok: true };
  }
  if (msg.type === "colddoor-batch") return addToBatch(Array.isArray(msg.jobs) ? msg.jobs : [], msg.submit === true, from);
  if (msg.type === "colddoor-stop") return stopBatch();
  if (msg.type === "colddoor-pause") return pauseBatch(true);
  if (msg.type === "colddoor-resume") return pauseBatch(false);
  if (msg.type === "colddoor-state") return batchView();
  if (!job) return { error: "Which job?" };
  if (msg.type === "colddoor-show") return showItem(job);
  if (msg.type === "colddoor-field") return showItem(job, String(msg.id ?? ""));
  if (msg.type === "colddoor-drop") return dropItem(job);
  if (msg.type === "colddoor-skip") return skipItem(job);
  if (msg.type === "colddoor-answers") return answerItem(job, cleanAnswers(msg.answers), msg.keep !== false);
  if (msg.type === "colddoor-step") return stepItem(job);
  if (msg.type === "colddoor-said") {
    const workspace = Number.isInteger(msg.workspace) ? msg.workspace : 0;
    if (!workspace) await saidHere(job, msg.arrived === true); // the page has told ColdDoor itself
    if (msg.arrived === true) void finishTabs({ job, workspace });
    return batchView();
  }
  if (msg.type === "colddoor-applied") {
    // you marked it in ColdDoor (or took that back), and ColdDoor has it: the list follows, and the page isn't needed any more
    const workspace = Number.isInteger(msg.workspace) ? msg.workspace : 0;
    if (!workspace) await patchItem(job, msg.applied === false ? { status: "closed", message: "You took “applied” back." } : { status: "submitted", message: "You marked it as applied in ColdDoor." });
    if (msg.applied !== false) void finishTabs({ job, workspace });
    return batchView();
  }
  return submitItem(job);
}

// ------------------------------------------------------------ your list, kept through restarts

const TOGETHER = 2; // jobs filled at the same time
const STUCK_MS = 3 * 60_000; // a fill that stopped (the browser put the extension to sleep) is picked up again
const TOO_LONG_MS = 8 * 60_000; // one that's still going after this is given up, so the rest of the list goes on
const AGAIN_MS = 2 * 60_000; // a page that didn't open or stopped answering is tried once more after this
const MOST_TRIES = 2;
const OPEN_STATES = new Set(["opening", "filling"]);

/**
 * In full only for this browser session, as it holds what the forms were filled with. What each one is and
 * where it stood is kept on disk too: after a restart nothing that may have been sent is ever sent again.
 */
let opened = null;
const open = () =>
  (opened ??= (async () => {
    if ((await chrome.storage.session.get("batch")).batch) return;
    const { list } = await chrome.storage.local.get("list");
    const back = restored(list);
    await chrome.storage.session.set({ batch: { ...back, paused: list?.paused === true } });
    if (Object.values(back.items).some((i) => i.status === "queued")) await chrome.alarms.create("batch", { delayInMinutes: 0.5, periodInMinutes: 0.5 });
    for (const i of Object.values(list?.items ?? {})) if (i.status === "submitting") void tell({ job: i.job, attempt: i.attempt, result: "unknown", evidence: { page: i.url, signs: ["The browser was closed right after Submit was pressed"] } });
  })());
async function getBatch() {
  await open();
  return (await chrome.storage.session.get("batch")).batch ?? { order: [], items: {} };
}
let writing = Promise.resolve();
/** Changes the list, one change at a time, so two fills never overwrite each other. */
function change(fn) {
  const done = writing.then(async () => {
    const b = await getBatch();
    const out = fn(b);
    await chrome.storage.session.set({ batch: b });
    await chrome.storage.local.set({ list: { order: b.order, paused: b.paused === true, items: Object.fromEntries(b.order.map((id) => [id, slim(b.items[id])])) } });
    return out;
  });
  writing = done.catch(() => undefined);
  return done;
}
/** One item in its new state; null when it's gone, or can't go there from where it is (states.js). */
const patchItem = (job, patch) =>
  change((b) => {
    const had = b.items[job];
    const now = had ? move(had, patch) : null;
    if (!now || now === had) return null;
    return (b.items[job] = now);
  });
const itemOf = async (job) => (await getBatch()).items[job] ?? null;
const itemOn = async (tabId) => Object.values((await getBatch()).items).find((i) => i.tabId === tabId) ?? null;

/** What ColdDoor shows: every job on the run, in order (no tab ids). */
async function batchView() {
  const b = await getBatch();
  return { paused: b.paused === true, items: b.order.map((id) => b.items[id]).filter(Boolean).map(({ tabId, who: _who, dash: _dash, ...i }) => ({ ...i, open: Boolean(tabId) })) };
}

/**
 * Pause: nothing more is opened, and nothing submits itself; a form that's being filled is finished and waits.
 * Resume goes on where it was, those that waited included.
 */
async function pauseBatch(paused) {
  await change((b) => {
    b.paused = paused;
  });
  if (!paused) {
    await chrome.alarms.create("batch", { periodInMinutes: 0.5 });
    void runBatch();
  }
  return batchView();
}
const paused = async () => (await getBatch()).paused === true;

/** Skip: this one is passed over, whatever it was doing (never once Submit was pressed), and the next one starts. */
async function skipItem(job) {
  const item = await itemOf(job);
  if (!item) return batchView();
  if (busy.has(job) || item.status === "submitting") return { ...(await batchView()), error: "It's being submitted right now. Wait a moment." };
  await patchItem(job, { status: "skipped", auto: false, message: "You skipped this one." });
  if (item.tabId && (await itemOf(job))?.status === "skipped") {
    await patchItem(job, { tabId: null });
    await finishTabs({ tabId: item.tabId, cancel: true });
  }
  void runBatch();
  return batchView();
}

/** Stop: nothing more is opened or filled, and nothing more submits itself (one being submitted right now finishes). */
async function stopBatch() {
  await change((b) => {
    b.paused = false;
    for (const [id, i] of Object.entries(b.items)) {
      i.auto = false;
      if (i.status === "queued" || i.status === "retry") b.items[id] = move(i, { status: "closed", message: "Stopped before it was opened." });
      else if (OPEN_STATES.has(i.status)) b.items[id] = move(i, { status: "closed", message: "You stopped it while it was being filled. Nothing was sent." });
    }
  });
  return batchView();
}

const NO_ACCESS = "Chrome doesn't let the extension fill this site yet: in the extension's settings, press “Allow on every site”. Or open it yourself.";
const OPEN_IT = (site) => `On ${site.name}, open the page and press Fill in the ColdDoor popup yourself (or Alt+Shift+F).`;

const MOST_AT_ONCE = 60; // a day's list has 40 at most, and more can be added to it
async function addToBatch(jobs, submit, dash = null) {
  const { who } = await getConfig();
  await change((b) => {
    b.paused = false; // you started it
    for (const j of jobs.slice(0, MOST_AT_ONCE)) {
      if (!j || !Number.isInteger(j.job) || j.job <= 0 || typeof j.url !== "string" || !openable(j.url) || !canStart(b.items[j.job])) continue;
      const old = b.items[j.job]?.tabId;
      if (old) void finishTabs({ tabId: old, cancel: true }); // started again: the page of the last try isn't needed
      const site = siteFor(hostOf(j.url));
      const ok = mayDo(site, "list");
      b.items[j.job] = {
        job: j.job, url: j.url, title: String(j.title ?? "").slice(0, 200), company: String(j.company ?? "").slice(0, 120), who, workspace: 0, auto: submit, tabId: null, dash,
        status: ok ? "queued" : "blocked", reason: ok ? null : "terms", message: ok ? null : site.mode === "press" ? OPEN_IT(site) : site.why, missing: [], check: [], ai: [], list: [], filled: 0, tries: 0, at: Date.now(), log: [{ at: Date.now(), say: ok ? "In line" : "Can't be opened by ColdDoor" }],
      };
      if (!b.order.includes(j.job)) b.order.push(j.job);
    }
  });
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
  for (const i of await list()) {
    const age = Date.now() - i.at;
    if (i.status === "retry" && age > AGAIN_MS) await patchItem(i.job, { status: "queued" });
    if (age <= STUCK_MS || busy.has(i.job)) continue;
    if (OPEN_STATES.has(i.status)) {
      // still at work on it: a second fill of the same page would type everything in twice
      if (atWork.has(i.job) && age < TOO_LONG_MS) continue;
      if (atWork.has(i.job)) await couldnt(i.job, "It took more than eight minutes, so the list went on without it. Open the page to see why.");
      // the browser stopped the extension halfway: filled again right away, once
      else if ((i.tries ?? 0) + 1 < MOST_TRIES) await patchItem(i.job, { status: "queued", tries: (i.tries ?? 0) + 1 });
      else await patchItem(i.job, { status: "failed", message: "It stopped halfway twice. Open the page and use the ColdDoor icon there." });
      continue;
    }
    // stopped while Submit was being pressed: it may have gone out, so it's never pressed again by itself
    if (i.status === "submitting") {
      await patchItem(i.job, { status: "unsure", auto: false, message: "Submit was pressed, but ColdDoor couldn't see what happened. Open the page, or look for a confirmation email." });
      await tell({ job: i.job, attempt: i.attempt, result: "unknown", evidence: { page: i.url, signs: ["The extension was stopped right after Submit was pressed"] } });
      if (i.tabId) await noticeArrived(i.tabId); // its page may have said so in the meantime
    }
  }
  const items = await list();
  const active = items.filter((i) => OPEN_STATES.has(i.status)).length;
  if (await paused()) return;
  for (const i of items) if (i.waits && i.status === "ready" && i.auto) void finish(i.job);
  const next = items.filter((i) => i.status === "queued" && !atWork.has(i.job)).slice(0, Math.max(0, TOGETHER - active));
  for (const i of next) void fillItem(i.job);
  if (!active && !next.length && !items.some((i) => ["submitting", "queued", "retry"].includes(i.status))) await chrome.alarms.clear("batch");
}
const atWork = new Set(); // jobs this worker is filling right now (a restarted one starts with none)
/** It couldn't be filled for a reason that may pass: once more later, and after that it's yours. */
async function couldnt(job, message) {
  const item = await itemOf(job);
  if (!item || !OPEN_STATES.has(item.status)) return; // skipped, stopped or closed meanwhile
  const tries = (item.tries ?? 0) + 1;
  await patchItem(job, tries < MOST_TRIES ? { status: "retry", tries, message: `${message} It's tried once more in two minutes.` } : { status: "failed", tries, message });
}
chrome.alarms?.onAlarm.addListener((a) => {
  if (a.name === "batch") void runBatch();
  if (a.name === "tabs") void closeDue();
  if (a.name === "daily") void tellAgain().then(dailyStart).then(runBatch);
});

// ------------------------------------------------------------ what ColdDoor has to know

let telling = Promise.resolve();
const oneTelling = (fn) => {
  const done = telling.then(fn);
  telling = done.catch(() => undefined);
  return done;
};
const saysNo = (e) => e.status >= 400 && e.status < 500 && e.status !== 429;
/** Tells ColdDoor what became of a press. When it can't be reached that's kept, and said again later. */
async function tell({ workspace = 0, ...what }) {
  const { who } = await getConfig();
  if (what.result === "unknown" && !who) return null; // a ColdDoor from before this would take it as "nothing was sent"
  try {
    return await api("settle", { method: "POST", workspace, body: what });
  } catch (e) {
    if (!saysNo(e))
      await oneTelling(async () => {
        const { toTell = [] } = await chrome.storage.local.get("toTell");
        await chrome.storage.local.set({ toTell: [...toTell, { ...what, workspace, who, at: Date.now() }].slice(-50) });
      });
    return null;
  }
}
const tellAgain = () =>
  oneTelling(async () => {
    const { toTell = [] } = await chrome.storage.local.get("toTell");
    if (!toTell.length) return;
    const { who: me } = await getConfig();
    const left = [];
    for (const { who, at, workspace, ...what } of toTell) {
      if (who !== me || Date.now() - at > 14 * 86_400_000) continue; // another account's, or too old to matter
      await api("settle", { method: "POST", workspace, body: what }).catch((e) => saysNo(e) || left.push({ who, at, workspace, ...what }));
    }
    await chrome.storage.local.set({ toTell: left });
  }).catch(() => undefined);

// ---------------------------------------------------------------- "Apply every day"
/** Your own day in this browser (2026-12-22). */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/**
 * Once a day, from the hour you chose in ColdDoor, today's list starts by itself while the browser is
 * open, with your switches: every job is filled, and submitted by itself only when you switched that
 * on and nothing is missing and there's no CAPTCHA. The rest wait for you on the Dashboard. With the
 * browser closed nothing runs: it starts when you open it again.
 */
async function dailyStart() {
  if ((await chrome.storage.local.get("dailyDay")).dailyDay === today()) return;
  const c = await getConfig();
  if (!c.key || !c.workspaces.some((w) => w.id === 0)) return;
  const d = await api("daily", { workspace: 0 }).catch(() => null);
  if (!d?.on || new Date().getHours() < (Number.isInteger(d.hour) ? d.hour : 10)) return;
  await chrome.storage.local.set({ dailyDay: today() });
  const jobs = Array.isArray(d.jobs) ? d.jobs : [];
  if (jobs.length) await addToBatch(jobs, d.submit === true);
}
// asked every 20 minutes; alarms can be lost when the browser restarts, so they're set again then
const keepDaily = () => chrome.alarms?.create("daily", { delayInMinutes: 1, periodInMinutes: 20 });
chrome.runtime.onStartup?.addListener(() => {
  void keepDaily();
  void forgetTabs().then(open);
});

// ------------------------------------------------------------ filling one job of the list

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
  const ok = /^(apply|apply now|apply here|apply online|apply for (this )?(job|role|position)|apply to (this )?(job|role|position)|start (your )?application|i'?m interested|apply with resume|(jetzt |online )?bewerben|postuler|je postule|(nu |direct )?solliciteren|solliciteer( nu| direct)?|aplicar( ahora)?|postular(me|se)?|inscribirme|candidatar-se|candidatar|candidatati|candidati( ora)?|invia candidatura|aplikuj( teraz)?|ansök( nu)?|sök jobbet|søk( nå| på stillingen)?|ansøg( nu)?|hae paikkaa)$/;
  const toThem = /^apply (to|at) (?!.*\b(linkedin|indeed|xing|seek)\b)[^.!?]{2,40}$/; // "Apply to Acme"
  const all = [...document.querySelectorAll("a, button, [role='button'], input[type='button']")].filter((x) => {
    const r = x.getBoundingClientRect();
    return (ok.test(text(x)) || toThem.test(text(x))) && r.width > 5 && r.height > 5 && !/linkedin|indeed|google|facebook|seek/i.test(`${x.href ?? ""} ${x.className}`);
  });
  // some sites (Recruitee) have a tab named "Apply" beside the button: the button first, and a tab opens when the mouse goes down on it
  const e = all.find((x) => x.getAttribute("role") !== "tab") ?? all[0];
  if (!e) return false;
  if (e.tagName === "A") e.removeAttribute("target"); // stay in this tab
  if (e.getAttribute("role") === "tab") e.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
  e.click();
  return true;
}

async function fillItem(job) {
  if (atWork.has(job)) return;
  atWork.add(job);
  try {
    await fillItemOnce(job);
  } finally {
    atWork.delete(job);
    void runBatch();
  }
}
async function fillItemOnce(job) {
  const item = await patchItem(job, { status: "opening", message: null });
  if (!item) return;
  /** You skipped, stopped or removed it while this was running. */
  const over = async () => !OPEN_STATES.has((await itemOf(job))?.status);
  const stop = async (status, message, reason = null) => {
    await patchItem(job, { status, message, reason });
  };
  try {
    let tab = item.tabId ? await chrome.tabs.get(item.tabId).catch(() => null) : null;
    if (!tab) {
      tab = await chrome.tabs.create({ url: item.url, active: false });
      await own(tab.id, { job, url: item.url, dash: item.dash });
      await patchItem(job, { tabId: tab.id });
    }
    tab = await loaded(tab.id);
    if (await over()) return;
    if (!tab) return couldnt(job, "The page didn't open.");
    if (!tab.url) return stop("blocked", NO_ACCESS, "permission"); // the browser only gives the address of a site the extension may enter
    const site = siteFor(hostOf(tab.url)); // it may have led somewhere else than the list said
    if (!mayDo(site, "list")) return stop("blocked", site.mode === "press" ? OPEN_IT(site) : site.why, "terms");
    if (!(await chrome.permissions.contains({ origins: [`${new URL(tab.url).origin}/*`] }))) return stop("blocked", NO_ACCESS, "permission");
    let form = null;
    let pressed = false;
    for (let i = 0; i < 12 && !form; i++) {
      if (await over()) return;
      const scan = await scanTab(await chrome.tabs.get(tab.id)).catch(() => null);
      if (scan?.account) return stop("blocked", signInFirst((await chrome.tabs.get(tab.id)).url), "sign-in"); // its tab stays open for you
      // one box alone may be a job alert or a newsletter beside the Apply button: that's pressed first
      if (scan && (scan.resumeInputs || scan.fields > 1 || scan.askable > 1 || (i > 3 && (scan.fields || scan.askable)))) form = scan;
      else if (i === 2 && !pressed) {
        pressed = Boolean((await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: pressApply }).catch(() => []))[0]?.result);
        if (pressed) await loaded(tab.id);
      } else {
        await sleep(1500);
        // its Apply opened the form in a tab of its own: that's the one to fill
        const other = pressed ? await followerOf(tab.id) : null;
        const there = other && (await loaded(other));
        if (there?.url && mayDo(siteFor(hostOf(there.url)), "list") && (await chrome.permissions.contains({ origins: [`${new URL(there.url).origin}/*`] }))) {
          tab = there;
          await patchItem(job, { tabId: tab.id });
        }
      }
    }
    if (!form) return stop("failed", "No application form found on that page. Open it and press its Apply button; the extension fills the form there.");
    await patchItem(job, { status: "filling" });
    await formIn(tab.id, (await chrome.tabs.get(tab.id)).url);
    const first = await fillTab(await chrome.tabs.get(tab.id), { jobId: job, workspace: 0, how: "list" });
    if (await over()) return;
    if (first.error) return stop(first.terms ? "blocked" : "failed", first.error, first.terms ? "terms" : null);
    const { autoNext = false } = await chrome.storage.local.get("autoNext");
    await patchItem(job, autoNext && goesOn(first) ? onItsWay(first) : afterFill(first));
    const last = autoNext ? await throughSteps(job, tab.id, first) : first;
    await patchItem(job, { pressed });
    await finish(job, last);
  } catch (e) {
    // once Submit may have been pressed, it's yours to check: never filled and sent again by itself
    if ((await itemOf(job))?.status === "submitting") await patchItem(job, { status: "unsure", auto: false, message: `Submit was pressed, but something stopped after it${e?.message ? ` (${String(e.message).slice(0, 120)})` : ""}. Open the page, or look for a confirmation email.` });
    else await couldnt(job, e?.message || "Couldn't fill this one. Open it and use the ColdDoor icon there.");
  }
}
/** A filled form that may go by itself: every check once more, then Submit. While the list is paused it waits. */
async function finish(job, filled) {
  const now = await itemOf(job);
  if (!now?.auto || now.status !== "ready" || !now.tabId) return;
  if (await paused()) return void (await patchItem(job, { waits: true, message: "Filled. The list is paused, so it isn't sent yet." }));
  const last = filled ?? (await summaryOf(now.tabId));
  if (now.waits) await patchItem(job, { waits: false, message: null });
  if (!last) return void (await patchItem(job, { message: "Check it, then submit." }));
  const hold = await whyHold(now.tabId, now, last, now.pressed);
  if (hold) await patchItem(job, { message: hold });
  else await submitItem(job, { auto: true });
}

/** An answer stands in the form, or is offered for it, that ColdDoor isn't sure of. Two records of it are looked at: either one is enough to wait. */
const guessed = (r) => (r.list ?? []).some((x) => x.value && x.sure === false) || (r.ai ?? []).some((a) => a.basis === "unsure");
/** It asks something only you can say (the right to work, the law, who referred you), even where it may stay empty. */
const asksYou = (r) => (r.missing ?? []).some((m) => m.yours);

/** Why a filled form should wait for you instead of submitting itself (null: it may go). */
async function whyHold(tabId, item, r, pressedApply) {
  if (!mayDo(r.site, "submit")) return r.site.why;
  if (r.captcha) return "This form has a CAPTCHA: open the page, solve it and press Submit there.";
  if (r.steps) return "This step is filled. The form has more: go to the next step.";
  if (r.idNumber) return "It asks for an ID or bank number. Check the company is real, then submit it yourself.";
  if (asksYou(r)) return "It asks something only you can say. Answer it, then submit.";
  if (guessed(r)) return "ColdDoor isn't sure of one of the answers. Check it, then submit.";
  if (r.askFailed) return "Some of the form's questions couldn't be answered just now. Check them, then submit.";
  if (r.attempt?.state === "unknown") return "Submit was pressed for this job before. Say whether it arrived first.";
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

// ------------------------------------------------------------ forms with steps

/** Nothing on this step needs you, and the form has another: with "Go through a form's steps" on, the list goes on by itself. */
const goesOn = (r) => Boolean(r.steps) && !r.captcha && !guessed(r) && !asksYou(r) && !r.askFailed && afterFill(r).status === "ready";
const onItsWay = (r) => ({ ...afterFill(r), status: "filling", message: `Step ${r.step ?? 1} is filled. On to the next one…` });

const stepping = new Set(); // tabs on their way to a next step: a second press does nothing
/** The form's next step, and what's on it filled in: because you pressed Next step, or for your list (below). */
async function nextOn(tabId, how = "press") {
  if (stepping.has(tabId)) return { error: "It's going to the next step right now." };
  stepping.add(tabId);
  try {
    return await toNext(tabId, how);
  } finally {
    stepping.delete(tabId);
  }
}
async function toNext(tabId, how) {
  const s = await summaryOf(tabId);
  const item = await itemOn(tabId);
  const went = await nextStep(await chrome.tabs.get(tabId));
  if (went.state === "submitted") {
    // some forms are sent with their last "Continue"
    await noteArrived(tabId, went);
    return { ...(await summaryOf(tabId)), arrived: true };
  }
  if (went.state === "unsure") {
    await noteUnsure(tabId, went);
    return { error: went.message, state: went.state };
  }
  if (went.state !== "moved") {
    const missing = went.missing?.length ? [...(s?.missing ?? []).filter((m) => !went.missing.some((x) => x.id === m.id)), ...went.missing] : (s?.missing ?? []);
    if (item) await patchItem(item.job, { status: went.state === "missing" ? "needs" : "page", missing, message: went.message });
    await redraw(tabId, { missing, note: went.message });
    return { error: went.message, state: went.state };
  }
  if (went.review) {
    // "check and send": nothing to fill in there
    const r = { ...s, missing: [], check: [], ai: [], yours: [], list: [], ticked: [], askFailed: false, filled: 0, trail: [...(s?.trail ?? []), { sig: s?.sig ?? null, answers: answersOf(s) }], sig: null, steps: false, review: true, step: (s?.step ?? 1) + 1, resumeBox: false, note: "This is the last step: check what it says, then submit." };
    await redraw(tabId, r);
    if (item) await patchItem(item.job, { ...afterFill(r), message: r.note });
    return r;
  }
  const r = await fillTab(await chrome.tabs.get(tabId), { jobId: s?.job?.id, workspace: s?.workspace, profileOnly: Boolean(s) && !s.job, how });
  if (item) await patchItem(item.job, r.error ? { status: "page", message: r.error } : how === "list" && goesOn(r) ? onItsWay(r) : afterFill(r));
  return r;
}

const MAX_STEPS = 12;
/** For your list, if you switched "Go through a form's steps" on: on to the next step for as long as nothing needs you. */
async function throughSteps(job, tabId, first) {
  let r = first;
  const been = new Set([first.sig]);
  for (let n = 0; n < MAX_STEPS && goesOn(r); n++) {
    if ((await itemOf(job))?.status !== "filling") return r; // its page was closed, or it went another way
    const next = await nextOn(tabId, "list");
    if (next.error || next.arrived) return r;
    r = next;
    if (r.review) return r;
    if (been.has(r.sig)) {
      await patchItem(job, { status: "page", message: "The form went back to a step it had before. Open the page to see why." });
      return r;
    }
    been.add(r.sig);
  }
  if ((await itemOf(job))?.status === "filling") await patchItem(job, afterFill(r)); // that's enough steps by itself
  return r;
}

// ------------------------------------------------------------ what you do with one of them

const busy = new Set(); // jobs being submitted or moved on right now: a second press does nothing

async function withItem(job, fn) {
  const item = await itemOf(job);
  if (!item) return { error: "That job isn't on the list any more. Fill it again." };
  const tab = item.tabId ? await chrome.tabs.get(item.tabId).catch(() => null) : null;
  if (!tab) {
    const message = "Its page was closed. Fill it again to reopen it.";
    await patchItem(job, ["unsure", "submitted", "submitting"].includes(item.status) ? { tabId: null } : { status: "closed", tabId: null, message });
    return { ...(await batchView()), error: message };
  }
  return fn(tab, item);
}
const alone = async (job, fn) => {
  if (busy.has(job)) return { ...(await batchView()), error: "That one is being worked on right now." };
  busy.add(job);
  try {
    return await fn();
  } finally {
    busy.delete(job);
  }
};

const showItem = (job, field) =>
  withItem(job, async (tab) => {
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
    if (field) await showField(tab.id, field);
    return { ok: true };
  });

async function dropItem(job) {
  const item = await itemOf(job);
  if (busy.has(job) || item?.status === "submitting") return { ...(await batchView()), error: "It's being submitted right now. Wait a moment." };
  await change((b) => {
    delete b.items[job];
    b.order = b.order.filter((id) => id !== job);
  });
  if (item?.tabId) await finishTabs({ tabId: item.tabId, cancel: true });
  return batchView();
}

const answerItem = (job, answers, keep) =>
  withItem(job, async (tab) => {
    const r = await setMissing(tab, { answers, keep, job, workspace: 0 });
    await patchItem(job, afterFill(r));
    return { ...(await batchView()), failed: r.failed };
  });

const stepItem = (job) =>
  alone(job, () =>
    withItem(job, async (tab) => {
      const r = await nextOn(tab.id);
      return { ...(await batchView()), ...(r.error && { error: r.error }) };
    }),
  );

const submitItem = (job, { auto = false } = {}) =>
  alone(job, () =>
    withItem(job, async (tab, item) => {
      if (item.status === "unsure") return { ...(await batchView()), error: "Submit was already pressed for this one. Say whether it arrived first." };
      if (item.status === "submitted") return batchView();
      // ColdDoor writes it down before anything is pressed; if it says no (or can't be reached), nothing is
      const what = (await summaryOf(tab.id)) ?? item;
      const site = what.site ?? siteFor(hostOf(tab.url));
      const no = async (why) => {
        await patchItem(job, { auto: false, message: why });
        return { ...(await batchView()), error: why };
      };
      if (!mayDo(site, auto ? "submit" : "press")) return no(site.why);
      const answers = allAnswers(what);
      const claim = await api("claim", { method: "POST", workspace: 0, body: { job, auto, answers, by: what.by ?? null, host: site.host ?? hostOf(tab.url), resume: what.resumeUsed ?? what.resumeName ?? null } }).catch((e) => ({ ok: false, why: `Not submitted: ${e.message}` }));
      if (!claim.ok) return no(claim.why ?? "Not submitted.");
      const attempt = claim.attempt ?? null;
      const nothingSent = () => tell({ job, attempt, result: "not-sent" });
      if (auto && !(await itemOf(job))?.auto) {
        await nothingSent(); // you pressed Stop meanwhile
        return batchView();
      }
      if (!(await patchItem(job, { status: "submitting", message: null, attempt }))) {
        await nothingSent();
        return batchView();
      }
      await chrome.alarms.create("batch", { periodInMinutes: 0.5 }); // if the browser stops this worker now, it's picked up as "not sure"
      const r = await submitTab(tab);
      const result = resultOf(r);
      const told = await tell({ job, attempt, result, proof: r.proof ?? null, evidence: r.evidence ?? null });
      if (result === "submitted" && (told?.state ?? "confirmed") === "confirmed") {
        await patchItem(job, { status: "submitted", message: `The site said: “${r.proof}”`, sentByItself: auto, auto: false });
        await redraw(tab.id, { applied: true, attempt: null, note: `The site said: “${r.proof}”` }).catch(() => undefined);
        void finishTabs({ tabId: tab.id }); // confirmed and written down: its page isn't needed
        return { ...(await batchView()), applied: told?.applied ?? null };
      }
      if (result !== "not-sent") {
        await patchItem(job, { status: "unsure", auto: false, message: r.message ?? "Submit was pressed, but nothing says whether it arrived. Look for a confirmation email." });
        await redraw(tab.id, { attempt: { state: "unknown", at: new Date().toISOString() } });
        return batchView();
      }
      const missing = r.missing?.length ? [...item.missing.filter((m) => !r.missing.some((x) => x.id === m.id)), ...r.missing] : item.missing;
      await patchItem(job, { status: r.state === "missing" ? "needs" : "page", auto: false, missing, message: r.message ?? "Open the page and finish it there." });
      return batchView();
    }),
  );

// ------------------------------------------------------------ the site says so itself

/** Writes down that an application went out (or may have) without ColdDoor having pressed Submit. */
const writeDown = async (s, job, workspace) =>
  (await api("claim", { method: "POST", workspace, body: { job, auto: false, again: true, answers: allAnswers(s), by: s?.by ?? null, host: s?.site?.host ?? null, resume: s?.resumeUsed ?? s?.resumeName ?? null } })).attempt ?? null;

/** A form that went away with its last "Continue" may have been sent: "not sure", for you to settle. */
async function noteUnsure(tabId, v) {
  const s = await summaryOf(tabId);
  const item = await itemOn(tabId);
  const job = s?.job?.id ?? item?.job;
  if (!job) return;
  const workspace = s?.workspace ?? 0;
  const attempt = await writeDown(s, job, workspace).catch(() => null);
  await tell({ job, workspace, attempt, result: "unknown", evidence: v.evidence });
  if (item && !workspace) await patchItem(item.job, { status: "unsure", auto: false, attempt, message: v.message });
  await redraw(tabId, { attempt: { state: "unknown", at: new Date().toISOString() }, note: v.message });
}

/** The site's own words that an application arrived, without ColdDoor having pressed Submit (you did, or a last "Continue" sent it). */
async function noteArrived(tabId, v) {
  const s = await summaryOf(tabId);
  const item = await itemOn(tabId);
  const mine = await ownedBy(tabId);
  const job = s?.job?.id ?? item?.job ?? mine?.job;
  if (!job) return;
  const workspace = s?.job ? (s.workspace ?? 0) : item ? 0 : (mine?.workspace ?? 0);
  let attempt = item?.status === "unsure" ? item.attempt : null;
  try {
    attempt ??= await writeDown(s, job, workspace);
    await tell({ job, workspace, attempt, result: "submitted", proof: v.proof, evidence: v.evidence });
  } catch (e) {
    if (e.status !== 403) throw e;
    await api("applied", { method: "POST", workspace, body: { job, applied: true } }); // this browser may not submit, but it may mark a job
  }
  if (item && !workspace) await patchItem(item.job, { status: "submitted", message: `The site said: “${v.proof}”`, auto: false });
  await redraw(tabId, { applied: true, attempt: null, note: `The site said: “${v.proof}”` });
  await formIn(tabId, v.evidence?.page);
  await finishTabs({ tabId });
}

/** The same opening still, by its address: /acme/jobs/4312/apply leads to /acme/jobs/4312/thanks, not to another job's page. */
const sameOpening = (from, to) => {
  try {
    if (siteOf(from) !== siteOf(to)) return false;
    const parts = (u) => `${new URL(u).pathname}/${new URL(u).search}`.toLowerCase().split(/[/?&=]+/).filter(Boolean);
    const [a, b] = [parts(from), parts(to)];
    const ids = a.filter((x) => /\d{3,}|[0-9a-f]{8}-/.test(x)); // the opening's own number, where its address has one
    return ids.length ? ids.some((x) => b.includes(x)) : a.slice(0, 2).join("/") === b.slice(0, 2).join("/");
  } catch {
    return false;
  }
};
/** A page that was filled, or that ColdDoor opened and only you could fill, has changed: does it say by now that the application arrived? */
async function noticeArrived(tabId) {
  const s = await summaryOf(tabId);
  const item = await itemOn(tabId);
  const mine = s?.job ? null : await ownedBy(tabId);
  if ((!s?.job && !mine?.said) || s?.applied || mine?.state === "closing" || item?.status === "submitting" || busy.has(item?.job)) return false;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab?.url || siteFor(hostOf(tab.url)).mode === "hand") return false;
  if (!s?.job && !sameOpening(mine.url, tab.url)) return false; // you may have gone to another opening: then it's for you to say
  const v = await saidOn(tab, s?.said ?? mine.said).catch(() => null);
  if (!v) return false;
  await noteArrived(tabId, v).catch(() => undefined);
  return true;
}

// ------------------------------------------------------------ tabs that come, change and go

/** An employer's "Apply" that opens the form in a tab of its own: that tab is filled, and belongs to the application too. */
chrome.tabs.onCreated?.addListener(async (tab) => {
  if (!tab.id || !tab.openerTabId) return;
  const mine = await follow(tab.id, tab.openerTabId);
  if (mine && (await pendingFills())[tab.openerTabId]) {
    await expectFill(tab.id, mine.job, mine.workspace);
    changed(tab.id); // it may have loaded already
  }
});
chrome.tabs.onRemoved.addListener(async (tabId) => {
  void forgetFill(tabId);
  void forgetTab(tabId);
  const item = await itemOn(tabId);
  if (!item) return;
  // one that was sent, or may have been, stays what it is
  const sent = ["submitted", "unsure", "submitting", "skipped"].includes(item.status);
  await patchItem(item.job, sent ? { tabId: null } : { status: "closed", tabId: null, message: "Its page was closed." });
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
  const site = siteFor(hostOf(tab.url));
  if (site.mode === "hand") return; // nothing is read or shown there; the popup has your details to copy
  if (site.mode === "press") return showNote(tabId, `On ${site.name}, press Alt+Shift+F (or Fill in the ColdDoor popup) once the form is open.`);
  filling.add(tabId);
  try {
    for (let i = 0; i < 8; i++) {
      // the form often appears a moment after the page has loaded
      const scan = await scanTab(tab).catch(() => null);
      if (scan?.account) return showNote(tabId, "Sign in here first. Once you're in and the application is open, ColdDoor fills it (or press Alt+Shift+F).");
      if (scan && (scan.fields || scan.resumeInputs || scan.askable)) {
        await forgetFill(tabId); // once per job: "Fill again" in the popup does it again
        for (const id of await formIn(tabId, tab.url)) await forgetFill(id); // the page it came from isn't waited for any more
        const r = await fillTab(tab, { jobId: pending.job, workspace: pending.workspace ?? 0, how: "list" });
        if (r?.error) await showProblem(tabId, r.error);
        return;
      }
      await sleep(1500);
      tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab?.url) return;
    }
    // a job description page: the form comes with its Apply step, and this tab is still waiting for it
    await saidAtFirst(tabId, await wordsOn(tabId)); // should you fill it in yourself: only words that aren't there yet count
    await showNote(tabId, "When you open the Apply step, ColdDoor fills the form for you (or press Alt+Shift+F).");
  } catch (e) {
    await showProblem(tabId, e?.message || "Couldn't fill this page. Click the ColdDoor icon instead.");
  } finally {
    filling.delete(tabId);
  }
}

const changed = (tabId) => void noticeArrived(tabId).then((done) => done || autoFill(tabId).then(() => noticeArrived(tabId)));
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === "complete") changed(tabId);
  else if (info.url) setTimeout(() => changed(tabId), 2000); // an Apply step that changes the page without loading a new one
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== "fill-form") return;
  const target = tab ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (!target) return;
  try {
    const r = await fillTab(target, await about(target));
    if (r?.error && r.site?.mode !== "hand") await showProblem(target.id, r.error);
    const item = await itemOn(target.id);
    if (item && !r.error) await patchItem(item.job, afterFill(r));
    if (!r.error) for (const id of [target.id, ...(await formIn(target.id, target.url))]) await forgetFill(id);
  } catch (e) {
    await showProblem(target.id, e?.message || "Something went wrong. Try the ColdDoor icon instead.");
  }
});

void closeDue(); // what was about to close when the browser stopped this worker

// the key is for the extension's own pages, never for scripts in a web page
chrome.storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" })?.catch?.(() => undefined);

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  void keepDaily();
  if (reason !== "install") return;
  const { key } = await getConfig();
  if (!key) chrome.runtime.openOptionsPage();
});
