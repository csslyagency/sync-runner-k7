import { db, now } from "./db";
import { isOld } from "./experience";
import type { ApplyAnswers } from "./jobs";

/**
 * Answers you typed once on an application form (in the extension's box on the page, or in
 * ColdDoor) and kept for the next ones: "Available To Join (in days)" → "0". A form's question
 * gets a saved answer when its wording is the same; the AI also gets them as facts for similar
 * questions. Personal ones (gender, date of birth…) fill only from what you typed yourself and
 * are never sent to the AI. Consent and legal statements are never kept: you tick those each time.
 *
 * Not every answer is good everywhere, or for ever. "Why do you want to join us?" is kept for that
 * company alone. Your notice period, pay, years and place can change: once your profile changed, or
 * after half a year, such an answer is offered for you to confirm and never filled in by itself.
 */

export interface SavedAnswer {
  id: number;
  question_key: string;
  question: string;
  value: string;
  personal: 0 | 1;
  /** the only company it's for; null: any */
  company: string | null;
  field_type: string | null;
  confirmed_at: string | null;
  profile_version: string | null;
  created_at: string;
  updated_at: string;
}

const MAX_ANSWERS = 300;

/**
 * A question's key: its words only, so "Available To Join (in days) *" and "available to join in
 * days" are one question. The extension makes the same key (extension/form.js): keep them in step.
 */
export function questionKey(q: string): string {
  return q
    .toLowerCase()
    .replace(/\(\s*(required|optional)\s*\)/g, " ")
    .replace(/[^\p{L}\p{N}+#.]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

const PERSONAL =
  /\b(gender|sex|race|racial|ethnic\w*|hispanic|latin[oax]|veteran|disabilit\w*|disabled|sexual orientation|lgbt\w*|transgender|pronouns?|date of birth|birth ?date|dob|age|how old|religio\w*|caste|marital|pregnan\w*|nationality|national id|aadhaa?r|pan (card|number)|passport)\b/i;
/** Never kept: consent and legal statements, CAPTCHAs, passwords, signatures. */
const NEVER_KEEP = /\b(consent|agree|acknowledge|accept|certify|confirm that|declar\w*|attest\w*|terms (and|&|of)|privacy|captcha|password|otp|signature|initials|social security|ssn)\b/i;

/** About the company or this one application: an answer to it says nothing at the next company. */
const ABOUT_THEM =
  /\b(?:why|what|how|which|when|where|who)\b.{0,80}\b(?:us|our|we|here|this (?:company|role|position|job|team|opportunity|startup|organi[sz]ation|opening|vacancy))\b|\b(?:join|joining|work(?:ing)? (?:for|with|at)|appl(?:y|ied|ying) (?:to|for|with|at)|interviewed (?:with|at)|employed by|refer(?:red|ral)|know any(?:one|body)|relatives?)\b|\bcover letter\b|\bmotivat\w+\b|\b(?:excites?|attract(?:s|ed)?|interests?|interested|appeals?|drew) you\b|\bhear(?:d)? (?:about|of)\b|\bfind (?:out about )?(?:this|us)\b/i;
/** "Available to join (in days)", "How soon could you join us?": about your time, whoever asks. */
const WHEN_FREE =
  /\b(?:available|availability|how (?:soon|quickly|early|fast|many (?:days|weeks|months))|when (?:can|could|would|will|are|might) you|earliest|soonest|notice|(?:joining|start(?:ing)?) (?:date|time|period|in)|date of (?:joining|starting)|(?:days?|weeks?|months?|time) (?:needed |required |do you need )?to (?:join|start)|join (?:in|within|immediately)|immediate(?:ly)? joi\w+)\b/i;
/** True today, and maybe not in half a year. */
const TIMELY =
  /\b(years?|yrs?|months?|experience|notice|join(?:ing)?|start(?:ing)?|begin|available|availability|salary|ctc|compensation|pay|rate|current(?:ly)?|present|employer|designation|job title|location|located|city|address|postcode|post code|zip|pin ?code|live|living|based|resid\w*|relocat\w*|visa|authori[sz]\w*|sponsor\w*|right to work|how old|age)\b/i;

export const isPersonal = (question: string) => PERSONAL.test(question);
export const canKeep = (question: string) => questionKey(question).length >= 2 && !NEVER_KEEP.test(question);

/** One spelling for a company: "Acme Labs, Inc." → "acme labs". */
export const companyKey = (name: string): string =>
  name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\b(?:inc|llc|ltd|limited|gmbh|pvt|private|corp|corporation|co|plc|bv|ag|sa|srl)\b/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);

export function aboutCompany(question: string, company?: string | null): boolean {
  const name = company ? companyKey(company) : "";
  if (WHEN_FREE.test(question) && !/\bwhy\b|\bmotivat/i.test(question)) return false;
  return ABOUT_THEM.test(question) || (name.length >= 3 && ` ${questionKey(question)} `.includes(` ${name} `));
}

export function listSavedAnswers(): SavedAnswer[] {
  return db().prepare("SELECT * FROM saved_answers ORDER BY updated_at DESC, id DESC").all() as SavedAnswer[];
}

/** Why an answer isn't simply used again; null when it can be. */
export function outOfDate(s: SavedAnswer, version: string | null): string | null {
  const at = s.confirmed_at ?? s.updated_at;
  const day = at.slice(0, 10);
  if (!s.company && aboutCompany(s.question)) return `You wrote this for another company (${day}).`;
  if (s.personal || !TIMELY.test(s.question)) return null;
  if (s.profile_version && version && s.profile_version !== version) return `Your profile has changed since you said this (${day}). Still right?`;
  return isOld(at) ? `You said this on ${day}. Still right?` : null;
}

/** Which of the standard answers on your Profile a question is about (the plain cases only). */
const STANDARD: [keyof ApplyAnswers, RegExp][] = [
  ["notice_period", /\bnotice\b/i],
  ["expected_ctc", /\b(?:expect\w*|desired|target)\b.{0,40}\b(?:ctc|salary|compensation|pay|package)\b|\b(?:ctc|salary|compensation|pay) expect/i],
  ["current_ctc", /\b(?:current|present|last drawn)\b.{0,40}\b(?:ctc|salary|compensation|pay|package)\b/i],
  ["earliest_start", /\b(?:earliest|when|soonest|start(?:ing)? date|date of joining|joining date|available to (?:start|join))\b/i],
  ["relocate", /\brelocat\w*/i],
  ["work_authorization", /\bauthori[sz]\w*|\bvisa\b|\bright to work\b/i],
  ["years_experience", /^(?:total |overall )?(?:years? of )?(?:total |overall |work |professional )?experience(?: \(?(?:in )?years?\)?)?$/i],
  ["phone", /^(?:phone|mobile|contact)(?: number)?$/i],
];

/** Your standard answer to the same thing, when it says something else than the saved one. */
export function standardAnswer(question: string, value: string, a: ApplyAnswers): string | null {
  const about = STANDARD.find(([, words]) => words.test(question.replace(/\s*[*?]+\s*$/, "").trim()))?.[0];
  const said = about ? a[about].trim() : "";
  const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return said && plain(said) !== plain(value) ? said : null;
}

export interface SavedFor {
  /** goes straight in */
  fill: { key: string; value: string }[];
  /** offered, with the reason it needs your yes */
  suggest: { key: string; value: string; why: string }[];
}

/** Your saved answers for a form at this company: the ones to fill, and the ones to confirm first. */
export function savedFor(company: string | null, version: string | null, list = listSavedAnswers()): SavedFor {
  const here = company ? companyKey(company) : null;
  const out: SavedFor = { fill: [], suggest: [] };
  const own = new Set<string>();
  for (const s of list) {
    if (!s.company || s.company !== here) continue;
    const key = questionKey(s.question);
    own.add(key);
    out.fill.push({ key, value: s.value });
  }
  for (const s of list) {
    if (s.company || own.has(s.question_key)) continue;
    const why = outOfDate(s, version);
    if (why) out.suggest.push({ key: s.question_key, value: s.value, why });
    else out.fill.push({ key: s.question_key, value: s.value });
  }
  return out;
}

export interface SaveFor {
  /** the company whose form it was; a question about them isn't kept without it */
  company?: string | null;
  type?: string | null;
  version?: string | null;
}

/** Keeps an answer for a question (the same wording again replaces it); empty text removes it. Returns whether it's kept. */
export function saveAnswer(question: string, value: string, o: SaveFor = {}): boolean {
  const q = question.replace(/\s+/g, " ").replace(/\s*[*✱]+\s*$/, "").trim().slice(0, 300);
  const v = value.replace(/\r/g, "").trim().slice(0, 3000);
  if (!canKeep(q)) return false;
  const theirs = aboutCompany(q, o.company);
  const company = theirs && o.company ? companyKey(o.company) : null;
  if (theirs && !company) return false;
  const key = company ? `@${company}|${questionKey(q)}` : questionKey(q);
  if (!v) {
    db().prepare("DELETE FROM saved_answers WHERE question_key = ?").run(key);
    return false;
  }
  const t = now();
  db()
    .prepare(
      `INSERT INTO saved_answers (question_key, question, value, personal, company, field_type, confirmed_at, profile_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(question_key) DO UPDATE SET question = excluded.question, value = excluded.value, personal = excluded.personal, company = excluded.company,
         field_type = COALESCE(excluded.field_type, saved_answers.field_type), confirmed_at = excluded.confirmed_at, profile_version = excluded.profile_version, updated_at = excluded.updated_at`,
    )
    .run(key, q, v, isPersonal(q) ? 1 : 0, company, o.type?.slice(0, 20) ?? null, t, o.version ?? null, t, t);
  // a very long list only slows forms down: the ones not touched for longest go
  db()
    .prepare("DELETE FROM saved_answers WHERE id NOT IN (SELECT id FROM saved_answers ORDER BY updated_at DESC, id DESC LIMIT ?)")
    .run(MAX_ANSWERS);
  return true;
}

export function updateSavedAnswer(id: number, value: string, version: string | null = null): boolean {
  const v = value.replace(/\r/g, "").trim().slice(0, 3000);
  if (!v) return deleteSavedAnswer(id);
  const t = now();
  return db().prepare("UPDATE saved_answers SET value = ?, updated_at = ?, confirmed_at = ?, profile_version = ? WHERE id = ?").run(v, t, t, version, id).changes > 0;
}

/** "Still right": the same words, confirmed today. */
export function confirmSavedAnswer(id: number, version: string | null = null): boolean {
  return db().prepare("UPDATE saved_answers SET confirmed_at = ?, profile_version = ? WHERE id = ?").run(now(), version, id).changes > 0;
}

export function deleteSavedAnswer(id: number): boolean {
  return db().prepare("DELETE FROM saved_answers WHERE id = ?").run(id).changes > 0;
}

/** For the AI: your saved answers as facts; personal ones, other companies' and out-of-date ones left out. */
export function savedForAi(company: string | null = null, version: string | null = null): Record<string, string> {
  const here = company ? companyKey(company) : null;
  return Object.fromEntries(
    listSavedAnswers()
      .filter((s) => !s.personal && (s.company ? s.company === here : !outOfDate(s, version)))
      .slice(0, 80)
      .map((s) => [s.question, s.value.slice(0, 400)]),
  );
}
