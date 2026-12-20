// The extension's background worker: does the work for the popup, the keyboard shortcut and the
// box in the page, accepts the one-click connect from ColdDoor's Settings page, and fills a job's
// form by itself when you opened that job from ColdDoor (Dashboard → Apply, or Next job). It never
// submits anything: you check the form and press Submit.
import { api, expectFill, fillTab, forgetFill, getConfig, lookAt, openNextJob, pendingFills, scanTab, setConfig, showNote, showProblem } from "./shared.js";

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
        chrome.tabs.get(msg.tabId).then(async (tab) => lookAt(tab, msg.job ?? (await pendingFills())[tab.id]?.job)),
        sendResponse,
      );
    case "fill":
      return reply(
        chrome.tabs.get(msg.tabId).then((tab) => fillTab(tab, { jobId: msg.job, profileOnly: msg.profileOnly })),
        sendResponse,
      );
    case "applied":
      return reply(api("applied", { method: "POST", body: { job: msg.job, applied: msg.applied !== false } }), sendResponse);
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
  return false;
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
  if (reason !== "install") return;
  const { key } = await getConfig();
  if (!key) chrome.runtime.openOptionsPage();
});
