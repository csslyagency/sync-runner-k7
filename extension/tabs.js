// The tabs ColdDoor opened for an application: which application each belongs to, and when it may close.
// Written down on disk before anything happens, as the browser stops this worker when it likes, and an
// update of the extension starts it afresh while the tabs stay. A tab that isn't here is never closed.
//
//   open → closing (the application is confirmed and written down) → gone
//
// One application can have more than one tab: an employer's "Apply" may open the form in a tab of its
// own. That one counts once its form was filled, or the site's own words were seen there; any other tab
// you open from a page (a privacy policy, the company's site) stays yours.

export const siteOf = (url) => {
  try {
    return new URL(url).hostname.split(".").slice(-2).join(".");
  } catch {
    return "";
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The one in front of you gives you a moment to read what the site says. */
const READ_IT_MS = 5000;
const KEEP_MS = 3 * 86_400_000;

const read = async () => (await chrome.storage.local.get("tabs")).tabs ?? {};
let writing = Promise.resolve();
/** One change at a time, so two tabs never overwrite each other. */
function change(fn) {
  const done = writing.then(async () => {
    const all = await read();
    const out = fn(all);
    for (const [id, t] of Object.entries(all)) if (Date.now() - t.at > KEEP_MS) delete all[id];
    await chrome.storage.local.set({ tabs: all });
    return out;
  });
  writing = done.catch(() => undefined);
  return done;
}

/** ColdDoor opened this tab for that job. dash: the ColdDoor page you started it from. */
export const own = (tabId, { job, workspace = 0, url, dash = null }) =>
  change((all) => void (all[tabId] = { attempt: crypto.randomUUID(), job, workspace, dash, url, sites: [siteOf(url)].filter(Boolean), waits: true, state: "open", at: Date.now() }));

export const ownedBy = async (tabId) => (await read())[tabId] ?? null;
export const isOwned = async (tabId) => Boolean(await ownedBy(tabId));

/** A tab that one of these opened while it was still looking for its form: it may be the form's. */
export const follow = (tabId, openerId) =>
  change((all) => {
    const from = all[openerId];
    if (!from?.waits || from.state !== "open" || all[tabId]) return null;
    return (all[tabId] = { ...from, sites: [...from.sites], from: openerId, maybe: true, at: Date.now() });
  });
/** The tab its Apply step opened, if it did. */
export const followerOf = async (tabId) => Number(Object.entries(await read()).find(([, t]) => t.from === tabId)?.[0]) || null;

/** The application's form is in this tab (or the site's answer to it): this is one of its tabs for sure, wherever it has led. */
export const formIn = (tabId, url) =>
  change((all) => {
    const t = all[tabId];
    if (!t) return [];
    delete t.maybe;
    if (siteOf(url)) t.url = url;
    if (siteOf(url) && !t.sites.includes(siteOf(url))) t.sites.push(siteOf(url));
    const same = Object.entries(all).filter(([, x]) => x.attempt === t.attempt);
    for (const [, x] of same) x.waits = false;
    return same.map(([id]) => Number(id));
  });

/** What the page said about applications before anything was sent, so only new words count later (an update of the extension forgets the rest). */
export const saidAtFirst = (tabId, said) =>
  change((all) => {
    if (all[tabId]) all[tabId].said = said.slice(0, 20);
  });

export const forgetTab = (tabId) =>
  change((all) => {
    delete all[tabId];
  });
/** The browser was started again: its tabs have new numbers. */
export const forgetTabs = () => change((all) => Object.keys(all).forEach((id) => delete all[id]));

/**
 * The application is confirmed and written down (or, with cancel, you passed it over): its tabs aren't
 * needed any more. Written down first and then done, so a worker that's stopped in between goes on with it.
 */
export async function finishTabs({ tabId = null, job = null, workspace = 0, cancel = false }) {
  const { closeDone = true } = await chrome.storage.local.get("closeDone");
  if (!closeDone && !cancel) return;
  const all = await read();
  const attempts = new Set(Object.entries(all).filter(([id, t]) => (tabId ? Number(id) === tabId : t.job === job && t.workspace === workspace)).map(([, t]) => t.attempt));
  if (!attempts.size) return;
  const ids = Object.entries(all).filter(([, t]) => attempts.has(t.attempt) && !t.maybe).map(([id]) => Number(id));
  const front = (await Promise.all(ids.map((id) => chrome.tabs.get(id).catch(() => null)))).some((t) => t?.active);
  const wait = front && !cancel ? READ_IT_MS : 0;
  await change((now) => {
    for (const id of ids) if (now[id]) Object.assign(now[id], { state: "closing", closeAt: Date.now() + wait, waits: false });
  });
  await chrome.alarms?.create("tabs", { delayInMinutes: 0.5 }); // should this worker be stopped meanwhile
  if (wait) await sleep(wait);
  await closeDue(ids);
}

/** Closes what is due (now: these have waited), whoever asks and however often. */
export async function closeDue(now = []) {
  const due = Object.entries(await read()).filter(([id, t]) => t.state === "closing" && (now.includes(Number(id)) || t.closeAt <= Date.now()));
  for (const [key, t] of due) {
    const id = Number(key);
    const tab = await chrome.tabs.get(id).catch(() => null);
    await forgetTab(id);
    // closed already; or it has gone to another site since, or the browser won't say where it is: then it's yours
    if (!tab?.url || !t.sites.includes(siteOf(tab.url))) continue;
    await chrome.tabs.remove(id).catch(() => undefined);
    if (!tab.active || !t.dash) continue;
    const dash = await chrome.tabs.get(t.dash).catch(() => null);
    if (dash && dash.windowId === tab.windowId) await chrome.tabs.update(dash.id, { active: true }).catch(() => undefined);
  }
  const left = Object.values(await read()).some((t) => t.state === "closing");
  if (left) await chrome.alarms?.create("tabs", { delayInMinutes: 0.5 });
}
