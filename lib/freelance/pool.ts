import { jsonChunks, jsonRows } from "../batch";
import type { Found } from "./fetch";
import { contentHash, earliestPosted, expiryMoved, keyOf, prepareOne, tidyFound, type ListingKey, type Prepared } from "./prepare";

/**
 * The shared pool of public freelance listings, one row per listing, next to the job catalogue
 * (never in anyone's own database, and nothing personal is in it).
 *
 * Every source is read once for everybody. What it returned is compared with the pool here, once,
 * and only listings that are new, changed, extended or taken down get a new `seq`. Each workspace
 * remembers the last seq it was given (workspace_feeds in the accounts database), so a run gives it
 * just what changed since, a workspace whose database didn't answer catches up next time, and a new
 * workspace starts with everything that's open instead of waiting for each source's next read.
 */

/** What the pool needs of a database: libsql's synchronous API, local or remote. */
export interface PoolConn {
  exec(sql: string): unknown;
  prepare(sql: string): { all(...args: unknown[]): unknown[]; get(...args: unknown[]): unknown; run(...args: unknown[]): { changes: number } };
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS freelance_pool (
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  hash TEXT NOT NULL,
  payload TEXT NOT NULL,
  posted_at TEXT,
  expires_at TEXT,
  closed_at TEXT,
  first_seen_at TEXT NOT NULL,
  seq INTEGER NOT NULL,
  PRIMARY KEY (source, external_id)
);
CREATE INDEX IF NOT EXISTS freelance_pool_seq ON freelance_pool (seq);
`;

export function preparePool(c: PoolConn): void {
  c.exec(SCHEMA);
}

/** Listings leave the pool two days after workspaces drop them (lib/freelance/store.ts, KEEP_DAYS). */
export const POOL_DAYS = 32;

export interface SourceRead {
  source: string;
  found: Found[];
  /** how many the source gave, when what's nobody's here was dropped before this */
  seen?: number;
  /** ids the source itself says are closed; a listing that's only missing from a read may just be further down */
  closed?: string[];
}
export interface Poured {
  /** listings in this read */
  read: number;
  added: number;
  changed: number;
  closed: number;
}

interface PoolRow {
  source: string;
  external_id: string;
  hash: string;
  posted_at: string | null;
  expires_at: string | null;
  closed_at: string | null;
}

const POUR = `INSERT INTO freelance_pool (source, external_id, hash, payload, posted_at, expires_at, closed_at, first_seen_at, seq)
SELECT v->>'source', v->>'external_id', v->>'hash', v->>'payload', v->>'posted_at', v->>'expires_at', NULL, ?, ? FROM (SELECT value AS v FROM json_each(?)) WHERE true
ON CONFLICT (source, external_id) DO UPDATE SET hash = excluded.hash, payload = excluded.payload, posted_at = excluded.posted_at, expires_at = excluded.expires_at, closed_at = NULL, seq = excluded.seq`;
const MOVE = `UPDATE freelance_pool SET posted_at = j.v->>'posted_at', expires_at = j.v->>'expires_at', closed_at = NULL, seq = ?
FROM (SELECT value AS v FROM json_each(?)) AS j WHERE freelance_pool.source = j.v->>'source' AND freelance_pool.external_id = j.v->>'external_id'`;
const CLOSE = `UPDATE freelance_pool SET closed_at = ?, seq = ? FROM (SELECT value AS v FROM json_each(?)) AS j
WHERE freelance_pool.source = j.v->>0 AND freelance_pool.external_id = j.v->>1`;

/** Puts what the sources returned into the pool; `seq` marks everything this run changed. */
export function pourIn(c: PoolConn, reads: SourceRead[], seq: number, at = Date.now()): Map<string, Poured> {
  const out = new Map<string, Poured>();
  if (!reads.length) return out;
  const rows = c.prepare("SELECT source, external_id, hash, posted_at, expires_at, closed_at FROM freelance_pool WHERE source IN (SELECT value FROM json_each(?))").all(jsonRows(reads.map((r) => r.source))) as PoolRow[];
  const have = new Map(rows.map((r) => [keyOf({ source: r.source, externalId: r.external_id }), r]));
  const pour: Record<string, unknown>[] = [];
  const move: Record<string, unknown>[] = [];
  const gone: [string, string][] = [];
  for (const read of reads) {
    const n: Poured = { read: read.seen ?? read.found.length, added: 0, changed: 0, closed: 0 };
    out.set(read.source, n);
    const seen = new Set<string>();
    for (const raw of read.found) {
      const f = tidyFound(raw);
      const hash = contentHash(f);
      const key = keyOf(f);
      if (seen.has(key)) continue;
      seen.add(key);
      const had = have.get(key);
      const { expiresAt, postedAt, ...said } = f;
      const posted = earliestPosted(had?.posted_at ?? null, postedAt);
      const row = { source: f.source, external_id: f.externalId, posted_at: posted, expires_at: expiresAt };
      if (!had || had.hash !== hash) {
        pour.push({ ...row, hash, payload: JSON.stringify(said) });
        if (had) n.changed++;
        else n.added++;
      } else if (had.closed_at !== null || posted !== had.posted_at || expiryMoved(had.expires_at, expiresAt)) {
        move.push(row);
        n.changed++;
      }
    }
    for (const id of read.closed ?? []) {
      const had = have.get(keyOf({ source: read.source, externalId: id }));
      if (had && had.closed_at === null && !seen.has(keyOf({ source: read.source, externalId: id }))) {
        gone.push([read.source, id]);
        n.closed++;
      }
    }
  }
  const now = new Date(at).toISOString();
  for (const part of jsonChunks(pour)) c.prepare(POUR).run(now, seq, part);
  for (const part of jsonChunks(move, { maxRows: 2000 })) c.prepare(MOVE).run(seq, part);
  for (const part of jsonChunks(gone, { maxRows: 2000 })) c.prepare(CLOSE).run(now, seq, part);
  return out;
}

export interface Delivery {
  items: Prepared[];
  closed: ListingKey[];
  /** the workspace's cursor once it has taken this */
  upTo: number;
}

/** Everything that changed after `cursor` (0: everything open), ready for a workspace. */
export function drawSince(c: PoolConn, cursor: number): Delivery {
  const rows = c.prepare(`SELECT payload, posted_at, expires_at, closed_at, seq, source, external_id FROM freelance_pool WHERE seq > ?${cursor === 0 ? " AND closed_at IS NULL" : ""} ORDER BY seq`).all(cursor) as (PoolRow & { payload: string; seq: number })[];
  const items: Prepared[] = [];
  const closed: ListingKey[] = [];
  let upTo = cursor;
  for (const r of rows) {
    upTo = Math.max(upTo, r.seq);
    if (r.closed_at !== null) closed.push({ source: r.source, externalId: r.external_id });
    else items.push(prepareOne({ ...(JSON.parse(r.payload) as Omit<Found, "postedAt" | "expiresAt">), postedAt: r.posted_at, expiresAt: r.expires_at }));
  }
  return { items, closed, upTo };
}

/** The newest change in the pool: a workspace whose cursor is here has nothing to take. */
export function newestSeq(c: PoolConn): number {
  return Number((c.prepare("SELECT MAX(seq) AS n FROM freelance_pool").get() as { n: number | null } | undefined)?.n ?? 0);
}

/** Drops what no workspace shows any more. Once a day is plenty. */
export function tidyPool(c: PoolConn, at = Date.now()): number {
  const cut = new Date(at - POOL_DAYS * 86_400_000).toISOString();
  const passed = new Date(at - 2 * 86_400_000).toISOString();
  return c.prepare("DELETE FROM freelance_pool WHERE COALESCE(posted_at, first_seen_at) < ? OR expires_at < ? OR closed_at < ?").run(cut, passed, passed).changes;
}
