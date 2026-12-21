// Runs inside the careers page (every frame), injected only when you click the ColdDoor icon,
// press the shortcut, or have ColdDoor fill your list. Each function is sent to the page on its
// own, so it must not use anything from outside its own body.
//
// colddoorPage("scan")            → which fields this frame has, without changing anything
// colddoorPage("attach", payload) → puts the résumé in a box that fills the form from it (when it's
//                                    the only résumé box), before the rest is filled
// colddoorPage("fill", payload)   → fills empty fields it recognises (and questions you answered on
//                                    an earlier form: payload.saved), attaches the résumé, marks what
//                                    it filled (purple) and what it left for you (amber, listed in
//                                    report.missing); with payload.ask it lists the form's own
//                                    questions for the AI instead
// colddoorPage("pick")            → picks the right choice in searchable lists the fill typed into
// colddoorPage("answer", payload) → puts the AI's answers into those questions (blue), and marks
//                                    the ones it couldn't answer (amber)
// colddoorPage("set", payload)    → puts what you typed for the missing ones into the form
// colddoorPage("tick", payload)   → ticks the consent boxes you ticked in ColdDoor for this application
// colddoorPage("submit")          → presses the form's Submit once: when you pressed Submit in ColdDoor
//                                    for this application, or by itself if you switched that on; only
//                                    when nothing required is empty and no CAPTCHA waits
// colddoorPage("check")           → after submitting: did the site confirm it, or ask for something?
//
// It never submits by itself unless you switched that on, never touches CAPTCHAs, never ticks legal
// statements (a plain privacy box only if you allowed it, or ticked it yourself), never sends questions about gender, ethnicity, disability, veteran
// status, age or the like to the AI (they fill only from what you typed yourself), and never
// overwrites something you typed. Hidden fields (often bot traps) are left alone.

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
    ["dial_code", /\b(country|dial(l?ing)?|phone|isd|std|calling) ?codes?\b/],
    ["currency", /\bcurrency\b/],
    ["email", /\be-?mail\b/, /\b(referr\w*|manager|reference|recruiter|friend|colleague)\b/],
    ["phone", /\b(phone|mobile|cell|telephone|contact (number|no\.?)|whats ?app)\b/, /\b(extension|ext\.?)\b/],
    ["linkedin", /linked ?in/],
    ["github", /git ?hub/],
    ["website", /\b(portfolio|personal (web ?)?site|web ?site|blog|home ?page|personal (url|link|page)|other (link|url|website)|links?)\b/, /\b(company|employer)\b/],
    ["first_name", /\b(first|given|fore) ?name\b|\bfname\b/],
    ["last_name", /\b(last|family|sur) ?name\b|\blname\b|\bsurname\b/],
    ["middle_name", /\bmiddle ?(name|initial)\b|\bmname\b/],
    [
      "full_name",
      /\b((full|legal|your|candidate|applicant) ?name|name)\b/,
      /\b(company|employer|organi[sz]ation|school|university|college|institute|refer\w*|manager|reference|emergency|parent|guardian|spouse|pronunciation|preferred|nick ?name|user ?name|middle|maiden|father|mother|file|project|job|role|position|account|bank|recruiter|hiring)\b/,
    ],
    ["notice_period", /\bnotice\b|\bhow soon (can|could) you (join|start)\b|\bjoining (time|period|date)\b|\bavailab(le|ility) to join\b|\bjoin(ing)? (in|within)\b/],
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
  const SELECT_OK = new Set(["country", "years_experience", "dial_code", "currency", "experience_months", "notice_period", "city", "location"]); // lists ColdDoor may pick from; yes/no questions stay yours
  const CONSENT = /\b(consent|agree|acknowledge|accept|certify|declar\w*|attest\w*|terms|privacy|data processing|gdpr)\b/;
  const MARKETING = /\b(marketing|newsletter|promotion\w*|job alerts?|updates|talent (pool|community|network)|future (opportunities|openings|roles|positions)|similar (jobs|roles)|contact me about|keep me)\b/;
  // what "tick privacy boxes for me" covers: handling your data for this application, and nothing else
  const PRIVACY = /\b(privacy|data (processing|protection)|process(ing)? (of )?(my|your|the) (personal )?(data|information)|personal (data|information)|gdpr)\b/;
  const LEGAL = /\b(certify|declar\w*|attest\w*|true|accurate|truthful|misrepresent\w*|background check|criminal|arbitrat\w*|terms (of|and|&)|non-? ?compete|drug|authori[sz]e|employment|at-will|third part(y|ies)|sell|share)\b/;
  // numbers that identify you: never sent to a site without you looking first
  const ID_NUMBER = /\b(aadhaa?r|pan (card|number|no)|passport|national id|identity (card|number)|driv(er'?s?|ing) licen[cs]e|social security|ssn|bank|ifsc|account (number|no)|uan|tax (id|number))\b/;
  const mustTick = (el, parts, hint) => required(el, parts) || !MARKETING.test(hint);
  // the same city under two names (forms use either)
  const CITY_NAMES = [["bengaluru", "bangalore"], ["gurugram", "gurgaon"], ["mumbai", "bombay"], ["chennai", "madras"], ["kolkata", "calcutta"], ["pune", "poona"], ["thiruvananthapuram", "trivandrum"], ["kochi", "cochin"], ["new delhi", "delhi", "delhi ncr"]];

  const splitCamel = (t) => String(t ?? "").replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  /** A question's key: its words only. Same as lib/saved-answers.ts questionKey: keep both in step. */
  const questionKey = (q) =>
    String(q ?? "")
      .toLowerCase()
      .replace(/\(\s*(required|optional)\s*\)/g, " ")
      .replace(/[^\p{L}\p{N}+#.]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 300);
  /** "Immediate", "2 weeks", "1 month", "30" → days. */
  const inDays = (v) => {
    const t = low(v);
    const m = /(\d+(?:\.\d+)?)\s*(day|week|month)/.exec(t);
    if (m) return Math.round(Number(m[1]) * (m[2] === "day" ? 1 : m[2] === "week" ? 7 : 30));
    if (/\b(immediate(ly)?|asap|right away|now|no notice|none|zero)\b/.test(t)) return 0;
    const n = /^\s*(\d+)\s*$/.exec(t);
    return n ? Number(n[1]) : null;
  };

  // ------------------------------------------------------------ reading the page
  const isControl = (el) => el.matches("input, select, textarea");
  /** A list drawn by a script (Select2, Chosen) in place of the real, hidden one. */
  const standIn = (el) => {
    const next = el.tagName === "SELECT" ? el.nextElementSibling : null;
    return next && /(^|\s)(select2(-container)?|chosen-container)(\s|$)/.test(next.className) ? next : null;
  };
  const usable = (el) => {
    if (el.disabled || el.readOnly) return false;
    if (el.closest("[aria-hidden='true'], [hidden], .g-recaptcha, .h-captcha, [class*='captcha' i]")) return false;
    if (el.type === "file") return true; // file inputs are usually hidden behind an "Attach" button
    if (/honey|hpot|^hp[_-]|bot.?trap|leave.?(this|it)?.?(blank|empty)|do.?not.?fill/i.test(`${el.name} ${el.id} ${el.className}`)) return false; // bot traps
    const drawn = standIn(el);
    const r = (drawn ?? el).getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    if (drawn) return getComputedStyle(drawn).visibility !== "hidden" && getComputedStyle(drawn).display !== "none";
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

  /** Everything a field says about itself: its label and texts, and its technical names split into words. */
  function hintsOf(el, parts) {
    const attrs = low(
      [el.name, el.id, el.getAttribute("data-qa"), el.getAttribute("data-testid"), el.getAttribute("data-automation-id")]
        .filter(Boolean)
        .map((a) => splitCamel(a).replace(/[_\-.[\]:]+/g, " "))
        .join(" | "),
    );
    return { attrs, hint: low([...parts, el.getAttribute("placeholder"), attrs].filter(Boolean).join(" | ")).replace(/[_-]+/g, " ") };
  }

  function kindOf(el, parts) {
    const { attrs, hint } = hintsOf(el, parts);
    if (el.type === "file") {
      if (/\b(auto ?-?fill|parse|import)\b/.test(hint)) return "resume_autofill"; // e.g. Ashby's "Autofill from resume": it rewrites the form
      return /\b(resume|résumé|cv|curriculum)\b/.test(hint) ? "resume" : /cover/.test(hint) ? "cover_file" : null;
    }
    if (el.type === "checkbox" || el.type === "radio" || el.type === "password" || el.type === "submit" || el.type === "button") return null;
    if (/\bcaptcha\b/.test(hint)) return "captcha";
    if (SENSITIVE.test(hint)) return "sensitive";
    // "Experience: [2] years [5] months": the months are their own list, often without a label
    if (el.tagName === "SELECT" && /\bmonths?\b/.test(attrs) && /\bexp(erience)?\b/.test(hint)) return "experience_months";
    const ac = low(el.getAttribute("autocomplete"));
    if (ac && AUTOCOMPLETE[ac.split(/\s+/).pop()]) return AUTOCOMPLETE[ac.split(/\s+/).pop()];
    if (el.type === "email") return "email";
    if (el.type === "tel") return "phone";
    // a box that asks for the code alone ("Country code"), or a list of codes or currencies
    const codeOnly = /^(phone |mobile )?(country|dial(l?ing)?|isd|std|phone) ?codes?$/.test(low(parts[0] ?? "").replace(/[*✱:]/g, "").trim());
    for (const [kind, yes, no] of RULES) {
      if (!yes.test(hint)) continue;
      if (kind === "currency" && el.tagName !== "SELECT") continue;
      if (kind === "dial_code" && el.tagName !== "SELECT" && !codeOnly) continue;
      if (no && no.test(hint)) continue;
      if (LEAVE.test(hint) && !["email", "phone", "first_name", "last_name", "linkedin", "github"].includes(kind)) return "leave";
      return kind;
    }
    if (LEAVE.test(hint)) return "leave";
    return null;
  }

  const required = (el, parts) => el.required || el.getAttribute("aria-required") === "true" || parts.some((p) => /\*\s*$|\(required\)|\brequired\b/i.test(p));
  /** A searchable list keeps its choice beside the box you type in ("India" in its own element). */
  const comboChosen = (el) => {
    const box = el.closest("[class*='select__control' i], [class*='combobox' i], [class*='select__value' i]") ?? el.parentElement;
    return Boolean(box?.querySelector("[class*='singleValue' i], [class*='single-value' i], [class*='multiValue' i], [class*='multi-value' i]"));
  };
  const isEmpty = (el) =>
    el.type === "checkbox"
      ? !el.checked
      : el.type === "radio"
      ? !(el.form ?? document).querySelector(`input[type="radio"][name="${CSS.escape(el.name)}"]:checked`)
      : el.tagName === "SELECT"
        ? !el.value || el.selectedIndex < 0 || (el.selectedIndex === 0 && !norm(el.options[0]?.value))
        : !norm(el.value) && !(isCombo(el) && comboChosen(el));
  const isCombo = (el) => el.getAttribute("role") === "combobox" || el.hasAttribute("aria-autocomplete") || el.closest("[class*='select__control' i], [class*='combobox' i]");

  // ------------------------------------------------------------ fitting a value to the field
  function fit(el, kind, value, hint = "") {
    let v = norm(value);
    if (!v) return null;
    if (kind === "notice_period" && (el.type === "number" || /\bdays?\b/.test(hint))) {
      const d = inDays(v);
      if (d === null) return null;
      v = String(d);
    }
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
    if (kind === "dial_code") {
      const code = /\+?\s*(\d{1,4})/.exec(v)?.[1];
      const has = (t) => new RegExp(`\\+\\s*${code}(?!\\d)`).test(String(t));
      return code ? (opts.find((o) => has(o.text) || has(o.value) || low(o.value) === code) ?? null) : null;
    }
    if (kind === "currency") return opts.find((o) => new RegExp(`\\b${v}\\b`).test(text(o)) || low(o.value) === v) ?? null;
    if (kind === "experience_months") return opts.find((o) => Number(/\d+/.exec(text(o))?.[0]) === Number(v)) ?? null;
    if (kind === "notice_period") {
      const d = inDays(v);
      return d === null ? null : (opts.find((o) => inDays(o.text) === d) ?? null); // else the AI picks the closest
    }
    if (kind === "city" || kind === "location") {
      const city = v.split(",")[0].trim();
      const names = CITY_NAMES.find((g) => g.includes(city)) ?? [city];
      return opts.find((o) => names.some((n) => n.length > 2 && text(o).includes(n))) ?? null;
    }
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
    if (el.tagName === "SELECT" && standIn(el)) el.dispatchEvent(new Event("chosen:updated", { bubbles: true })); // Chosen redraws on this
  }

  function mark(el, color) {
    const target = el.type === "file" ? (el.closest("label, [class*='upload' i], [class*='drop' i], [class*='attach' i], div") ?? el) : (standIn(el) ?? (isCombo(el) ? el.closest("[class*='select__control' i]") : null) ?? el);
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

  // ------------------------------------------------------------ what's left for you to type

  const MID = `cdm${Math.random().toString(36).slice(2, 8)}`; // this frame's ids for missing answers

  /** Lists a field you need to answer (in the box on the page, or in ColdDoor). */
  function addMissing(p, why, { consent = false, forced = null } = {}) {
    const { el, parts } = p;
    const id = el.dataset.colddoorM || `${MID}-${report.missing.length}`;
    if (report.missing.length >= 40 || report.missing.some((m) => m.id === id)) return;
    el.dataset.colddoorM = id;
    const isRadio = el.type === "radio";
    const options = isRadio
      ? radioOptions(el).map((o) => o.text)
      : el.tagName === "SELECT"
        ? [...el.options].filter((o) => o.value !== "" && !/^(select|choose|please|--)/i.test(o.text.trim())).map((o) => norm(o.text).slice(0, 150)).filter(Boolean).slice(0, 80)
        : undefined;
    const question = (consent ? questionText(parts) : isRadio ? radioQuestion(el, radioOptions(el)) : questionText(parts)) || p.label;
    report.missing.push({
      id,
      label: p.label,
      question: question.slice(0, consent ? 700 : 300),
      type: consent ? "consent" : isRadio ? "radio" : el.type === "checkbox" ? "checkbox" : el.tagName === "SELECT" ? "select" : el.tagName === "TEXTAREA" ? "long" : isCombo(el) ? "combo" : el.type === "number" ? "number" : el.type === "date" ? "date" : "text",
      options,
      required: forced ?? (required(el, parts) || consent),
      personal: SENSITIVE.test(low(question)),
      why,
    });
  }

  /** Puts a value in one field: text, a list (by its words), a choice, a tick box. Returns whether it took. */
  function put(el, value) {
    const v = String(value ?? "").trim();
    if (!v) return false;
    if (el.type === "radio") {
      const options = radioOptions(el);
      const pick = options.find((o) => low(o.text) === low(v)) ?? options.find((o) => low(o.text).startsWith(low(v)));
      if (!pick) return false;
      pick.el.click();
      if (!pick.el.checked) {
        pick.el.checked = true;
        pick.el.dispatchEvent(new Event("change", { bubbles: true }));
      }
      return true;
    }
    if (el.type === "checkbox") {
      const yes = /^(yes|y|true|1|tick(ed)?)$/i.test(v);
      if (yes !== el.checked) el.click();
      return el.checked === yes;
    }
    if (el.tagName === "SELECT") {
      const o = [...el.options].find((x) => low(x.text) === low(v)) ?? [...el.options].find((x) => x.value !== "" && low(x.text).startsWith(low(v)));
      if (!o) return false;
      setValue(el, o.value);
      return true;
    }
    if (isCombo(el)) {
      el.dataset.colddoorPick = v; // picked from its list by the "pick" step
      return true;
    }
    const f = fit(el, "typed", v);
    if (f === null) return false;
    setValue(el, f);
    return true;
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
          addMissing({ el, parts, label }, why);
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
        el.dataset.colddoorPick = ans;
        el.dataset.colddoorBy = "ai";
        report.combos++;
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

  // ------------------------------------------------------------ searchable lists
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const seen = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 3 && r.height > 3 && getComputedStyle(e).visibility !== "hidden";
  };

  /** Types into each searchable list and picks the matching choice; the ones without a match stay yours. */
  async function pickCombos(report) {
    for (const el of [...document.querySelectorAll("[data-colddoor-pick]")]) {
      const want = el.dataset.colddoorPick;
      const by = el.dataset.colddoorBy;
      delete el.dataset.colddoorPick;
      delete el.dataset.colddoorBy;
      const parts = questionOf(el);
      const label = shortLabel(el, parts);
      const w = low(want);
      const city = w.split(",")[0].trim();
      el.focus?.();
      setValue(el, want);
      let choice = null;
      for (let i = 0; i < 9 && !choice; i++) {
        await sleep(300);
        const opts = [...document.querySelectorAll("[role='option'], [class*='select__option' i], .pac-item, [class*='listbox' i] li")].filter(seen).filter((o) => !/^(no (options|results|matches)|loading|searching)/i.test(norm(o.innerText)));
        const t = (o) => low(o.innerText);
        choice =
          opts.find((o) => t(o) === w) ??
          opts.find((o) => t(o).startsWith(w)) ??
          opts.find((o) => w.length > 2 && t(o).includes(w)) ??
          opts.find((o) => city.length > 2 && t(o).startsWith(city)) ??
          null;
      }
      if (choice) {
        for (const type of ["mousedown", "mouseup", "click"]) choice.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
        await sleep(150);
        if (by === "ai") report.ai.push({ label, answer: norm(choice.innerText).slice(0, 140) });
        else report.filled.push({ kind: "list", label });
        mark(el, by === "ai" ? BLUE : PURPLE);
      } else {
        const why = `Pick it from the list${by === "ai" ? ` (suggested: ${want.slice(0, 80)})` : ""}`;
        report.check.push({ label, why });
        addMissing({ el, parts, label }, why);
        mark(el, AMBER);
      }
    }
    return report;
  }

  // ------------------------------------------------------------ after you've typed, ticked or pressed Submit

  /** Puts what you typed (by id) into the form. Consent boxes only ever come from your tick for this form. */
  function setMissing(report) {
    const answers = payload?.answers ?? {};
    for (const el of document.querySelectorAll("[data-colddoor-m]")) {
      const id = el.dataset.colddoorM;
      if (!(id in answers)) continue;
      const isRadio = el.type === "radio";
      if (put(el, answers[id])) {
        report.done.push(id);
        report.combos += el.dataset.colddoorPick ? 1 : 0;
        delete el.dataset.colddoorM;
        if (!isCombo(el)) mark(isRadio ? groupBox(el, radioOptions(el)) : el, PURPLE);
      } else report.failed.push(id);
    }
    return report;
  }

  const CAPTCHA_BOX = ".g-recaptcha:not([data-size='invisible']), .h-captcha:not([data-size='invisible']), .cf-turnstile, iframe[src*='recaptcha/api2/anchor'], iframe[src*='recaptcha/enterprise/anchor'], iframe[src*='hcaptcha.com'][src*='checkbox'], iframe[src*='api2/bframe'], iframe[src*='enterprise/bframe'], iframe[src*='hcaptcha.com'][src*='challenge'], iframe[src*='challenges.cloudflare.com'], input[name*='captcha' i], input[id*='captcha' i]";
  const hasCaptcha = () =>
    [...document.querySelectorAll(CAPTCHA_BOX)].some((e) => seen(e) && !e.closest(".grecaptcha-badge") && !(e.tagName === "INPUT" && (e.type === "hidden" || norm(e.value))));

  /** Required fields of the form still empty (hidden traps, CAPTCHAs and file boxes apart). */
  function emptyRequired() {
    const out = [];
    const radios = new Set();
    for (const el of controlsIn(document).filter(usable)) {
      if (el.type === "file" || /captcha/i.test(`${el.name} ${el.id}`)) continue;
      if (el.type === "radio") {
        if (radios.has(el.name)) continue;
        radios.add(el.name);
      }
      const parts = questionOf(el);
      const consent = el.type === "checkbox" && CONSENT.test(low(parts.join(" ")));
      if ((required(el, parts) || (consent && mustTick(el, parts, low(parts.join(" "))))) && isEmpty(el)) {
        const p = { el, parts, label: el.type === "radio" ? short(radioQuestion(el, radioOptions(el)) || shortLabel(el, parts)) : shortLabel(el, parts) };
        const why = consent ? "Tick it if you agree" : "Still empty";
        report.check.push({ label: p.label, why });
        addMissing(p, why, { consent, forced: true });
        out.push(p.label);
      }
    }
    return out;
  }

  const SUBMIT = /^(submit|submit (my |your )?application|send (my |your )?application|apply( now)?|apply for (this )?(job|role|position)|submit and apply|complete( my)? application|finish( application)?|send)$/;
  const NOT_SUBMIT = /\b(cancel|back|previous|save|draft|later|clear|reset|upload|attach|add|remove|search|filter|sign ?in|log ?in|next|continue)\b/;

  /** The form's Submit button: its own submit control, else a button that says so. */
  function submitButton() {
    const text = (b) => low(b.value && b.tagName === "INPUT" ? b.value : b.innerText || b.getAttribute("aria-label"));
    const forms = new Set(controlsIn(document).filter(usable).map((c) => c.form).filter(Boolean));
    const inForm = (b) => !forms.size || (b.form && forms.has(b.form)) || [...forms].some((f) => f.contains(b));
    const all = [...document.querySelectorAll("button, input[type='submit'], [role='button']")].filter((b) => seen(b) && !b.closest("[aria-hidden='true']"));
    const good = all.filter((b) => !NOT_SUBMIT.test(text(b)));
    const isSubmit = (b) => b.type === "submit" && b.tagName !== "A";
    const named = good.filter((b) => SUBMIT.test(text(b)));
    const pick = named.find((b) => inForm(b) && isSubmit(b)) ?? named.find(inForm) ?? named[0] ?? good.filter(inForm).find(isSubmit) ?? null;
    const next = pick ? null : all.find((b) => /^(next|continue|save (and|&) continue|next step)\b/.test(text(b)));
    return { pick, next, label: pick ? norm(pick.innerText || pick.value) : "" };
  }

  /** Presses Submit when nothing required is empty and no CAPTCHA waits: only on your Submit in ColdDoor. */
  function submitForm(report) {
    const empty = emptyRequired();
    if (empty.length) return { ...report, state: "missing", empty };
    if (hasCaptcha()) return { ...report, state: "captcha" };
    const { pick, next, label } = submitButton();
    if (!pick) return { ...report, state: next ? "steps" : "no-button" };
    if (pick.disabled || pick.getAttribute("aria-disabled") === "true") return { ...report, state: "disabled" };
    pick.scrollIntoView({ block: "center" });
    pick.click();
    return { ...report, state: "clicked", button: label };
  }

  const CONFIRMED =
    /\b(thank you for (applying|your application|your interest)|thanks for (applying|your application)|application (has been |was |is )?(successfully )?(submitted|received|sent|complete)|(successfully|has been) (submitted|applied)|(we('| ha)ve|we) received your application|your application (is|has been) (in|received|submitted)|you('| ha)ve (successfully )?applied)\b/i;
  const SIGN_IN = /\b(sign ?in|log ?in|create (an )?account|password)\b/i;

  /** After Submit: did the site confirm it, or does it want something? */
  function checkSubmitted(report) {
    const text = norm(document.body?.innerText).slice(0, 20_000);
    const invalid = [...document.querySelectorAll("[aria-invalid='true']")].filter((e) => isControl(e) && seen(e)).map((e) => shortLabel(e, questionOf(e)));
    const errors = [...document.querySelectorAll("[role='alert'], [class*='error' i], [class*='invalid' i]")]
      .filter(seen)
      .map((e) => norm(e.innerText))
      .filter((t) => t && t.length < 160 && /\b(required|invalid|please|must|can't be (blank|empty)|cannot be|missing|too (long|short)|error|failed)\b/i.test(t));
    const said = CONFIRMED.exec(text);
    return {
      ...report,
      // the site's own sentence, for your record
      proof: said ? norm(String(document.body?.innerText).split(/\n|(?<=[.!])\s/).find((l) => CONFIRMED.test(l)) ?? said[0]).slice(0, 200) : null,
      confirmed: Boolean(said) || /\/(thanks|thank-you|thank_you|thankyou|confirmation|success|submitted|applied)(\/|\?|#|$)/i.test(location.pathname + location.search),
      invalid: [...new Set(invalid)].slice(0, 8),
      errors: [...new Set(errors)].slice(0, 5),
      captcha: hasCaptcha(),
      signIn: Boolean(document.querySelector("input[type='password']")) && SIGN_IN.test(text),
    };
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
    combos: 0, // searchable lists waiting for the "pick" step
    missing: [], // for you to type: here, in the box on the page, or in ColdDoor
    ticked: [], // privacy boxes ticked because you allowed it once for all
    idNumber: false, // it filled an ID or bank number you saved
    done: [], // answers put in (set)
    failed: [], // answers that didn't fit their field (set)
    autofillBox: false, // the only résumé box is one that fills the form from the file
    answered: 0, // fields that already have something in them (scan)
    askable: 0, // questions the AI could answer (scan)
    questions: [], // listed for the AI (fill with payload.ask)
    ai: [], // answered by the AI (answer)
  };
  if (mode === "answer") return answerQuestions(report);
  if (mode === "pick") return pickCombos(report);
  if (mode === "set") return setMissing(report);
  if (mode === "submit") return submitForm(report);
  if (mode === "check") return checkSubmitted(report);
  if (mode === "tick") {
    const ids = new Set(payload?.ids ?? []);
    for (const el of document.querySelectorAll("[data-colddoor-m]")) {
      if (!ids.has(el.dataset.colddoorM) || el.type !== "checkbox") continue;
      if (!el.checked) el.click();
      (el.checked ? report.done : report.failed).push(el.dataset.colddoorM);
      if (el.checked) {
        delete el.dataset.colddoorM;
        mark(el, PURPLE);
      }
    }
    return report;
  }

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
    let label = el.type === "radio" ? short(radioQuestion(el, radioOptions(el)) || shortLabel(el, parts)) : shortLabel(el, parts);
    // lists without a label of their own, named for what they are
    if (kind === "experience_months" && !/month/i.test(label)) label = "Experience (months)";
    if (kind === "dial_code" && !/code/i.test(label)) label = "Phone country code";
    if (kind === "currency" && !/currency/i.test(label)) label = "Currency";
    plan.push({ el, parts, kind, label });
  }
  const resumeBoxes = plan.filter((p) => p.kind === "resume");
  const autoBoxes = plan.filter((p) => p.kind === "resume_autofill");
  report.autofillBox = !resumeBoxes.length && autoBoxes.length > 0;
  report.captcha = hasCaptcha();

  if (mode === "attach") {
    // "Upload your resume, we'll fill the form from it", and no other résumé box: it goes first
    const box = report.autofillBox ? autoBoxes.find((p) => !p.el.files?.length) : null;
    if (box && payload?.resume) {
      try {
        report.resume = attach(box.el, payload.resume) ? "attached" : "failed";
        if (report.resume === "attached") mark(box.el, PURPLE);
      } catch {
        report.resume = "failed";
      }
    } else if (autoBoxes.some((p) => p.el.files?.length)) report.resume = "kept";
    return report;
  }

  for (const p of plan) {
    if (p.kind === "resume" || (p.kind === "resume_autofill" && report.autofillBox)) report.resumeInputs++;
    if (mode === "scan" && isEmpty(p.el) && askOf(p)) report.askable++;
    if (p.el.type !== "file" && !isEmpty(p.el)) report.answered++;
    if (p.kind && !["sensitive", "leave", "cover_file"].includes(p.kind) && !["file", "radio", "checkbox"].includes(p.el.type)) {
      report.fields++;
      if (!report.kinds.includes(p.kind)) report.kinds.push(p.kind);
      if (KIT.has(p.kind) && isEmpty(p.el)) report.needsKit = true;
    }
  }
  if (mode === "scan") return report;

  const values = { ...(payload?.values ?? {}) };
  const only = payload?.only ? new Set(payload.only) : null;
  const has = (k) => plan.some((p) => p.kind === k);
  if (has("dial_code") && values.phone_national) values.phone = values.phone_national;
  if (has("middle_name") && values.middle_name && values.last_only) values.last_name = values.last_only;
  const fullPhone = /^\+/.test(String(values.phone ?? "")) || !values.dial_code ? values.phone : `${values.dial_code} ${values.phone}`;
  const years = /^\s*(\d+(?:\.\d+)?)/.exec(String(values.years_experience ?? ""))?.[1];
  if (has("experience_months") && years) {
    values.years_experience = String(Math.floor(Number(years)));
    values.experience_months = String(Math.min(11, Math.round((Number(years) % 1) * 12)));
  }
  // what you typed on an earlier form, by the question's wording
  const saved = new Map((payload?.saved ?? []).map((a) => [a.key, a.value]));
  const savedFor = (p) => {
    if (!saved.size) return null;
    const keys = [questionKey(p.label), questionKey(questionText(p.parts)), ...(p.el.type === "radio" ? [questionKey(radioQuestion(p.el, radioOptions(p.el)))] : [])];
    for (const k of keys) if (k && saved.has(k)) return saved.get(k);
    return null;
  };
  // a value ColdDoor has a place for, but you haven't filled in yet
  const KNOWN = new Set(["notice_period", "expected_ctc", "current_ctc", "earliest_start", "years_experience", "experience_months", "relocate", "work_authorization", "linkedin", "github", "website"]);
  for (const p of plan) {
    const { el, kind, label, parts } = p;
    if (el.type === "file" || kind === "captcha") continue;
    if (only && !only.has(kind)) continue;
    const { hint } = hintsOf(el, parts);
    if (el.type === "checkbox" && CONSENT.test(hint)) {
      // consent is yours to give, each time: ColdDoor shows it and ticks it only when you did
      if (!only && isEmpty(el)) {
        const must = mustTick(el, parts, hint);
        const text = questionText(parts);
        if (must && payload?.consent === true && PRIVACY.test(low(text)) && !LEGAL.test(low(text))) {
          el.click();
          if (el.checked) {
            report.ticked.push(text.slice(0, 700)); // you allowed plain privacy boxes once for all
            mark(el, PURPLE);
            continue;
          }
        }
        if (must) {
          report.check.push({ label, why: "Tick it yourself if you agree" });
          mark(el, AMBER);
        }
        addMissing(p, must ? "Tick it if you agree" : "Optional", { consent: true, forced: must });
      }
      continue;
    }
    if (!only) {
      const known = savedFor(p);
      if (known !== null) {
        if (!isEmpty(el)) {
          report.kept++;
          continue;
        }
        if (put(el, known)) {
          if (ID_NUMBER.test(low(questionText(parts)))) report.idNumber = true;
          if (el.dataset.colddoorPick) report.combos++;
          else {
            report.filled.push({ kind: "saved", label });
            mark(el.type === "radio" ? groupBox(el, radioOptions(el)) : el, PURPLE);
          }
          continue;
        }
      }
    }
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
        const why = kind === "sensitive" ? "Your answer (ColdDoor fills this only from what you type)" : "Your answer";
        report.check.push({ label, why });
        addMissing(p, why);
        mark(el.type === "radio" ? groupBox(el, radioOptions(el)) : el, AMBER);
      } else if (!only && kind === "sensitive" && isEmpty(el) && el.type !== "checkbox") addMissing(p, "Optional", { forced: false });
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
        const why = KIT.has(kind) ? (payload?.kitWhy ?? "Write this yourself") : "Not in your ColdDoor details yet";
        report.check.push({ label, why });
        addMissing(p, why);
        mark(el, AMBER);
      } else if (!only && KNOWN.has(kind)) addMissing(p, "Not in your ColdDoor details yet", { forced: false });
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
        if (need) {
          report.check.push({ label, why: "Pick from the list" });
          addMissing(p, "Pick from the list");
          mark(el, AMBER);
        }
        continue;
      }
      setValue(el, o.value);
      report.filled.push({ kind, label });
      mark(el, PURPLE);
      continue;
    }
    const leaveIt = (why) => {
      if (!need) return;
      report.check.push({ label, why });
      addMissing(p, why);
      mark(el.type === "radio" ? groupBox(el, radioOptions(el)) : el, AMBER);
    };
    if (el.type === "radio" || el.type === "checkbox") {
      if (isEmpty(el)) leaveIt("Your answer");
      continue;
    }
    if (kind === "cover_letter" && el.tagName !== "TEXTAREA") {
      leaveIt("Fill in yourself");
      continue;
    }
    if ((kind === "relocate" || kind === "work_authorization") && el.tagName !== "TEXTAREA" && isCombo(el)) {
      leaveIt("Pick from the list");
      continue;
    }
    const v = fit(el, kind, kind === "phone" && !has("dial_code") && /\b(country|dial(ling)?|isd) ?code\b/.test(hint) ? fullPhone : value, hint);
    if (v === null) {
      leaveIt("Fill in yourself");
      continue;
    }
    if (isCombo(el)) {
      el.dataset.colddoorPick = kind === "location" || kind === "city" ? values.city || v : v; // a searchable list: typed and picked in the next step
      report.combos++;
      continue;
    }
    setValue(el, v);
    report.filled.push({ kind, label });
    mark(el, PURPLE);
  }

  // the résumé goes last: some forms read it and fill blank fields from it (one that is the form's only
  // résumé box went first, in the "attach" step)
  if (!only && !resumeBoxes.length && autoBoxes.some((p) => p.el.files?.length)) report.resume = "attached";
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
