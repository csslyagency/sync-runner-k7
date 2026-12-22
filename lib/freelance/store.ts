import { jsonChunks, jsonRows } from "../batch";
import { parseJson } from "../db";
import { fit, FREELANCE_CLASSES, freshness, type Freshness, type OpportunityClass } from "./classify";
import type { Budget, Found } from "./fetch";
import { earliestPosted, expiryMoved, keyOf, placesDiffer, prepareFound, type ListingKey, type Prepared } from "./prepare";
import { getBusinessProfile } from "./profile";
import { freelanceDb } from "./schema";

/**
 * A Freelance & Contractor workspace's opportunities, in its own database (lib/freelance/schema.ts:
 * made only in freelance databases). One row per listing; the same role from another source is
 * kept once, with every source's link.
 */

const conn = freelanceDb;

export type OpportunityStatus = "new" | "saved" | "dismissed" | "applied";

export interface Opportunity {
  id: number;
  source: string;
  url: string;
  applyUrl: string | null;
  title: string;
  client: string;
  description: string;
  postedAt: string | null;
  expiresAt: string | null;
  employment: string;
  tags: string[];
  location: string;
  budget: Budget | null;
  cls: OpportunityClass;
  confidence: number;
  reason: string;
  flags: string[];
  score: number | null;
  scoreWhy: string[];
  alsoOn: { source: string; url: string }[];
  status: OpportunityStatus;
  firstSeenAt: string;
  /** when its source took it down, if it did */
  closedAt: string | null;
  freshness: Freshness;
}

interface Row {
  id: number;
  source: string;
  url: string;
  apply_url: string | null;
  title: string;
  client: string;
  description: string;
  posted_at: string | null;
  expires_at: string | null;
  employment: string;
  tags: string;
  location: string;
  budget: string | null;
  class: OpportunityClass;
  confidence: number;
  reason: string;
  flags: string;
  score: number | null;
  score_why: string;
  also_on: string;
  status: OpportunityStatus;
  first_seen_at: string;
  closed_at: string | null;
}

const fromRow = (r: Row): Opportunity => ({
  id: r.id,
  source: r.source,
  url: r.url,
  applyUrl: r.apply_url,
  title: r.title,
  client: r.client,
  description: r.description,
  postedAt: r.posted_at,
  expiresAt: r.expires_at,
  employment: r.employment,
  tags: parseJson<string[]>(r.tags, []),
  location: r.location,
  budget: parseJson<Budget | null>(r.budget, null),
  cls: r.class,
  confidence: r.confidence,
  reason: r.reason,
  flags: parseJson<string[]>(r.flags, []),
  score: r.score,
  scoreWhy: parseJson<string[]>(r.score_why, []),
  alsoOn: parseJson<{ source: string; url: string }[]>(r.also_on, []),
  status: r.status,
  firstSeenAt: r.first_seen_at,
  closedAt: r.closed_at,
  freshness: freshness(r.posted_at),
});

/** Listings older than this aren't kept (unless you saved or applied to them). */
export const KEEP_DAYS = 30;

/** What a delivery of listings did in this workspace. */
export interface Taken {
  /** new here */
  added: number;
  /** already here, and the listing itself changed (its text, pay, links or dates) */
  updated: number;
  /** already here and the same: nothing was written */
  unchanged: number;
  /** the same opening from another source: noted on the first */
  repeats: number;
  /** not the kind of work this workspace collects, expired or too old */
  skipped: number;
  /** taken down by its source */
  closed: number;
}

interface Known {
  id: number;
  source: string;
  external_id: string;
  fingerprint: string;
  link_key: string | null;
  location: string;
  posted_at: string | null;
  expires_at: string | null;
  closed_at: string | null;
  status: OpportunityStatus;
  content_hash: string | null;
  also_on: string;
}

const KNOWN = "o.id, o.source, o.external_id, o.fingerprint, o.link_key, o.location, o.posted_at, o.expires_at, o.closed_at, o.status, o.content_hash, o.also_on";
// the keys come first and each is looked up by index, so the reads grow with the delivery, not with the workspace
const FIND = `SELECT ${KNOWN} FROM json_each(?) AS k CROSS JOIN opportunities AS o WHERE o.source = k.value->>0 AND o.external_id = k.value->>1
UNION ALL SELECT ${KNOWN} FROM json_each(?) AS k CROSS JOIN opportunities AS o WHERE o.fingerprint = k.value
UNION ALL SELECT ${KNOWN} FROM json_each(?) AS k CROSS JOIN opportunities AS o WHERE o.link_key = k.value`;

const FIELDS = ["source", "external_id", "url", "apply_url", "title", "client", "description", "posted_at", "expires_at", "employment", "tags", "location", "budget", "class", "confidence", "reason", "flags", "score", "score_why", "fingerprint", "link_key", "content_hash", "also_on"] as const;
const ADD = `INSERT INTO opportunities (${FIELDS.join(", ")}, first_seen_at, updated_at)
SELECT ${FIELDS.map((f) => `v->>'${f}'`).join(", ")}, ?, ? FROM (SELECT value AS v FROM json_each(?)) WHERE true
ON CONFLICT (source, external_id) DO NOTHING`;

const CONTENT = FIELDS.filter((f) => f !== "source" && f !== "external_id" && f !== "also_on");
const REWRITE = `UPDATE opportunities SET ${CONTENT.map((f) => `${f} = j.v->>'${f}'`).join(", ")}, closed_at = NULL, updated_at = ?
FROM (SELECT value AS v FROM json_each(?)) AS j WHERE opportunities.id = j.v->>'id'`;
const DATES = `UPDATE opportunities SET posted_at = j.v->>'posted_at', expires_at = j.v->>'expires_at', closed_at = NULL
FROM (SELECT value AS v FROM json_each(?)) AS j WHERE opportunities.id = j.v->>'id'`;
const ALSO = `UPDATE opportunities SET also_on = j.v->>'also_on', updated_at = ? FROM (SELECT value AS v FROM json_each(?)) AS j WHERE opportunities.id = j.v->>'id'`;
const CLOSE = `UPDATE opportunities SET closed_at = ?, expires_at = ? FROM (SELECT value AS v FROM json_each(?)) AS j
WHERE opportunities.source = j.v->>0 AND opportunities.external_id = j.v->>1 AND opportunities.closed_at IS NULL`;
// each branch has its index: only the rows that go are read. A dismissed one stays (hidden) until it's
// old, so a source that still lists it can't bring it back.
const TIDY = `DELETE FROM opportunities WHERE id IN (
  SELECT id FROM opportunities WHERE status = 'new' AND expires_at IS NOT NULL AND expires_at < ?
  UNION SELECT id FROM opportunities WHERE status IN ('new', 'dismissed') AND posted_at < ?
  UNION SELECT id FROM opportunities WHERE status IN ('new', 'dismissed') AND posted_at IS NULL AND first_seen_at < ?)`;

/** Listings looked up in one request. */
const FIND_AT_ONCE = 1000;

function findKnown(c: ReturnType<typeof conn>, items: Prepared[]): Known[] {
  const byId = new Map<number, Known>();
  for (let i = 0; i < items.length; i += FIND_AT_ONCE) {
    const part = items.slice(i, i + FIND_AT_ONCE);
    const rows = c.prepare(FIND).all(
      jsonRows(part.map((p) => [p.f.source, p.f.externalId])),
      jsonRows([...new Set(part.map((p) => p.fingerprint).filter(meaningful))]),
      jsonRows([...new Set(part.map((p) => p.linkKey).filter((k) => k !== null))]),
    ) as Known[];
    for (const r of rows) byId.set(r.id, r);
  }
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/** A fingerprint with a client or a title in it. */
const meaningful = (fp: string) => fp.replace(/\|/g, "").trim() !== "";

type Link = { source: string; url: string };
/** An opening that's here or about to be, for spotting the same one from another source. */
interface Opening {
  source: string;
  location: string;
  also: Link[];
  /** its row, when it has one already */
  id: number | null;
}

/**
 * Takes a delivery of listings into this workspace: only the kinds of work it collects, not expired,
 * not older than KEEP_DAYS. New ones are added; ones it has are written again only when the listing
 * changed (what you saved, applied to or dismissed stays yours); the same opening from another
 * source is noted on the first; ones their source took down are closed. A handful of requests
 * whatever the number of listings, and safe to run again: a second time changes nothing.
 */
export function takePrepared(items: Prepared[], { at = Date.now(), closed = [] }: { at?: number; closed?: ListingKey[] } = {}): Taken {
  const c = conn();
  const profile = getBusinessProfile();
  const now = new Date(at).toISOString();
  const past = new Date(at - 1).toISOString();
  const oldest = at - KEEP_DAYS * 86_400_000;
  const t: Taken = { added: 0, updated: 0, unchanged: 0, repeats: 0, skipped: 0, closed: 0 };

  const known = items.length ? findKnown(c, items) : [];
  const byKey = new Map(known.map((k) => [keyOf({ source: k.source, externalId: k.external_id }), k]));
  const openings = new Map<string, Opening[]>();
  const remember = (o: Opening, ...keys: (string | null)[]) => {
    for (const k of keys) if (k) (openings.get(k) ?? openings.set(k, []).get(k)!).push(o);
  };
  const fpKey = (fp: string) => (meaningful(fp) ? `f:${fp}` : null);
  const linkKey = (l: string | null) => (l ? `l:${l}` : null);
  for (const k of known) remember({ source: k.source, location: k.location, also: parseJson<Link[]>(k.also_on, []), id: k.id }, fpKey(k.fingerprint), linkKey(k.link_key));

  const add: { row: Record<string, unknown>; o: Opening }[] = [];
  const rewrite: Record<string, unknown>[] = [];
  const dates: Record<string, unknown>[] = [];
  const noted = new Set<Opening>();
  for (const p of items) {
    const { f } = p;
    const posted = Date.parse(f.postedAt ?? "");
    const expires = Date.parse(f.expiresAt ?? "");
    const wanted = FREELANCE_CLASSES.includes(p.cls) && !(Number.isFinite(posted) && posted < oldest) && !(Number.isFinite(expires) && expires < at);
    const had = byKey.get(keyOf(f));
    if (!had && !wanted) {
      t.skipped++;
      continue;
    }
    const content = () => {
      const s = fit(f, profile);
      return {
        url: f.url,
        apply_url: f.applyUrl,
        title: f.title,
        client: f.client,
        description: f.text,
        employment: f.employment,
        tags: JSON.stringify(f.tags),
        location: f.location,
        budget: f.budget ? JSON.stringify(f.budget) : null,
        class: p.cls,
        confidence: p.confidence,
        reason: p.reason,
        flags: JSON.stringify(p.flags),
        score: s.score,
        score_why: JSON.stringify(s.why),
        fingerprint: p.fingerprint,
        link_key: p.linkKey,
        content_hash: p.hash,
      };
    };
    if (had) {
      const postedAt = earliestPosted(had.posted_at, f.postedAt);
      // a new one that turned out not to be this kind of work after all goes; yours stays, whatever it says now
      const expiresAt = !wanted && had.status === "new" ? past : f.expiresAt;
      const moved = postedAt !== had.posted_at || expiryMoved(had.expires_at, expiresAt) || had.closed_at !== null;
      // what you applied to stays as it was when you did; what you dismissed needs no upkeep
      if (had.content_hash !== p.hash && (had.status === "new" || had.status === "saved")) {
        rewrite.push({ id: had.id, posted_at: postedAt, expires_at: expiresAt, ...content() });
        t.updated++;
      } else if (moved && had.status !== "dismissed") {
        dates.push({ id: had.id, posted_at: postedAt, expires_at: expiresAt });
        t.updated++;
      } else t.unchanged++;
      continue;
    }
    const same = [...(openings.get(fpKey(p.fingerprint) ?? "") ?? []), ...(openings.get(linkKey(p.linkKey) ?? "") ?? [])].find((o) => o.source !== f.source && !placesDiffer(o.location, f.location));
    if (same) {
      if (!same.also.some((x) => x.url === f.url) && same.also.length < 8) {
        same.also.push({ source: f.source, url: f.url });
        noted.add(same);
      }
      t.repeats++;
      continue;
    }
    const o: Opening = { source: f.source, location: f.location, also: [], id: null };
    remember(o, fpKey(p.fingerprint), linkKey(p.linkKey));
    add.push({ row: { source: f.source, external_id: f.externalId, posted_at: f.postedAt, expires_at: f.expiresAt, ...content() }, o });
  }

  for (const part of jsonChunks(add.map(({ row, o }) => ({ ...row, also_on: JSON.stringify(o.also) })))) t.added += c.prepare(ADD).run(now, now, part).changes;
  // one that arrived meanwhile from another run was already here
  t.unchanged += add.length - t.added;
  for (const part of jsonChunks(rewrite)) c.prepare(REWRITE).run(now, part);
  for (const part of jsonChunks(dates)) c.prepare(DATES).run(part);
  for (const part of jsonChunks([...noted].filter((o) => o.id !== null).map((o) => ({ id: o.id, also_on: JSON.stringify(o.also) })))) c.prepare(ALSO).run(now, part);
  // taken down: a new one goes with the tidying below, yours stays and says so
  for (const part of jsonChunks(closed.map((k) => [k.source, k.externalId]))) t.closed += c.prepare(CLOSE).run(now, past, part).changes;
  const cut = new Date(oldest).toISOString();
  c.prepare(TIDY).run(now, cut, cut);
  return t;
}

/** Takes listings straight from a source (this workspace's own Google for Jobs searches). */
export const takeFound = (found: Found[], at = Date.now()): Taken => takePrepared(prepareFound(found), { at });

/** Ranks everything again after the business profile changed; only scores that differ are written. */
export function rescoreOpportunities(): number {
  const c = conn();
  const profile = getBusinessProfile();
  const rows = c.prepare("SELECT id, title, description, tags, score, score_why FROM opportunities WHERE status <> 'dismissed'").all() as { id: number; title: string; description: string; tags: string; score: number | null; score_why: string }[];
  const changed = rows.flatMap((r) => {
    const s = fit({ title: r.title, text: r.description, tags: parseJson<string[]>(r.tags, []) }, profile);
    const why = JSON.stringify(s.why);
    return s.score === r.score && why === r.score_why ? [] : [{ id: r.id, score: s.score, score_why: why }];
  });
  for (const part of jsonChunks(changed, { maxRows: 2000 }))
    c.prepare("UPDATE opportunities SET score = j.v->>'score', score_why = j.v->>'score_why' FROM (SELECT value AS v FROM json_each(?)) AS j WHERE opportunities.id = j.v->>'id'").run(part);
  return rows.length;
}

export interface OpportunityFilter {
  view: "open" | "saved" | "dismissed" | "applied";
  cls: OpportunityClass | "";
  source: string;
  /** "fresh": posted within 72 hours (or time unknown); "all": up to KEEP_DAYS */
  age: "fresh" | "all";
  page: number;
}
export const PAGE_SIZE = 30;

export function listOpportunities(f: OpportunityFilter): { rows: Opportunity[]; total: number } {
  const c = conn();
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (f.view === "open") where.push("status = 'new'");
  else {
    where.push("status = ?");
    args.push(f.view);
  }
  if (f.cls) {
    where.push("class = ?");
    args.push(f.cls);
  }
  if (f.source) {
    where.push("source = ?");
    args.push(f.source);
  }
  if (f.age === "fresh" && f.view === "open") {
    where.push("(posted_at IS NULL OR posted_at >= ?)");
    args.push(new Date(Date.now() - 72 * 3_600_000).toISOString());
  }
  const sql = where.join(" AND ");
  const total = (c.prepare(`SELECT COUNT(*) AS n FROM opportunities WHERE ${sql}`).get(...args) as { n: number }).n;
  const rows = c
    .prepare(`SELECT * FROM opportunities WHERE ${sql} ORDER BY COALESCE(score, -1) DESC, COALESCE(posted_at, first_seen_at) DESC, id DESC LIMIT ? OFFSET ?`)
    .all(...args, PAGE_SIZE, Math.max(0, f.page - 1) * PAGE_SIZE) as Row[];
  return { rows: rows.map(fromRow), total };
}

export function setOpportunityStatus(id: number, status: OpportunityStatus): void {
  conn().prepare("UPDATE opportunities SET status = ?, updated_at = ? WHERE id = ?").run(status, new Date().toISOString(), id);
}

/** For the Overview: what's there, by kind and status. */
export function opportunityCounts(): { open: number; fresh: number; saved: number; applied: number; byClass: Record<string, number>; bySource: Record<string, number>; lastFound: string | null } {
  const c = conn();
  const since = new Date(Date.now() - 72 * 3_600_000).toISOString();
  const r = c
    .prepare(
      `SELECT SUM(status = 'new') AS open, SUM(status = 'new' AND (posted_at IS NULL OR posted_at >= ?)) AS fresh, SUM(status = 'saved') AS saved, SUM(status = 'applied') AS applied, MAX(first_seen_at) AS last FROM opportunities`,
    )
    .get(since) as { open: number | null; fresh: number | null; saved: number | null; applied: number | null; last: string | null };
  const byClass = Object.fromEntries((c.prepare("SELECT class, COUNT(*) AS n FROM opportunities WHERE status = 'new' GROUP BY class").all() as { class: string; n: number }[]).map((x) => [x.class, x.n]));
  const bySource = Object.fromEntries((c.prepare("SELECT source, COUNT(*) AS n FROM opportunities WHERE status = 'new' GROUP BY source").all() as { source: string; n: number }[]).map((x) => [x.source, x.n]));
  return { open: r.open ?? 0, fresh: r.fresh ?? 0, saved: r.saved ?? 0, applied: r.applied ?? 0, byClass, bySource, lastFound: r.last };
}

export function getOpportunity(id: number): Opportunity | null {
  const r = conn().prepare("SELECT * FROM opportunities WHERE id = ?").get(id) as Row | undefined;
  return r ? fromRow(r) : null;
}
