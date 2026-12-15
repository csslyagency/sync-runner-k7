// The popup: which job this page is, a Fill button, what was filled, and "I submitted it".
const DEFAULT_SERVER = "https://colddoor.vercel.app";
const view = document.getElementById("view");
const foot = document.getElementById("foot");
const state = { tab: null, look: null, job: null, choosing: false, result: null, busy: null, server: DEFAULT_SERVER };

const send = (msg) =>
  new Promise((resolve) =>
    chrome.runtime.sendMessage(msg, (r) => resolve(chrome.runtime.lastError ? { error: "The extension restarted. Close this and click the icon again." } : r)),
  );

/** Tiny element builder: h("p", {class: "x"}, "text", child). */
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}

const pct = (s) => (s === null || s === undefined ? "" : `${Math.round(s)}%`);
const appliedMark = (m) => m && m !== "saved" && m !== "hidden";

function show(...nodes) {
  view.replaceChildren(...nodes);
}

function renderConnect(message) {
  foot.hidden = true;
  show(
    h(
      "section",
      { class: "card" },
      h("h2", {}, "Connect ColdDoor"),
      h("p", { class: "muted" }, message || "The extension needs your ColdDoor key to fill forms with your details."),
      h(
        "ol",
        { class: "steps" },
        h("li", {}, "Open ColdDoor → Settings → Browser extension."),
        h("li", {}, "Click Connect the extension (or copy the key and paste it in this extension's settings)."),
      ),
      h("div", { class: "row" }, h("a", { class: "btn primary", href: `${state.server}/settings#extension`, target: "_blank" }, "Open ColdDoor Settings"), h("button", { class: "btn", onclick: () => chrome.runtime.openOptionsPage() }, "Paste a key")),
    ),
  );
}

function renderError(message) {
  show(h("section", { class: "card" }, h("p", { class: "muted" }, message)));
}

function jobCard(job) {
  return h(
    "div",
    { class: "job" },
    h(
      "div",
      { class: "job-main" },
      h("p", { class: "company" }, job.company, job.closed ? h("span", { class: "chip warn" }, "No longer listed") : null),
      h("p", { class: "title" }, job.title),
      job.where ? h("p", { class: "muted small" }, job.where) : null,
    ),
    h("div", { class: "job-side" }, job.score !== null && job.score !== undefined ? h("span", { class: `score ${job.score >= 80 ? "good" : job.score >= 60 ? "ok" : ""}` }, pct(job.score)) : null, appliedMark(job.mark) ? h("span", { class: "chip good" }, "Applied ✓") : null),
  );
}

async function choose(job) {
  state.job = job;
  state.choosing = false;
  state.result = null;
  state.busy = "Getting this job's details…";
  render();
  const look = await send({ type: "look", tabId: state.tab.id, job: job.id });
  state.busy = null;
  if (look?.error) return renderError(look.error);
  state.look = look;
  state.job = look.ctx.job ?? job;
  render();
}

function chooser() {
  const ctx = state.look.ctx;
  const list = h("div", { class: "list" });
  const fillList = (jobs) =>
    list.replaceChildren(
      ...(jobs.length ? jobs.map((j) => h("button", { class: "pick", onclick: () => choose(j) }, h("span", { class: "pick-title" }, j.title), h("span", { class: "muted small" }, `${j.company}${j.score !== null ? ` · ${pct(j.score)}` : ""}`))) : [h("p", { class: "muted small" }, "No matching open jobs.")]),
    );
  fillList(ctx.candidates ?? []);
  let timer = null;
  const input = h("input", {
    class: "input",
    type: "search",
    placeholder: "Search ColdDoor: company or role",
    oninput: (e) => {
      clearTimeout(timer);
      const q = e.target.value.trim();
      timer = setTimeout(async () => {
        if (q.length < 2) return fillList(ctx.candidates ?? []);
        const r = await send({ type: "search", q });
        fillList(r?.jobs ?? []);
      }, 250);
    },
  });
  return h(
    "section",
    { class: "card" },
    h("h2", {}, state.job ? "Pick another job" : "Which job is this?"),
    h("p", { class: "muted small" }, ctx.candidates?.length ? "ColdDoor wasn't sure. Pick it, or search:" : "ColdDoor didn't recognise this page. Search for the job:"),
    input,
    list,
    h(
      "div",
      { class: "row" },
      state.job ? h("button", { class: "btn ghost", onclick: () => ((state.choosing = false), render()) }, "Back") : null,
      !state.job ? h("button", { class: "btn ghost", onclick: () => ((state.choosing = false), (state.profileOnly = true), render()) }, "Fill without a job") : null,
    ),
  );
}

function resultBlock(r) {
  const lines = [];
  lines.push(h("p", { class: "ok" }, `Filled ${r.filled} field${r.filled === 1 ? "" : "s"}${r.resume === "attached" ? " and attached your résumé" : ""}.`));
  if (r.resume === "failed") lines.push(h("p", { class: "warn-text" }, "Couldn't attach the résumé here: drop it in yourself."));
  if (r.kept) lines.push(h("p", { class: "muted small" }, `${r.kept} field${r.kept === 1 ? " was" : "s were"} already filled; left as they were.`));
  if (r.check?.length)
    lines.push(
      h("p", { class: "warn-text strong" }, `Left for you (marked amber): ${r.check.length}`),
      h("ul", { class: "small muted bullets" }, ...r.check.slice(0, 6).map((c) => h("li", {}, `${c.label} — ${c.why}`)), r.check.length > 6 ? h("li", {}, `and ${r.check.length - 6} more`) : null),
    );
  if (r.note) lines.push(h("p", { class: "muted small" }, r.note));
  lines.push(h("p", { class: "muted small" }, "Check every field, then press Submit on the form yourself."));
  return h("section", { class: "card result" }, ...lines);
}

async function markApplied(applied) {
  state.busy = applied ? "Saving…" : "Undoing…";
  render();
  const r = await send({ type: "applied", job: state.job.id, applied });
  state.busy = null;
  if (r?.error) {
    state.error = r.error;
  } else {
    state.job = { ...state.job, mark: r.mark };
    state.look.ctx.applied = r.applied;
    state.error = null;
  }
  render();
}

async function fill() {
  state.busy = "Filling the form…";
  state.result = null;
  state.error = null;
  render();
  const r = await send({ type: "fill", tabId: state.tab.id, job: state.job?.id, profileOnly: !state.job });
  state.busy = null;
  if (r?.error && r.filled === undefined) state.error = r.error;
  else state.result = r;
  render();
}

function render() {
  const { look } = state;
  if (!look) return;
  const ctx = look.ctx;
  if (state.choosing || (!state.job && !state.profileOnly)) {
    show(chooser());
    renderFoot();
    return;
  }
  const parts = [];
  if (state.job) {
    parts.push(h("section", { class: "card" }, jobCard(state.job), h("button", { class: "link small", onclick: () => ((state.choosing = true), render()) }, "Not this job?")));
  } else {
    parts.push(h("section", { class: "card" }, h("p", { class: "muted small" }, "Filling with your profile only: no cover letter, and nothing to mark applied."), h("button", { class: "link small", onclick: () => ((state.profileOnly = false), (state.choosing = true), render()) }, "Pick the job instead")));
  }

  const formLine = look.fields || look.resumeInputs ? `This page has ${look.fields} field${look.fields === 1 ? "" : "s"} ColdDoor knows${look.resumeInputs ? " and a résumé box" : ""}.` : "No application form on this page yet. Open the Apply step, then click the icon again.";
  const bits = [h("p", { class: "muted small" }, formLine)];
  if (ctx.resume && look.resumeInputs) bits.push(h("p", { class: "muted small" }, `Résumé: ${ctx.resume.label} (${ctx.resume.filename})`));
  if (!ctx.resume && look.resumeInputs) bits.push(h("p", { class: "warn-text small" }, "No résumé in ColdDoor yet: upload one on the Best fit page."));
  if (!ctx.values?.phone) bits.push(h("p", { class: "small" }, h("a", { href: `${state.server}/profile#answers`, target: "_blank" }, "Add your phone and standard answers"), h("span", { class: "muted" }, " (notice period, CTC…) in ColdDoor so they're filled too.")));
  if (look.needsKit && state.job) bits.push(h("p", { class: "muted small" }, ctx.kit ? "Cover letter and answers: ready." : ctx.gemini ? "Cover letter and answers: Gemini writes them when you fill (about 15 s)." : "Connect Gemini in ColdDoor to have the cover letter written."));
  parts.push(h("section", { class: "plain" }, ...bits));

  if (state.error) parts.push(h("p", { class: "error" }, state.error));
  if (state.busy) parts.push(h("p", { class: "muted center pad" }, h("span", { class: "spinner" }), ` ${state.busy}`));
  else if (state.result) {
    parts.push(resultBlock(state.result));
    if (state.job) {
      parts.push(
        appliedMark(state.job.mark)
          ? h("div", { class: "row" }, h("span", { class: "chip good big" }, "Marked applied ✓"), h("button", { class: "link small", onclick: () => markApplied(false) }, "Undo"))
          : h("button", { class: "btn primary wide", onclick: () => markApplied(true) }, "I submitted it: mark applied"),
      );
    }
    parts.push(h("button", { class: "btn ghost wide", onclick: fill }, "Fill again"));
  } else {
    parts.push(h("button", { class: "btn primary wide", disabled: !(look.fields || look.resumeInputs), onclick: fill }, "Fill this form"));
    parts.push(h("p", { class: "muted tiny center" }, "Nothing is submitted: you check the form and press Submit. Shortcut: Alt+Shift+F"));
    if (state.job && !appliedMark(state.job.mark)) parts.push(h("button", { class: "link small center-block", onclick: () => markApplied(true) }, "Already applied? Mark it applied"));
  }
  show(...parts);
  renderFoot();
}

function renderFoot() {
  const ctx = state.look?.ctx;
  if (!ctx) return;
  const a = ctx.applied ?? { today: 0, total: 0 };
  foot.hidden = false;
  foot.replaceChildren(
    h("span", {}, ctx.perDay ? `Applied today: ${a.today} of ${ctx.perDay}` : `Applied today: ${a.today}`),
    state.job ? h("a", { href: `${state.server}/jobs/${state.job.id}`, target: "_blank" }, "Open in ColdDoor") : h("a", { href: `${state.server}/dashboard`, target: "_blank" }, "Dashboard"),
  );
}

async function start() {
  const { server, key } = await chrome.storage.local.get(["server", "key"]);
  state.server = (server || DEFAULT_SERVER).replace(/\/+$/, "");
  if (!key) return renderConnect();
  // popup.html?tab=<id> (opened as a page) works on that tab; normally it's the tab you're looking at
  const forced = Number(new URLSearchParams(location.search).get("tab"));
  const tab = forced ? await chrome.tabs.get(forced).catch(() => null) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  state.tab = tab;
  if (!tab?.id || !/^https?:/i.test(tab.url || "")) return renderError("Open a job application page, then click the ColdDoor icon.");
  const look = await send({ type: "look", tabId: tab.id });
  if (look?.error) return look.status === 401 ? renderConnect(look.error) : renderError(look.error);
  state.look = look;
  state.job = look.ctx.job;
  render();
}

document.getElementById("openSettings").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});
start();
