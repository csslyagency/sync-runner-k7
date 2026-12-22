import { db, parseJson } from "../db";
import { tenantBag } from "../tenant";
import { classify, fingerprint, fit, FREELANCE_CLASSES, freshness, riskFlags, type Freshness, type OpportunityClass } from "./classify";
import type { Budget, Found } from "./fetch";
import { getBusinessProfile } from "./profile";

/**
 * A Freelance & Contractor workspace's opportunities, in its own database. The table is made the
 * first time a freelance workspace uses it, so Regular Jobs databases never get it. One row per
 * listing; the same role from another source is kept once, with every source's link.
 */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS opportunities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  url TEXT NOT NULL,
  apply_url TEXT,
  title TEXT NOT NULL,
  client TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  posted_at TEXT,
  expires_at TEXT,
  employment TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  location TEXT NOT NULL DEFAULT '',
  budget TEXT,
  class TEXT NOT NULL,
  confidence REAL NOT NULL,
  reason TEXT NOT NULL,
  flags TEXT NOT NULL DEFAULT '[]',
  score INTEGER,
  score_why TEXT NOT NULL DEFAULT '[]',
  fingerprint TEXT NOT NULL,
  also_on TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'saved', 'dismissed', 'applied')),
  first_seen_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (source, external_id)
);
CREATE INDEX IF NOT EXISTS opportunities_list ON opportunities (status, posted_at);
CREATE INDEX IF NOT EXISTS opportunities_fingerprint ON opportunities (fingerprint);
`;

type Bag = { __flOppReady?: boolean };
function conn() {
  const c = db();
  const bag = tenantBag<Bag>();
  if (!bag.__flOppReady) {
    c.exec(SCHEMA);
    bag.__flOppReady = true;
  }
  return c;
}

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
  freshness: freshness(r.posted_at),
});

/** Listings older than this aren't kept (unless you saved or applied to them). */
export const KEEP_DAYS = 30;

/**
 * Takes what the sources returned: only the kinds of work this workspace collects, not expired,
 * not older than KEEP_DAYS; new ones added, ones it has already updated, repeats from another
 * source noted on the first. Returns how many were new.
 */
export function takeFound(found: Found[], at = Date.now()): { added: number; updated: number; repeats: number; skipped: number } {
  const c = conn();
  const profile = getBusinessProfile();
  const now = new Date(at).toISOString();
  const oldest = at - KEEP_DAYS * 86_400_000;
  let added = 0;
  let updated = 0;
  let repeats = 0;
  let skipped = 0;
  const known = c.prepare("SELECT id FROM opportunities WHERE source = ? AND external_id = ?");
  const sameRole = c.prepare("SELECT id, source, also_on FROM opportunities WHERE fingerprint = ? AND source <> ? ORDER BY id LIMIT 1");
  const insert = c.prepare(
    `INSERT INTO opportunities (source, external_id, url, apply_url, title, client, description, posted_at, expires_at, employment, tags, location, budget, class, confidence, reason, flags, score, score_why, fingerprint, first_seen_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const refresh = c.prepare("UPDATE opportunities SET expires_at = ?, updated_at = ? WHERE id = ?");
  const note = c.prepare("UPDATE opportunities SET also_on = ?, updated_at = ? WHERE id = ?");
  for (const f of found) {
    const posted = Date.parse(f.postedAt ?? "");
    const expires = Date.parse(f.expiresAt ?? "");
    const k = classify(f);
    if (!FREELANCE_CLASSES.includes(k.cls) || (Number.isFinite(posted) && posted < oldest) || (Number.isFinite(expires) && expires < at)) {
      skipped++;
      continue;
    }
    const had = known.get(f.source, f.externalId) as { id: number } | undefined;
    if (had) {
      refresh.run(f.expiresAt, now, had.id);
      updated++;
      continue;
    }
    const fp = fingerprint(f);
    const twin = fp.replace(/\|/g, "").trim() ? (sameRole.get(fp, f.source) as { id: number; source: string; also_on: string } | undefined) : undefined;
    if (twin) {
      const also = parseJson<{ source: string; url: string }[]>(twin.also_on, []);
      if (!also.some((a) => a.url === f.url)) note.run(JSON.stringify([...also, { source: f.source, url: f.url }].slice(0, 8)), now, twin.id);
      repeats++;
      continue;
    }
    const s = fit(f, profile);
    insert.run(
      f.source,
      f.externalId,
      f.url,
      f.applyUrl,
      f.title,
      f.client,
      f.text,
      f.postedAt,
      f.expiresAt,
      f.employment,
      JSON.stringify(f.tags),
      f.location,
      f.budget ? JSON.stringify(f.budget) : null,
      k.cls,
      k.confidence,
      k.reason,
      JSON.stringify(riskFlags(f)),
      s.score,
      JSON.stringify(s.why),
      fp,
      now,
      now,
    );
    added++;
  }
  // expired and old listings go, unless they're yours
  c.prepare("DELETE FROM opportunities WHERE status IN ('new', 'dismissed') AND ((expires_at IS NOT NULL AND expires_at < ?) OR COALESCE(posted_at, first_seen_at) < ?)").run(
    now,
    new Date(oldest).toISOString(),
  );
  return { added, updated, repeats, skipped };
}

/** Ranks everything again after the business profile changed. */
export function rescoreOpportunities(): number {
  const c = conn();
  const profile = getBusinessProfile();
  const rows = c.prepare("SELECT id, title, description, tags FROM opportunities WHERE status <> 'dismissed'").all() as { id: number; title: string; description: string; tags: string }[];
  const set = c.prepare("UPDATE opportunities SET score = ?, score_why = ? WHERE id = ?");
  for (const r of rows) {
    const s = fit({ title: r.title, text: r.description, tags: parseJson<string[]>(r.tags, []) }, profile);
    set.run(s.score, JSON.stringify(s.why), r.id);
  }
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
