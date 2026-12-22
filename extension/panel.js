// The small ColdDoor box in the page's corner: what was filled, what's left (typed here once), and "I submitted it".
// Sent to the page on its own, like form.js: it must not use anything from outside its own body.

export function colddoorPanel(summary) {
  const ID = "colddoor-apply-panel";
  let host = document.getElementById(ID);
  if (!summary) {
    host?.remove();
    return true;
  }
  if (!host) {
    host = document.createElement("div");
    host.id = ID;
    host.style.cssText = "all: initial; position: fixed; z-index: 2147483647; right: 16px; bottom: 16px;";
    document.documentElement.appendChild(host);
    host.attachShadow({ mode: "open" });
  }
  const root = host.shadowRoot;
  root.replaceChildren();
  const el = (tag, css, text) => {
    const e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const font = "font: 13px/1.45 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #0f1222;";
  const box = el("div", `${font} width: 300px; max-height: 70vh; overflow: auto; background: #fff; border: 1px solid #e6e3f5; border-radius: 16px; box-shadow: 0 18px 50px -12px rgba(20,16,60,.35); padding: 14px 14px 12px;`);
  const head = el("div", "display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px;");
  const brand = el("div", "display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 13px;");
  const dot = el("span", "display: inline-block; width: 18px; height: 18px; border-radius: 6px; background: linear-gradient(135deg, #7c5cff, #38bdf8);");
  brand.append(dot, el("span", "", "ColdDoor"));
  const close = el("button", "all: unset; cursor: pointer; color: #8b8fa3; font-size: 18px; line-height: 1; padding: 2px 6px; border-radius: 8px;", "×");
  close.title = "Close";
  close.onclick = () => host.remove();
  head.append(brand, close);
  box.append(head);

  const line = (text, color) => box.append(el("p", `margin: 0 0 6px; ${color ? `color: ${color};` : ""}`, text));
  if (summary.busy) line(summary.busy, "#5b5f76");
  if (summary.error) line(summary.error, "#b42318");
  if (summary.job) box.append(el("p", "margin: 0 0 8px; font-weight: 600;", `${summary.job.title} · ${summary.job.company}`));
  if (summary.filled !== undefined) {
    line(`Filled ${summary.filled} field${summary.filled === 1 ? "" : "s"}${summary.resume === "attached" ? " and attached your résumé" : ""}.`);
    if (summary.resume === "failed") line("Couldn't attach the résumé here: drop it in yourself.", "#b45309");
    if (summary.resume === "none" && summary.resumeWanted) line("No résumé box found on this step.", "#5b5f76");
  }
  if (summary.ai?.length) {
    box.append(
      el(
        "p",
        "margin: 8px 0 4px; font-weight: 600; color: #1d4ed8;",
        `${summary.by ? `${summary.by} wrote` : "The AI wrote"} ${summary.ai.length} answer${summary.ai.length === 1 ? "" : "s"} (marked blue). Read each one:`,
      ),
    );
    const ul = el("ul", "margin: 0 0 6px; padding-left: 18px; color: #5b5f76;");
    for (const a of summary.ai.slice(0, 6)) ul.append(el("li", "margin: 2px 0;", `${a.label}${/[?:.]$/.test(a.label) ? "" : ":"} ${a.answer}`));
    if (summary.ai.length > 6) ul.append(el("li", "", `and ${summary.ai.length - 6} more`));
    box.append(ul);
  }
  // what ColdDoor didn't know: type it here once, it goes into the form and is kept for the next ones
  const missing = (summary.missing ?? []).filter((m) => m.type !== "file");
  const need = missing.filter((m) => m.required);
  const optional = missing.filter((m) => !m.required);
  const typed = new Set(missing.map((m) => m.label));
  const others = (summary.check ?? []).filter((c) => !typed.has(c.label));
  if (others.length) {
    box.append(el("p", "margin: 8px 0 4px; font-weight: 600; color: #b45309;", `Left for you on the page (${others.length}, marked amber):`));
    const ul = el("ul", "margin: 0 0 6px; padding-left: 18px; color: #5b5f76;");
    for (const c of others.slice(0, 8)) ul.append(el("li", "margin: 2px 0;", `${c.label} — ${c.why}`));
    if (others.length > 8) ul.append(el("li", "", `and ${others.length - 8} more`));
    box.append(ul);
  }
  if (summary.captcha) line("This form has a CAPTCHA: solve it on the page before you submit.", "#b45309");
  if (missing.length && summary.done) {
    const control = "box-sizing: border-box; width: 100%; margin: 3px 0 0; padding: 7px 9px; border: 1px solid #d9d5e8; border-radius: 9px; background: #fff; color: #0f1222; font: inherit; outline: none;";
    const fields = [];
    const row = (m) => {
      const wrap = el("label", "display: block; margin: 0 0 8px;");
      if (m.type === "consent" || m.type === "checkbox") {
        const tick = el("input", "margin: 2px 8px 0 0; flex: none; accent-color: #5b42f3;");
        tick.type = "checkbox";
        const line2 = el("span", "display: flex; align-items: flex-start; font-size: 12.5px; color: #3a3d52;");
        line2.append(tick, el("span", "", m.question));
        wrap.append(line2);
        fields.push({ m, value: () => (tick.checked ? "yes" : "") });
        return wrap;
      }
      const name = el("span", "display: block; font-size: 12.5px; font-weight: 600; color: #3a3d52;", m.question + (m.required ? " *" : ""));
      wrap.append(name);
      let input;
      if (m.options?.length) {
        input = el("select", control);
        input.append(el("option", "", "Choose…"));
        input.options[0].value = "";
        for (const o of m.options) {
          const opt = el("option", "", o);
          opt.value = o;
          input.append(opt);
        }
      } else {
        input = el(m.type === "long" ? "textarea" : "input", control + (m.type === "long" ? " min-height: 64px; resize: vertical;" : ""));
        if (m.type === "number") input.type = "number";
        else if (m.type === "date") input.type = "date";
        input.placeholder = m.type === "combo" ? "Typed, then picked from their list" : "";
      }
      input.onkeydown = (e) => e.stopPropagation(); // the page's own shortcuts stay out of it
      wrap.append(input);
      fields.push({ m, value: () => input.value.trim() });
      return wrap;
    };
    box.append(el("p", "margin: 10px 0 6px; font-weight: 600; color: #b45309;", need.length ? `${need.length} thing${need.length === 1 ? "" : "s"} ColdDoor doesn't know. Type ${need.length === 1 ? "it" : "them"} here:` : "Optional: add these if you like"));
    for (const m of need) box.append(row(m));
    if (need.length && optional.length) {
      const more = el("details", "margin: 0 0 8px;");
      more.append(el("summary", "cursor: pointer; color: #5b5f76; font-size: 12.5px; margin-bottom: 6px;", `${optional.length} optional field${optional.length === 1 ? "" : "s"}`));
      for (const m of optional) more.append(row(m));
      box.append(more);
    } else for (const m of optional) box.append(row(m));
    const keep = el("label", "display: flex; align-items: center; gap: 7px; margin: 2px 0 8px; font-size: 12px; color: #5b5f76;");
    const keepBox = el("input", "accent-color: #5b42f3;");
    keepBox.type = "checkbox";
    keepBox.checked = true;
    keep.append(keepBox, el("span", "", "Remember for the next forms (in your ColdDoor details)"));
    box.append(keep);
    const save = el("button", "all: unset; box-sizing: border-box; display: block; width: 100%; text-align: center; cursor: pointer; border: 1px solid #5b42f3; color: #5b42f3; font-weight: 600; border-radius: 12px; padding: 8px 12px; margin-bottom: 8px;", "Fill these in");
    save.onclick = () => {
      const answers = fields.map((f) => ({ id: f.m.id, question: f.m.question, type: f.m.type, value: f.value() })).filter((a) => a.value);
      if (!answers.length) return void (save.textContent = "Type an answer first");
      save.textContent = "Filling…";
      chrome.runtime.sendMessage({ type: "set-missing", job: summary.job?.id, answers, keep: keepBox.checked }, (res) => {
        if (chrome.runtime.lastError || !res || res.error) save.textContent = res?.error ?? "Couldn't reach ColdDoor. Try again.";
        else if (res.failed) save.textContent = `${res.failed} didn't fit their field: check them on the page`;
      });
    };
    box.append(save);
  }
  if (summary.note) line(summary.note, "#5b5f76");
  if (summary.done) {
    box.append(el("p", "margin: 8px 0 10px; color: #5b5f76;", "Check every field, then press Submit on the form yourself."));
    if (summary.job) {
      const btn = el(
        "button",
        "all: unset; box-sizing: border-box; display: block; width: 100%; text-align: center; cursor: pointer; background: #5b42f3; color: #fff; font-weight: 600; border-radius: 12px; padding: 9px 12px;",
        summary.applied ? "Marked applied ✓" : "I submitted it: mark applied",
      );
      // the next role on today's list opens in this tab and fills itself (you still press Submit there)
      const next = el(
        "button",
        "all: unset; box-sizing: border-box; display: block; width: 100%; text-align: center; cursor: pointer; margin-top: 8px; border: 1px solid #d9d4f7; color: #3b2bb5; font-weight: 600; border-radius: 12px; padding: 8px 12px;",
        "Next job on your list →",
      );
      next.onclick = () => {
        next.textContent = "Finding the next job…";
        chrome.runtime.sendMessage({ type: "next", job: summary.job.id }, (res) => {
          if (chrome.runtime.lastError || !res || res.error) next.textContent = res?.error ?? "Couldn't reach ColdDoor. Try again.";
          else if (!res.job) next.textContent = res.message ?? "That's everything on today's list.";
          else next.textContent = `Opening ${res.job.title} · ${res.job.company}…`;
        });
      };
      btn.onclick = () => {
        if (summary.applied) return;
        btn.textContent = "Saving…";
        chrome.runtime.sendMessage({ type: "applied", job: summary.job.id, applied: true }, (res) => {
          if (chrome.runtime.lastError || !res || res.error) {
            btn.textContent = res?.error ?? "Couldn't reach ColdDoor. Try again.";
            return;
          }
          summary.applied = true;
          btn.textContent = `Marked applied ✓ · ${res.applied?.today ?? 1} today`;
          btn.style.background = "#059669";
          if (!next.isConnected) box.append(next);
        });
      };
      box.append(btn);
      if (summary.applied) box.append(next);
    }
  }
  root.append(box);
  return true;
}
