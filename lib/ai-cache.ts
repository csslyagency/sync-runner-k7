import crypto from "node:crypto";
import { db, now } from "./db";

/**
 * Answers the AI already gave, so the very same question isn't paid for, or waited for, twice. Each
 * account and workspace keeps its own, in its own database. An answer is filed under a fingerprint of
 * everything that made it: the template and its version, the models asked, and the whole text sent,
 * which holds the profile, the resume and the post. Change any of them and it's a new question.
 *
 * Only answers that had the right shape are kept, for 30 days. Asking for another version ("Write it
 * again") never reads from here.
 */
const KEEP_DAYS = 30;

export const aiKey = (parts: unknown[]): string => crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");

export interface Kept {
  answer: string;
  model: string;
}

/** The kept answers among these questions. Never throws: without them the AI is simply asked. */
export function keptAnswers(keys: string[]): Map<string, Kept> {
  const out = new Map<string, Kept>();
  try {
    for (let i = 0; i < keys.length; i += 90) {
      const some = keys.slice(i, i + 90);
      const marks = some.map(() => "?").join(",");
      const rows = db()
        .prepare(`SELECT id, answer, model FROM ai_cache WHERE id IN (${marks}) AND created_at > ?`)
        .all(...some, new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString()) as { id: string; answer: string; model: string }[];
      for (const r of rows) out.set(r.id, { answer: r.answer, model: r.model });
    }
  } catch {
    // asked again
  }
  return out;
}

export const keptAnswer = (key: string): Kept | null => keptAnswers([key]).get(key) ?? null;

/** An answer was used again: counted, for Settings. */
export function countReuse(keys: string[]): void {
  if (!keys.length) return;
  try {
    db()
      .prepare(`UPDATE ai_cache SET uses = uses + 1, used_at = ? WHERE id IN (${keys.map(() => "?").join(",")})`)
      .run(now(), ...keys);
  } catch {
    // only a count
  }
}

export function keepAnswer(key: string, purpose: string, model: string, answer: string): void {
  try {
    db()
      .prepare("INSERT INTO ai_cache (id, purpose, model, answer, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET model = excluded.model, answer = excluded.answer, created_at = excluded.created_at")
      .run(key, purpose, model, answer.slice(0, 60_000), now());
  } catch (err) {
    console.error("[ai] couldn't keep an answer:", err instanceof Error ? err.message : err);
  }
}

/** Old answers go (once a day, with the usage log's old lines). */
export const dropOldAnswers = (): void => void db().prepare("DELETE FROM ai_cache WHERE created_at < ?").run(new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString());

/** How many times an answer was used again in the last 30 days, instead of asking for it. */
export function answersReused(): number {
  try {
    return Number((db().prepare("SELECT COALESCE(SUM(uses), 0) AS n FROM ai_cache").get() as { n: number }).n);
  } catch {
    return 0;
  }
}
