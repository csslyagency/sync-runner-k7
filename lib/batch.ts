/**
 * Many rows in one database request.
 *
 * Turso is a network away: one request from GitHub's servers to the Mumbai databases takes about a
 * quarter of a second, so a loop with a statement per row is slow however small each one is (the
 * freelance pass of 22 Dec 2026 took 32 minutes that way). Here the rows travel as one JSON
 * parameter that SQLite reads with json_each(), so any number of rows is one statement, and the
 * statement always has the same shape (Turso describes it once).
 *
 *   INSERT INTO t (a, b) SELECT v->>'a', v->>'b' FROM (SELECT value AS v FROM json_each(?)) WHERE true
 *   ON CONFLICT (a) DO NOTHING
 *
 * Each statement either happens or doesn't, and callers write only statements that are safe to run
 * twice, so a dropped connection is answered by running the same work again.
 */

/**
 * Text that's safe to store. A length limit can cut an emoji in half; through JSON that half is
 * stored as invalid UTF-8, and the database driver stops the whole process when it reads it back.
 * The broken half becomes "�"; NUL characters (which end a text early) are dropped.
 */
export function safeText(s: string): string {
  const t = s.toWellFormed();
  return t.includes("\u0000") ? t.replaceAll("\u0000", "") : t;
}

const clean = (_key: string, v: unknown) => (typeof v === "string" ? safeText(v) : v);

/** One JSON parameter for json_each(), every text in it safe to store. */
export const jsonRows = (rows: unknown[]): string => JSON.stringify(rows, clean);

/** Rows as JSON parameters of a reasonable size each (a request carries one). */
export function jsonChunks(rows: unknown[], { maxRows = 250, maxChars = 600_000 }: { maxRows?: number; maxChars?: number } = {}): string[] {
  const out: string[] = [];
  let part: string[] = [];
  let size = 0;
  for (const r of rows) {
    const s = JSON.stringify(r, clean);
    if (part.length && (part.length >= maxRows || size + s.length > maxChars)) {
      out.push(`[${part.join(",")}]`);
      part = [];
      size = 0;
    }
    part.push(s);
    size += s.length + 1;
  }
  if (part.length) out.push(`[${part.join(",")}]`);
  return out;
}
