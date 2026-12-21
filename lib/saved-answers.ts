import { db, now } from "./db";

/**
 * Answers you typed once on an application form (in the extension's box on the page, or in
 * ColdDoor) and kept for the next ones: "Available To Join (in days)" → "0". A form's question
 * gets a saved answer when its wording is the same; the AI also gets them as facts for similar
 * questions. Personal ones (gender, date of birth…) fill only from what you typed yourself and
 * are never sent to the AI. Consent and legal statements are never kept: you tick those each time.
 */

export interface SavedAnswer {
  id: number;
  question_key: string;
  question: string;
  value: string;
  personal: 0 | 1;
  created_at: string;
  updated_at: string;
}

const MAX_ANSWERS = 300;

/**
 * A question's key: its words only, so "Available To Join (in days) *" and "available to join in
 * days" are one question. The extension makes the same key (extension/fill.js): keep them in step.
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

export const isPersonal = (question: string) => PERSONAL.test(question);
export const canKeep = (question: string) => questionKey(question).length >= 2 && !NEVER_KEEP.test(question);

export function listSavedAnswers(): SavedAnswer[] {
  return db().prepare("SELECT * FROM saved_answers ORDER BY updated_at DESC, id DESC").all() as SavedAnswer[];
}

/** Keeps an answer for a question (the same wording again replaces it); empty text removes it. Returns whether it's kept. */
export function saveAnswer(question: string, value: string): boolean {
  const q = question.replace(/\s+/g, " ").replace(/\s*[*✱]+\s*$/, "").trim().slice(0, 300);
  const v = value.replace(/\r/g, "").trim().slice(0, 3000);
  if (!canKeep(q)) return false;
  const key = questionKey(q);
  if (!v) {
    db().prepare("DELETE FROM saved_answers WHERE question_key = ?").run(key);
    return false;
  }
  const t = now();
  db()
    .prepare(
      `INSERT INTO saved_answers (question_key, question, value, personal, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(question_key) DO UPDATE SET question = excluded.question, value = excluded.value, personal = excluded.personal, updated_at = excluded.updated_at`,
    )
    .run(key, q, v, isPersonal(q) ? 1 : 0, t, t);
  // a very long list only slows forms down: the ones not touched for longest go
  db()
    .prepare("DELETE FROM saved_answers WHERE id NOT IN (SELECT id FROM saved_answers ORDER BY updated_at DESC, id DESC LIMIT ?)")
    .run(MAX_ANSWERS);
  return true;
}

export function updateSavedAnswer(id: number, value: string): boolean {
  const v = value.replace(/\r/g, "").trim().slice(0, 3000);
  if (!v) return deleteSavedAnswer(id);
  return db().prepare("UPDATE saved_answers SET value = ?, updated_at = ? WHERE id = ?").run(v, now(), id).changes > 0;
}

export function deleteSavedAnswer(id: number): boolean {
  return db().prepare("DELETE FROM saved_answers WHERE id = ?").run(id).changes > 0;
}

/** For the AI: your saved answers as facts, personal ones left out. */
export function savedForAi(): Record<string, string> {
  return Object.fromEntries(
    listSavedAnswers()
      .filter((s) => !s.personal)
      .slice(0, 80)
      .map((s) => [s.question, s.value.slice(0, 400)]),
  );
}
