// Runs inside the careers page (every frame), injected only when you click the ColdDoor icon or
// press the shortcut. Each function is sent to the page on its own, so it must not use anything
// from outside its own body.
//
// colddoorPage("scan")            → which fields this frame has, without changing anything
// colddoorPage("fill", payload)   → fills empty fields it recognises, attaches the résumé, marks
//                                    what it filled (purple) and what it left for you (amber); with
//                                    payload.ask it lists the form's own questions for the AI instead
// colddoorPage("answer", payload) → puts the AI's answers into those questions (blue), and marks
//                                    the ones it couldn't answer (amber)
//
// It never presses Submit, never touches CAPTCHAs or consent boxes, never answers questions about
// gender, ethnicity, disability, veteran status, age or the like (nor sends them to the AI), and
// never overwrites something you typed. Hidden fields (often bot traps) are left alone.

export function colddoorPage(mode, payload) {
  const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const low = (s) => norm(s).toLowerCase();
  const PURPLE = "#7c5cff";
  const AMBER = "#f59e0b";
  const BLUE = "#2563eb"; // written by the AI: read it before you submit

  // ------------------------------------------------------------ what a field asks for
  const SENSITIVE =
    /\b(gender|sex|race|racial|ethnic\w*|hispanic|latin[oax]|veteran|disabilit\w*|disabled|sexual orientation|lgbt\w*|transgender|pronouns?|date of birth|birth ?date|dob|age|religio\w*|caste|marital|pregnan\w*|criminal|convict\w*|felony|social security|ssn|aadhaa?r|pan card|pan number|passport|national id|salary history|previous salary history|signature|initials|captcha|password|otp)\b/;
  const LEAVE =
    /\b(how did you (hear|find|learn)|where did you (hear|find|see)|source of (this )?application|referr\w*|referred|referral|who referred|recruiter name|employee name|current (company|employer|title|role|position|job title|designation)|company name|employer name|job title|(highest )?(degree|qualification|education)|school|university|college|gpa|graduation|grade|marks|percentage|languages? (do )?you speak|twitter|x\.com|stack ?overflow|dribbble|behance|medium|kaggle|leetcode|hackerrank|codeforces|consent|agree|acknowledge|privacy|terms|gdpr|accept|certify|confirm)\b/;

  const RULES = [
    ["email", /\be-?mail\b/, /\b(referr\w*|manager|reference|recruiter|friend|colleague)\b/],
    ["phone", /\b(phone|mobile|cell|telephone|contact (number|no\.?)|whats ?app)\b/, /\b(code|extension|ext\.?)\b(?!.*number)/],
    ["linkedin", /linked ?in/],
    ["github", /git ?hub/],
    ["website", /\b(portfolio|personal (web ?)?site|web ?site|blog|home ?page|personal (url|link|page)|other (link|url|website)|links?)\b/, /\b(company|employer)\b/],
    ["first_name", /\b(first|given|fore) ?name\b|\bfname\b/],
    ["last_name", /\b(last|family|sur) ?name\b|\blname\b|\bsurname\b/],
    [
      "full_name",
      /\b((full|legal|your|candidate|applicant) ?name|name)\b/,
      /\b(company|employer|organi[sz]ation|school|university|college|institute|refer\w*|manager|reference|emergency|parent|guardian|spouse|pronunciation|preferred|nick ?name|user ?name|file|project|job|role|position|account|bank|recruiter|hiring)\b/,
    ],
    ["notice_period", /\bnotice\b|\bhow soon (can|could) you (join|start)\b|\bjoining (time|period|date)\b/],
    ["expected_ctc", /\bexpected\b.{0,30}\b(ctc|salary|compensation|pay|package)\b|\b(salary|compensation|pay) (expectation|requirement)s?\b|\bdesired (salary|compensation|pay)\b|\bsalary\b/, /\bcurrent\b/],
    ["current_ctc", /\b(current|present|existing)\b.{0,30}\b(ctc|salary|compensation|pay|package)\b|\bctc\b/],
    ["earliest_start", /\b(earliest|possible|preferred) (start|joining)\b|\bstart(ing)? date\b|\bwhen (can|could|would) you (start|join)\b|\bavailab(le|ility) (to start|date|from)\b/],
    ["years_experience", /\byears? of (\w+ )?(experience|exp)\b|\bhow many years\b|\btotal (work )?experience\b|\bexperience \(?(in )?years\)?|\byoe\b/],
    ["relocate", /\breloca\w*/],
    ["work_authorization", /\b(authori[sz]ed|authori[sz]ation|eligib\w*|visa|sponsor\w*|right to work|work permit)\b/],
    [
      "why_company",
      /\bwhy (do you want|are you interested|would you like|do you wish|are you applying)\b|\bwhy (us|this (company|role|position|team|job))\b|\bwhy .{0,40}\b(join|work (at|for|with|here))\b|\bwhat (excites|interests|attracts|draws) you\b|\binterest(ed)? in (this|our|the) (role|position|company|team|job)\b|\bmotivat\w*/,
    ],
    ["cover_letter", /\bcover ?letter\b|\bmotivation(al)? letter\b|\badditional (information|info|details|comments?)\b|\banything else\b|\bmessage (to|for) (the )?(hiring|team|recruiter)|\bcomments?\b|\bnote to\b/],
    ["why_looking", /\bwhy are you (looking|leaving|considering|seeking)\b|\breason (for|of) (leaving|change|switch|looking|job change)\b/],
    ["pitch", /\b(tell (us|me)|share) (a bit |a little )?about (yourself|you)\b|\bintroduce yourself\b|\b(short |brief )?(bio|summary|introduction|headline)\b|\babout (you|yourself)\b/],
    ["country", /\bcountry\b/, /\b(code|phone|dial)\b/],
    ["city", /\bcity\b|\btown\b/],
    [
      "location",
      /\b(current )?location\b|\bwhere (are you|do you) (currently )?(based|live|located|reside)\b|\b(based|located|residing) in\b|\baddress\b/,
      /\b(e-?mail|web|ip|line ?[23]|street|zip|postal|pin ?code|post ?code)\b/,
    ],
  ];
  const AUTOCOMPLETE = {
    "given-name": "first_name",
    "family-name": "last_name",
    name: "full_name",
    email: "email",
    tel: "phone",
    "tel-national": "phone",
    "address-level2": "city",
    "country-name": "country",
    country: "country",
    url: "website",
  };
  // "leave" questions the AI may answer from the profile and resume (current job, education, languages)
  const ASK_LEAVE =
    /\b(current (company|employer|title|role|position|job title|designation)|company name|employer name|job title|(highest )?(degree|qualification|education)|school|university|college|graduation|languages? (do )?you speak)\b/;
  // never sent to the AI: how you heard, referrals, consent and legal statements, grades, other profiles
  const NEVER_ASK =
    /\b(how did you (hear|find|learn)|where did you (hear|find|see)|source of (this )?application|referr\w*|referred|referral|recruiter name|employee name|consent|agree|acknowledge|privacy|terms|gdpr|accept|certify|confirm|declar\w*|attest\w*|background check|gpa|grade|marks|percentage|twitter|x\.com|stack ?overflow|dribbble|behance|medium|kaggle|leetcode|hackerrank|codeforces)\b/;
  // an optional box is asked only when it reads like a question
  const QUESTIONY = /\?|^(what|why|how|which|when|where|who|describe|tell|explain|share|give|list|please|briefly|do you|are you|have you|can you|would you|will you)\b/i;
  const QID = `cdq${Math.random().toString(36).slice(2, 8)}`; // this frame's question ids
  const KIT = new Set(["cover_letter", "why_company", "pitch"]);
  const SELECT_OK = new Set(["country", "years_experience"]); // lists ColdDoor may pick from; yes/no questions stay yours

  // ------------------------------------------------------------ reading the page
  const isControl = (el) => el.matches("input, select, textarea");
  const usable = (el) => {
    if (el.disabled || el.readOnly) return false;
    if (el.closest("[aria-hidden='true'], [hidden], .g-recaptcha, .h-captcha, [class*='captcha' i]")) return false;
    if (el.type === "file") return true; // file inputs are usually hidden behind an "Attach" button
    if (/honey|hpot|^hp[_-]|bot.?trap|leave.?(this|it)?.?(blank|empty)|do.?not.?fill/i.test(`${el.name} ${el.id} ${el.className}`)) return false; // bot traps
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    const left = r.left + scrollX;
    const top = r.top + scrollY;
    if (left + r.width < 0 || top + r.height < 0 || left > document.documentElement.scrollWidth + 50) return false; // parked off-screen: a bot trap
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.05;
  };

  const controlsIn = (root) => [...root.querySelectorAll("input, select, textarea")].filter((c) => c.type !== "hidden");

  /** The question around a field: its <label>, ARIA name, the box that holds only this field. */
  function questionOf(el) {
    const parts = [];
    const add = (t) => {
      t = norm(t);
      if (t && t.length < 500 && !parts.includes(t)) parts.push(t);
    };
    try {
      for (const l of el.labels ?? []) add(l.innerText || l.textContent);
    } catch {}
    add(el.getAttribute("aria-label"));
    for (const id of (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean)) add(document.getElementById(id)?.innerText);
    for (const id of (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean)) {
      const t = norm(document.getElementById(id)?.innerText);
      if (t.length < 120) add(t);
    }
    let box = el;
    let around = "";
    for (let i = 0; i < 6 && box.parentElement && box.parentElement !== document.body; i++) {
      const up = box.parentElement;
      const n = controlsIn(up).filter((c) => !(c.type === "radio" && c.name && c.name === el.name)).length;
      if (n > 1) break;
      box = up;
      let t = up.innerText ?? "";
      if (el.tagName === "SELECT") for (const o of el.options) t = t.replace(o.text, " ");
      if (norm(t)) around = t;
      if (/^(LI|FIELDSET|SECTION)$/.test(up.tagName) || up.matches("[class*='question' i], [class*='field' i], [class*='form-group' i], [data-qa*='question' i]")) break;
    }
    if (!parts.length || norm(around).length < 200) add(around);
    // Lever-like layouts: the question is the previous sibling of the field's box
    if (!parts.length) add(box.previousElementSibling?.innerText);
    return parts;
  }

  const short = (t) => (t.length > 70 ? `${t.slice(0, 67)}…` : t);
  const shortLabel = (el, parts) => {
    const first = parts.find((p) => p && !/^[\w-]+$/.test(p)) ?? parts[0] ?? el.name ?? el.id ?? "Field";
    const t = norm(first).replace(/\s*[*✱]+\s*$/, "").replace(/\s*\(required\)\s*$/i, "");
    return short(t);
  };

  /** The whole question for the AI: the label, with the help text under it when there is some. */
  function questionText(parts) {
    const [a = "", b = ""] = parts.map(norm);
    let q = a;
    if (b && b.length <= 400) q = b.includes(a) ? b : `${a} ${b}`;
    return norm(q.replace(/\s*[*✱]+/g, " ").replace(/\(required\)/gi, " ")).slice(0, 400);
  }

  /** A radio group's choices: each radio and the words beside it. */
  function radioOptions(el) {
    const scope = el.form ?? document;
    const all = el.name ? [...scope.querySelectorAll(`input[type="radio"][name="${CSS.escape(el.name)}"]`)] : [el];
    return all
      .map((r) => {
        let t = "";
        try {
          t = norm([...(r.labels ?? [])].map((l) => l.innerText || l.textContent).join(" "));
        } catch {}
        if (!t) t = norm(r.getAttribute("aria-label"));
        if (!t) t = norm(r.closest("label")?.innerText);
        if (!t) t = norm(r.parentElement?.innerText);
        if (!t) t = norm(r.value);
        return { el: r, text: t.slice(0, 150) };
      })
      .filter((o) => o.text);
  }

  /** The box around a radio group (to mark it). */
  function groupBox(el, options) {
    const set = el.closest("fieldset, [role='radiogroup']");
    if (set) return set;
    let box = el.parentElement;
    while (box && box !== document.body && !options.every((o) => box.contains(o.el))) box = box.parentElement;
    return box && box !== document.body ? box : el;
  }

  /** A radio group's question: its legend or label, else the text around the group without the choices. */
  function radioQuestion(el, options) {
    const strip = (t) => {
      let x = norm(t);
      for (const o of options) x = x.split(o.text).join(" ");
      return norm(x.replace(/\s*[*✱]+/g, " ").replace(/\(required\)/gi, " "));
    };
    const legend = el.closest("fieldset")?.querySelector("legend");
    if (legend && strip(legend.innerText)) return strip(legend.innerText).slice(0, 400);
    const rg = el.closest("[role='radiogroup']");
    if (rg) {
      const named =
        norm(rg.getAttribute("aria-label")) ||
        norm(
          (rg.getAttribute("aria-labelledby") ?? "")
            .split(/\s+/)
            .filter(Boolean)
            .map((id) => document.getElementById(id)?.innerText ?? "")
            .join(" "),
        );
      if (named) return strip(named).slice(0, 400);
    }
    let box = el.parentElement;
    while (box && box !== document.body && !options.every((o) => box.contains(o.el))) box = box.parentElement;
    let text = "";
    for (let i = 0; i < 3 && box && box !== document.body; i++) {
      const others = controlsIn(box).some((c) => !(c.type === "radio" && c.name === el.name));
      if (others && i > 0) break; // the box now holds another question too
      text = strip(box.innerText);
      if (text.length >= 3) break;
      box = box.parentElement;
    }
    return text.slice(0, 400);
  }

  function kindOf(el, parts) {
    const hint = low([...parts, el.name, el.id, el.getAttribute("placeholder"), el.getAttribute("data-qa"), el.getAttribute("data-testid"), el.getAttribute("data-automation-id")].join(" | "))
      .replace(/[_-]+/g, " ")
      .replace(/([a-z])([A-Z])/g, "$1 $2");
    if (el.type === "file") {
      if (/\b(auto ?-?fill|parse|import)\b/.test(hint)) return "resume_autofill"; // e.g. Ashby's "Autofill from resume": it rewrites the form
      return /\b(resume|résumé|cv|curriculum)\b/.test(hint) ? "resume" : /cover/.test(hint) ? "cover_file" : null;
    }
    if (el.type === "checkbox" || el.type === "radio" || el.type === "password" || el.type === "submit" || el.type === "button") return null;
    if (SENSITIVE.test(hint)) return "sensitive";
    const ac = low(el.getAttribute("autocomplete"));
    if (ac && AUTOCOMPLETE[ac.split(/\s+/).pop()]) return AUTOCOMPLETE[ac.split(/\s+/).pop()];
    if (el.type === "email") return "email";
    if (el.type === "tel") return "phone";
    for (const [kind, yes, no] of RULES) {
      if (!yes.test(hint)) continue;
      if (no && no.test(hint)) continue;
      if (LEAVE.test(hint) && !["email", "phone", "first_name", "last_name", "linkedin", "github"].includes(kind)) return "leave";
      return kind;
    }
    if (LEAVE.test(hint)) return "leave";
    return null;
  }

  const required = (el, parts) => el.required || el.getAttribute("aria-required") === "true" || parts.some((p) => /\*\s*$|\(required\)|\brequired\b/i.test(p));
  const isEmpty = (el) =>
    el.type === "checkbox"
      ? !el.checked
      : el.type === "radio"
      ? !(el.form ?? document).querySelector(`input[type="radio"][name="${CSS.escape(el.name)}"]:checked`)
      : el.tagName === "SELECT"
        ? !el.value || el.selectedIndex < 0 || (el.selectedIndex === 0 && !norm(el.options[0]?.value))
        : !norm(el.value);
  const isCombo = (el) => el.getAttribute("role") === "combobox" || el.hasAttribute("aria-autocomplete") || el.closest("[class*='select__control' i], [class*='combobox' i]");

  // ------------------------------------------------------------ fitting a value to the field
  function fit(el, kind, value) {
    let v = norm(value);
    if (!v) return null;
    if (el.tagName === "TEXTAREA") v = String(value).trim(); // keep the letter's paragraphs
    else if (KIT.has(kind) && v.length > 300) v = v.split(/(?<=[.!?])\s/)[0]; // a short box: one sentence
    if (el.type === "number") {
      const n = /-?\d+(\.\d+)?/.exec(v);
      if (!n) return null;
      v = n[0];
    }
    if (el.type === "date") {
      const d = new Date(v);
      if (/immediate|asap|now/i.test(v) || Number.isNaN(d.getTime())) return null;
      v = d.toISOString().slice(0, 10);
    }
    const max = el.maxLength > 0 ? el.maxLength : 0;
    if (max && v.length > max) v = v.slice(0, max);
    return v;
  }

  function pickOption(el, kind, value) {
    const v = low(value);
    if (!v) return null;
    const opts = [...el.options].filter((o) => o.value !== "" && !/^(select|choose|please|--)/i.test(o.text.trim()));
    const text = (o) => low(o.text);
    let hit = opts.find((o) => text(o) === v) ?? opts.find((o) => v.length > 2 && (text(o).includes(v) || v.includes(text(o))) && text(o).length > 1);
    if (!hit && kind === "years_experience") {
      const n = Number(/\d+(\.\d+)?/.exec(v)?.[0]);
      if (Number.isFinite(n)) {
        hit = opts.find((o) => {
          const t = text(o);
          const range = /(\d+)\s*(?:-|–|to)\s*(\d+)/.exec(t);
          if (range) return n >= Number(range[1]) && n <= Number(range[2]);
          const plus = /(\d+)\s*\+|more than (\d+)|over (\d+)/.exec(t);
          if (plus) return n >= Number(plus[1] ?? plus[2] ?? plus[3]);
          const under = /less than (\d+)|under (\d+)|<\s*(\d+)/.exec(t);
          if (under) return n < Number(under[1] ?? under[2] ?? under[3]);
          return Number(/\d+/.exec(t)?.[0]) === Math.round(n);
        });
      }
    }
    if (!hit && kind === "relocate") {
      const yes = /^(yes|y|open|happy|willing|sure)/.test(v);
      const no = /^(no|n|not)\b/.test(v);
      if (yes || no) hit = opts.find((o) => (yes ? /^yes\b/ : /^no\b/).test(text(o)));
    }
    return hit ?? null;
  }

  function setValue(el, value) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function mark(el, color) {
    const target = el.type === "file" ? (el.closest("label, [class*='upload' i], [class*='drop' i], [class*='attach' i], div") ?? el) : el;
    target.style.setProperty("outline", `2px solid ${color}`, "important");
    target.style.setProperty("outline-offset", "2px", "important");
    target.dataset.colddoor = color === PURPLE ? "filled" : color === BLUE ? "ai" : "check";
    const clear = () => {
      target.style.removeProperty("outline");
      target.style.removeProperty("outline-offset");
    };
    if (color === AMBER) el.addEventListener("input", clear, { once: true });
  }

  function attach(el, resume) {
    const bin = atob(resume.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const file = new File([bytes], resume.filename, { type: "application/pdf", lastModified: Date.now() });
    const dt = new DataTransfer();
    dt.items.add(file);
    el.files = dt.files;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return el.files?.length === 1;
  }

  // ------------------------------------------------------------ the form's own questions (for the AI)

  /** A required list ColdDoor knows the topic of (notice period, relocation…) but whose choices don't match your stored answer word for word: the AI picks the matching choice. */
  function selectAsk(p) {
    const { el, parts } = p;
    const hint = low(parts.join(" | "));
    if (SENSITIVE.test(hint) || NEVER_ASK.test(hint)) return null;
    const options = [...el.options]
      .filter((o) => o.value !== "" && !/^(select|choose|please|--)/i.test(o.text.trim()))
      .map((o) => norm(o.text).slice(0, 150))
      .filter(Boolean);
    const label = questionText(parts);
    if (options.length < 2 || options.length > 30 || label.length < 3) return null;
    return { type: "select", label, options, required: true };
  }

  /** Lists a question for the AI (filled in by the "answer" pass). */
  function listQuestion(report, el, q) {
    const id = `${QID}-${report.questions.length}`;
    el.dataset.colddoorQ = id;
    report.questions.push({ id, ...q });
  }

  /** What to ask the AI about a field, or null: never protected, legal, consent or referral questions. */
  function askOf(p) {
    const { el, kind, parts } = p;
    if (["file", "checkbox", "password", "hidden", "submit", "button"].includes(el.type)) return null;
    const hint = low(parts.join(" | "));
    if (kind === "sensitive" || SENSITIVE.test(hint) || NEVER_ASK.test(hint)) return null;
    const need = required(el, parts);
    if (el.type === "radio") {
      if (!need) return null;
      const options = radioOptions(el);
      if (options.length < 2 || options.length > 12) return null;
      const label = radioQuestion(el, options);
      if (label.length < 3 || SENSITIVE.test(low(label)) || NEVER_ASK.test(low(label))) return null;
      return { type: "radio", label, options: options.map((o) => o.text), required: true };
    }
    if (kind !== null && !(kind === "leave" && ASK_LEAVE.test(hint))) return null;
    const label = questionText(parts);
    if (label.length < 3) return null;
    if (el.tagName === "SELECT") {
      if (!need) return null;
      const options = [...el.options]
        .filter((o) => o.value !== "" && !/^(select|choose|please|--)/i.test(o.text.trim()))
        .map((o) => norm(o.text).slice(0, 150))
        .filter(Boolean);
      if (options.length < 2 || options.length > 30) return null;
      return { type: "select", label, options, required: true };
    }
    if (isCombo(el)) return need ? { type: "combo", label, required: true } : null;
    const long = el.tagName === "TEXTAREA";
    if (!long && el.type !== "text") return null;
    if (!(need || kind === "leave" || QUESTIONY.test(label))) return null;
    return { type: long ? "long" : "short", label, max: el.maxLength > 0 ? el.maxLength : undefined, required: need };
  }

  /** Puts the AI's answers (payload.answers, by question id) into the questions the fill listed. */
  function answerQuestions(report) {
    const answers = payload?.answers ?? {};
    for (const el of document.querySelectorAll("[data-colddoor-q]")) {
      const id = el.dataset.colddoorQ;
      delete el.dataset.colddoorQ; // answered once per fill
      const isRadio = el.type === "radio";
      const options = isRadio ? radioOptions(el) : [];
      const parts = questionOf(el);
      const label = isRadio ? short(radioQuestion(el, options) || shortLabel(el, parts)) : shortLabel(el, parts);
      const need = isRadio || required(el, parts);
      const raw = answers[id];
      const ans = norm(raw);
      const leave = (why) => {
        if (need && isEmpty(el)) {
          report.check.push({ label, why });
          mark(isRadio ? groupBox(el, options) : el, AMBER);
        }
      };
      if (!ans) {
        leave(payload?.error ? `Your answer (the AI couldn't: ${payload.error})` : id in answers ? "Your answer (your profile doesn't say)" : "Your answer");
        continue;
      }
      if (!isEmpty(el)) {
        report.kept++; // you answered it meanwhile
        continue;
      }
      if (isRadio) {
        const pick = options.find((o) => low(o.text) === low(ans));
        if (!pick) {
          leave("Your answer");
          continue;
        }
        pick.el.click();
        if (!pick.el.checked) {
          pick.el.checked = true;
          pick.el.dispatchEvent(new Event("change", { bubbles: true }));
        }
        report.ai.push({ label, answer: pick.text });
        mark(groupBox(el, options), BLUE);
        continue;
      }
      if (el.tagName === "SELECT") {
        const o = [...el.options].find((x) => low(x.text) === low(ans));
        if (!o) {
          leave("Pick from the list");
          continue;
        }
        setValue(el, o.value);
        report.ai.push({ label, answer: norm(o.text) });
        mark(el, BLUE);
        continue;
      }
      if (isCombo(el)) {
        report.check.push({ label, why: `Pick from the list (suggested: ${ans.slice(0, 80)})` });
        mark(el, AMBER);
        continue;
      }
      const v = fit(el, "ai", String(raw));
      if (v === null) {
        leave("Your answer");
        continue;
      }
      setValue(el, v);
      report.ai.push({ label, answer: v.length > 140 ? `${v.slice(0, 137)}…` : v });
      mark(el, BLUE);
    }
    return report;
  }

  // ------------------------------------------------------------ the work
  const fields = controlsIn(document).filter(usable);
  const report = {
    url: location.href,
    title: norm(document.title),
    heading: norm(document.querySelector("h1")?.innerText).slice(0, 200),
    top: window === window.top,
    fields: 0,
    kinds: [],
    needsKit: false,
    resumeInputs: 0,
    filled: [],
    check: [],
    resume: "none",
    kept: 0,
    askable: 0, // questions the AI could answer (scan)
    questions: [], // listed for the AI (fill with payload.ask)
    ai: [], // answered by the AI (answer)
  };
  if (mode === "answer") return answerQuestions(report);

  const seenRadio = new Set();
  const plan = [];
  for (const el of fields) {
    if (el.type === "radio") {
      if (seenRadio.has(el.name)) continue;
      seenRadio.add(el.name);
    }
    const parts = questionOf(el);
    const kind = kindOf(el, parts);
    // a radio group's own question, not its choices ("Have you…?" rather than "Yes No")
    const label = el.type === "radio" ? short(radioQuestion(el, radioOptions(el)) || shortLabel(el, parts)) : shortLabel(el, parts);
    plan.push({ el, parts, kind, label });
  }

  for (const p of plan) {
    if (p.kind === "resume") report.resumeInputs++;
    if (mode === "scan" && isEmpty(p.el) && askOf(p)) report.askable++;
    if (p.kind && !["sensitive", "leave", "cover_file"].includes(p.kind) && !["file", "radio", "checkbox"].includes(p.el.type)) {
      report.fields++;
      if (!report.kinds.includes(p.kind)) report.kinds.push(p.kind);
      if (KIT.has(p.kind) && isEmpty(p.el)) report.needsKit = true;
    }
  }
  if (mode === "scan") return report;

  const values = payload?.values ?? {};
  const only = payload?.only ? new Set(payload.only) : null;
  for (const p of plan) {
    const { el, kind, label, parts } = p;
    if (el.type === "file") continue;
    if (only && !only.has(kind)) continue;
    if (payload?.ask && !only) {
      const q = askOf(p);
      if (q) {
        if (!isEmpty(el)) {
          report.kept++;
          continue;
        }
        listQuestion(report, el, q);
        continue;
      }
    }
    const need = required(el, parts);
    if (!kind || kind === "sensitive" || kind === "leave" || kind === "cover_file") {
      if (!only && need && isEmpty(el)) {
        report.check.push({ label, why: el.type === "checkbox" ? "Tick it yourself if you agree" : kind === "sensitive" ? "Your answer (ColdDoor never fills this)" : "Your answer" });
        mark(el, AMBER);
      }
      continue;
    }
    if (KIT.has(kind) && payload?.kitLater && !only) continue; // the job's apply kit fills these next
    if (!isEmpty(el)) {
      report.kept++;
      continue;
    }
    let value = values[kind];
    if (kind === "full_name" && !value) value = [values.first_name, values.last_name].filter(Boolean).join(" ");
    if (kind === "city" && !value) value = values.location;
    if (!norm(value)) {
      if ((!only || payload?.flagMissing) && need) {
        report.check.push({ label, why: KIT.has(kind) ? (payload?.kitWhy ?? "Write this yourself") : "Not in your ColdDoor profile" });
        mark(el, AMBER);
      }
      continue;
    }
    if (el.tagName === "SELECT") {
      const o = SELECT_OK.has(kind) ? pickOption(el, kind, value) : null;
      if (!o) {
        const q = payload?.ask && !only && need ? selectAsk(p) : null;
        if (q) {
          listQuestion(report, el, q); // e.g. "30 days" in your answers, "1 month" on the list
          continue;
        }
        if (need || kind !== "country") {
          report.check.push({ label, why: "Pick from the list" });
          mark(el, AMBER);
        }
        continue;
      }
      setValue(el, o.value);
      report.filled.push({ kind, label });
      mark(el, PURPLE);
      continue;
    }
    if (el.type === "radio" || el.type === "checkbox") {
      if (need && isEmpty(el)) {
        report.check.push({ label, why: "Your answer" });
        mark(el, AMBER);
      }
      continue;
    }
    if (kind === "cover_letter" && el.tagName !== "TEXTAREA") {
      if (need) {
        report.check.push({ label, why: "Fill in yourself" });
        mark(el, AMBER);
      }
      continue;
    }
    if ((kind === "relocate" || kind === "work_authorization") && el.tagName !== "TEXTAREA" && isCombo(el)) {
      report.check.push({ label, why: "Pick from the list" });
      mark(el, AMBER);
      continue;
    }
    const v = fit(el, kind, value);
    if (v === null) {
      if (need) {
        report.check.push({ label, why: "Fill in yourself" });
        mark(el, AMBER);
      }
      continue;
    }
    setValue(el, v);
    report.filled.push({ kind, label });
    if (isCombo(el)) {
      report.check.push({ label, why: kind === "country" ? "Pick your country from the list" : kind === "city" || kind === "location" ? "Pick your city from the list" : "Pick it from the list" });
      mark(el, AMBER);
    } else mark(el, PURPLE);
  }

  // the résumé goes last: some forms read it and fill blank fields from it
  if (!only && payload?.resume) {
    // the form's own résumé field: a required one first, then one named for it
    const inputs = plan
      .filter((p) => p.kind === "resume")
      .sort((a, b) => Number(required(b.el, b.parts)) - Number(required(a.el, a.parts)) || Number(/resume|cv/i.test(b.el.id + b.el.name)) - Number(/resume|cv/i.test(a.el.id + a.el.name)));
    const target = inputs.find((p) => !p.el.files?.length) ?? null;
    if (inputs.length && !target) report.resume = "kept";
    else if (target) {
      try {
        report.resume = attach(target.el, payload.resume) ? "attached" : "failed";
        if (report.resume === "attached") mark(target.el, PURPLE);
      } catch {
        report.resume = "failed";
      }
    }
  }
  return report;
}

// The small ColdDoor box in the page's corner: what was filled, what's left, and "I submitted it".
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
    for (const a of summary.ai.slice(0, 6)) ul.append(el("li", "margin: 2px 0;", `${a.label}: ${a.answer}`));
    if (summary.ai.length > 6) ul.append(el("li", "", `and ${summary.ai.length - 6} more`));
    box.append(ul);
  }
  if (summary.check?.length) {
    box.append(el("p", "margin: 8px 0 4px; font-weight: 600; color: #b45309;", `Left for you (${summary.check.length}, marked amber):`));
    const ul = el("ul", "margin: 0 0 6px; padding-left: 18px; color: #5b5f76;");
    for (const c of summary.check.slice(0, 8)) ul.append(el("li", "margin: 2px 0;", `${c.label} — ${c.why}`));
    if (summary.check.length > 8) ul.append(el("li", "", `and ${summary.check.length - 8} more`));
    box.append(ul);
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
