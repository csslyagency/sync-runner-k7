// The extension's background worker: does the work for the popup, the keyboard shortcut and the
// box in the page, and accepts the one-click connect from ColdDoor's Settings page.
import { api, fillTab, getConfig, lookAt, setConfig, showProblem } from "./shared.js";

// Sites allowed to hand the extension a key (also listed under externally_connectable in the manifest)
const COLDDOOR_ORIGINS = [/^https:\/\/colddoor\.vercel\.app$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];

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
        chrome.tabs.get(msg.tabId).then((tab) => lookAt(tab, msg.job)),
        sendResponse,
      );
    case "fill":
      return reply(
        chrome.tabs.get(msg.tabId).then((tab) => fillTab(tab, { jobId: msg.job, profileOnly: msg.profileOnly })),
        sendResponse,
      );
    case "applied":
      return reply(api("applied", { method: "POST", body: { job: msg.job, applied: msg.applied !== false } }), sendResponse);
    case "search":
      return reply(api(`search?q=${encodeURIComponent(msg.q ?? "")}`), sendResponse);
    case "me":
      return reply(api("me"), sendResponse);
    default:
      return false;
  }
});

// Settings → Browser extension → Connect: ColdDoor's own page hands over the key it just made.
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
  return false;
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== "fill-form") return;
  const target = tab ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (!target) return;
  try {
    const r = await fillTab(target, {});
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
