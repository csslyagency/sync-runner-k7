// The small ColdDoor box in the page's corner: what was filled and where each answer is from, what's left
// (typed here once), the form's next step, and whether it arrived.
// Sent to the page on its own, like form.js: it must not use anything from outside its own body.

export function colddoorPanel(summary) {
  const ID = "colddoor-apply-panel";
  let host = document.getElementById(ID);
  // the page can see that the box is there, but not into it (this name is the extension's own)
  if (host && !globalThis.colddoorBox) {
    host.remove();
    host = null;
  }
  if (!summary) {
    host?.remove();
    globalThis.colddoorBox = null;
    return true;
  }
  if (!host) {
    host = document.createElement("div");
    host.id = ID;
    host.style.cssText = "all: initial; position: fixed; z-index: 2147483647; right: 16px; bottom: 16px;";
    document.documentElement.appendChild(host);
    globalThis.colddoorBox = host.attachShadow({ mode: "closed" });
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync("button:focus-visible, summary:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid #5b42f3; outline-offset: 1px; } button:hover { opacity: .88; }");
      globalThis.colddoorBox.adoptedStyleSheets = [sheet];
    } catch {
      // an older browser: it works without these
    }
  }
  const root = globalThis.colddoorBox;
  const el = (tag, css, text) => {
    const e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  };
  /** A button. Only a real click counts: the page can't press it for you. */
  const button = (css, text, act) => {
    const b = el("button", `all: unset; box-sizing: border-box; cursor: pointer; ${css}`, text);
    b.type = "button";
    b.onclick = (e) => e.isTrusted && act(b);
    return b;
  };
  const WIDE = "display: block; width: 100%; text-align: center; font-weight: 600; border-radius: 12px; padding: 9px 12px; margin-top: 8px;";
  const MAIN = `${WIDE} background: #5b42f3; color: #fff;`;
  const PLAIN = `${WIDE} border: 1px solid #d9d4f7; color: #3b2bb5;`;
  const ask = (msg, then) =>
    chrome.runtime.sendMessage(msg, (res) => then(chrome.runtime.lastError || !res ? { error: "Couldn't reach ColdDoor. Reload this page and try again." } : res));

  const box = el("section", "font: 13px/1.45 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #0f1222; box-sizing: border-box; width: min(312px, calc(100vw - 32px)); max-height: 72vh; overflow: auto; background: #fff; border: 1px solid #e6e3f5; border-radius: 16px; box-shadow: 0 18px 50px -12px rgba(20,16,60,.35); padding: 14px;");
  box.setAttribute("aria-label", "ColdDoor");
  const head = el("div", "display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px;");
  const brand = el("div", "display: flex; align-items: center; gap: 8px; font-weight: 700; min-width: 0;");
  brand.append(el("span", "flex: none; width: 18px; height: 18px; border-radius: 6px; background: linear-gradient(135deg, #7c5cff, #38bdf8);"), el("span", "", "ColdDoor"));
  if (summary.place) brand.append(el("span", "font-weight: 600; font-size: 11.5px; color: #3b2bb5; background: #efecff; border-radius: 8px; padding: 1px 7px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;", summary.place));
  const close = button("color: #6b6f85; font-size: 18px; line-height: 1; padding: 2px 6px; border-radius: 8px;", "×", () => host.remove());
  close.setAttribute("aria-label", "Close this box");
  head.append(brand, close);
  box.append(head);

  const line = (text, color) => box.append(el("p", `margin: 0 0 6px; ${color ? `color: ${color};` : ""}`, text));
  const title = (text, color = "#0f1222") => box.append(el("p", `margin: 8px 0 4px; font-weight: 600; color: ${color};`, text));
  const AMBER = "#b45309";
  const SOFT = "#5b5f76";
  if (summary.busy) {
    const p = el("p", `margin: 0 0 6px; color: ${SOFT};`, summary.busy);
    p.setAttribute("role", "status");
    box.append(p);
  }
  if (summary.error) line(summary.error, "#b42318");
  if (summary.job) box.append(el("p", "margin: 0 0 8px; font-weight: 600;", `${summary.job.title} · ${summary.job.company}`));

  // Submit was pressed, and nobody said that it arrived: that's asked first
  const open = summary.attempt?.state === "unknown" && !summary.applied;
  if (open) {
    const at = summary.attempt.at ? ` on ${new Date(summary.attempt.at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : "";
    line(`Submit was pressed for this job${at}, and nothing says whether it arrived. Look at this page or for a confirmation email:`, AMBER);
    const row = el("div", "display: flex; gap: 8px; margin: 0 0 10px;");
    const say = (arrived) => (b) => {
      b.textContent = "Saving…";
      ask({ type: "said", arrived }, (r) => r.error && (b.textContent = r.error));
    };
    row.append(button(`${MAIN} margin: 0; flex: 1;`, "It arrived", say(true)), button(`${PLAIN} margin: 0; flex: 1;`, "It didn't", say(false)));
    box.append(row);
  }
  if (summary.filled !== undefined) {
    const step = summary.stepNow ? `Step ${summary.stepNow}${summary.stepsAll ? ` of ${summary.stepsAll}` : ""}: f` : summary.step > 1 ? `Step ${summary.step}: f` : "F";
    if (!summary.review) line(`${step}illed ${summary.filled} field${summary.filled === 1 ? "" : "s"}${summary.resume === "attached" ? ` and attached ${summary.resumeName ?? "your file"}` : ""}.`);
    if (summary.resume === "none" && summary.resumeWanted && summary.done && !summary.review) line("No box for a file found on this step.", SOFT);
  }

  // every field, with what's in it and where that is from; a click goes to it on the page
  const FROM = { profile: "your profile", saved: "you said so before", you: "you told ColdDoor", dates: "from the dates in your profile", ai: `written by ${summary.by ?? "the AI"}`, typed: "you typed it", left: "you left it empty", kept: "it was there already", file: "your file", consent: "ticked, as you allowed" };
  const all = summary.list ?? [];
  const entry = (x) => {
    const li = el("li", "margin: 4px 0;");
    const go = button("font-weight: 600; text-decoration: underline; text-decoration-color: #cfc9f2; text-underline-offset: 2px;", x.label, () => ask({ type: "show-field", id: x.id }, () => undefined));
    go.title = "Show it on the page";
    li.append(go);
    if (x.value) li.append(el("span", "color: #3a3d52;", `: ${x.value}`));
    const why = [x.from === "missing" ? null : FROM[x.from], x.why].filter(Boolean).join(" · ");
    if (why) li.append(el("span", `display: block; font-size: 11.5px; color: ${x.sure === false ? AMBER : SOFT};`, why));
    return li;
  };
  const listOf = (items) => {
    const ul = el("ul", "margin: 0 0 6px; padding-left: 16px;");
    for (const x of items) ul.append(entry(x));
    return ul;
  };
  const written = all.filter((x) => ["ai", "dates"].includes(x.from) && x.sure !== false);
  if (written.length) {
    title(`${written.length} answer${written.length === 1 ? "" : "s"} written for you (marked blue). Read ${written.length === 1 ? "it" : "each one"}:`, "#1d4ed8");
    box.append(listOf(written.slice(0, 6)));
  }
  const rest = all.filter((x) => !written.slice(0, 6).includes(x) && x.from !== "missing");
  if (rest.length) {
    const more = el("details", "margin: 0 0 8px;");
    more.append(el("summary", `cursor: pointer; color: ${SOFT}; font-size: 12.5px;`, `Everything else that was filled (${rest.length})`), listOf(rest));
    box.append(more);
  }

  // what ColdDoor didn't know: type it here once, it goes into the form and is kept for the next ones
  const missing = (summary.missing ?? []).filter((m) => m.type !== "file");
  const need = missing.filter((m) => m.required);
  const offered = missing.filter((m) => !m.required && m.suggested); // something nobody is sure of: always in sight
  const optional = missing.filter((m) => !m.required && !m.suggested);
  const typed = new Set(missing.map((m) => m.label));
  const others = (summary.check ?? []).filter((c) => !typed.has(c.label));
  if (others.length) {
    title(`Left for you on the page (${others.length}, marked amber):`, AMBER);
    const ul = el("ul", `margin: 0 0 6px; padding-left: 16px; color: ${SOFT};`);
    for (const c of others.slice(0, 8)) ul.append(el("li", "margin: 2px 0;", `${c.label}: ${c.why}`));
    if (others.length > 8) ul.append(el("li", "", `and ${others.length - 8} more`));
    box.append(ul);
  }
  if (summary.captcha) line("This form has a CAPTCHA: solve it on the page before you submit.", AMBER);
  if (missing.length && summary.done) {
    const control = "box-sizing: border-box; width: 100%; margin: 3px 0 0; padding: 7px 9px; border: 1px solid #b9b3d6; border-radius: 9px; background: #fff; color: #0f1222; font: inherit;";
    const fields = [];
    const row = (m) => {
      const wrap = el(m.type === "multi" ? "div" : "label", "display: block; margin: 0 0 9px;");
      if (m.type === "consent" || m.type === "checkbox") {
        const tick = el("input", "margin: 2px 8px 0 0; flex: none; accent-color: #5b42f3;");
        tick.type = "checkbox";
        const inner = el("span", "display: flex; align-items: flex-start; font-size: 12.5px; color: #3a3d52;");
        inner.append(tick, el("span", "", m.question));
        wrap.append(inner);
        fields.push({ m, value: () => (tick.checked ? "yes" : "") });
        return wrap;
      }
      wrap.append(el("span", "display: block; font-size: 12.5px; font-weight: 600; color: #3a3d52;", m.question + (m.required ? " *" : "")));
      if (m.why && (m.suggested || m.yours)) wrap.append(el("span", `display: block; font-size: 11.5px; color: ${m.suggested ? AMBER : SOFT};`, m.why));
      if (m.type === "multi" && m.options?.length) {
        const chosen = new Set((m.suggested ?? "").split("; "));
        const ticks = m.options.map((o) => {
          const tick = el("input", "margin: 2px 8px 0 0; flex: none; accent-color: #5b42f3;");
          tick.type = "checkbox";
          tick.checked = chosen.has(o);
          const line = el("label", "display: flex; align-items: flex-start; margin: 3px 0; font-size: 12.5px; color: #3a3d52;");
          line.append(tick, el("span", "", o));
          wrap.append(line);
          return [o, tick];
        });
        fields.push({ m, value: () => ticks.filter(([, t]) => t.checked).map(([o]) => o).join("; ") });
        return wrap;
      }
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
        if (m.type === "number") Object.assign(input, { type: "number", step: "any" });
        else if (m.type === "date") input.type = "date";
        input.placeholder = m.type === "combo" ? "Typed, then picked from their list" : "";
      }
      if (m.suggested) input.value = m.suggested; // ColdDoor's guess, or what you answered before: yours to confirm
      input.onkeydown = (e) => e.stopPropagation(); // the page's own shortcuts stay out of it
      wrap.append(input);
      fields.push({ m, value: () => input.value.trim() });
      return wrap;
    };
    if (need.length) title(`${need.length} thing${need.length === 1 ? "" : "s"} for you to say:`, AMBER);
    for (const m of need) box.append(row(m));
    if (offered.length) title(`Optional, but ColdDoor isn't sure of ${offered.length === 1 ? "this one" : "these"}. Keep, change or clear ${offered.length === 1 ? "it" : "them"}:`, AMBER);
    for (const m of offered) box.append(row(m));
    if (!need.length && !offered.length) title("Optional: add these if you like", AMBER);
    if ((need.length || offered.length) && optional.length) {
      const more = el("details", "margin: 0 0 8px;");
      more.append(el("summary", `cursor: pointer; color: ${SOFT}; font-size: 12.5px; margin-bottom: 6px;`, `${optional.length} optional field${optional.length === 1 ? "" : "s"}`));
      for (const m of optional) more.append(row(m));
      box.append(more);
    } else for (const m of optional) box.append(row(m));
    const keep = el("label", `display: flex; align-items: center; gap: 7px; margin: 2px 0 8px; font-size: 12px; color: ${SOFT};`);
    const keepBox = el("input", "accent-color: #5b42f3;");
    keepBox.type = "checkbox";
    keepBox.checked = true;
    keep.append(keepBox, el("span", "", "Remember for the next forms"));
    box.append(
      keep,
      button(`${WIDE} margin: 0 0 8px; border: 1px solid #5b42f3; color: #5b42f3;`, "Fill these in", (b) => {
        // one you cleared goes along empty: it's taken out of the form
        const answers = fields.filter((f) => f.value() || f.m.suggested).map((f) => ({ id: f.m.id, question: f.m.question, type: f.m.type, value: f.value() }));
        if (!answers.length) return void (b.textContent = "Type an answer first");
        b.textContent = "Filling…";
        ask({ type: "set-missing", answers, keep: keepBox.checked }, (r) => {
          if (r.error) b.textContent = r.error;
          else if (r.failed) b.textContent = `${r.failed} couldn't be put in: check them on the page`;
        });
      }),
    );
  }
  if (summary.note) line(summary.note, SOFT);

  if (summary.done && !open) {
    if (summary.steps) {
      line("When this step looks right:", SOFT);
      box.append(
        button(MAIN, "Next step →", (b) => {
          b.textContent = "Going to the next step…";
          ask({ type: "step" }, (r) => r.error && (b.textContent = "Next step →"));
        }),
      );
    } else if (!summary.applied) line("Check every field, then press Submit on the form yourself.", SOFT);
    if (summary.job && !summary.steps) {
      // the next role on today's list opens in this tab and fills itself (you still press Submit there)
      const next = button(PLAIN, "Next job on your list →", (b) => {
        b.textContent = "Finding the next job…";
        ask({ type: "next" }, (r) => (b.textContent = r.error ?? (r.job ? `Opening ${r.job.title} · ${r.job.company}…` : (r.message ?? "That's everything on today's list."))));
      });
      if (summary.applied) box.append(el("p", "margin: 6px 0 0; font-weight: 600; color: #047857;", "Marked applied ✓"), ...(summary.place ? [] : [next]));
      else
        box.append(
          button(MAIN, "I submitted it: mark applied", (b) => {
            b.textContent = "Saving…";
            ask({ type: "applied", applied: true }, (r) => r.error && (b.textContent = r.error));
          }),
        );
    }
  }
  root.replaceChildren(box);
  return true;
}
