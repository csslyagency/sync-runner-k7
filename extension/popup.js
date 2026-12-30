// The popup: which job this page is, a Fill button, what was filled and where it's from, the form's next
// step, and whether it arrived. On sites whose terms don't allow tools: your details, to copy.
const DEFAULT_SERVER = "https://colddoor.vercel.app";
const view = document.getElementById("view");
const foot = document.getElementById("foot");
const where = document.getElementById("where");
const state = { tab: null, look: null, job: null, choosing: false, profileOnly: false, result: null, busy: null, error: null, server: DEFAULT_SERVER, workspaces: [], workspace: 0 };

const send = (msg) =>
  new Promise((resolve) =>
    chrome.runtime.sendMessage(msg, (r) => resolve(chrome.runtime.lastError || !r ? { error: "The extension restarted. Close this and click the icon again." } : r)),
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
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const day = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "");
const show = (...nodes) => view.replaceChildren(...nodes);
const waiting = (text) => h("p", { class: "muted center pad", role: "status" }, h("span", { class: "spinner" }), ` ${text}`);

function renderConnect(message) {
  foot.hidden = true;
  where.replaceChildren();
  show(
    h(
      "section",
      { class: "card" },
      h("h2", {}, "Connect ColdDoor"),
      h("p", { class: "muted" }, message || "The extension fills forms with your ColdDoor details once it's connected to your account."),
      h("ol", { class: "steps" }, h("li", {}, "Open ColdDoor → Settings → Browser extension."), h("li", {}, "Choose what it may do, and press Connect.")),
      h("div", { class: "row" }, h("a", { class: "btn primary", href: `${state.server}/settings#extension`, target: "_blank" }, "Open ColdDoor Settings"), h("button", { class: "btn", onclick: () => chrome.runtime.openOptionsPage() }, "Paste a code")),
    ),
  );
}

function renderError(message, { withNext = false } = {}) {
  show(
    h(
      "section",
      { class: "card" },
      h("p", { class: "muted" }, message),
      withNext && state.tab?.id ? h("button", { class: "btn primary wide", onclick: nextJob }, "Open the next job on your list →") : null,
    ),
  );
}

/** Which workspace the details, the job and the file come from: always in sight when there's more than one. */
function renderWhere() {
  where.replaceChildren();
  if (state.workspaces.length < 2) return;
  where.append(
    h("label", { for: "workspace" }, "Workspace"),
    h(
      "select",
      { id: "workspace", class: "input", onchange: (e) => switchTo(Number(e.target.value)) },
      ...state.workspaces.map((w) => h("option", { value: w.id, selected: w.id === state.workspace }, w.name)),
    ),
  );
}

async function switchTo(id) {
  await send({ type: "workspace", id });
  Object.assign(state, { workspace: id, job: null, choosing: false, profileOnly: false, result: null, error: null });
  show(waiting("Looking at this page…"));
  await lookAgain({ workspace: id });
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
  Object.assign(state, { job, choosing: false, result: null, busy: "Getting this job's details…" });
  render();
  const look = await send({ type: "look", tabId: state.tab.id, job: job.id, workspace: state.workspace });
  state.busy = null;
  if (look?.error) return renderError(look.error);
  state.look = look;
  state.job = look.ctx.job ?? job;
  render();
}

function chooser() {
  const ctx = state.look.ctx;
  const [one, more] = state.workspace !== 0 ? ["listing", "listings"] : ["job", "jobs"];
  const list = h("div", { class: "list" });
  const fillList = (jobs, searched = false) =>
    list.replaceChildren(
      ...(jobs.length ? jobs.map((j) => h("button", { class: "pick", onclick: () => choose(j) }, h("span", { class: "pick-title" }, j.title), h("span", { class: "muted small" }, `${j.company}${j.score !== null ? ` · ${pct(j.score)}` : ""}`))) : searched ? [h("p", { class: "muted small" }, `No open ${more} match that.`)] : []),
    );
  fillList(ctx.candidates ?? []);
  let timer = null;
  const input = h("input", {
    class: "input",
    type: "search",
    "aria-label": "Search ColdDoor",
    placeholder: one === "job" ? "Search ColdDoor: company or role" : "Search this workspace: client or title",
    oninput: (e) => {
      clearTimeout(timer);
      const q = e.target.value.trim();
      timer = setTimeout(async () => {
        if (q.length < 2) return fillList(ctx.candidates ?? []);
        const r = await send({ type: "search", q, workspace: state.workspace });
        fillList(r?.jobs ?? [], true);
      }, 250);
    },
  });
  return h(
    "section",
    { class: "card" },
    h("h2", {}, state.job ? `Pick another ${one}` : `Which ${one} is this?`),
    h("p", { class: "muted small" }, ctx.candidates?.length ? "ColdDoor wasn't sure. Pick it, or search:" : `ColdDoor didn't recognise this page. Search for the ${one}:`),
    input,
    list,
    h(
      "div",
      { class: "row" },
      state.job ? h("button", { class: "btn ghost", onclick: () => ((state.choosing = false), render()) }, "Back") : null,
      !state.job ? h("button", { class: "btn ghost", onclick: () => ((state.choosing = false), (state.profileOnly = true), render()) }, `Go on without a ${one}`) : null,
    ),
  );
}

/** What you already did at this company: an email, or an application to another role. */
function historyNotes(history, company) {
  if (!history) return [];
  const out = [];
  const e = history.emailed;
  if (e)
    out.push(
      e.status === "approved" || e.status === "scheduled"
        ? `An email to ${company} is already planned${e.at ? ` (${day(e.at)})` : ""}.`
        : `You emailed ${company}${e.at ? ` on ${day(e.at)}` : ""}${e.replied ? ", and they replied" : ""}.`,
    );
  for (const a of history.applied ?? []) out.push(`You applied here to ${a.title}${a.at ? ` on ${day(a.at)}` : ""}.`);
  return out;
}

const FROM = { profile: "your profile", saved: "you said so before", you: "you told ColdDoor", dates: "from the dates in your profile", typed: "you typed it", left: "you left it empty", kept: "it was there already", file: "your file", consent: "ticked, as you allowed" };

/** One field: what's in it, where that's from, and a click that shows it on the page. */
function fieldLine(x, by) {
  const from = x.from === "missing" ? null : x.from === "ai" ? `written by ${by ?? "the AI"}` : FROM[x.from];
  const why = [from, x.why].filter(Boolean).join(" · ");
  return h(
    "li",
    {},
    h("button", { class: "link strong", title: "Show it on the page", onclick: () => send({ type: "show-field", tabId: state.tab.id, id: x.id }) }, x.label),
    x.value ? `: ${x.value}` : null,
    why ? h("span", { class: `block tiny ${x.sure === false ? "warn-text" : ""}` }, why) : null,
  );
}

function resultBlock(r) {
  const lines = [];
  const step = r.stepNow ? `Step ${r.stepNow}${r.stepsAll ? ` of ${r.stepsAll}` : ""}: f` : r.step > 1 ? `Step ${r.step}: f` : "F";
  if (!r.review) lines.push(h("p", { class: "ok" }, `${step}illed ${plural(r.filled, "field")}${r.resume === "attached" ? ` and attached ${r.resumeName ?? "your file"}` : ""}.`));
  const list = r.list ?? [];
  const toCheck = list.filter((x) => x.value && x.sure === false && x.from !== "missing");
  const written = list.filter((x) => ["ai", "dates"].includes(x.from) && x.sure !== false);
  const rest = list.filter((x) => x.from !== "missing" && !toCheck.includes(x) && !written.includes(x));
  if (toCheck.length) lines.push(h("p", { class: "warn-text strong" }, `${plural(toCheck.length, "answer")} to check (marked amber)`), h("ul", { class: "small bullets" }, ...toCheck.map((x) => fieldLine(x, r.by))));
  if (written.length) lines.push(h("p", { class: "ai-text strong" }, `${plural(written.length, "answer")} written for you (marked blue). Read ${written.length === 1 ? "it" : "each one"}:`), h("ul", { class: "small bullets" }, ...written.map((x) => fieldLine(x, r.by))));
  if (rest.length) lines.push(h("details", { class: "small" }, h("summary", {}, `Everything else that was filled (${rest.length})`), h("ul", { class: "bullets" }, ...rest.map((x) => fieldLine(x, r.by)))));
  const typed = (r.missing ?? []).filter((m) => m.type !== "file");
  if (typed.length) lines.push(h("p", { class: "warn-text strong" }, `${plural(typed.length, "thing")} for you to say`), h("p", { class: "muted small" }, "Type them in the ColdDoor box on the page (bottom right). They go into the form, and are remembered for the next ones."));
  if (r.captcha) lines.push(h("p", { class: "warn-text small" }, "This form has a CAPTCHA: solve it on the page before you submit."));
  const labels = new Set([...typed.map((m) => m.label), ...toCheck.map((x) => x.label)]);
  const left = (r.check ?? []).filter((c) => !labels.has(c.label));
  if (left.length)
    lines.push(
      h("p", { class: "warn-text strong" }, `Left for you (marked amber): ${left.length}`),
      h("ul", { class: "small muted bullets" }, ...left.slice(0, 6).map((c) => h("li", {}, `${c.label}: ${c.why}`)), left.length > 6 ? h("li", {}, `and ${left.length - 6} more`) : null),
    );
  if (r.note) lines.push(h("p", { class: "muted small" }, r.note));
  lines.push(h("p", { class: "muted small" }, r.steps ? "When this step looks right, go to the next one." : "Check every field, then press Submit on the form yourself."));
  return h("section", { class: "card result" }, ...lines);
}

/** Submit was pressed for this job and nothing says whether it arrived: that's asked before anything else. */
function openQuestion(attempt) {
  return h(
    "section",
    { class: "card ask" },
    h("p", { class: "warn-text strong" }, `Submit was pressed for this job${attempt.at ? ` on ${day(attempt.at)}` : ""}, and nothing says whether it arrived.`),
    h("p", { class: "muted small" }, "Look at the page, or for a confirmation email. It won't be sent again until you say it didn't arrive."),
    h("div", { class: "row" }, h("button", { class: "btn primary", onclick: () => said(true) }, "It arrived"), h("button", { class: "btn", onclick: () => said(false) }, "It didn't arrive")),
  );
}

const during = async (text, msg) => {
  Object.assign(state, { busy: text, error: null });
  render();
  const r = await send({ tabId: state.tab.id, job: state.job?.id, workspace: state.workspace, ...msg });
  state.busy = null;
  return r;
};

async function said(arrived) {
  const r = await during("Saving…", { type: "said", arrived });
  if (r?.error) state.error = r.error;
  else {
    state.look.ctx.attempt = null;
    if (arrived) Object.assign(state.job, { mark: "applied" });
    if (r.applied) state.look.ctx.applied = r.applied;
  }
  render();
}

async function markApplied(applied) {
  const r = await during(applied ? "Saving…" : "Undoing…", { type: "applied", applied });
  if (r?.error) state.error = r.error;
  else {
    state.job = { ...state.job, mark: r.mark };
    Object.assign(state.look.ctx, { applied: r.applied, ...(applied && { attempt: null }) });
  }
  render();
}

async function nextJob() {
  state.busy = "Finding the next job on your list…";
  if (state.look) render();
  else show(waiting(state.busy));
  const r = await send({ type: "next", tabId: state.tab.id, job: state.job?.id, workspace: state.workspace });
  state.busy = null;
  if (r?.error || !r?.job) {
    const message = r?.error ?? r?.message ?? "That's everything on today's list.";
    if (!state.look) return renderError(message);
    state.error = message;
    return render();
  }
  window.close(); // the tab opens the job and fills it when it loads
}

async function fill() {
  state.result = null;
  const r = await during("Filling the form…", { type: "fill", profileOnly: !state.job });
  if (r?.error && r.filled === undefined) state.error = r.error;
  else state.result = r;
  render();
}

async function nextStep() {
  const r = await during("Going to the next step…", { type: "step" });
  if (r?.error) state.error = r.error;
  else {
    state.result = r;
    if (r.arrived) state.job = { ...state.job, mark: "applied" };
  }
  render();
}

/** On a site whose terms rule tools out: nothing is read or filled there, your details are here to copy. */
function byHand() {
  const { ctx, site } = state.look;
  const v = ctx.values ?? {};
  const rows = [
    ["Name", v.full_name], ["Email", v.email], ["Phone", v.phone], ["Location", v.location], ["LinkedIn", v.linkedin], ["GitHub", v.github], ["Website", v.website],
    ["Headline", v.headline], ["Years of experience", v.years_experience], ["Notice period", v.notice_period], ["Cover letter", ctx.kit?.cover_letter],
  ].filter(([, x]) => x);
  const copy = (text) => async (e) => {
    const b = e.currentTarget;
    await navigator.clipboard.writeText(text).then(() => (b.textContent = "Copied ✓"), () => (b.textContent = "Couldn't copy"));
    setTimeout(() => (b.textContent = "Copy"), 1500);
  };
  return h(
    "section",
    { class: "card" },
    h("p", { class: "warn-text small" }, site.why),
    h("div", { class: "copy" }, ...rows.flatMap(([label, text]) => [h("span", { class: "muted small" }, label), h("span", { class: "small cut", title: text }, text), h("button", { class: "btn tight", "aria-label": `Copy ${label}`, onclick: copy(text) }, "Copy")])),
    state.job && !appliedMark(state.job.mark) ? h("button", { class: "btn primary wide", onclick: () => markApplied(true) }, "I applied: mark it applied") : null,
    h("a", { class: "small", href: `${state.server}/profile`, target: "_blank" }, "Change these in ColdDoor"),
  );
}

function render() {
  const { look } = state;
  if (!look) return;
  renderWhere();
  const { ctx, site } = look;
  const work = state.workspace !== 0;
  if (state.choosing || (!state.job && !state.profileOnly)) {
    show(chooser());
    renderFoot();
    return;
  }
  const parts = [];
  if (state.job) {
    parts.push(h("section", { class: "card" }, jobCard(state.job), h("button", { class: "link small", onclick: () => ((state.choosing = true), render()) }, `Not this ${work ? "listing" : "job"}?`)));
    const notes = historyNotes(ctx.history, state.job.company);
    if (notes.length) parts.push(h("section", { class: "plain notice" }, ...notes.map((n) => h("p", { class: "warn-text small" }, n))));
  } else {
    parts.push(h("section", { class: "card" }, h("p", { class: "muted small" }, "With your profile only: no cover letter, and nothing to mark applied."), h("button", { class: "link small", onclick: () => ((state.profileOnly = false), (state.choosing = true), render()) }, "Pick the job instead")));
  }
  const error = state.error ? h("p", { class: "error", role: "alert" }, state.error) : null;
  if (site?.mode === "hand") {
    parts.push(byHand());
    if (error) parts.push(error);
    if (state.busy) parts.push(waiting(state.busy));
    show(...parts);
    renderFoot();
    return;
  }
  const open = state.job && ctx.attempt?.state === "unknown" ? ctx.attempt : null;
  if (open) parts.push(openQuestion(open));

  const hasForm = Boolean(look.fields || look.resumeInputs || look.askable);
  if (!state.result) {
    const bits = [h("p", { class: "muted small" }, hasForm ? `This page has ${plural(look.fields, "field")} ColdDoor knows${look.resumeInputs ? " and a box for a file" : ""}.` : "No application form on this page yet. Open the Apply step, then click the icon again.")];
    if (look.askable)
      bits.push(
        h(
          "p",
          { class: "muted small" },
          ctx.aiAnswers
            ? `${look.askable} of the form's own question${look.askable === 1 ? "" : "s"}: answered from your profile when you fill (marked blue).`
            : `${look.askable} of the form's own question${look.askable === 1 ? "" : "s"}. What your dates and earlier answers settle is filled; for the rest, switch on AI answers in ColdDoor → Settings → Browser extension.`,
        ),
      );
    if (ctx.resume && look.resumeInputs) bits.push(h("p", { class: "muted small" }, `${work ? "File" : "Résumé"} for this job: ${ctx.resume.label} (${ctx.resume.filename}).${ctx.resumes ? ` You have ${ctx.resumes}` : ""}`));
    if (!ctx.resume && look.resumeInputs) {
      const allowed = !ctx.permissions || ctx.permissions.includes("files");
      bits.push(h("p", { class: "warn-text small" }, !allowed ? "This browser may not attach files (ColdDoor → Settings → Browser extension)." : work ? "This workspace has no PDF yet: add one in its Settings, under Sending email." : "No résumé in ColdDoor yet: upload one on the Best fit page."));
    }
    if (!work && !ctx.values?.phone) bits.push(h("p", { class: "small" }, h("a", { href: `${state.server}/profile#answers`, target: "_blank" }, "Add your phone and standard answers"), h("span", { class: "muted" }, " (notice period, CTC…) in ColdDoor so they're filled too.")));
    if (look.needsKit && state.job)
      bits.push(
        h("p", { class: "muted small" }, ctx.kit ? "Cover letter: ready." : (ctx.kitNote ?? (ctx.gemini ? `Cover letter: ${ctx.claude ? "Gemini (or Claude, if Gemini can't)" : "Gemini"} writes it when you fill (about 15 s).` : "Connect Gemini (or Claude) in ColdDoor to have the cover letter written."))),
      );
    if (hasForm && site?.why) bits.push(h("p", { class: "muted small" }, site.why));
    parts.push(h("section", { class: "plain" }, ...bits));
  }

  if (error) parts.push(error);
  if (state.busy) parts.push(waiting(state.busy));
  else if (state.result) {
    parts.push(resultBlock(state.result));
    if (state.result.steps) parts.push(h("button", { class: "btn primary wide", onclick: nextStep }, "Next step →"));
    else if (state.job && !open) {
      const applied = appliedMark(state.job.mark);
      parts.push(
        applied
          ? h("div", { class: "row" }, h("span", { class: "chip good big" }, "Marked applied ✓"), h("button", { class: "link small", onclick: () => markApplied(false) }, "Undo"))
          : h("button", { class: "btn primary wide", onclick: () => markApplied(true) }, "I submitted it: mark applied"),
      );
      if (applied && !work) parts.push(h("button", { class: "btn primary wide", onclick: nextJob }, "Next job on your list →"));
    }
    if (!open) parts.push(h("button", { class: "btn ghost wide", onclick: fill }, "Fill again"));
  } else if (!open) {
    parts.push(h("button", { class: "btn primary wide", disabled: !hasForm, onclick: fill }, "Fill this form"));
    parts.push(h("p", { class: "muted tiny center" }, "Nothing is submitted: you check the form and press Submit. Shortcut: Alt+Shift+F"));
    if (state.job && !appliedMark(state.job.mark)) parts.push(h("button", { class: "link small center-block", onclick: () => markApplied(true) }, "Already applied? Mark it applied"));
    if (!work) parts.push(h("button", { class: "link small center-block", onclick: nextJob }, state.job ? "Skip: next job on your list →" : "Open the next job on your list →"));
  }
  show(...parts);
  renderFoot();
}

function renderFoot() {
  const ctx = state.look?.ctx;
  if (!ctx) return;
  const a = ctx.applied ?? { today: 0, total: 0 };
  const w = state.workspaces.find((x) => x.id === state.workspace);
  const base = !w || w.id === 0 ? "" : w.mode === "contractor" ? "/c" : "/f";
  foot.hidden = false;
  foot.replaceChildren(
    base ? h("span", {}, w.name) : h("span", {}, ctx.perDay ? `Applied today: ${a.today} of ${ctx.perDay}` : `Applied today: ${a.today}`),
    state.job ? h("a", { href: base ? `${state.server}${base}/opportunities/${state.job.id}` : `${state.server}/jobs/${state.job.id}`, target: "_blank" }, "Open in ColdDoor") : h("a", { href: `${state.server}${base || "/dashboard"}`, target: "_blank" }, base ? "Open workspace" : "Dashboard"),
  );
}

async function lookAgain(more = {}) {
  const look = await send({ type: "look", tabId: state.tab.id, ...more });
  if (look?.error) return look.status === 401 ? renderConnect(look.error) : renderError(look.error);
  Object.assign(state, { look, job: look.ctx.job, workspace: look.workspace ?? 0, result: look.last ?? null });
  const { workspaces } = await chrome.storage.local.get("workspaces");
  if (Array.isArray(workspaces)) state.workspaces = workspaces;
  render();
}

const newer = (a, b) => {
  const [x, y] = [a, b].map((v) => String(v ?? "0").split(".").map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};

async function start() {
  const { server, key, ended, workspaces, latest } = await chrome.storage.local.get(["server", "key", "ended", "workspaces", "latest"]);
  state.server = (server || DEFAULT_SERVER).replace(/\/+$/, "");
  if (!key) return renderConnect(ended);
  state.workspaces = Array.isArray(workspaces) ? workspaces : [];
  if (newer(latest, chrome.runtime.getManifest().version)) {
    const note = document.getElementById("update");
    note.hidden = false;
    note.replaceChildren(h("a", { href: `${state.server}/settings#extension`, target: "_blank" }, `Version ${latest} is ready`), " in ColdDoor → Settings → Browser extension.");
  }
  // popup.html?tab=<id> (opened as a page) works on that tab; normally it's the tab you're looking at
  const forced = Number(new URLSearchParams(location.search).get("tab"));
  const tab = forced ? await chrome.tabs.get(forced).catch(() => null) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  state.tab = tab;
  if (!tab?.id || !/^https?:/i.test(tab.url || "")) return renderError("Open a job application page, then click the ColdDoor icon. Or start with today's list:", { withNext: Boolean(tab?.id) });
  await lookAgain();
}

document.getElementById("openSettings").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});
start();
