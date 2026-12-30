import { api, connect, DEFAULT_SERVER, forgetConnection, getConfig, setConfig } from "./shared.js";
import { SITES } from "./sites.js";

const $ = (id) => document.getElementById(id);
const message = $("message");
const MAY = { fill: "fill forms", files: "attach your résumé", ai: "have answers written", submit: "press Submit when you say so", save: "remember answers and mark jobs applied" };

function setStatus(on, text, more = "") {
  $("status").replaceChildren(Object.assign(document.createElement("span"), { className: `dot${on ? " on" : ""}` }), Object.assign(document.createElement("span"), { textContent: text }));
  $("may").textContent = more;
}

async function refresh() {
  const c = await getConfig();
  $("server").value = c.server === DEFAULT_SERVER ? "" : c.server;
  $("settingsLink").href = `${c.server}/settings#extension`;
  $("disconnect").hidden = !c.key;
  if (!c.key) return setStatus(false, c.ended ?? "Not connected");
  try {
    const me = await api("me", { workspace: c.workspaces[0].id });
    const may = (me.permissions ?? Object.keys(MAY)).map((p) => MAY[p]).filter(Boolean);
    const rooms = (me.workspaces ?? c.workspaces).map((w) => w.name);
    setStatus(true, `Connected as ${me.name || me.email || "you"}`, `In ${rooms.join(", ")}. It may ${may.join(", ")}.`);
  } catch (e) {
    setStatus(false, e.message);
  }
}

/** A ColdDoor on another address needs permission to be reached. */
async function allowServer(server) {
  if (server === DEFAULT_SERVER) return true;
  const origin = `${new URL(server).origin}/*`;
  if (await chrome.permissions.contains({ origins: [origin] })) return true;
  return chrome.permissions.request({ origins: [origin] });
}

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const code = $("code").value.trim();
  let server = ($("server").value.trim() || DEFAULT_SERVER).replace(/\/+$/, "");
  message.textContent = "";
  if (!/^cd[cx]_[A-Za-z0-9_-]{20,100}$/.test(code)) {
    message.textContent = "That doesn't look like a code from ColdDoor (it starts with cdc_).";
    return;
  }
  try {
    server = new URL(server).origin;
  } catch {
    message.textContent = "Enter the address you open ColdDoor at, like https://colddoor.vercel.app.";
    return;
  }
  if (!(await allowServer(server))) {
    message.textContent = "The extension needs permission to reach that address.";
    return;
  }
  try {
    if (code.startsWith("cdc_")) await connect(server, code);
    else {
      // a key of a ColdDoor from before codes
      await api("me", { config: { server, key: code } });
      await forgetConnection();
      await setConfig({ server, key: code });
    }
    $("code").value = "";
    message.textContent = "Connected.";
  } catch (err) {
    message.textContent = err.message;
  }
  refresh();
});

$("disconnect").addEventListener("click", async () => {
  const c = await getConfig();
  const ended = await api("leave", { method: "POST", workspace: c.workspaces[0].id }).then(() => true, () => false);
  await forgetConnection();
  message.textContent = ended ? "Disconnected." : "Disconnected here. If this browser is still listed in ColdDoor → Settings → Browser extension, end it there too.";
  refresh();
});

// ---------------------------------------------------------------- filling by itself

const EVERY_SITE = { origins: ["https://*/*"] };

async function refreshAuto() {
  const { autoFill = true, autoNext = false, closeDone = true } = await chrome.storage.local.get(["autoFill", "autoNext", "closeDone"]);
  $("autoFill").checked = autoFill;
  $("autoNext").checked = autoNext;
  $("closeDone").checked = closeDone;
  const all = await chrome.permissions.contains(EVERY_SITE);
  $("allowAll").hidden = all;
  $("revokeAll").hidden = !all;
  $("allowStatus").textContent = all
    ? "Allowed on every site: jobs you open from ColdDoor fill themselves on company sites too."
    : "Only on careers services for now. On other sites, click the ColdDoor icon (or Alt+Shift+F).";
}

for (const id of ["autoFill", "autoNext", "closeDone"]) $(id).addEventListener("change", (e) => chrome.storage.local.set({ [id]: e.target.checked }));

$("allowAll").addEventListener("click", async () => {
  // asked from your click, as Chrome requires; the extension still only acts on tabs you opened from ColdDoor or clicked it on
  await chrome.permissions.request(EVERY_SITE).catch(() => false);
  refreshAuto();
});

$("revokeAll").addEventListener("click", async () => {
  await chrome.permissions.remove(EVERY_SITE).catch(() => false);
  refreshAuto();
});

// ---------------------------------------------------------------- what it does where

const names = (...modes) => SITES.filter((s) => modes.includes(s.mode)).map((s) => s.name).join(", ");
$("sitesSubmit").textContent = names("submit");
$("sitesFill").textContent = names("fill");
$("sitesPress").textContent = names("press");
$("sitesHand").textContent = names("hand");
$("version").textContent = chrome.runtime.getManifest().version;

chrome.storage.onChanged.addListener((what) => {
  if (["key", "ended", "permissions", "workspaces"].some((k) => k in what && JSON.stringify(what[k].oldValue) !== JSON.stringify(what[k].newValue))) refresh();
});
refresh();
refreshAuto();
