import { api, DEFAULT_SERVER, getConfig, setConfig } from "./shared.js";

const $ = (id) => document.getElementById(id);
const status = $("status");
const message = $("message");

function setStatus(on, text) {
  status.replaceChildren();
  const dot = document.createElement("span");
  dot.className = `dot${on ? " on" : ""}`;
  const t = document.createElement("span");
  t.textContent = text;
  status.append(dot, t);
}

async function refresh() {
  const c = await getConfig();
  $("server").value = c.server === DEFAULT_SERVER ? "" : c.server;
  $("settingsLink").href = `${c.server}/settings#extension`;
  if (!c.key) return setStatus(false, "Not connected");
  try {
    const me = await api("me", { config: c });
    setStatus(true, `Connected as ${me.name || me.email || "you"}${me.resume ? "" : " · no résumé uploaded yet"}`);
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
  const key = $("key").value.trim();
  let server = ($("server").value.trim() || DEFAULT_SERVER).replace(/\/+$/, "");
  message.textContent = "";
  if (!/^cdx_[A-Za-z0-9_-]{20,100}$/.test(key)) {
    message.textContent = "That doesn't look like a ColdDoor extension key (it starts with cdx_).";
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
    const me = await api("me", { config: { server, key } });
    await setConfig({ server, key });
    $("key").value = "";
    message.textContent = `Connected as ${me.name || me.email}.`;
  } catch (err) {
    message.textContent = err.message;
  }
  refresh();
});

$("disconnect").addEventListener("click", async () => {
  await chrome.storage.local.remove(["key"]);
  message.textContent = "Disconnected. The key still works until you turn it off in ColdDoor.";
  refresh();
});

chrome.storage.onChanged.addListener(refresh);
refresh();
