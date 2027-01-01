// Runs inside the careers page (every frame), injected only when you click the ColdDoor icon, press the
// shortcut, or have ColdDoor fill your list. The function is sent to the page on its own, so it must not
// use anything from outside its own body.
//
// colddoorPage("scan")            → which fields this frame has, without changing anything
// colddoorPage("attach", payload) → puts the résumé in its box and makes sure the site took it;
//                                    first: only a box that fills the form from the file
// colddoorPage("fill", payload)   → fills what ColdDoor knows for sure (name, email, phone, links, city,
//                                    questions you answered before) and marks it purple; reads the
//                                    choices of every list; with payload.ask it lists everything else
//                                    for the AI (report.questions), else for you (report.missing)
// colddoorPage("answer", payload) → puts the AI's answers in: text, lists, choices, tick boxes, skills (blue);
//                                    one nobody is sure of goes in amber and stays a guess until you say yes,
//                                    and what only you can say (the right to work, the law) isn't put in at all
// colddoorPage("set", payload)    → puts what you typed or picked into the form; "" empties a field
// colddoorPage("tick", payload)   → ticks the consent boxes you ticked in ColdDoor for this application
// colddoorPage("next")            → goes to the form's next step when nothing required is empty (you pressed
//                                    Next step, or switched that on for your list)
// colddoorPage("show", payload)   → scrolls to one field and puts the cursor in it
// colddoorPage("submit")          → presses the form's Submit once: when you pressed Submit in ColdDoor for
//                                    this application, or by itself if you switched that on; only when
//                                    nothing required is empty and no CAPTCHA waits
// colddoorPage("check", payload)  → after submitting: does the site say it arrived, in its own words
//                                    (payload.words, from received.js), or does it ask for something?
//
// It never touches CAPTCHAs or passwords, never overwrites something you typed, and leaves hidden fields
// (often bot traps) alone. Questions about gender, ethnicity, disability, veteran status, age or the like
// are never sent to the AI: they fill from what you typed yourself. Privacy boxes and "I confirm this is
// true" are ticked only if you allowed it (payload.choose); agreements that give rights away never are.

export function colddoorPage(mode, payload) {
  const P = payload ?? {};
  const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const low = (s) => norm(s).toLowerCase();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const PURPLE = "#7c5cff";
  const AMBER = "#f59e0b";
  const BLUE = "#2563eb"; // written or chosen by the AI: read it before you submit

  // ------------------------------------------------------------ the page, web components included
  let roots = null;
  const findRoots = () => {
    const out = [document];
    for (let i = 0; i < out.length; i++)
      for (const e of out[i].querySelectorAll("*")) {
        const inside = e.shadowRoot ?? (e.localName.includes("-") ? globalThis.chrome?.dom?.openOrClosedShadowRoot?.(e) : null);
        if (inside && e.id !== "colddoor-apply-panel") out.push(inside);
      }
    return out;
  };
  const all = (sel) => (roots ??= findRoots()).flatMap((r) => [...r.querySelectorAll(sel)]);
  const up = (e) => e?.parentElement ?? (e?.getRootNode?.() instanceof ShadowRoot ? e.getRootNode().host : null);
  const near = (e, sel) => {
    for (let x = e; x; x = up(x)) if (x.matches?.(sel)) return x;
    return null;
  };
  const holds = (box, e) => {
    for (let x = e; x; x = up(x)) if (x === box) return true;
    return false;
  };
  const byId = (e, id) => e.getRootNode().getElementById?.(id) ?? document.getElementById(id);
  const seen = (e) => {
    if (!e?.isConnected) return false;
    const r = e.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    if (r.right + scrollX < 0 || r.bottom + scrollY < 0 || r.left + scrollX > document.documentElement.scrollWidth + 50) return false; // parked off-screen
    return e.checkVisibility ? e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : getComputedStyle(e).visibility !== "hidden";
  };
  /** Waits for something on the page. Watches for changes too: in a tab in the background, timers run once a second. */
  const waitFor = (cond, ms) =>
    new Promise((resolve) => {
      let done = false;
      let last = 0;
      const ask = () => {
        try {
          return cond();
        } catch {
          return null; // the page changed under the check: ask again on the next change
        }
      };
      const look = (force) => {
        if (done || (!force && Date.now() - last < 25)) return;
        last = Date.now();
        const r = ask();
        if (r) finish(r);
      };
      const watch = new MutationObserver(() => look(false));
      const finish = (r) => {
        done = true;
        watch.disconnect();
        clearInterval(tick);
        clearTimeout(stop);
        resolve(r);
      };
      const tick = setInterval(() => look(true), 100);
      const stop = setTimeout(() => finish(ask() || null), ms);
      for (const r of roots ?? [document]) watch.observe(r, { subtree: true, childList: true, attributes: true, characterData: true });
      look(true);
    });

  /** The page has loaded and its scripts had a moment to start: before that, a form ignores what's put in it. */
  const ready = () =>
    waitFor(() => {
      if (document.readyState !== "complete") return false;
      const loads = performance.getEntriesByType("resource").filter((r) => /^(script|fetch|xmlhttprequest)$/.test(r.initiatorType) || /\.m?js(\?|$)/.test(r.name));
      return performance.now() - Math.max(0, ...loads.map((r) => r.responseEnd)) > 900;
    }, 6000);

  // ------------------------------------------------------------ which fields there are
  const CONTROLS = "input, select, textarea, [contenteditable=''], [contenteditable='true'], [role='combobox'], [role='radio'], [role='checkbox'], [role='switch'], [aria-haspopup='listbox'], ng-select, mat-select";
  const CAPTCHA_AREA = ".g-recaptcha, .h-captcha, .cf-turnstile, [class*='captcha' i]:not(form):not(body)";
  // lists drawn by a script, by the box they live in
  const LIST_BOX =
    "[class*='select__control' i], .ant-select, ng-select, .ng-select, mat-select, .MuiAutocomplete-root, .MuiSelect-root, lyte-dropdown, .v-select, .el-select, p-dropdown, p-select, .multiselect, .k-dropdownlist, .k-combobox, .ui.selection.dropdown, spl-select, spl-autocomplete, spl-dropdown";
  const TRAP = /honey|hpot|(^|[\s_-])hp([\s_-]|$)|bot.?(trap|field|check)|leave.?(this|it)?.?(field)?.?(blank|empty)|do.?not.?fill/i;

  /** A list drawn by a script (Select2, Chosen…) in place of the real, hidden one. */
  const standIn = (el) => {
    if (el.tagName !== "SELECT") return null;
    const next = el.nextElementSibling;
    if (next && /(^|\s)(select2(-container)?|chosen-container|selectize-control|ts-wrapper|nice-select|jq-selectbox)(\s|$)/.test(String(next.className))) return next;
    return el.closest(".bootstrap-select, .choices, .SumoSelect") ?? null;
  };
  const labelText = (e) => {
    try {
      const t = [...(e.labels ?? [])].map((l) => norm(l.innerText || l.textContent)).filter(Boolean).join(" ");
      if (t) return t;
    } catch {}
    return norm(e.getAttribute("aria-label")) || norm((e.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean).map((id) => byId(e, id)?.innerText ?? "").join(" ")) || norm(e.closest("label")?.innerText) || norm(e.innerText);
  };
  /** The choices of a group: the thing to press, and the words beside it (without a question every one of them repeats). */
  function choices(els) {
    const own = (e) => {
      try {
        const t = [...(e.labels ?? [])].map((l) => norm(l.innerText || l.textContent)).filter(Boolean).sort((a, b) => a.length - b.length)[0];
        if (t) return t;
      } catch {}
      return labelText(e) || norm(e.nextElementSibling?.innerText) || norm(up(e)?.innerText) || norm(e.value);
    };
    const list = els.map((e) => ({ el: e, text: own(e).slice(0, 700) })).filter((o) => o.text);
    if (list.length > 1) {
      let same = list[0].text;
      for (const o of list) while (same && !o.text.startsWith(same)) same = same.slice(0, -1);
      if (same.length > 11 && /[\s?:.]$/.test(same) && list.every((o) => o.text.length > same.length)) for (const o of list) o.text = o.text.slice(same.length).trim();
    }
    return list.map((o) => ({ ...o, text: o.text.slice(0, 200) }));
  }
  const near1 = (els) => {
    let box = up(els[0]);
    while (box && box !== document.body && !els.every((e) => holds(box, e))) box = up(box);
    return box && box !== document.body ? box : els[0];
  };
  const firstSeen = (e, max = 5) => {
    for (let x = e, i = 0; x && i <= max; x = up(x), i++) if (seen(x)) return x;
    return null;
  };
  const CONSENT = /\b(consent|agree|acknowledg\w*|accept|certify|declar\w*|attest\w*|confirm that|terms|privacy|data processing|gdpr|i understand)\b/i;

  /** Every field of the application form on this page, each once: a group of choices is one field. */
  function collect() {
    roots = null;
    const out = [];
    // a helper's frame nobody sees (Breezy puts one with a file box on every job page) holds no form
    if (self !== top && (innerWidth < 20 || innerHeight < 20)) return out;
    const taken = new Set();
    const controls = all(CONTROLS);
    const inside = (box) => controls.filter((c) => holds(box, c));
    const add = (f, ...els) => {
      for (const e of els) taken.add(e);
      if (f) out.push(f);
    };
    for (const el of controls) {
      if (taken.has(el)) continue;
      const tag = el.tagName;
      const type = tag === "INPUT" ? el.type : "";
      if (["hidden", "submit", "button", "reset", "image", "password", "color", "range"].includes(type)) continue;
      if (el.disabled || el.getAttribute("aria-disabled") === "true" || near(el, CAPTCHA_AREA) || el.name === "g-recaptcha-response") continue;
      if (TRAP.test(el.name ?? "") || TRAP.test(el.id ?? "") || TRAP.test(String(el.className ?? ""))) continue;

      if (tag === "SELECT") {
        // the real list may be hidden behind a drawn one: that one has to be on screen
        const drawn = standIn(el);
        const box = drawn && seen(drawn) ? drawn : seen(el) && !near(el, "[aria-hidden='true']") ? el : null;
        add(box ? { type: el.multiple ? "many" : "select", el, box, drawn: box === drawn ? drawn : null } : null, el, ...(drawn ? inside(drawn) : []));
        continue;
      }
      if (type === "file") {
        const box = firstSeen(el);
        add(box ? { type: "file", el, box } : null, el);
        continue;
      }
      if (near(el, "[aria-hidden='true'], [hidden], [inert]")) continue;

      if (type === "radio" || el.getAttribute("role") === "radio") {
        const frame = near(el, "[role='radiogroup']") ?? el.form ?? el.getRootNode();
        const group = controls.filter((c) => (type === "radio" ? c.type === "radio" && (el.name ? c.name === el.name && c.form === el.form : near(c, "[role='radiogroup'], fieldset") === near(el, "[role='radiogroup'], fieldset")) : c.getAttribute("role") === "radio" && c.tagName !== "INPUT" && (near(c, "[role='radiogroup']") ?? up(up(c))) === (near(el, "[role='radiogroup']") ?? up(up(el)))) && (frame === document || holds(frame, c) || c.form === el.form));
        const els = group.length ? group : [el];
        const shown = els.some((e) => seen(e) || [...(e.labels ?? [])].some(seen) || seen(up(e)));
        add(shown ? { type: "radio", el, els, box: near1(els), options: choices(els) } : null, ...els);
        continue;
      }
      if (type === "checkbox" || el.getAttribute("role") === "checkbox" || el.getAttribute("role") === "switch") {
        // "Yes" and "No" drawn as two buttons, with the real tick box hidden
        const yesNo = [...(up(el)?.querySelectorAll("button") ?? [])].filter((b) => /^(yes|no)$/i.test(norm(b.innerText)) && seen(b));
        if (yesNo.length === 2) {
          add({ type: "buttons", el, els: yesNo, box: up(el), options: yesNo.map((b) => ({ el: b, text: norm(b.innerText) })) }, el, ...yesNo);
          continue;
        }
        const mates = tickGroup(el, controls);
        const els = mates.length > 1 ? mates : [el];
        const shown = els.some((e) => seen(e) || [...(e.labels ?? [])].some(seen) || seen(up(e)));
        if (!shown) add(null, ...els);
        else if (els.length > 1) add({ type: "checks", el, els, box: near1(els), options: choices(els) }, ...els);
        else add({ type: "tick", el, box: seen(el) ? el : ([...(el.labels ?? [])].find(seen) ?? up(el)) }, el);
        continue;
      }
      if (el.isContentEditable && tag !== "INPUT" && tag !== "TEXTAREA") {
        if (seen(el)) add({ type: "rich", el, box: el }, el, ...inside(el));
        continue;
      }

      // lists drawn by a script: a box you type in, or a button that opens them
      const typed = tag === "INPUT" || tag === "TEXTAREA";
      const frame = near(el, LIST_BOX);
      const says = el.getAttribute("role") === "combobox" || (el.getAttribute("aria-autocomplete") ?? "none") !== "none" || el.getAttribute("aria-haspopup") === "listbox" || (typed && el.readOnly && /select|dropdown|choose|picker/i.test(`${el.className} ${up(el)?.className} ${el.placeholder}`) && !/date/i.test(`${el.className} ${el.placeholder}`));
      if (frame || says) {
        const box = frame ?? (typed ? (seen(el) ? el : firstSeen(el, 4)) : el);
        const within = frame ? inside(frame) : [];
        if (!box || !seen(box) || near(el, ".iti__country-container, .iti__dropdown-content")) {
          // the phone box's own country list: the number is written with its code instead
          add(null, el, ...within);
          continue;
        }
        const input = typed ? el : (within.find((c) => c.tagName === "INPUT" && !["hidden", "checkbox", "radio"].includes(c.type)) ?? null);
        const press = typed ? (frame ?? el) : el;
        add({ type: "combo", el: input ?? el, box, input, press, multi: Boolean(frame?.querySelector("[class*='multi-value' i], [class*='is-multi' i]")) || /is-?multi|multiple/i.test(String(frame?.className ?? "")) || el.getAttribute("aria-multiselectable") === "true" }, el, ...within);
        continue;
      }
      const picker = el.readOnly && /date|calendar|picker|flatpickr|dob|birth/i.test(`${el.className} ${el.name} ${el.id} ${el.placeholder}`) && !/select|dropdown/i.test(String(el.className));
      if (type === "search" || (el.readOnly && !picker) || !seen(el)) continue;
      add({ type: tag === "TEXTAREA" ? "long" : ["number", "date", "month", "time", "datetime-local", "email", "tel", "url"].includes(type) ? type : "text", el, box: el }, el);
    }
    return mainForm(out);
  }

  /** Tick boxes that answer one question together ("Which of these have you used?"), not separate statements. */
  function tickGroup(el, controls) {
    const ticks = controls.filter((c) => c.type === "checkbox" || c.getAttribute("role") === "checkbox");
    const plain = (list) => list.every((c) => labelText(c).length <= 120 && !CONSENT.test(labelText(c)));
    if (el.name) {
      const same = ticks.filter((c) => c.name === el.name && c.form === el.form);
      if (same.length > 1 && plain(same)) return same;
    }
    for (let box = up(el), i = 0; box && box !== document.body && box.tagName !== "FORM" && i < 5; box = up(box), i++) {
      const own = controls.filter((c) => holds(box, c) && c.type !== "hidden");
      const boxes = own.filter((c) => ticks.includes(c));
      if (own.length !== boxes.length) break; // other kinds of fields: this box is bigger than one question
      if (boxes.length > 1) return plain(boxes) ? boxes : [el];
    }
    return [el];
  }

  /** The application form, when the page has other forms too (search, newsletter, sign-in). */
  function mainForm(fields) {
    const formOf = (f) => f.el.form ?? near(f.el, "form");
    const score = new Map();
    for (const f of fields) score.set(formOf(f), (score.get(formOf(f)) ?? 0) + (f.type === "file" ? 4 : f.type === "email" || /e-?mail/i.test(`${f.el.name} ${f.el.id}`) ? 3 : 1));
    if (score.size < 2) return fields;
    const [best] = [...score].sort((a, b) => b[1] - a[1])[0];
    return fields.filter((f) => formOf(f) === best || (best !== null && formOf(f) === null));
  }

  // ------------------------------------------------------------ what a field asks for
  const CHOOSE = /^(-+|(please )?(select|choose|pick)( an?| one| your)?( option| item| value| answer)?( below)?( from (the )?list)?|select\b.{0,25}|-* ?none( selected)? ?-*|type (here|to search).*|start typing.*|search.*|enter .*)\s*(\.\.\.|…|-+|\*)?$/i;
  const BUTTON_WORDS =
    /^(attach|upload|upload (a |your )?(file|resume|cv).*|choose (a )?file.*|browse.*|remove|clear.*|replace|add|add file|drop (files|your).*|drag .*|or|dropbox|google drive|enter manually|locate me|toggle flyout|no file chosen|×|✕|\+|accepted file types:?.*|autofill from resume|import .* from linkedin)$/i;

  const COMPLAINT = /\b(cannot|can't|can not|must not|should not) be (empty|blank)\b|^(this |the )?(field )?(is )?(required|mandatory|invalid)[.!]?$|\bis (required|mandatory|invalid)[.!]?$|^please (enter|select|fill|provide|choose|specify)\b|^svgs? not supported/i;

  /** What a drawn list shows as chosen, "" when nothing is. */
  const chosen = (f) => picks(f).join(", ");
  function picks(f) {
    const picked = [...f.box.querySelectorAll("[class*='singleValue' i], [class*='single-value' i], [class*='multiValue' i] [class*='label' i], [class*='multi-value__label' i], .ant-select-selection-item, .ng-value-label, .mat-select-value-text, .mat-mdc-select-value-text, .p-dropdown-label, .vs__selected, .multiselect__single, .multiselect__tag")].filter(seen).map((e) => norm(e.innerText)).filter(Boolean);
    if (picked.length) return picked;
    if (f.input && norm(f.input.value)) return [norm(f.input.value)];
    if (f.input && f.input === f.press) return [];
    if (/select__control/i.test(String(f.box.className))) return [];
    const t = norm(f.press.innerText);
    return !t || CHOOSE.test(t) || low(t) === low(f.press.getAttribute("aria-placeholder")) ? [] : [t];
  }
  const on = (e) => (e.tagName === "INPUT" ? e.checked : e.getAttribute("aria-checked") === "true" || e.getAttribute("aria-pressed") === "true" || e.getAttribute("data-state") === "checked" || /(^|[\s_-])(active|selected|checked)([\s_-]|$)/i.test(String(e.className)));
  const empty = (f) => {
    if (f.el.dataset.colddoorDone) return false; // skills added one by one: the box itself stays empty
    if (f.type === "file") return !f.el.files?.length;
    if (f.type === "radio" || f.type === "checks" || f.type === "buttons") return !f.els.some(on);
    if (f.type === "tick") return !on(f.el);
    if (f.type === "many") return !f.el.selectedOptions.length;
    if (f.type === "select") return !f.el.value || f.el.selectedIndex < 0 || CHOOSE.test(norm(f.el.selectedOptions[0]?.text)) || (f.el.selectedIndex === 0 && !norm(f.el.options[0]?.value));
    if (f.type === "combo") return !chosen(f);
    if (f.type === "rich") return !norm(f.el.innerText);
    return !norm(f.el.value) || (f.type === "tel" && /^\+?\d{0,3}$/.test(norm(f.el.value)));
  };
  /** What stands in a field now, in the words of its choices ("Docker; Terraform"). */
  function standing(f) {
    if (["radio", "buttons", "checks"].includes(f.type)) return (f.options ?? []).filter((o) => o.el && on(o.el)).map((o) => o.text).join("; ");
    if (f.type === "tick") return on(f.el) ? "yes" : "";
    if (f.type === "select" || f.type === "many") return empty(f) ? "" : [...f.el.selectedOptions].map((o) => norm(o.text)).join("; ");
    if (f.type === "combo") return f.multi ? picks(f).join("; ") : chosen(f);
    return norm(f.type === "rich" ? f.el.innerText : f.el.value);
  }

  const splitCamel = (t) => String(t ?? "").replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  const starless = (t) => norm(norm(t).replace(/[*✱]+/g, " ").replace(/\((required|optional|mandatory)\)/gi, " ").replace(/\s+([?.:,])/g, "$1"));
  const cut = (t, n) => (t.length > n ? `${t.slice(0, n - 1).trim()}…` : t);

  /** Gives a field its words: the question, a short label, the small print, whether it's required. */
  function read(f, fields) {
    const lines = [];
    let starred = false;
    const add = (t) => {
      for (const x of String(t ?? "").split("\n").map(norm)) {
        if (/^[*✱]$/.test(x)) starred = true;
        if (x && x.length < 900 && /[\p{L}\p{N}]/u.test(x) && !BUTTON_WORDS.test(x) && !CHOOSE.test(x) && !COMPLAINT.test(x) && !lines.includes(x)) lines.push(x);
      }
    };
    const words = new Set((f.options ?? []).map((o) => low(o.text)));
    const bare = (t) => {
      // the choices are not the question: "Can you travel? Yes No"
      const kept = String(t ?? "").split("\n").map(norm).filter((l) => l && !words.has(low(l)));
      let s = kept.join("\n");
      for (let again = true; again; ) {
        again = false;
        for (const w of words) if (w && low(s).endsWith(` ${w}`)) (s = norm(s).slice(0, -w.length).trim()), (again = true);
      }
      return s;
    };
    const group = ["radio", "checks", "buttons"].includes(f.type);
    const named = (e) => {
      if (!e) return;
      add(bare(e.getAttribute("aria-label")));
      for (const id of (e.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean)) add(bare(byId(e, id)?.innerText));
    };
    if (group) {
      const set = near(f.el, "fieldset, [role='radiogroup'], [role='group']");
      if (set && holds(set, f.els[f.els.length - 1])) {
        add(bare(set.querySelector("legend")?.innerText));
        named(set);
      }
    } else {
      try {
        for (const l of f.el.labels ?? []) add(bare(l.innerText || l.textContent));
      } catch {}
      // Zoho Recruit: the list for Mr or Ms stands in the "First Name" row, and only its own tag says what it is
      const own = f.type === "combo" ? near(f.el, "[cx-prop-label]")?.getAttribute("cx-prop-label") : "";
      if (own) add(bare(own));
      named(f.el);
      if (f.press && f.press !== f.el) named(f.press);
    }
    const explicit = lines.length;
    // the biggest box that holds only this field, and its text
    let box = f.box;
    let around = "";
    for (let i = 0; i < 8; i++) {
      const next = up(box);
      if (!next || next === document.body || next.tagName === "FORM" || next.tagName === "MAIN") break;
      if (fields.some((g) => g !== f && holds(next, g.el))) break;
      box = next;
      const t = bare(next.innerText);
      if (norm(t)) around = t;
      if (norm(around) && (/^(LI|FIELDSET|SECTION)$/.test(next.tagName) || next.matches("[class*='question' i], [class*='field' i], [class*='form-group' i], [class*='form-item' i], [data-qa*='question' i]"))) break;
    }
    const shownNow = f.type === "combo" ? low(chosen(f)) : f.type === "select" ? low(f.el.selectedOptions[0]?.text) : "";
    const options = f.type === "select" || f.type === "many" ? new Set([...f.el.options].map((o) => low(o.text))) : new Set();
    const extra = around.split("\n").map(norm).filter((l) => low(l) !== shownNow && !options.has(low(l)));
    if (norm(extra.join(" ")).length < 700) add(extra.join("\n"));
    else if (!explicit) add(extra.slice(0, 3).join("\n"));
    const holder = norm(f.el.getAttribute("placeholder") ?? "");
    if (!lines.length && holder && !/^(type|enter|start|search|e\.?g\.?|dd|mm|yyyy)\b/i.test(holder)) add(holder);
    let above = null;
    const before = () => {
      // the nearest words in front of it that no other field owns ("Mobile" above a code and a number)
      for (let x = box, i = 0; x && i < 5 && x.tagName !== "FORM" && x !== document.body; x = up(x), i++)
        for (let p = x.previousElementSibling, n = 0; p && n < 3; p = p.previousElementSibling, n++) {
          if (!seen(p) || fields.some((g) => holds(p, g.el))) continue;
          const t = norm(bare(p.innerText));
          if (t && t.length < 160 && /\p{L}{2}/u.test(t)) return (above = p), t;
        }
      return "";
    };
    if (!lines.length) add(before());
    if (!lines.length && holder) add(holder);
    const attrs = low([f.el.name, f.el.id, f.el.getAttribute("data-qa"), f.el.getAttribute("data-testid"), f.el.getAttribute("data-automation-id"), f.el.getAttribute("formcontrolname")].filter(Boolean).map((a) => splitCamel(a).replace(/[_\-.[\]:]+/g, " ")).join(" | "));
    const star = (e) => {
      try {
        return e && /\*/.test(getComputedStyle(e, "::after").content + getComputedStyle(e, "::before").content);
      } catch {
        return false;
      }
    };
    if (!explicit && lines.length > 1) {
      // a heading above the label ("Social links", then "LinkedIn"): the line that names something we know
      const i = lines.slice(0, 4).findIndex((l) => RULES.some(([, re, max]) => re.test(low(starless(l))) && l.split(" ").length <= Math.min(5, max)));
      if (i > 0) lines.unshift(...lines.splice(i, 1));
    }
    f.lines = lines;
    f.question = starless(lines[0] ?? "") || (attrs.length < 60 ? starless(attrs.split("|")[0]) : "");
    f.label = cut(f.type === "file" && /\b(resume|cv)\b/.test(attrs) && !lines.length ? "Résumé" : f.question || "Field", 70);
    f.help = starless(lines.slice(1).filter((l) => !norm(f.question).includes(starless(l)) && !/^(this field is |field is )?(required|mandatory|invalid|optional)\.?$/i.test(l) && !/\b(is required|can't be blank|cannot be blank|please (enter|select|fill)|maximum .* size)\b/i.test(l)).join(" ")).slice(0, 500);
    f.holder = holder;
    f.attrs = attrs;
    f.plain = low(f.question).replace(/^[\s\d.):-]+(?=[a-z])/, "").replace(/[?:.]+\s*$/, "").trim();
    f.required = starred || f.el.required || f.el.getAttribute("aria-required") === "true" || Boolean(f.els?.some((e) => e.required || e.getAttribute("aria-required") === "true")) || near(f.el, "[role='radiogroup'], fieldset")?.getAttribute("aria-required") === "true" || lines.slice(0, 2).some((p) => /[*✱]\s*$|^[*✱]|[*✱]\s*(\(|\?|:)|\((required|mandatory)\)/i.test(p)) || [...(f.el.labels ?? [])].some((l) => star(l) || star(l.lastElementChild) || /\b(required|mandatory)\b/i.test(String(l.className)));
    if (!f.required && f.question) {
      // choices drawn as buttons have no label of their own: the star is on the question's title, and often only the site's styles put it there
      const says = (e) => star(e) || star(e.lastElementChild) || (/(^|[^a-z])(required|mandatory)([^a-z]|$)/i.test(String(e.className)) && !/(^|[^a-z])(not?|non|un|is-not)[-_ ]?(required|mandatory)/i.test(String(e.className)));
      const want = low(f.question);
      const mine = f.els ?? [f.el];
      const titles = [...(above ? [above, ...above.querySelectorAll("*")] : []), ...box.querySelectorAll("label, legend, h1, h2, h3, h4, h5, h6, p, span, div, strong, b")].slice(0, 80);
      f.required = titles.some((e) => (e.textContent ?? "").length < 600 && low(starless(e.textContent)) === want && !mine.some((x) => holds(e, x)) && says(e));
    }
    if (/\(optional\)|\boptional\b\s*$/i.test(lines[0] ?? "")) f.required = false;
    // the star in that row is the first name's, not the list's
    if (f.plain === "salutation" && lines.length > 1) f.required = f.el.required || f.el.getAttribute("aria-required") === "true";
    f.trap = /leave (this |it )?(field )?(blank|empty)|do not fill|if you are (a )?human/i.test(low(lines.join(" ")));
    return f;
  }

  // Facts with one right value, asked in plain words. Anything longer or more specific goes to the AI:
  // "years of experience in Java" isn't your years of experience, "last working day" isn't your notice period.
  const SENSITIVE =
    /\b(gender|sex|race|racial|ethnic\w*|hispanic|latin[oax]|veteran|disabilit\w*|disabled|sexual orientation|lgbt\w*|transgender|pronouns?|date of birth|birth ?date|dob|your age|how old|religio\w*|caste|marital|pregnan\w*|social security|ssn|aadhaa?r|pan (card|number|no)|passport (number|no)|national id|driv(er'?s?|ing) licen[cs]e (number|no)|bank account|ifsc|uan (number|no)|salary slip)\b/;
  const ID_NUMBER = /\b(aadhaa?r|pan (card|number|no)|passport (number|no)|national id|driv(er'?s?|ing) licen[cs]e|social security|ssn|bank account|ifsc|uan (number|no)|tax (id|number))\b/;
  const OTHERS = /\b(refer\w*|manager|friend|colleague|recruiter|emergency|parent|guardian|spouse|father|mother|alternate|alternative|secondary|company|employer|school|college|university)\b/;
  const RULES = [
    ["first_name", /^(your |legal |preferred |candidate('?s)? )*(first|given|fore) ?names?\b/, 7],
    ["last_name", /^(your |legal |candidate('?s)? )*(last|family|sur) ?names?\b/, 7],
    ["middle_name", /^(your )?middle ?(name|initial)\b/, 6],
    ["full_name", /^(your |full |legal |candidate('?s)? |applicant('?s)? |complete |first (and|&) last )*names?\b( \(.*\)| as (per|on|in) .*)?$/, 12],
    ["email", /\be-?mail\b/, 9],
    ["dial_code", /^(phone |mobile )?(country|dial(l?ing)?|isd|std|calling|phone|mobile) ?codes?$/, 4],
    ["phone", /^(your |primary |current |personal |best )*(phone|mobile|cell|telephone|whats ?app|contact)( ?phone)?( ?(number|no\.?|#))?\b/, 9],
    ["linkedin", /\blinked ?in\b(?!.*\b(job|post|ad|hear|find)\b)/, 14],
    ["github", /\bgit ?hub\b/, 14],
    ["website", /\b(portfolio|personal (web ?)?site|web ?site|blog|home ?page)\b/, 12],
    ["permanent_address", /^(your )?permanent (residential |home )?address( line ?1)?( \(.*\))?$/, 7],
    ["address", /^(your |full |complete )*(current |present |residential |residence |home |street |mailing |postal |communication |correspondence )*(address|street)( line ?1| ?1)?( \(.*\))?$/, 7],
    ["state", /^(your |current )*(state|province)( ?(\/|or|and) ?(state|province|region|territory|county))*( you live in| of residence)?$|^region \/ state$/, 7],
    ["postal_code", /^(your )?(zip|postal|post|pin|area pin)( ?(\/|or) ?(zip|postal|post|pin))* ?-?codes?$|^(zip|pincode|postcode|zipcode)$/, 6],
    ["country", /^(your |current )*country( of residence| you (live|reside) in| \(.*\))?$/, 8],
    ["city", /^(your |current )*(city|town|location \(city\))( of residence| you live in| \(.*\))?$/, 8],
    ["location", /^((what is|what's) your |your )?(current |present |home )*(city|location|residence|place of residence|address|residential address|full address)( \(.*\)| ?[/,&] ?(city|state|country|location))*$|^where (are you|do you) (currently |presently )?(based|live|located|living|reside)( currently| now| at the moment)?$/, 11],
    ["notice_period", /^((what is|what's) your |your )?(official |current |serving )?notice period( ?\(?(in )?(days|weeks|months)\)?| duration)?$|^available to join ?\(?(in )?days\)?$/, 9],
    ["expected_ctc", /^((what is|what's|what are) your |your )?(expected|desired) (annual |yearly |fixed |gross |total )*(ctc|salary|compensation|pay|package)( ?\(.*\)| per annum| in (inr|lpa|lakhs?|rs\.?|terms of inr))*$|^(your )?(salary|compensation|pay|ctc) (expectations?|requirements?)( \(.*\))?$|^(what is|what's|what are) your (salary|compensation) (expectations?|requirements?)$/, 12],
    ["current_ctc", /^((what is|what's) your |your )?(current|present|existing|last drawn) (annual |yearly |fixed |gross |total )*(ctc|salary|compensation|pay|package)( ?\(.*\)| per annum| in (inr|lpa|lakhs?|rs\.?))*$/, 12],
    ["earliest_start", /^(your )?(earliest |possible |preferred |available |expected )*(start|starting|joining) date$/, 6],
    ["years_experience", /^(your )?((total|overall) )?((years?|yrs?|no\.? of years|number of years)( of)? )?((total|overall|relevant|professional|work|working|industry) )*(experience|exp)( ?\(?(in )?(years?|yrs?)\)?)?( in total| overall)?$|^how many (years|yrs)( of)? (total |overall |professional |work |working |industry )*experience do you have( in (total|overall))?( overall)?$|^\byoe$/, 13],
    ["skills", /^(your |key |technical |primary |core |top |relevant |it )*skills?( ?sets?)?( \(.*\)| ?& tools| and tools)?$/, 7],
    ["cover_letter", /\bcover ?letter\b|\bmotivation(al)? letter\b/, 12],
  ];
  const AUTOCOMPLETE = { "given-name": "first_name", "family-name": "last_name", name: "full_name", email: "email", tel: "phone", "tel-national": "phone", "tel-country-code": "dial_code", "address-level2": "city", "address-level1": "state", "postal-code": "postal_code", "street-address": "address", "address-line1": "address", "country-name": "country", country: "country" };
  const NAMED = ["first_name", "last_name", "middle_name", "full_name"];

  const titles = (f) => ["select", "combo", "radio"].includes(f.type) && (/^(salutation|mr\.? ?\/ ?(ms|mrs)\.?)$/.test(f.plain) || listed(f).filter((o) => /^(mr|mrs|ms|miss|dr|prof|mx)\.?$/i.test(o)).length > 1);
  /** The site objects to what's in this field ("Please enter a valid amount"). */
  const objects = (f) => {
    if ([f.el, f.input].some((e) => e?.getAttribute?.("aria-invalid") === "true")) return true;
    let box = f.box;
    for (let i = 0; i < 6 && up(box) && up(box).tagName !== "FORM"; i++) box = up(box);
    const near1 = [...box.querySelectorAll("*")].filter((e) => !e.childElementCount && /\b(valid|invalid|numeric|numbers? only|only numbers?|must be a number|digits)\b/i.test(e.innerText ?? "") && seen(e));
    const at = f.box.getBoundingClientRect();
    return near1.some((e) => Math.abs(e.getBoundingClientRect().top - at.bottom) < 45);
  };

  function kindOf(f) {
    const words = `${f.plain} | ${low(f.help)} | ${low(f.holder)} | ${f.attrs}`;
    if (f.type === "file") {
      const t = `${low(f.lines.join(" | "))} | ${f.attrs} | ${low(f.el.getAttribute("aria-label"))}`;
      if (/\b(auto ?-?fills?|auto-?populate|parse)\b/.test(t)) return "resume_autofill"; // it writes the form from the file
      if (/\b(photo|picture|image|video|portrait|avatar)\b/.test(t) && !/\b(resume|résumé|cv)\b/.test(t)) return null;
      if (/cover/.test(t) && !/\b(resume|résumé|cv|curriculum)\b/.test(f.plain)) return "cover_file";
      return /\b(resume|résumé|cv|curriculum|lebenslauf)\b|easyresume/.test(t) ? "resume" : null;
    }
    if (/\bcaptcha\b/.test(words) || /^type (the |below )?.*(image|characters|text you see)/.test(f.plain)) return "captcha";
    if (SENSITIVE.test(f.plain) || SENSITIVE.test(low(f.help).slice(0, 120)) || /\b(gender|ethnicity|race|veteran|disability|dob)\b/.test(f.attrs)) return "sensitive";
    if (titles(f)) return "title";
    if (f.type === "select" || f.type === "combo") {
      // "Experience: [2] years [5] months": the months are their own list, often without a label
      if (f.type === "select" && /\bmonths?\b/.test(f.attrs) && /\bexp(erience)?\b/.test(words)) return "experience_months";
      if (/\bcurrency\b/.test(`${f.attrs} ${f.plain}`)) return "currency";
      if (/\b(country|dial|phone|isd|calling) ?codes?\b/.test(`${f.attrs} | ${f.plain} | ${low(f.holder)}`)) return "dial_code";
      if (f.type === "select") {
        const o = [...f.el.options].map((x) => x.text).filter(Boolean);
        if (o.length > 20 && o.filter((x) => /\+\s*\d/.test(x)).length > o.length * 0.6) return "dial_code";
      }
    }
    const n = f.plain.split(" ").length;
    const wide = (k) => ["email", "phone", "linkedin", "github", "website"].includes(k);
    for (const [kind, re, max] of RULES) {
      if (!re.test(f.plain) || n > max) continue;
      if ((NAMED.includes(kind) || wide(kind)) && OTHERS.test(f.plain)) continue;
      if (NAMED.includes(kind) && !["text", "long"].includes(f.type)) continue; // Mr / Ms beside the name
      if (wide(kind) && ["radio", "checks", "buttons", "tick"].includes(f.type)) continue; // "May we text you on your phone?"
      if (kind === "dial_code" && f.type !== "select" && f.type !== "combo" && f.type !== "text") continue;
      if (kind === "years_experience" && ["long", "rich", "tick", "checks"].includes(f.type)) continue; // a box to describe it
      if (kind === "website" && /^(other|additional|any other)\b/.test(f.plain)) continue;
      return kind;
    }
    const ac = low(f.el.getAttribute("autocomplete")).split(" ").pop();
    if (AUTOCOMPLETE[ac] && !OTHERS.test(f.plain) && (n < 4 || !f.plain)) return AUTOCOMPLETE[ac];
    if (f.type === "email") return OTHERS.test(f.plain) ? null : "email";
    if (f.type === "tel") return OTHERS.test(f.plain) ? null : "phone";
    // a box without words of its own: its technical name
    if (!f.plain || f.plain === f.attrs.split("|")[0].trim()) {
      const a = f.attrs;
      if (/\bfirst ?name|fname\b/.test(a)) return "first_name";
      if (/\blast ?name|lname|surname\b/.test(a)) return "last_name";
      if (/\bfull ?name\b/.test(a)) return "full_name";
      if (/\bmobile|phone\b/.test(a)) return "phone";
    }
    return null;
  }

  const analyse = () => {
    const fields = collect();
    for (const f of fields) read(f, fields);
    const kept = fields.filter((f) => !f.trap);
    for (const f of kept) f.kind = kindOf(f);
    // one file box, required, without the word "résumé": that's where it goes
    const files = kept.filter((f) => f.type === "file");
    if (!files.some((f) => f.kind === "resume" || f.kind === "resume_autofill") && files.length === 1 && files[0].kind === null && /pdf|doc|^$/i.test(files[0].el.accept)) files[0].kind = "resume";
    return kept;
  };

  // ------------------------------------------------------------ choices
  const YESNO = /^(yes|no)\b/i;
  // the same city under two names (forms use either)
  const CITY_NAMES = [["bengaluru", "bangalore"], ["gurugram", "gurgaon"], ["mumbai", "bombay"], ["chennai", "madras"], ["kolkata", "calcutta"], ["pune", "poona"], ["thiruvananthapuram", "trivandrum"], ["kochi", "cochin"], ["new delhi", "delhi", "delhi ncr"], ["mysuru", "mysore"], ["vadodara", "baroda"]];
  const cityNames = (v) => {
    const city = low(v).split(",")[0].trim();
    return CITY_NAMES.find((g) => g.includes(city)) ?? (city ? [city] : []);
  };
  const word = (t, w) => new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "iu").test(t);
  /** "Immediate", "2 weeks", "1 month", "30" → days. */
  const inDays = (v) => {
    const t = low(v);
    const m = /(\d+(?:\.\d+)?)\s*(day|week|month)/.exec(t);
    if (m) return Math.round(Number(m[1]) * (m[2] === "day" ? 1 : m[2] === "week" ? 7 : 30));
    if (/\b(immediate(ly)?|asap|right away|now|no notice|none|zero)\b/.test(t)) return 0;
    const n = /^\s*(\d+)\s*$/.exec(t);
    return n ? Number(n[1]) : null;
  };
  /**
   * The choice whose range holds a number: "0-5yrs", "2yrs+", "less than 1", "15 Days - 30 days". When none
   * holds a part of a year (2.5, with "1-2" and "3-5"), the whole years count: never more than you have.
   */
  const inRange = (options, n) => rangeWith(options, n) ?? (Number.isInteger(n) ? null : rangeWith(options, Math.floor(n)));
  function rangeWith(options, n) {
    let hit = null;
    for (const o of options) {
      const t = low(o.text).replace(/,/g, "");
      const range = /(\d+(?:\.\d+)?)\s*(?:[a-z.]*\s*)?(?:-|–|—|to)\s*(\d+(?:\.\d+)?)/.exec(t);
      const plus = /(\d+(?:\.\d+)?)\s*(?:years?|yrs?|days?)?\s*(?:\+|and above|or more|and more)|(?:more than|over|above|>)\s*=?\s*(\d+(?:\.\d+)?)/.exec(t);
      const under = /(?:less than|under|below|up ?to|<)\s*=?\s*(\d+(?:\.\d+)?)/.exec(t);
      if (range ? n >= Number(range[1]) && n <= Number(range[2]) : plus ? n >= Number(plus[1] ?? plus[2]) : under ? n < Number(under[1]) || (/up ?to/.test(t) && n <= Number(under[1])) : /^\D*\d+(\.\d+)?\D*$/.test(t) && Number(/\d+(\.\d+)?/.exec(t)[0]) === n) hit ??= o;
    }
    return hit;
  }

  /** The choice that means what we want to say, or null. */
  function best(options, want, kind = "") {
    const w = low(want).replace(/[.\s]+$/, "");
    if (!w) return null;
    const opts = options.filter((o) => o.text && !CHOOSE.test(o.text));
    const t = (o) => low(o.text).replace(/[.\s]+$/, "");
    if (kind === "dial_code") {
      const code = /\+?\s*(\d{1,4})/.exec(w)?.[1];
      const has = (x) => new RegExp(`(^|\\D)\\+?\\s*${code}(?!\\d)`).test(String(x ?? ""));
      return code ? (opts.find((o) => /\+/.test(o.text) && has(o.text)) ?? opts.find((o) => has(o.value)) ?? (P.values?.country ? opts.find((o) => word(o.text, P.values.country)) : null) ?? null) : null;
    }
    const exact = opts.find((o) => t(o) === w);
    if (exact) return exact;
    if (kind === "currency") return opts.find((o) => word(o.text, w) || low(o.value) === w) ?? (w === "inr" ? opts.find((o) => /₹|rupee/i.test(o.text)) : null) ?? null;
    if (kind === "experience_months") return opts.find((o) => Number(/\d+/.exec(t(o))?.[0]) === Number(w)) ?? null;
    if (kind === "city" || kind === "location") {
      const names = cityNames(w);
      const rest = `${w}, ${low(P.values?.location)}, ${low(P.values?.country)}`.split(",").map((x) => x.trim()).filter((x) => x && !names.includes(x));
      const hits = opts.filter((o) => names.some((n) => n.length > 2 && word(o.text, n)));
      // the city itself, before a part of it or a place that only starts like it ("Pune, India", not "Pune Station")
      const first = (o) => (names.includes(t(o).split(/\s*[,(]/)[0].trim()) ? 2 : Number(names.some((n) => t(o).startsWith(n))));
      return hits.sort((a, b) => first(b) - first(a) || rest.filter((r) => word(b.text, r)).length - rest.filter((r) => word(a.text, r)).length || a.text.length - b.text.length)[0] ?? null;
    }
    if (kind === "notice_period") {
      const d = inDays(w);
      return d === null ? null : (opts.find((o) => !/-|–|to\b/.test(o.text) && inDays(o.text) === d) ?? inRange(opts, d));
    }
    if (kind === "years_experience") return inRange(opts, Number(/\d+(\.\d+)?/.exec(w)?.[0]));
    if (YESNO.test(w)) return opts.find((o) => t(o).startsWith(w.slice(0, w.startsWith("yes") ? 3 : 2)) && YESNO.test(t(o))) ?? null;
    return opts.find((o) => t(o).startsWith(w) && word(o.text, w)) ?? opts.find((o) => w.length > 2 && word(o.text, w)) ?? opts.find((o) => t(o).length > 3 && word(w, t(o))) ?? null;
  }

  // ------------------------------------------------------------ putting values in
  const focusOn = (el) => {
    el.focus?.({ preventScroll: true });
    if (!document.hasFocus()) {
      // a page in the background gets no focus events of its own, and many lists open on them
      el.dispatchEvent(new FocusEvent("focus", { composed: true }));
      el.dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true }));
    }
  };
  /** A box drawn by a "number" component (Zoho's crux-number-component): it takes plain figures only. */
  const numberBox = (el) => {
    for (let x = up(el), i = 0; x && i < 4; x = up(x), i++) if (/(^|-)number(-|$)/i.test(x.tagName) || /\b(number-?(component|field|input))\b/i.test(String(x.className))) return true;
    return false;
  };
  const leaveField = (el) => {
    el.dispatchEvent(new FocusEvent("blur", { composed: true }));
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true, composed: true }));
  };
  const key = (el, k, code = 0) => {
    for (const type of ["keydown", "keypress", "keyup"]) el.dispatchEvent(new KeyboardEvent(type, { key: k, code: k, keyCode: code, which: code, bubbles: true, cancelable: true, composed: true }));
  };
  const mouse = (el, types) => {
    const r = el.getBoundingClientRect();
    const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    for (const type of types) {
      const init = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, buttons: /down/.test(type) ? 1 : 0, detail: 1, ...at };
      el.dispatchEvent(type.startsWith("pointer") ? new PointerEvent(type, { ...init, pointerType: "mouse", isPrimary: true, pointerId: 1 }) : new MouseEvent(type, init));
    }
  };
  function setNative(el, value) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
  }
  function typeIn(el, value) {
    focusOn(el);
    // the last key of it: some boxes search on key presses, and look at which key it was
    const k = value.slice(-1) || "Backspace";
    const code = value ? k.toUpperCase().charCodeAt(0) : 8;
    const press1 = (type) => el.dispatchEvent(new KeyboardEvent(type, { key: k, keyCode: code, which: code, bubbles: true, cancelable: true, composed: true }));
    press1("keydown");
    setNative(el, value);
    el.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, inputType: "insertText", data: value }));
    press1("keyup");
  }
  const press = (e) => {
    if (e.tagName === "INPUT") return e.click();
    // a drawn choice with the real one hidden inside it: that one is pressed
    const real = e.querySelector("input[type='radio'], input[type='checkbox']");
    if (real) return real.click();
    const label = e.matches("label") ? e : e.querySelector("label");
    if (label) return label.click();
    mouse(e, ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]);
  };

  /** "8 LPA", "₹12,00,000", "1.2 Cr", "$60k" → the plain amount a year. */
  const amount = (v) => {
    const t = low(v).replace(/,/g, "");
    const n = Number(/\d+(\.\d+)?/.exec(t)?.[0]);
    if (!Number.isFinite(n)) return null;
    if (/\b(cr|crores?)\b/.test(t)) return Math.round(n * 1e7);
    if (/\d\s*(lpa|l|lakhs?|lacs?)\b|\b(lpa|lakhs?|lacs?)\b/.test(t)) return Math.round(n * 1e5);
    if (/\d\s*k\b/.test(t)) return Math.round(n * 1e3);
    return n < 200 && /inr|₹|^$/i.test(String(P.values?.currency ?? "")) ? Math.round(n * 1e5) : n; // "8": 8 lakhs
  };

  const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const pad = (n) => String(n).padStart(2, "0");
  const real = (y, m, d) => {
    const t = new Date(Date.UTC(y, m - 1, d));
    return y > 1900 && y < 2100 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? { y, m, d } : null;
  };
  /** "2000-08-15", "15/08/2000", "15 Aug 2000", "Aug 15, 2000" → its parts. Two numbers that could be either way round are day first where you live, unless that can't be. */
  function dateOf(v) {
    const t = low(v).replace(/(\d)(st|nd|rd|th)\b/g, "$1");
    let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t);
    if (m) return real(+m[1], +m[2], +m[3]);
    m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})$/.exec(t);
    if (m) return /united states|^us/i.test(String(P.values?.country ?? "")) ? (real(+m[3], +m[1], +m[2]) ?? real(+m[3], +m[2], +m[1])) : (real(+m[3], +m[2], +m[1]) ?? real(+m[3], +m[1], +m[2]));
    const name = (w) => MONTHS.findIndex((x) => w.length >= 3 && x.startsWith(w)) + 1;
    m = /^(\d{1,2})[-/. ]+([a-z]+)[-/., ]+(\d{4})$/.exec(t);
    if (m && name(m[2])) return real(+m[3], name(m[2]), +m[1]);
    m = /^([a-z]+)[-/. ]+(\d{1,2})[-/., ]+(\d{4})$/.exec(t);
    return m && name(m[1]) ? real(+m[3], name(m[1]), +m[2]) : null;
  }
  const WRITTEN = /\b(d{1,2}|m{1,4}|y{2,4})([-/. ,]+)(d{1,2}|m{1,4}|y{2,4})(?:([-/. ,]+)(d{1,2}|m{1,4}|y{2,4}))?\b/i;
  /** How a box wants its date ("DD-MMM-YYYY"), from its hint, its small print or what the page's own picker was told. */
  const wantedDate = (f) => {
    const says = [f.holder, f.el.getAttribute("data-date-format"), f.el.getAttribute("data-format"), f.el.getAttribute("data-inputmask"), f.help, f.lines?.join(" ")];
    return says.map((x) => WRITTEN.exec(String(x ?? ""))?.[0]).find((x) => x && /y/i.test(x) && /m/i.test(x)) ?? null;
  };
  const writeDate = (how, { y, m, d }) =>
    how.replace(/y+|m+|d+/gi, (x) => {
      const n = x.length;
      if (/y/i.test(x)) return n === 2 ? String(y).slice(2) : String(y);
      if (/d/i.test(x)) return d == null ? "" : n === 1 ? String(d) : pad(d);
      const name = MONTHS[m - 1].replace(/^./, (c) => c.toUpperCase());
      return n >= 4 ? name : n === 3 ? name.slice(0, 3) : n === 1 ? String(m) : pad(m);
    });
  /** What a list of days, months or years is a list of, or null. */
  function datePartOf(options, words = "") {
    const o = options.map((x) => low(x.text)).filter((t) => t && !CHOOSE.test(t) && !/^(day|month|year|dd|mm|yyyy)$/.test(t));
    if (/\bmonths?\b|^mm$/.test(words) && !o.length) return "m";
    if (/\byears?\b|^yyyy$/.test(words) && !o.length) return "y";
    if (/\bdays?\b|^dd$/.test(words) && !o.length) return "d";
    if (o.length < 5) return null;
    const most = (test) => o.filter(test).length > o.length * 0.8;
    if (most((t) => MONTHS.some((x) => x === t || x.slice(0, 3) === t))) return "m";
    if (most((t) => /^(19|20)\d{2}$/.test(t))) return "y";
    if (most((t) => /^\d{1,2}$/.test(t))) return o.length <= 12 ? "m" : o.length >= 28 && o.length <= 31 ? "d" : null;
    return null;
  }
  const bestPart = (options, part, date) => {
    const n = date[part];
    if (n == null) return null;
    const say = part === "m" ? [MONTHS[n - 1], MONTHS[n - 1].slice(0, 3), String(n), pad(n)] : [String(n), pad(n)];
    return options.find((o) => say.includes(low(o.text)));
  };

  /** Fits a value to a box: numbers only, a date the way the box wants it, its length limit. */
  function fit(f, kind, value) {
    let v = String(value ?? "").trim();
    if (!v) return null;
    if (kind === "notice_period" && (f.type === "number" || /\bdays?\b/.test(`${f.plain} ${low(f.help)} ${low(f.holder)}`))) {
      const d = inDays(v);
      if (d === null) return f.type === "number" ? null : v;
      v = String(d);
    }
    if (kind === "current_ctc" || kind === "expected_ctc") {
      const words = `${f.plain} ${low(f.help)} ${low(f.holder)}`;
      const n = amount(v);
      if (n !== null && /\b(lpa|lakhs?|lacs?)\b/.test(words)) v = String(Math.round(n / 1e3) / 100);
      else if (n !== null && (f.figure || f.type === "number" || /numeric|decimal/.test(f.el.inputMode ?? "") || numberBox(f.el))) v = String(/\b(per month|monthly|a month|in hand)\b/.test(words) ? Math.round(n / 12) : n);
    }
    if ((f.type === "number" || (f.el.inputMode && /numeric|decimal/.test(f.el.inputMode) && !["phone", "dial_code"].includes(kind))) && kind !== "date_of_birth") {
      const n = /-?\d[\d,]*(\.\d+)?/.exec(v);
      if (!n) return null;
      v = n[0].replace(/,/g, "");
      // a box for whole numbers: 2.5 years are 2 completed ones, never 3
      if (f.type === "number" && /^(1|)$/.test(f.el.step || "") && /\./.test(v)) v = String(Math.floor(Number(v)));
      if (f.type === "number" && ((f.el.max !== "" && Number(v) > Number(f.el.max)) || (f.el.min !== "" && Number(v) < Number(f.el.min)))) return null;
    }
    const how = ["text", "tel", "number"].includes(f.type) ? wantedDate(f) : null;
    if (f.type === "date" || f.type === "month" || (how && dateOf(v)) || kind === "date_of_birth") {
      const d = dateOf(v);
      if (!d) return null;
      v = f.type === "date" ? `${d.y}-${pad(d.m)}-${pad(d.d)}` : f.type === "month" ? `${d.y}-${pad(d.m)}` : writeDate(how ?? "DD/MM/YYYY", d);
    }
    if (f.type !== "long" && f.type !== "rich") v = norm(v);
    if (f.type === "url" && v && !/^https?:/i.test(v)) v = `https://${v}`;
    const max = f.el.maxLength > 0 ? f.el.maxLength : 0;
    return max && v.length > max ? v.slice(0, max) : v;
  }

  const OPTION =
    "[role='option'], [class*='select__option' i], .ng-option, mat-option, .pac-item, .select2-results__option, .chosen-results li, lyte-drop-item, .el-select-dropdown__item, .p-dropdown-item, .p-select-option, .multiselect__option, .choices__item--choice, .selectize-dropdown-content .option, .ts-dropdown .option, .nice-select .option, .ui-menu-item, .k-list-item, .tt-suggestion, spl-option, .bootstrap-select .dropdown-menu li, [role='listbox'] li, [class*='listbox' i] li, [class*='dropdown' i] li, [class*='autocomplete' i] li, [class*='suggest' i] li, [class*='dropdown-location' i], .ui.selection.dropdown .item, lyte-popover-content li, [class*='popover' i] li, [class*='popup' i] li, [class*='typeahead' i] li";
  const NO_CHOICE = /^(no (options|results|matches|data|items|locations?)\b.*|loading.*|searching.*|please enter .* characters.*|type to search.*)$/i;
  /** Every choice on screen, from any list: what was there before something was typed or opened. */
  const shownNow = () => {
    roots = null;
    return all(OPTION).filter(seen);
  };
  /** The choices on screen, leaving out `old` ones (a list another box left open must not hide the new one). */
  function choicesShown(old = null) {
    roots = null;
    let list = all(OPTION).filter((e) => seen(e) && !old?.has(e));
    const real = list.filter((e) => e.matches("[role='option'], mat-option, lyte-drop-item"));
    if (real.length) list = real;
    const away = (e) => e.matches("a[href]:not([href^='#']):not([href^='javascript'])") || e.querySelector("a[href]:not([href^='#']):not([href^='javascript'])");
    return list.filter((e) => !list.some((x) => x !== e && e.contains(x)) && !NO_CHOICE.test(norm(e.innerText)) && e.getAttribute("aria-disabled") !== "true" && !(away(e) && !e.matches("[role='option']")) && !near(e, "header, nav, footer, [role='navigation'], [role='menubar']"));
  }
  const asChoices = (els) => els.map((e) => ({ el: e, text: norm(e.innerText || e.textContent).slice(0, 200), value: e.getAttribute("data-value") ?? "" })).filter((o) => o.text);

  /** Opens a drawn list and returns its choices ([]: it wants you to type first). */
  async function openList(f) {
    const before = new Set(shownNow());
    const target = f.press ?? f.box;
    const list = () => {
      const now = choicesShown();
      const id = [f.input, target, f.el].map((e) => e?.getAttribute?.("aria-controls") || e?.getAttribute?.("aria-owns")).find(Boolean);
      const own = id ? byId(f.el, id) : null;
      const mine = own ? now.filter((e) => holds(own, e)) : [];
      const r = mine.length ? mine : choicesShown(before);
      return r.length ? r : null;
    };
    focusOn(f.input ?? target);
    let got = list();
    if (!got) {
      mouse(target, ["pointerdown", "mousedown"]);
      got = await waitFor(list, 300);
    }
    if (!got) {
      mouse(target, ["pointerup", "mouseup", "click"]);
      got = await waitFor(list, 700);
    }
    if (!got && f.input) {
      f.input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", keyCode: 40, which: 40, bubbles: true, cancelable: true, composed: true }));
      got = await waitFor(list, 500);
    }
    return asChoices(got ?? []);
  }
  async function closeList(f) {
    const target = f.input ?? f.press ?? f.box;
    target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true, cancelable: true, composed: true }));
    target.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true, cancelable: true, composed: true }));
    if (!(await waitFor(() => !choicesShown().length, 150))) {
      if (f.input) leaveField(f.input);
      mouse(document.body, ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]);
      await waitFor(() => !choicesShown().length, 250);
    }
  }
  const take = (o) => {
    o.el.scrollIntoView?.({ block: "nearest" });
    mouse(o.el, ["pointerover", "pointerenter", "mouseover", "pointermove", "mousemove", "pointerdown", "mousedown", "pointerup", "mouseup", "click"]);
  };

  /** Picks a choice in a drawn list: from what it shows, else by typing the first words of it. */
  async function pickInList(f, want, kind) {
    const was = chosen(f);
    const already = new Set(shownNow());
    const open = () => choicesShown(already);
    /** The pick took: the list closed, or shows something else than what was typed to find it. */
    const took = () => {
      const now = chosen(f);
      return now && (!open().length || ((now !== was || low(now).includes(low(want))) && !(f.input && now === norm(f.input.value) && low(now) === low(typed)))) ? now : null;
    };
    let typed = "";
    let options = await openList(f);
    let hit = best(options, want, kind);
    if (!hit && options.length > 8) {
      // a long list draws only what's on screen: scroll through it
      const scroller = [options[0].el, up(options[0].el), up(up(options[0].el)), up(up(up(options[0].el)))].find((e) => e && e.scrollHeight > e.clientHeight + 20);
      for (let i = 0; scroller && i < 25 && !hit; i++) {
        const top = scroller.scrollTop;
        scroller.scrollTop += scroller.clientHeight * 0.9;
        scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
        await sleep(60);
        options = asChoices(open());
        hit = best(options, want, kind);
        if (scroller.scrollTop === top) break;
      }
    }
    if (!hit && f.input && !f.input.readOnly) {
      const tries = kind === "city" || kind === "location" ? cityNames(want).slice(0, 2) : [norm(want).slice(0, 60), norm(want).split(/[\s,(/-]+/).slice(0, 2).join(" ")];
      for (const t of [...new Set(tries.filter(Boolean))]) {
        typed = t;
        const old = options.map((o) => o.text).join("|");
        typeIn(f.input, t);
        await waitFor(() => {
          const now = asChoices(open());
          return now.length && now.map((o) => o.text).join("|") !== old ? now : null;
        }, 2600);
        options = asChoices(open());
        hit = best(options, want, kind) ?? (kind === "city" || kind === "location" ? best(options, t, kind) : null);
        if (hit) break;
      }
    }
    if (hit) {
      take(hit);
      if (await waitFor(took, 1200)) {
        if (f.input) leaveField(f.input);
        return hit.text;
      }
    }
    if (typed && f.input) typeIn(f.input, "");
    await closeList(f);
    return null;
  }

  /** Adds skills one by one to a box that keeps them as tags. */
  async function addTags(f, list) {
    const added = [];
    const before = new Set(shownNow());
    const el = f.input ?? f.el;
    let frame = up(el);
    for (let i = 0; i < 6; i++) {
      const next = up(frame);
      if (!next || next.tagName === "FORM" || next === document.body || norm(next.innerText).length > 1200 || [...next.querySelectorAll("input:not([type=hidden]), select, textarea")].some((c) => c !== el && seen(c))) break;
      frame = next;
    }
    const area = () => norm(frame.innerText);
    const suggestions = () => {
      const now = asChoices(choicesShown(before));
      return now.length ? now : null;
    };
    const plainWord = (x) => low(x).replace(/[\s.]+/g, "").replace(/(?<=\w{2})js$/, "");
    /** Is it there already, whoever put it there (the site reads a résumé's skills itself)? A second time makes some sites complain. */
    const there = (t) => {
      if (word(area(), t)) return true;
      const tags = [...frame.querySelectorAll("*")].filter((e) => !e.childElementCount && e !== el);
      return tags.some((e) => plainWord(e.textContent) === plainWord(t)) || [...frame.querySelectorAll("input[type='hidden']")].some((e) => plainWord(e.value) === plainWord(t));
    };
    const once = new Set();
    list = list.filter((t) => plainWord(t) && !once.has(plainWord(t)) && once.add(plainWord(t)));
    const searches = f.type === "combo" || /search/i.test(f.holder);
    for (const t of list) {
      const was = area();
      if (there(t)) {
        added.push(t);
        continue;
      }
      const old = (suggestions() ?? []).map((o) => o.text).join("|");
      typeIn(el, t);
      const changed = (from) => () => {
        const now = suggestions();
        return now && now.map((o) => o.text).join("|") !== from ? now : null;
      };
      const match = (list) => (list ? (list.find((o) => low(o.text) === low(t)) ?? list.find((o) => plainWord(o.text) === plainWord(t)) ?? null) : null);
      let offered = await waitFor(changed(old), searches ? 2600 : 450);
      let hit = match(offered);
      if (offered && !hit) {
        // the list can show the last search for a moment before this one's results arrive
        const later = await waitFor(changed(offered.map((o) => o.text).join("|")), 1500);
        if (later) [offered, hit] = [later, match(later)];
      }
      trail(`tag ${t}: offered ${offered ? offered.length + " (" + offered.slice(0, 4).map((o) => o.text).join("|") + ")" : "nothing"}, hit ${hit?.text ?? "-"}`);
      if (hit) take(hit);
      else if (offered || searches) {
        typeIn(el, ""); // this site only takes skills it knows
        continue;
      } else key(el, "Enter", 13);
      if (await waitFor(() => area() !== was && word(area(), hit?.text ?? t), 900)) added.push(hit?.text ?? t);
      else if (norm(el.value)) typeIn(el, "");
    }
    if (searches && suggestions()) key(el, "Escape", 27);
    leaveField(el);
    return added;
  }

  /** Puts a value in a field, whatever kind it is. Returns the words that went in, or null when it didn't take. */
  async function put(f, value, kind = f.kind ?? "") {
    const values = (Array.isArray(value) ? value : [value]).map((v) => String(v ?? "").trim()).filter(Boolean);
    const v = values[0];
    if (!v) return null;
    if (kind === "skills" || f.tags) {
      const list = values.length > 1 ? values : v.split(/\s*[,;\n]\s*/).filter(Boolean);
      // a plain box for skills takes them as one line; a tag box one at a time
      if (f.type === "combo" || /add|search|type|enter/i.test(f.holder) || f.el.getAttribute("role") === "combobox" || near(f.el, "[class*='tag' i], [class*='chip' i], [id*='skills-container' i], [class*='skillset' i]")) {
        const got = await addTags(f, list);
        if (got.length) f.el.dataset.colddoorDone = "tags";
        return got.length ? got.join(", ") : null;
      }
      if (f.type === "text" || f.type === "long") return put({ ...f, tags: false }, list.join(", "), "");
    }
    if (kind === "date_of_birth" && ["select", "combo"].includes(f.type)) {
      const date = dateOf(v);
      const options = f.type === "select" ? [...f.el.options].map((o) => ({ el: o, text: norm(o.text) })) : (f.options ?? []);
      const part = date && datePartOf(options, `${f.plain} ${low(f.holder)}`);
      return part ? put(f, bestPart(options, part, date)?.text ?? "", "") : null;
    }
    if (f.type === "radio" || f.type === "buttons") {
      const o = best(f.options, v, kind);
      if (!o) return null;
      if (!on(o.el)) press(o.el);
      if (o.el.tagName === "INPUT" && !o.el.checked) {
        const l = [...(o.el.labels ?? [])].find(seen);
        if (l) l.click();
      }
      return (await waitFor(() => on(o.el) || !empty(f), 400)) ? o.text : null;
    }
    if (f.type === "checks") {
      const list = values.length > 1 ? values : f.options.some((o) => low(o.text) === low(v)) ? [v] : v.split(/\s*[;\n]\s*|,\s*(?=\S)/);
      const got = [];
      for (const x of list) {
        const o = best(f.options, x, kind);
        if (!o) continue;
        if (!on(o.el)) press(o.el);
        if (await waitFor(() => on(o.el), 300)) got.push(o.text);
      }
      return got.length ? got.join(", ") : null;
    }
    if (f.type === "tick") {
      const yes = /^(yes|y|true|1|tick(ed)?|agree|accept)\b/i.test(v);
      if (yes !== on(f.el)) press(f.el);
      if (yes !== on(f.el)) [...(f.el.labels ?? [])].find(seen)?.click();
      return on(f.el) === yes ? (yes ? "Ticked" : "Not ticked") : null;
    }
    if (f.type === "select" || f.type === "many") {
      const options = [...f.el.options].map((o) => ({ el: o, text: norm(o.text), value: o.value }));
      const hits = (f.type === "many" ? values : [v]).map((x) => best(options, x, kind)).filter(Boolean);
      if (!hits.length) return null;
      if (f.type === "many") for (const o of hits) o.el.selected = true;
      else setNative(f.el, hits[0].value);
      f.el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      f.el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
      if (f.drawn) {
        f.el.dispatchEvent(new Event("chosen:updated", { bubbles: true })); // Chosen redraws on this
        if (!(await waitFor(() => low(f.drawn.innerText).includes(low(hits[0].text).slice(0, 20)), 250))) {
          // a drawn list that doesn't listen to the real one: pick in it like you would
          const g = { ...f, type: "combo", press: f.drawn.querySelector("[role='combobox'], button, .chosen-single, .current, .selectize-input, .ts-control, .choices__inner") ?? f.drawn, input: f.drawn.querySelector("input"), box: f.drawn };
          const o = best(await openList(g), hits[0].text, kind);
          if (o) take(o);
          await closeList(g);
        }
      }
      return f.type === "many" ? hits.map((o) => o.text).join(", ") : low(f.el.selectedOptions[0]?.text) === low(hits[0].text) ? hits[0].text : null;
    }
    if (f.type === "combo") {
      if (!f.multi || values.length < 2) return pickInList(f, v, kind);
      const got = [];
      for (const x of values) {
        const g = await pickInList(f, x, kind);
        if (g) got.push(g);
      }
      return got.length ? got.join(", ") : null;
    }
    if (f.type === "rich") {
      focusOn(f.el);
      getSelection()?.selectAllChildren(f.el);
      document.execCommand("insertText", false, String(value).trim());
      f.el.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true }));
      leaveField(f.el);
      return norm(f.el.innerText) ? norm(f.el.innerText) : null;
    }
    const x = fit(f, kind, f.type === "long" ? String(Array.isArray(value) ? value.join("\n") : value) : v);
    if (x === null) return null;
    const place = kind === "city" || kind === "location";
    if (place && f.type !== "long") {
      // some boxes offer places as you type, count only one you pick, and empty themselves otherwise
      const before = new Set(shownNow());
      const offered = () => {
        const now = asChoices(choicesShown(before));
        return now.length ? now : null;
      };
      const around = up(up(f.el)) ?? f.box;
      const loading = () => [...around.querySelectorAll("[class*='loading' i], [class*='spinner' i], [aria-busy='true']")].some(seen);
      const names = cityNames(P.values?.city || x).map((n) => n.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()));
      const offers = /location|city|place|address|autocomplete/i.test(`${f.el.className} ${f.el.id}`) || f.el.autocomplete === "off";
      for (const t of offers ? [...names.slice(0, 2), x] : [x]) {
        typeIn(f.el, t);
        const list = (await waitFor(offered, 1300)) ?? (loading() ? await waitFor(offered, 6000) : null);
        const hit = list ? best(list, names[0] ?? x, "city") : null;
        if (hit) {
          take(hit);
          await waitFor(() => !offered(), 500);
          leaveField(f.el);
          if (norm(f.el.value)) return norm(f.el.value);
        }
        if (!list && !loading()) break; // a plain box
      }
    }
    typeIn(f.el, x);
    f.el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    leaveField(f.el);
    const digits = (s) => String(s).replace(/\D/g, "");
    const kept = () => norm(f.el.value) && (norm(f.el.value) === norm(x) || low(f.el.value).includes(low(x).slice(0, 12)) || (digits(x).length > 5 && digits(f.el.value).endsWith(digits(x).slice(-8))) || place);
    if (kept()) return norm(f.el.value);
    // the site put its own value back: once more, letter by letter
    focusOn(f.el);
    f.el.select?.();
    document.execCommand("insertText", false, x);
    leaveField(f.el);
    return kept() || norm(f.el.value) ? norm(f.el.value) || null : null;
  }

  /** A colour around a field; none takes it off again. */
  function mark(f, color) {
    const target = f.type === "file" ? (near(f.el, "label, [class*='upload' i], [class*='drop' i], [class*='attach' i]") ?? f.box) : f.type === "tick" ? f.box : (f.box ?? f.el);
    if (!target?.style) return;
    if (!color) {
      target.style.removeProperty("outline");
      target.style.removeProperty("outline-offset");
      delete target.dataset.colddoor;
      return;
    }
    target.style.setProperty("outline", `2px solid ${color}`, "important");
    target.style.setProperty("outline-offset", "2px", "important");
    target.dataset.colddoor = color === PURPLE ? "filled" : color === BLUE ? "ai" : "check";
    if (color === AMBER) {
      const clear = () => {
        target.style.removeProperty("outline");
        target.style.removeProperty("outline-offset");
      };
      f.el.addEventListener("input", clear, { once: true });
      f.el.addEventListener("change", clear, { once: true });
    }
  }

  // ------------------------------------------------------------ the résumé
  // "Jane_CV.pdf" and "Jane_Doe...pdf" (a long name cut short), not "Allowed: .pdf, .doc"
  const FILE_NAME = "[\\p{L}\\p{N}_)\\]-]{2,}(?:(?:…|\\.{2,3})[\\p{L}\\p{N}_()-]{0,14}\\.?|\\.)(?:pdf|docx?|rtf|odt)\\b";
  const HAS_FILE = new RegExp(FILE_NAME, "iu");
  const filesNamed = (t) => String(t).match(new RegExp(FILE_NAME, "giu")) ?? [];
  /** The words of a box and what stands in its inputs: Keka shows a file's name in one that can't be typed in. */
  const textOf = (e) => norm(`${e?.innerText ?? ""} ${[...(e?.querySelectorAll?.("input[type='text'], input:not([type])") ?? [])].filter(seen).map((i) => i.value).join(" ")}`);
  const FILE_TROUBLE = /\b(cannot|can't|couldn't|could not|failed|error|try again|unable|undefined|unsupported|not supported|too large|something went wrong)\b/i;

  /**
   * Attaches the file and makes sure the site took it: its name shows. A page that isn't ready yet ignores
   * the file or shows an error, so it's offered again until the page reacts. A plain file box shows the
   * name in its own way, and goes out with the form as it is.
   */
  async function attach(f, resume) {
    const bin = atob(resume.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const takes = low(f.el.accept);
    if (takes && !/pdf|\*\/\*|application\/\*/.test(takes)) {
      report.resumeWhy = `This box takes ${takes.slice(0, 60)}, and ${resume.filename} is a PDF`;
      return "failed";
    }
    const about = norm(`${f.box?.innerText ?? ""} ${up(f.box)?.innerText ?? ""} ${f.help ?? ""}`);
    const limit = /\b(?:max(?:imum\b|\b\.?)|up to\b|under\b|less than\b|limit\b)[^.\n]{0,30}?(\d+(?:\.\d+)?)\s*(kb|mb)\b/i.exec(about) ?? /\b(\d+(?:\.\d+)?)\s*(kb|mb)\s*(?:max|limit|or less)/i.exec(about);
    if (limit && bytes.length > Number(limit[1]) * (/kb/i.test(limit[2]) ? 1024 : 1024 * 1024)) {
      report.resumeWhy = `${resume.filename} is bigger than the ${limit[1]} ${limit[2].toUpperCase()} this site takes`;
      return "failed";
    }
    const stem = low(resume.filename).replace(/\.[a-z]+$/, "").slice(0, 18);
    let frame = f.box;
    for (let i = 0; i < 4; i++) {
      const next = up(frame);
      if (!next || next === document.body || next.tagName === "FORM" || (next.innerText ?? "").length > 900) break;
      frame = next;
    }
    const area = () => (frame.isConnected ? textOf(frame) : textOf(analyse().find((x) => x.kind === f.kind)?.box));
    const quiet = area();
    const had = filesNamed(quiet).length;
    // its name, or one more file name than before: a long name is often cut short ("Jane_Doe...pdf")
    const shows = () => (stem.length > 2 && low(area()).includes(stem) && !low(quiet).includes(stem)) || filesNamed(area()).length > had;
    const trouble = () => area() !== quiet && FILE_TROUBLE.test(area()) && !FILE_TROUBLE.test(quiet);
    const busy = () => frame.isConnected && [...frame.querySelectorAll("progress, [role='progressbar'], [class*='progress' i], [class*='spinner' i], [class*='loading' i], [class*='uploading' i]")].some(seen);
    const current = () => (f.el.isConnected ? f.el : (analyse().find((x) => x.kind === f.kind)?.el ?? null));
    const until = Date.now() + 30_000; // a site that never finishes an upload doesn't hold up the rest
    const left = (ms) => Math.max(0, Math.min(ms, until - Date.now()));
    // Offered again only to a page that plainly didn't take it. One that did anything with the file isn't given
    // it twice: some keep every copy, and read each one into the form ("Skill already added", once per skill).
    for (let attempt = 0; attempt < 3 && Date.now() < until; attempt++) {
      if (attempt) await sleep(left(900 * attempt)); // the page was still getting ready
      if (shows()) return "attached";
      const el = current();
      if (!el) return "attached"; // the page took the box away with the file in it
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], resume.filename, { type: "application/pdf", lastModified: Date.now() }));
      el.files = dt.files;
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
      const plain = seen(el) && el.getBoundingClientRect().width > 80; // the browser's own file box shows the name itself
      const react = () => (shows() ? "shows" : trouble() ? "trouble" : area() !== quiet || !el.isConnected || !el.files?.length || busy() ? "moved" : null);
      let r = await waitFor(react, left(plain ? 600 : 1500));
      if (r === "moved") {
        // on its way up: as long as the page says so
        const from = Date.now();
        r = await waitFor(() => (shows() ? "shows" : trouble() ? "trouble" : Date.now() - from > 2500 && !busy() ? "quiet" : null), left(25_000));
      }
      if (r === "shows") return "attached";
      if (r === "quiet" && area() !== quiet && !trouble()) return "attached";
      if (r === null && !busy() && plain && el.files?.length === 1) return "attached";
    }
    if (shows()) return "attached";
    if (trouble() || busy()) return "failed";
    // no reaction at all: fine for a form that is sent as it stands, with the file in it
    return current()?.files?.length === 1 && current().form ? "attached" : "failed";
  }

  // ------------------------------------------------------------ the report
  const trail = (t) => {
    if (!P.trace) return;
    report.trace.push(`${Math.round(performance.now())} ${t}`);
    document.documentElement.dataset.colddoorTrace = report.trace.slice(-6).join(" ¦ "); // readable while it works (tests only)
  };
  const report = {
    trace: [],
    url: location.href,
    title: norm(document.title),
    heading: norm(document.querySelector("h1")?.innerText).slice(0, 200),
    top: window === window.top,
    fields: 0,
    kinds: [],
    needsKit: false,
    resumeInputs: 0,
    filled: [], // {kind, label, value}
    check: [], // {label, why}: left for you on the page
    list: [], // {id, label, value, from, sure, why}: every field, and where what's in it comes from
    resume: "none",
    resumeWhy: null, // why the résumé didn't go in
    kept: 0,
    missing: [], // for you to answer: here, in the box on the page, or in ColdDoor
    ticked: [], // consent boxes ticked or lists acknowledged because you allowed it
    idNumber: false, // it filled an ID or bank number you saved
    done: [], // answers put in (set)
    into: {}, // the field each of those went into, as it's called in the list (set)
    failed: [], // answers that didn't fit their field (set)
    autofillBox: false, // the only résumé box is one that fills the form from the file
    answered: 0, // fields that already have something in them (scan)
    askable: 0, // questions the AI could answer (scan)
    questions: [], // for the AI (fill with payload.ask)
    ai: [], // {id, label, answer, basis, from, why, type, options}: answered by the AI, or worked out from your dates (answer)
    combos: 0,
  };

  const listed = (f) => (f.type === "select" || f.type === "many" ? [...f.el.options].map((o) => norm(o.text)).filter((t) => t && !CHOOSE.test(t)) : (f.options ?? []).map((o) => o.text));
  const MID = `cdm${Math.random().toString(36).slice(2, 8)}`;
  const QID = `cdq${Math.random().toString(36).slice(2, 8)}`;
  const FID = `cdf${Math.random().toString(36).slice(2, 8)}`;
  let named = 0;
  /** A name for a field, so it can be shown or changed later. */
  const nameOf = (f) => (f.el.dataset.colddoorF ||= `${FID}-${named++}`);
  /** One line in the list of fields: what's in it, and where that comes from. */
  const note = (f, value, from, { sure = true, why = null } = {}) => {
    const id = nameOf(f);
    const line = { id, label: f.label, value: value === null ? null : cut(norm(value), 140), from, sure, why };
    const at = report.list.findIndex((x) => x.id === id);
    if (at >= 0) report.list[at] = line;
    else if (report.list.length < 120) report.list.push(line);
  };
  const uiType = { radio: "radio", buttons: "radio", checks: "multi", many: "multi", tick: "checkbox", select: "select", combo: "combo", long: "long", rich: "long", number: "number", date: "date" };

  /** Lists a field you need to answer (in the box on the page, or in ColdDoor). */
  function addMissing(f, why, { consent = false, forced = null, suggested = null, yours = false } = {}) {
    const id = f.el.dataset.colddoorM || `${MID}-${report.missing.length}`;
    if (report.missing.length >= 60 || report.missing.some((m) => m.id === id)) return;
    f.el.dataset.colddoorM = id;
    const options = listed(f).slice(0, 80);
    report.missing.push({
      id,
      label: f.label,
      question: norm(consent && f.help ? `${f.question} ${f.help}` : f.question).slice(0, consent ? 700 : 300) || f.label,
      type: consent && f.type === "tick" ? "consent" : f.type === "combo" && options.length ? (f.multi ? "multi" : "select") : (uiType[f.type] ?? "text"),
      options: options.length ? options : undefined,
      required: forced ?? f.required,
      personal: f.kind === "sensitive" || ID_NUMBER.test(f.plain),
      suggested: suggested ?? undefined,
      yours: yours || undefined, // only you can say it, so it never goes out by itself without you, even if it may stay empty
      why,
    });
    note(f, suggested ?? null, "missing", { sure: false, why });
  }

  // Answers ColdDoor isn't sure of, by field. They stay that way however often the page is read again, until
  // you say yes to them (here or in ColdDoor) or change them on the page yourself.
  const guesses = (globalThis.colddoorGuesses ??= new WeakMap());
  function guess(f, { value, why, options }) {
    let g = guesses.get(f.el);
    if (!g) {
      const made = (g = {});
      const byHand = (e) => void (e.isTrusted && (made.touched = true)); // a site changing its own fields isn't you
      for (const what of ["input", "change", "pointerdown", "keydown"]) (f.box ?? f.el).addEventListener(what, byHand, true);
      guesses.set(f.el, g);
    }
    Object.assign(g, { value, why, options, stands: standing(f), touched: false });
    f.options ??= options;
    mark(f, AMBER);
    report.check.push({ label: f.label, why: `Is this right? ${cut(value, 60)}` });
    addMissing(f, why, { forced: f.required, suggested: value });
  }
  const stillGuess = (f) => {
    const g = guesses.get(f.el);
    return g && (!g.touched || g.stands === standing(f)) ? g : null;
  };

  const forYou = (f, why, more) => {
    if (more?.forced ?? f.required) {
      report.check.push({ label: f.label, why });
      mark(f, AMBER);
    }
    addMissing(f, why, more);
  };

  // ------------------------------------------------------------ consent
  const MARKETING = /\b(marketing|newsletter|promotion\w*|job alerts?|updates|talent (pool|community|network)|future (opportunities|openings|roles|positions|jobs)|other (roles|jobs|positions)|similar (jobs|roles)|contact me about|keep me|sms|text messages?)\b/i;
  // these give something away for good, or let someone look into you: always yours
  const YOURS = /\b(arbitrat\w*|waive\w*|class action|non-? ?compete|non-? ?solicit|background (check|verification|screening|investigation)|credit (check|report)|drug (test|screen)\w*|criminal (record|history)|sell\b.*\b(data|information)|share\b.*\bwith (third part\w*|partners|affiliates)|e-?signature|electronic signature|type your (full )?name)\b/i;
  const ACK = /^(i |yes,? i |yes\b.*)?(acknowledge\w*|agree\w*|accept\w*|consent\w*|confirm\w*|understand\w*|certify|have read\b.*|yes)\b/i;

  /** A tick box, or a list with only "I acknowledge" (and maybe "I don't"), that asks for your consent. */
  function consentOf(f) {
    const text = `${f.question} ${f.help}`;
    const options = listed(f);
    if (f.type === "tick") {
      if (!CONSENT.test(text) && !YOURS.test(text)) return MARKETING.test(text) ? { marketing: true, text } : null;
      return { marketing: MARKETING.test(text) && !f.required, yours: YOURS.test(text), text, say: "yes" };
    }
    if (!["select", "radio", "buttons", "combo", "checks"].includes(f.type) || !options.length || options.length > 3 || !CONSENT.test(text)) return null;
    const yes = options.find((o) => ACK.test(o) && !/\b(not|don't|do not|disagree|decline|no)\b/i.test(o));
    const rest = options.filter((o) => o !== yes);
    if (!yes || !rest.every((o) => /\b(not|don't|do not|disagree|decline|no|refuse)\b/i.test(o))) return null;
    return { marketing: MARKETING.test(text) && !f.required, yours: YOURS.test(text), text, say: yes };
  }

  // ------------------------------------------------------------ filling
  /** A question's key: its words only. Same as lib/saved-answers.ts questionKey: keep both in step. */
  const questionKey = (q) =>
    String(q ?? "").toLowerCase().replace(/\(\s*(required|optional)\s*\)/g, " ").replace(/[^\p{L}\p{N}+#.]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 300);

  /** What the AI is asked about a field. */
  function questionFor(f) {
    if (f.question.length < 2 || f.kind === "sensitive" || f.kind === "captcha") return null;
    if (/\b(password|otp|signature|sign here)\b/.test(f.plain)) return null;
    const options = listed(f);
    const q = { label: f.question.slice(0, 500), help: f.help || undefined, required: f.required, max: f.el.maxLength > 0 && f.el.maxLength < 20_000 ? f.el.maxLength : undefined };
    if (f.kind === "skills") return { ...q, type: "tags", options: f.type === "checks" || f.type === "many" ? options.slice(0, 60) : undefined };
    if (["radio", "buttons", "select"].includes(f.type)) return options.length ? { ...q, type: f.type === "select" ? "select" : "radio", options: options.slice(0, 60) } : null;
    if (f.type === "checks" || f.type === "many") return { ...q, type: "multi", options: options.slice(0, 60) };
    if (f.type === "tick") return { ...q, type: "tick" };
    if (f.type === "combo") return options.length ? { ...q, type: f.multi ? "multi" : "select", options: options.slice(0, 60) } : { ...q, type: "combo" };
    if (f.type === "long" || f.type === "rich") return { ...q, type: "long" };
    if (f.type === "number") {
      const n = (v) => (v === "" || v === null || !Number.isFinite(Number(v)) ? undefined : Number(v));
      return { ...q, type: "number", min: n(f.el.min), most: n(f.el.max), step: low(f.el.step) === "any" ? null : (n(f.el.step) ?? 1) };
    }
    if (["date", "month"].includes(f.type)) return { ...q, type: "date" };
    if (/\b(dd|mm)[/.-](mm|dd|yy)/i.test(f.holder)) return { ...q, type: "date" };
    if (["time", "datetime-local"].includes(f.type)) return null;
    return { ...q, type: "short", help: norm(`${f.help} ${f.holder && !CHOOSE.test(f.holder) && !/^type here/i.test(f.holder) ? `(${f.holder})` : ""}`) || undefined };
  }
  // an optional box is asked only when it reads like a question, or is a list you'd normally pick from
  const QUESTIONY = /\?|^(what|why|how|which|when|where|who|describe|tell|explain|share|give|list|please|briefly|do you|are you|have you|can you|would you|will you)\b/i;
  const worthAsking = (f) => f.required || f.kind === "skills" || ["select", "combo", "radio", "buttons", "checks"].includes(f.type) || QUESTIONY.test(f.question) || /\b(company|employer|title|designation|degree|qualification|education|university|college|language|state|experience)\b/i.test(f.question);
  const DECLINE = /\b(prefer not|don'?t (wish|want)|do not (wish|want)|not to (say|answer|disclose|share|specify|identify)|decline|rather not|not (specified|disclosed)|choose not)\b/i;

  /** An answer of yours that may be out of date, or was for another company: offered with the reason, never filled in by itself. */
  const offers = new Map((P.suggest ?? []).map((a) => [a.key, a]));
  const saidBefore = (f) => {
    for (const k of [questionKey(f.question), questionKey(f.label), questionKey(`${f.question} ${f.help}`)]) if (k && offers.has(k)) return offers.get(k);
    return null;
  };

  // ------------------------------------------------------------ a block for each school and job
  const SCHOOLS = /^(\+ ?)?(add )?(your )?(education\w*|academics?|qualifications?|educational qualifications?)( (details?|history|background|qualifications?|information))?\b/i;
  const JOBS = /^(\+ ?)?(add )?(your )?((work|employment|professional|job|career|past|previous) (experiences?|history|details?|background|employment)|experience (details?|history)|experiences?$|employment$)/i;
  const PART_OF = {
    education: [
      ["school", /^(name of (the )?)?(institut\w*|school|college|university)( ?(\/|or|and|&) ?(institut\w*|school|college|university))*( name)?( attended)?$/],
      ["major", /^(major|minor|field of study|speciali[sz]ation|discipline|branch|stream|department|course of study|area of study)( ?(\/|or|&) ?[\w ]+)?$/],
      ["degree", /^(degree|qualification|course|education|degree ?\/ ?\w+)( (name|type|obtained|title))?$/],
    ],
    work: [
      ["company", /^(company|employer|organi[sz]ation|company ?\/ ?\w+)( name)?$|^name of (the )?(company|employer|organi[sz]ation)$/],
      ["title", /^(job |occupation |position |your )?(title|designation|role|position|occupation)( ?\/ ?\w+)?$/],
      ["text", /^(summary|job summary|(job |role )?description|responsibilities|key responsibilities|roles? (and|&) responsibilities)$/],
      ["current", /^(i )?(am )?(currently|still|presently) (work|employ)\w*( (here|there|in this role|for this company))?$|^(current|present) (job|company|employer|role)$|^i currently work/],
    ],
  };
  /** Under which heading a field stands: a school's, a job's, or neither. The heading is the first line of a box around it. */
  const headings = new Map();
  function sectionOf(f) {
    for (let x = up(f.box), i = 0; x && x !== document.body && x.tagName !== "FORM" && i < 12; x = up(x), i++) {
      if (!headings.has(x)) {
        const first = norm(String(x.innerText ?? "").split("\n").find((l) => /\p{L}{2}/u.test(l)));
        headings.set(x, first.length > 60 ? null : SCHOOLS.test(first) ? "education" : JOBS.test(first) ? "work" : null);
      }
      const is = headings.get(x);
      if (is) return is;
    }
    return null;
  }
  /** What stands in your résumé for each of those fields: the first block is your latest, and so on. A month that isn't written there stays open. */
  async function fromHistory(fields, values) {
    const wants = new Map();
    const block = { education: { n: 0, seen: new Set() }, work: { n: 0, seen: new Set() } };
    for (const f of fields) {
      if (f.type === "file" || f.kind === "captcha") continue;
      const now = /^(current|present|most recent|latest|last) (company|employer|organi[sz]ation)( name)?$/.test(f.plain) ? "company" : /^(current|present|most recent|latest) (job title|designation|title|role|position)$/.test(f.plain) ? "title" : null;
      if (now && values.work?.[0]?.[now]) {
        if (values.work[0].current || !/^(current|present)/.test(f.plain)) wants.set(f, { value: values.work[0][now], kind: "" });
        continue;
      }
      const degreeOf = /^(under ?-?graduat\w*|ug|graduat\w*|bachelor'?s?|college|university)( degree)? (college|university|institut\w*)( name)?$/.test(f.plain);
      if (degreeOf && values.education?.length === 1) {
        wants.set(f, { value: values.education[0].school, kind: "" });
        continue;
      }
      const section = sectionOf(f);
      if (!section) continue;
      const words = low(`${f.plain} ${f.holder} ${f.attrs}`);
      if (f.type === "combo" && !f.options?.length && empty(f) && /month|year|mm|yy/.test(words)) f.options = await optionsOf(f);
      const options = f.type === "select" ? [...f.el.options].map((o) => ({ text: norm(o.text) })) : (f.options ?? []);
      const b = block[section];
      let part = PART_OF[section].find(([, re]) => re.test(f.plain))?.[0] ?? null;
      if (!part) {
        const piece = datePartOf(options, words) ?? (["date", "month"].includes(f.type) || wantedDate(f) || /\b(date|from|to|start|end|year|duration)\b/.test(f.plain) ? "all" : null);
        if (!piece || (piece === "all" && ["tick", "radio", "checks", "long"].includes(f.type))) continue;
        const label = `${f.plain} ${f.attrs}`;
        const last = /\b(to|end|until|till|graduat\w*|complet\w*|passing|passed|passout|leaving)\b/.test(label);
        const start = /\b(from|start\w*|begin\w*|join\w*)\b/.test(label);
        const side = last && !start ? "to" : start && !last ? "from" : b.seen.has(`from.${piece}`) || (section === "education" && piece === "y" && !/month|duration/.test(label) && f.required && fields.filter((g) => g !== f && sectionOf(g) === section && datePartOf(g.type === "select" ? [...g.el.options].map((o) => ({ text: norm(o.text) })) : [], low(g.plain)) === "y").length === 0) ? "to" : "from";
        part = `${side}.${piece}`;
      }
      if (b.seen.has(part)) (b.n++, b.seen.clear());
      b.seen.add(part);
      const entry = values[section]?.[b.n];
      if (!entry) continue;
      if (!part.includes(".")) {
        const value = part === "current" ? (entry.current ? "yes" : "") : entry[part];
        if (norm(value)) wants.set(f, { value, kind: "" });
        continue;
      }
      const [side, piece] = part.split(".");
      const at = entry[side];
      if (!at) continue;
      const date = { y: at.year, m: at.month, d: null };
      if (piece !== "all") {
        const o = options.length ? bestPart(options, piece, date)?.text : date[piece];
        if (o) wants.set(f, { value: String(o), kind: "" });
        continue;
      }
      const how = f.type === "month" ? "YYYY-MM" : wantedDate(f);
      if (f.type === "month" && date.m) wants.set(f, { value: `${date.y}-${pad(date.m)}-01`, kind: "" });
      else if (/\byear\b/.test(f.plain) || f.type === "number") wants.set(f, { value: String(date.y), kind: "" });
      // a day nobody wrote down isn't made up: a box for a whole date stays yours
      else if (f.type !== "date" && how && !/d/i.test(how) && date.m) wants.set(f, { value: writeDate(how, date), kind: "written" });
    }
    return wants;
  }

  /** The site still says something's wrong with a field that has its value ("This field is required" under a chosen "Yes"). */
  const complains = (f) => {
    if ([f.el, f.input, f.press].some((e) => e?.getAttribute?.("aria-invalid") === "true")) return true;
    const at = f.box.getBoundingClientRect();
    let box = f.box;
    for (let i = 0; i < 3 && up(box) && up(box).tagName !== "FORM"; i++) box = up(box);
    return [...box.querySelectorAll("*")].some((e) => !e.childElementCount && COMPLAINT.test(norm(e.innerText)) && seen(e) && Math.abs(e.getBoundingClientRect().top - at.bottom) < 40 && e.getBoundingClientRect().left < at.right);
  };
  /**
   * Many forms check a field when it's left. One checked while its list was open stays marked empty until it's
   * looked at again: so it's entered and left once more, and if that doesn't help it's shown to you.
   */
  async function recheck(fields) {
    for (const f of fields) {
      if (empty(f) || ["file", "tick", "checks"].includes(f.type) || !complains(f)) continue;
      const el = f.input ?? f.press ?? f.el;
      focusOn(el);
      if (f.type === "select" || f.type === "text" || f.type === "long") for (const type of ["input", "change"]) f.el.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
      leaveField(el);
      el.blur?.();
      if (await waitFor(() => !complains(f), 400)) continue;
      if (f.type === "combo") {
        const say = chosen(f);
        const again = say && (await pickInList(f, say, ""));
        if (again && (leaveField(el), await waitFor(() => !complains(f), 400))) continue;
      }
      report.check.push({ label: f.label, why: "The site still marks this one: open the page and choose it again" });
    }
  }

  /** Day, month and year as three lists: only the words over them say it's a birth date. */
  const BIRTH = /\b(date of birth|birth ?date|birthday|dob)\b/;
  const bornIn = (f) => {
    if (!["select", "combo"].includes(f.type) || !/^(day|month|year|dd|mm|yyyy|date|)$/.test(f.plain.replace(/ of birth$/, ""))) return false;
    for (let x = up(f.box), i = 0; x && x !== document.body && x.tagName !== "FORM" && i < 5; x = up(x), i++) {
      const first = low(String(x.innerText ?? "").split("\n").find((l) => /\p{L}{2}/u.test(l)));
      if (first.length < 60 && BIRTH.test(first) && !OTHERS.test(first)) return true;
    }
    return false;
  };

  async function fill() {
    await ready();
    const fields = analyse();
    const values = { ...(P.values ?? {}) };
    const only = P.only ? new Set(P.only) : null;
    const has = (k) => fields.some((f) => f.kind === k);
    const codeBox = fields.find((f) => f.kind === "dial_code");
    if (has("middle_name") && values.middle_name && values.last_only) values.last_name = values.last_only;
    // the number with its code, unless the code has its own box; a phone box with a flag reads the code from the number
    const local = values.phone_national || String(values.phone ?? "").replace(/^\+\d{1,3}[\s-]*/, "");
    const international = /^\+/.test(String(values.phone ?? "")) ? values.phone : values.dial_code ? `${values.dial_code} ${local}` : values.phone;
    const digits = (t) => String(t ?? "").replace(/\D/g, "");
    /** The number the way this box wants it: some write the code themselves, some have a list for it. */
    async function putPhone(f) {
      const short = f.el.maxLength > 0 && f.el.maxLength <= 10;
      const own = codeBox || (has("country") && /iti__tel-input/.test(String(f.el.className)));
      for (const v of [...new Set(short || own ? [local, international] : [international, local])].filter(Boolean)) {
        const did = await put(f, v, "phone");
        const now = norm(f.el.value);
        if (did && (now.startsWith("+") ? digits(now) === digits(international) : [digits(local), digits(international)].includes(digits(now)))) return did;
      }
      return norm(f.el.value) || null;
    }
    const years = /^\s*(\d+(?:\.\d+)?)/.exec(String(values.years_experience ?? ""))?.[1];
    if (has("experience_months") && years) {
      // years and months in two lists: from the exact months when ColdDoor has them
      const months = Number(values.experience_total) > 0 ? Number(values.experience_total) : Math.floor(Number(years) * 12 + 1e-6);
      values.years_experience = String(Math.floor(months / 12));
      values.experience_months = String(months % 12);
    }
    // next to a list of currencies, a salary is a plain amount: 800000, not "8 LPA"
    if (has("currency")) for (const f of fields) if (f.kind === "current_ctc" || f.kind === "expected_ctc") f.figure = true;
    if (!values.city) values.city = values.location;
    if (!values.full_name) values.full_name = [values.first_name, values.last_name].filter(Boolean).join(" ");
    const saved = new Map((P.saved ?? []).map((a) => [a.key, a.value]));
    const savedFor = (f) => {
      for (const k of [questionKey(f.question), questionKey(f.label), questionKey(`${f.question} ${f.help}`)]) if (k && saved.has(k)) return saved.get(k);
      return null;
    };
    const done = (f, value, color = PURPLE, kind = f.kind) => {
      report.filled.push({ kind, label: f.label, value: cut(norm(value), 140) });
      note(f, value, kind === "saved" ? "saved" : "profile");
      mark(f, color);
    };
    const kept = (f) => {
      report.kept++;
      const g = stillGuess(f);
      if (g) guess(f, g);
      else if (!report.list.some((x) => x.id === f.el.dataset.colddoorF)) note(f, null, "kept");
    };
    /** The page's own preset ("US Dollar", 0 months, another country) isn't your answer. */
    const preset = (f) => {
      if (!["currency", "experience_months", "dial_code", "country"].includes(f.kind) || !values[f.kind]) return false;
      if (f.type === "select") {
        const now = f.el.selectedOptions[0];
        return (f.el.selectedIndex === 0 || now?.defaultSelected) && !best([{ text: norm(now?.text), value: now?.value }], values[f.kind], f.kind);
      }
      return f.type === "combo" && f.kind !== "experience_months" && !f.el.dataset.colddoorDone && !best([{ text: `${chosen(f)} ${norm(f.press?.getAttribute?.("aria-label"))}` }], values[f.kind], f.kind) && !word(`${chosen(f)} ${norm(f.press?.getAttribute?.("aria-label"))}`, String(values.country ?? "-"));
    };

    for (const f of fields) if (!f.kind && bornIn(f)) [f.kind, f.born] = ["sensitive", true];
    const wants = only ? new Map() : await fromHistory(fields, values);
    for (const f of fields) {
      const want = wants.get(f);
      if (want && empty(f)) {
        const did = await put(f, want.value, want.kind);
        if (did) {
          done(f, did);
          continue;
        }
      }
      if (f.type === "file" && !only && f.required && !["resume", "resume_autofill"].includes(f.kind) && empty(f) && !HAS_FILE.test(textOf(up(f.box)))) {
        forYou(f, f.kind === "cover_file" ? "They want the cover letter as a file: attach it yourself" : "Attach this file yourself");
        continue;
      }
      if (f.type === "file" || f.kind === "captcha") continue;
      if (only && !only.has(f.kind)) continue;
      trail(`${f.type} ${f.kind} ${f.label}`);

      if (!only) {
        // lists drawn by a script: their choices are read first, they decide what the field is about
        if (f.type === "combo" && empty(f) && !["city", "location", "country", "dial_code", "currency"].includes(f.kind)) {
          const options = await openList(f);
          f.options = options.map(({ text }) => ({ text }));
          if (options.length > 8) f.options.push(...(await restOf(options)));
          await closeList(f);
          if (titles(f)) f.kind = "title";
        }
        const consent = consentOf(f);
        if (consent) {
          if (!empty(f)) {
            kept(f);
            continue;
          }
          if (consent.marketing && !f.required) {
            if (f.type === "tick") addMissing(f, "Optional", { consent: true, forced: false });
            continue;
          }
          if (P.choose === true && !consent.yours) {
            const did = await put(f, consent.say, "");
            if (did) {
              report.ticked.push(cut(norm(consent.text), 700));
              note(f, "Ticked", "consent", { why: "You let ColdDoor tick these (Dashboard)" });
              mark(f, PURPLE);
              continue;
            }
          }
          forYou(f, consent.yours ? "This one gives something away: read it, then decide" : "Tick it if you agree", { consent: true, forced: true });
          continue;
        }
        const known = savedFor(f);
        if (known !== null && empty(f)) {
          const did = await put(f, known, "");
          if (did) {
            if (ID_NUMBER.test(f.plain)) report.idNumber = true;
            done(f, did, PURPLE, "saved");
            continue;
          }
        }
        if (f.kind === "title") {
          // Mr or Ms, from the gender you typed; without it, only when the form insists
          const g = low(saved.get("gender") ?? values.gender);
          const say = /^m(ale|an)?\b/.test(g) ? "Mr" : /^(f|female|woman)\b/.test(g) ? "Ms" : null;
          const list = f.type === "combo" ? await optionsOf(f) : listed(f).map((text) => ({ text }));
          const pick = say ? list.find((o) => low(o.text).replace(".", "") === low(say)) : null;
          const did = pick && empty(f) ? await put(f, pick.text, "") : null;
          if (did) done(f, did);
          continue;
        }
        if (f.kind === "sensitive") {
          if (!empty(f)) {
            kept(f);
            continue;
          }
          const birth = BIRTH;
          const born = f.born || birth.test(`${f.plain} ${low(f.help).slice(0, 120)} ${f.attrs}`) && !OTHERS.test(f.plain);
          if (born) {
            // yours alone: from your Profile, or typed on an earlier form in other words ("DOB", "Birth date")
            const mine = values.date_of_birth || [...saved].find(([k, v]) => birth.test(k) && dateOf(v))?.[1];
            if (mine && f.type === "combo" && !f.options?.length) f.options = await optionsOf(f);
            const did = mine ? await put(f, mine, "date_of_birth") : null;
            if (did) done(f, did);
            else forYou(f, mine ? "It wouldn't take your date of birth: enter it here yourself" : "Your date of birth: type it here, or once on your ColdDoor Profile");
            continue;
          }
          const mine = /\b(gender|sex)\b/.test(`${f.plain} ${f.attrs}`) ? (saved.get("gender") ?? (norm(values.gender) || null)) : /\bpronouns?\b/.test(f.plain) ? (saved.get("pronouns") ?? null) : null;
          const quiet = P.choose === true ? listed(f).find((o) => DECLINE.test(o)) : null;
          const did = (mine && (await put(f, mine, ""))) || (quiet && !/\b(gender|sex)\b/.test(f.plain) ? await put(f, quiet, "") : null);
          if (did) done(f, did);
          else forYou(f, "Your answer (ColdDoor fills this only from what you type)");
          continue;
        }
      }
      trail(`  ${f.kind} past the checks`);
      if (f.kind === "cover_letter" && P.kitLater && !only) continue; // the job's apply kit writes it next
      if (!empty(f) && !preset(f)) {
        kept(f);
        continue;
      }
      const value = f.kind === "skills" ? null : f.kind ? values[f.kind] : null;
      if (f.kind && norm(value)) {
        if (f.kind === "cover_letter" && !["long", "rich"].includes(f.type)) {
          if (f.required) forYou(f, "Fill in yourself");
          continue;
        }
        let did = f.kind === "phone" ? await putPhone(f) : await put(f, value);
        if (did && ["current_ctc", "expected_ctc"].includes(f.kind) && !f.figure && (leaveField(f.input ?? f.el), await waitFor(() => objects(f), 600))) {
          f.figure = true; // it wants plain numbers
          did = await put(f, value);
        }
        if (did) {
          if (f.type === "combo") f.el.dataset.colddoorDone = "list";
          done(f, did);
          continue;
        }
      }
      if (only) {
        if (P.flagMissing && f.required) forYou(f, P.kitWhy ?? "Write this yourself");
        continue;
      }
      if (f.kind === "cover_letter") {
        if (f.required) forYou(f, P.kitWhy ?? "Write this yourself");
        continue;
      }
      if (f.kind === "dial_code" && fields.some((g) => g.kind === "phone" && !empty(g))) continue; // the number carries its code
      if (["first_name", "last_name", "full_name", "email", "phone", "middle_name", "dial_code"].includes(f.kind)) {
        if (f.required) forYou(f, norm(value) ? "Fill in yourself" : "Not in your ColdDoor details yet");
        continue;
      }
      const q = P.ask && worthAsking(f) && !(P.again && f.el.dataset.colddoorAsked) ? questionFor(f) : null;
      if (q) {
        const id = `${QID}-${report.questions.length}`;
        f.el.dataset.colddoorQ = id;
        f.el.dataset.colddoorAsked = "1";
        report.questions.push({ id, ...q });
        continue;
      }
      const old = saidBefore(f);
      if (old) forYou(f, old.why, { suggested: old.value });
      else if (f.required) forYou(f, f.kind && !norm(value) ? "Not in your ColdDoor details yet" : f.type === "combo" || f.type === "select" ? "Pick from the list" : "Your answer");
      else if (f.kind && !norm(value) && !["skills", "website", "github"].includes(f.kind)) addMissing(f, "Not in your ColdDoor details yet", { forced: false });
    }
    if (P.resume && !only) await attachResume(fields);
    if (!only) await recheck(fields);
    return report;
  }

  /** The choices of a long list that aren't on screen yet. */
  async function restOf(options) {
    const have = new Set(options.map((o) => o.text));
    const more = [];
    const scroller = [options[0].el, up(options[0].el), up(up(options[0].el)), up(up(up(options[0].el)))].find((e) => e && e.scrollHeight > e.clientHeight + 20);
    for (let i = 0; scroller && i < 12 && have.size < 80; i++) {
      const top = scroller.scrollTop;
      scroller.scrollTop += scroller.clientHeight * 0.9;
      if (scroller.scrollTop === top) break;
      scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
      await sleep(40);
      for (const o of asChoices(choicesShown())) if (!have.has(o.text)) (have.add(o.text), more.push({ text: o.text }));
    }
    return more;
  }

  async function attachResume(fields, { autofillOnly = false } = {}) {
    const boxes = fields.filter((f) => f.kind === "resume");
    const auto = fields.filter((f) => f.kind === "resume_autofill");
    report.autofillBox = !boxes.length && auto.length > 0;
    const pool = autofillOnly ? (report.autofillBox ? auto : []) : boxes.length ? boxes : auto;
    if (!pool.length) return;
    const target = pool.sort((a, b) => Number(b.required) - Number(a.required)).find((f) => empty(f) && !f.el.dataset.colddoorFile && !HAS_FILE.test(textOf(f.box)) && !HAS_FILE.test(textOf(up(f.box))));
    if (!target) return void (report.resume = "kept");
    report.resumeRequired = target.required;
    try {
      report.resume = await attach(target, P.resume);
      if (report.resume === "attached" && target.el.isConnected) target.el.dataset.colddoorFile = "1"; // this box has had it
      mark(target, report.resume === "attached" ? PURPLE : AMBER);
    } catch {
      report.resume = "failed";
    }
    if (report.resume === "attached") note(target, P.resume.filename, "file");
    else note(target, null, "missing", { sure: false, why: report.resumeWhy ?? "It didn't go in: attach it yourself" });
  }

  /** Puts the AI's answers (payload.answers, by question id) into the questions the fill listed. */
  async function answer() {
    const answers = P.answers ?? {};
    const basis = P.basis ?? {};
    const told = P.fields ?? {}; // where each answer is from and why, or why there's none
    for (const f of analyse()) {
      const id = f.el.dataset.colddoorQ;
      if (!id) continue;
      delete f.el.dataset.colddoorQ; // answered once per fill
      const raw = answers[id];
      const has = Array.isArray(raw) ? raw.some((x) => norm(x)) : Boolean(norm(raw));
      const say = told[id] ?? {};
      const old = saidBefore(f);
      if (say.yours && empty(f)) {
        // the right to work, the law, who referred you: nothing goes in before you've said it
        if (f.type === "combo") f.options = await optionsOf(f);
        forYou(f, old?.why ?? (say.why || "Only you can say this one"), { suggested: old?.value ?? (has ? norm(Array.isArray(raw) ? raw.join("; ") : raw) : null), yours: true });
        continue;
      }
      if (!has) {
        if ((f.required || old) && empty(f)) {
          if (f.type === "combo") f.options = await optionsOf(f);
          if (old) forYou(f, old.why, { suggested: old.value });
          else forYou(f, P.error ? `Your answer (the AI couldn't: ${P.error})` : say.why || (P.off ? "Your answer" : "Your answer (your profile doesn't say)"));
        }
        continue;
      }
      if (!empty(f)) {
        report.kept++; // you answered it meanwhile
        note(f, null, "kept");
        continue;
      }
      if (f.kind === "skills") f.tags = true;
      trail(`answer ${f.type} ${f.label} ← ${JSON.stringify(raw).slice(0, 60)}`);
      const did = await put(f, raw, f.kind === "skills" ? "skills" : "");
      if (!did) {
        if (f.required) {
          if (f.type === "combo") f.options = await optionsOf(f);
          forYou(f, `${f.type === "combo" || f.type === "select" ? "Pick from the list" : "Your answer"} (suggested: ${cut(norm(Array.isArray(raw) ? raw.join(", ") : raw), 80)})`);
        }
        continue;
      }
      const unsure = basis[id] === "unsure";
      const from = say.from && say.from !== "none" ? say.from : "ai";
      const options = listed(f).slice(0, 80);
      report.ai.push({ id: nameOf(f), label: f.label, question: f.question.slice(0, 300), answer: cut(did, 600), basis: basis[id] ?? "known", from, why: say.why ?? null, type: f.type === "combo" && options.length ? (f.multi ? "multi" : "select") : (uiType[f.type] ?? "text"), options: options.length ? options : undefined });
      note(f, did, from, { sure: !unsure, why: say.why ?? null });
      // a fact about you that no document of yours settles: filled as a suggestion, yours to confirm once
      if (unsure) {
        if (f.type === "combo") f.options = await optionsOf(f);
        const why = [say.why || "ColdDoor guessed this one: confirm it once", old && low(old.value) !== low(did) ? `Before, you answered “${cut(old.value, 60)}”.` : ""].filter(Boolean).join(" ");
        guess(f, { value: ["checks", "many", "combo", "radio", "buttons", "select"].includes(f.type) ? standing(f) || did : did, why, options: f.options });
      } else mark(f, BLUE);
    }
    await recheck(analyse());
    return report;
  }
  async function optionsOf(f) {
    const o = await openList(f);
    await closeList(f);
    return o.map(({ text }) => ({ text }));
  }

  // ------------------------------------------------------------ after you've typed, ticked or pressed Submit
  async function set() {
    const answers = P.answers ?? {};
    for (const f of analyse()) {
      const id = [f.el.dataset.colddoorM, f.el.dataset.colddoorF].find((x) => x && x in answers);
      if (!id) continue;
      const did = await change(f, String(answers[id] ?? "").trim());
      if (did === null) {
        report.failed.push(id);
        continue;
      }
      report.done.push(id);
      report.into[id] = nameOf(f);
      delete f.el.dataset.colddoorM;
      guesses.delete(f.el);
      note(f, did || null, did ? "typed" : "left");
      mark(f, did ? PURPLE : null);
    }
    return report;
  }
  /** Your answer over whatever stands there; "" empties the field. Null: the field didn't take it. */
  async function change(f, v) {
    if (f.kind === "skills" && v) return put({ ...f, tags: true }, v, "skills");
    if (low(standing(f)) === low(norm(v))) return v; // a suggestion you said yes to, or empty already
    const told = () => {
      for (const what of ["input", "change"]) f.el.dispatchEvent(new Event(what, { bubbles: true, composed: true }));
    };
    if (f.type === "checks" || f.type === "many" || (f.type === "combo" && f.multi)) {
      // several choices: the ones you left out go, the others come
      const all = f.type === "checks" ? f.options : f.type === "many" ? [...f.el.options].map((o) => ({ el: o, text: norm(o.text), value: o.value })) : picks(f).map((text) => ({ text }));
      const words = v.split(/\s*[;\n]\s*/).filter(Boolean);
      const wanted = new Set(words.map((x) => low(f.type === "combo" ? x : (best(all, x, "")?.text ?? x))));
      for (const o of all) {
        if (wanted.has(low(o.text))) continue;
        if (f.type === "many") o.el.selected = false;
        else if (f.type === "checks") on(o.el) && press(o.el);
        else {
          const tag = [...f.box.querySelectorAll("[class*='multiValue' i], [class*='multi-value' i], [class*='tag' i], [class*='chip' i], .vs__selected")].filter((e) => seen(e) && low(e.innerText).includes(low(o.text)) && e.querySelector("button, svg, [role='button'], [class*='remove' i]")).pop();
          const cross = tag?.querySelector("[class*='remove' i], [aria-label*='remove' i], button, [role='button'], svg");
          if (cross) mouse(cross, ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]);
          if (!cross || !(await waitFor(() => !picks(f).some((x) => low(x) === low(o.text)), 400))) return null;
        }
      }
      if (f.type === "many") told();
      const has = new Set(standing(f).split("; ").map(low));
      const more = words.filter((x) => !has.has(low(x)));
      if (more.length && !(await put(f, more, ""))) return null;
      return standing(f) || (v ? null : "");
    }
    if (v) return put(f, v, "");
    if (f.type === "tick") return put(f, "no", "").then((did) => (did ? "" : null));
    if (f.type === "rich") {
      focusOn(f.el);
      getSelection()?.selectAllChildren(f.el);
      document.execCommand("delete");
      leaveField(f.el);
    } else if (f.type === "select") {
      const none = [...f.el.options].find((o) => !norm(o.value) || CHOOSE.test(norm(o.text)));
      if (!none) return null;
      setNative(f.el, none.value);
      told();
    } else if (f.type === "combo") {
      const cross = [...f.box.querySelectorAll("[class*='clearIndicator' i], [class*='clear-indicator' i], [aria-label*='clear' i], [title*='clear' i]")].find(seen);
      if (cross) mouse(cross, ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]);
      else if (f.input && f.input === f.press) typeIn(f.input, "");
    } else if (f.type === "buttons") press(f.options.find((o) => on(o.el)).el); // some let you take it back that way
    else if (f.type !== "radio") {
      typeIn(f.el, "");
      leaveField(f.el);
    }
    return (await waitFor(() => empty(f), 400)) ? "" : null;
  }
  function tick() {
    const ids = new Set(P.ids ?? []);
    return (async () => {
      for (const f of analyse()) {
        const id = f.el.dataset.colddoorM;
        if (!id || !ids.has(id)) continue;
        const did = await put(f, f.type === "tick" ? "yes" : (consentOf(f)?.say ?? "yes"), "");
        (did ? report.done : report.failed).push(id);
        if (did) {
          delete f.el.dataset.colddoorM;
          mark(f, PURPLE);
        }
      }
      return report;
    })();
  }

  const CAPTCHA_BOX =
    ".g-recaptcha:not([data-size='invisible']), .h-captcha:not([data-size='invisible']), .cf-turnstile, iframe[src*='recaptcha/api2/anchor'], iframe[src*='recaptcha/enterprise/anchor'], iframe[src*='hcaptcha.com'][src*='checkbox'], iframe[src*='api2/bframe'], iframe[src*='enterprise/bframe'], iframe[src*='hcaptcha.com'][src*='challenge'], iframe[src*='challenges.cloudflare.com'], input[name*='captcha' i], input[id*='captcha' i], input[placeholder*='captcha' i], input[placeholder*='image text' i]";
  const hasCaptcha = () => all(CAPTCHA_BOX).some((e) => seen(e) && e.getBoundingClientRect().height < 700 && !near(e, ".grecaptcha-badge") && !/size=invisible/.test(e.src ?? "") && !(e.tagName === "INPUT" && (e.type === "hidden" || norm(e.value))));

  /** Required fields still empty (hidden traps and CAPTCHAs apart); a missing résumé counts. */
  function emptyRequired(fields) {
    const out = [];
    for (const f of fields) {
      if (f.kind === "captcha" || !f.required || !empty(f)) continue;
      if (f.type === "file") {
        if (HAS_FILE.test(textOf(up(f.box))) || f.el.dataset.colddoorFile) continue;
        if (!["resume", "resume_autofill"].includes(f.kind)) forYou(f, "Attach this file yourself", { forced: true });
        out.push(f.label);
        continue;
      }
      const consent = consentOf(f);
      forYou(f, consent ? "Tick it if you agree" : "Still empty", { consent: Boolean(consent), forced: true });
      out.push(f.label);
    }
    return out;
  }

  const SUBMIT = /^(submit|submit (my |your |this )?application|send (my |your )?application|apply( now)?|apply for (this )?(job|role|position)|submit (and|&) apply|complete( my)? application|finish( application)?|send|i'?m interested|(jetzt )?bewerben|(bewerbung )?(absenden|abschicken|senden)|envoyer( ma candidature)?|postuler|(enviar|invia|submeter)( (la |a |mi )?(candidatura|solicitud))?|(sollicitatie )?versturen|solliciteren|wyślij( aplikację)?|skicka( ansökan)?)$/;
  const NOT_SUBMIT = /\b(cancel|back|previous|save|draft|later|clear|reset|upload|attach|add|remove|search|filter|sign ?in|log ?in|next|continue|linkedin|indeed|seek|google|autofill|import)\b/;
  const NEXT = /^(next|continue|save (and|&) continue|next step|proceed|continue application|next page)\b/;

  /** The form's Submit button (its own submit control, else a button that says so), and its Next button. */
  function buttons(fields) {
    const text = (b) => low((b.tagName === "INPUT" ? b.value : b.innerText) || b.getAttribute("aria-label"));
    const forms = new Set(fields.map((f) => f.el.form ?? near(f.el, "form")).filter(Boolean));
    const inForm = (b) => !forms.size || forms.has(b.form) || [...forms].some((x) => holds(x, b));
    const shown = all("button, input[type='submit'], input[type='button'], [role='button'], a[class*='btn' i], a[class*='button' i]").filter((b) => seen(b) && !near(b, "[aria-hidden='true'], header, nav, footer"));
    const good = shown.filter((b) => !NOT_SUBMIT.test(text(b)));
    const isSubmit = (b) => b.type === "submit" && b.tagName !== "A";
    const named = good.filter((b) => SUBMIT.test(text(b)));
    const pick = named.find((b) => inForm(b) && isSubmit(b)) ?? named.find(inForm) ?? (forms.size ? null : named[0]) ?? good.filter((b) => forms.size && inForm(b)).find(isSubmit) ?? null;
    return { pick, next: shown.find((b) => NEXT.test(text(b)) && inForm(b)) ?? null, label: pick ? norm(pick.innerText || pick.value) : "" };
  }

  /** Presses Submit when nothing required is empty and no CAPTCHA waits. */
  function submit() {
    const fields = analyse();
    const missing = emptyRequired(fields);
    if (missing.length) return { ...report, state: "missing", empty: missing };
    if (hasCaptcha()) return { ...report, state: "captcha" };
    const { pick, next, label } = buttons(fields);
    if (!pick) return { ...report, state: next ? "steps" : "no-button" };
    if (pick.disabled || pick.getAttribute("aria-disabled") === "true") return { ...report, state: "disabled" };
    pick.scrollIntoView({ block: "center" });
    pick.click();
    return { ...report, state: "clicked", button: label };
  }

  /** On a form with steps: the next one, when this one is complete. Never the Submit button. */
  function next() {
    const fields = analyse();
    const { pick, next: go } = buttons(fields);
    if (pick || !go) return { ...report, state: pick ? "last" : "no-next" };
    const missing = emptyRequired(fields);
    if (missing.length) return { ...report, state: "missing", empty: missing };
    if (hasCaptcha()) return { ...report, state: "captcha" };
    if (go.disabled || go.getAttribute("aria-disabled") === "true") return { ...report, state: "disabled" };
    go.click();
    return { ...report, state: "moved", button: norm(go.innerText || go.value) };
  }

  const SIGN_IN = /\b(sign ?in|log ?in|create (an )?account|password)\b/i;
  /**
   * A page to sign in or sign up, which some sites put before the application: it has name and email boxes too,
   * and nothing of it is ever filled. An application asks for more than an account does, or for a résumé.
   */
  function accountPage(fields) {
    if (fields.some((f) => f.type === "file")) return false;
    const more = fields.filter((f) => !/^(?:first|last|full|user|your)? ?-?name|e-?mail|phone|mobile|password|captcha|remember|terms|newsletter|privacy|agree/i.test(`${f.label} ${f.kind ?? ""}`)).length;
    if (more > 1) return false;
    const where = `${location.pathname} ${document.title} ${all("h1, h2, h3").filter(seen).slice(0, 4).map((h) => norm(h.innerText)).join(" ")}`;
    const says = /\b(?:sign|log)[- _]?(?:in|up|on)\b|\bregister\b|\bcreate (?:an?|your|a new|a free)? ?(?:\w+ )?account\b|\bwelcome back\b|\bjoin (?:us|now|free)\b/i;
    const password = all("input[type='password']").some(seen);
    return password ? says.test(where) || more === 0 : says.test(where) && fields.length <= 1;
  }

  /** The site's own number for the application, when it gives one. */
  const reference = (text) => {
    const m = /\b(?:application|reference|confirmation|tracking|submission|candidate) ?(?:id|number|no\.?|code|reference|#)\s*(?:is|:|#)?\s*#?([A-Z0-9][A-Z0-9-]{3,30})\b/i.exec(text);
    return m && /\d/.test(m[1]) ? m[1] : null;
  };

  /**
   * How the page looks now: what it says about an application having arrived, and what it asks for. Whether
   * that means "submitted" is decided outside (states.js), against how the page looked before the press.
   */
  function check() {
    roots = null;
    const text = String(document.body?.innerText ?? "").slice(0, 20_000);
    const fields = analyse();
    const words = P.words ? [new RegExp(P.words.received, "iu"), new RegExp(P.words.notYet, "i")] : null;
    const said = !words
      ? []
      : text
          .split(/(?<=[.!?])\s+|\n+/)
          .map(norm)
          .filter((s) => {
            const m = words[0].exec(s);
            return m && !words[1].test(s.slice(0, m.index));
          })
          .map((s) => cut(s, 200))
          .slice(0, 5);
    const invalid = fields.filter((f) => [f.el, f.input, f.press].some((e) => e?.getAttribute?.("aria-invalid") === "true")).map((f) => f.label);
    const errors = all("[role='alert'], [class*='error' i], [class*='invalid' i]")
      .filter(seen)
      .map((e) => norm(e.innerText))
      .filter((t) => t && t.length < 160 && /\b(required|invalid|please|must|can't be (blank|empty)|cannot be|missing|too (long|short)|error|failed)\b/i.test(t));
    return {
      ...report,
      said, // the site's own sentences, for your record
      reference: reference(text),
      // only a sign: closed jobs and sign-up pages have such addresses too
      thanks: /\/(thanks|thank-you|thank_you|thankyou|confirmation|success|submitted|applied)(\/|\?|#|$)/i.test(location.pathname + location.search),
      empty: !fields.length,
      invalid: [...new Set(invalid)].slice(0, 8),
      errors: [...new Set(errors)].slice(0, 5),
      captcha: hasCaptcha(),
      signIn: Boolean(document.querySelector("input[type='password']")) && SIGN_IN.test(text),
    };
  }

  function scan() {
    const fields = analyse();
    report.captcha = hasCaptcha();
    report.autofillBox = !fields.some((f) => f.kind === "resume") && fields.some((f) => f.kind === "resume_autofill");
    for (const f of fields) {
      if (f.type === "file") {
        if (f.kind === "resume" || (f.kind === "resume_autofill" && report.autofillBox)) report.resumeInputs++;
        continue;
      }
      if (f.kind === "captcha") continue;
      if (!empty(f)) report.answered++;
      if (f.kind && f.kind !== "sensitive") {
        report.fields++;
        if (!report.kinds.includes(f.kind)) report.kinds.push(f.kind);
        if (f.kind === "cover_letter" && ["long", "rich"].includes(f.type) && empty(f)) report.needsKit = true;
      } else if (empty(f) && (f.required || QUESTIONY.test(f.question))) report.askable++;
    }
    report.account = accountPage(fields);
    const b = buttons(fields);
    report.steps = Boolean(!b.pick && b.next);
    report.submit = Boolean(b.pick); // a last step may hold nothing but this
    // what stands on this step, to notice when a form moves on
    report.step = fields.map((f) => f.label).join("|").slice(0, 600);
    report.reading = all("[class*='loading' i], [class*='loader' i], [class*='spinner' i], [class*='pars' i], [role='progressbar'], p, span, div")
      .some((e) => !e.childElementCount && /\b(?:pars|read|analy[sz]|extract|process|scann)ing\b.{0,20}\b(?:resume|résumé|cv|file|document)\b/i.test(e.textContent ?? "") && seen(e));
    const m = /\bstep\s*(\d{1,2})\s*(?:of|\/)\s*(\d{1,2})\b/i.exec(String(document.body?.innerText ?? "").slice(0, 20_000));
    report.stepNow = m && Number(m[1]) <= Number(m[2]) ? Number(m[1]) : null;
    report.stepsAll = report.stepNow ? Number(m[2]) : null;
    return report;
  }

  /** Scrolls to one field of the list and puts the cursor in it. */
  function showField() {
    const f = analyse().find((x) => [x.el.dataset.colddoorF, x.el.dataset.colddoorM].includes(P.id));
    if (!f) return report;
    (f.box ?? f.el).scrollIntoView({ block: "center", behavior: "smooth" });
    (f.input ?? f.el).focus?.({ preventScroll: true });
    report.done.push(P.id);
    return report;
  }

  /**
   * One thing at a time on a page. Two fills at once (you pressed Fill while your list was on it, or the browser
   * restarted the extension halfway) would each type the same things in: the second waits, and finds it done.
   */
  const inTurn = (fn) => {
    const turn = (globalThis.colddoorTurn ?? Promise.resolve()).then(fn);
    globalThis.colddoorTurn = turn.catch(() => undefined);
    return turn;
  };
  if (mode === "scan") return scan();
  // what the filler makes of this page, for tests
  if (mode === "read") return analyse().map((f) => ({ type: f.type, kind: f.kind, label: f.label, required: f.required, empty: empty(f), options: listed(f).slice(0, 12), lines: f.lines, attrs: f.attrs, holder: f.holder }));
  if (mode === "attach") {
    return inTurn(async () => {
      await ready();
      const fields = analyse();
      report.captcha = hasCaptcha();
      if (P.resume) await attachResume(fields, { autofillOnly: P.first === true });
      return report;
    });
  }
  if (mode === "fill") return inTurn(fill);
  if (mode === "answer") return inTurn(answer);
  if (mode === "set") return inTurn(set);
  if (mode === "tick") return tick();
  if (mode === "submit") return submit();
  if (mode === "next") return next();
  if (mode === "show") return showField();
  if (mode === "check") return check();
  return report;
}
