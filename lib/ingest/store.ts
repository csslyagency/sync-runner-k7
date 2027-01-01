import { tidyPosted } from "../bands";
import { db, now } from "../db";
import type { EmailStatus, JobSource } from "../types";
import { companyKey, wellFormed } from "../text";

export interface CompanyInput {
  name: string;
  website?: string | null;
  domain?: string | null;
  one_liner?: string | null;
  description?: string | null;
  location?: string | null;
  country?: string | null;
  team_size?: number | null;
  batch?: string | null;
  tags?: string | null;
  yc_slug?: string | null;
  regions?: string | null;
  funded_at?: string | null;
  funding?: string | null;
  funding_url?: string | null;
}

/** Every string that reaches the database is valid UTF-8 (no half emoji from scraped text). */
function cleanStrings<T extends object>(o: T): T {
  const out = { ...o } as Record<string, unknown>;
  for (const [k, v] of Object.entries(out)) out[k] = Array.isArray(v) ? v.map(wellFormed) : wellFormed(v);
  return out as T;
}

/** Names that stealth or anonymous posts use; never merge two companies on these. */
const GENERIC_NAMES = /^(confidential|stealth|stealth startup|stealth mode|stealth company|undisclosed|tbd|n\/a|-)$/i;

function sameName(name: string): { id: number } | undefined {
  const n = name.trim().toLowerCase();
  if (!n || GENERIC_NAMES.test(n)) return undefined;
  return db().prepare("SELECT id FROM companies WHERE lower(trim(name)) = ? ORDER BY (domain IS NULL), id LIMIT 1").get(n) as { id: number } | undefined;
}

/** Inserts a company, or fills in fields we did not know yet. Returns its id. */
export function upsertCompany(input: CompanyInput): number {
  const id = upsertCompanyRow(input);
  if (input.funded_at)
    db()
      .prepare("UPDATE companies SET funded_at = ?, funding = ?, funding_url = ? WHERE id = ? AND (funded_at IS NULL OR funded_at < ?)")
      .run(input.funded_at, input.funding ?? null, input.funding_url ?? null, id, input.funded_at);
  return id;
}

function upsertCompanyRow(input: CompanyInput): number {
  const c = cleanStrings(input);
  const conn = db();
  const key = companyKey(c.name, c.domain ?? null);
  const existing =
    (conn.prepare("SELECT id FROM companies WHERE key = ?").get(key) as { id: number } | undefined) ??
    (c.yc_slug ? (conn.prepare("SELECT id FROM companies WHERE yc_slug = ?").get(c.yc_slug) as { id: number } | undefined) : undefined) ??
    sameName(c.name); // the same startup posting in two monthly threads, or on HN and YC
  const t = now();
  if (existing) {
    conn
      .prepare(
        `UPDATE companies SET
           website = COALESCE(website, @website), domain = COALESCE(domain, @domain),
           one_liner = COALESCE(@one_liner, one_liner), description = COALESCE(@description, description),
           location = COALESCE(@location, location), country = COALESCE(@country, country),
           team_size = COALESCE(@team_size, team_size), batch = COALESCE(@batch, batch),
           tags = COALESCE(@tags, tags), yc_slug = COALESCE(@yc_slug, yc_slug), regions = COALESCE(@regions, regions), updated_at = @t
         WHERE id = @id`,
      )
      .run({ ...blank(c), id: existing.id, t });
    return existing.id;
  }
  return Number(
    (
      conn
        .prepare(
          `INSERT INTO companies (key, name, website, domain, one_liner, description, location, country, team_size, batch, tags, yc_slug, regions, created_at, updated_at)
           VALUES (@key, @name, @website, @domain, @one_liner, @description, @location, @country, @team_size, @batch, @tags, @yc_slug, @regions, @t, @t) RETURNING id`,
        )
        .get({ ...blank(c), key, name: c.name, t }) as { id: number }
    ).id,
  );
}

/** Folds companies with the same (non-generic) name into one, keeping jobs, people and drafts. */
export function mergeDuplicateCompanies(): number {
  const conn = db();
  const groups = conn
    .prepare("SELECT lower(trim(name)) AS n, group_concat(id) AS ids FROM companies GROUP BY n HAVING COUNT(*) > 1")
    .all() as { n: string; ids: string }[];
  let merged = 0;
  const tx = conn.transaction(() => {
    for (const g of groups) {
      if (GENERIC_NAMES.test(g.n)) continue;
      const rows = g.ids
        .split(",")
        .map(Number)
        .map((id) => conn.prepare("SELECT * FROM companies WHERE id = ?").get(id) as Record<string, unknown> & { id: number; domain: string | null });
      rows.sort((a, b) => Number(a.domain === null) - Number(b.domain === null) || a.id - b.id);
      const [keep, ...rest] = rows;
      for (const r of rest) {
        for (const col of ["website", "domain", "one_liner", "description", "location", "country", "team_size", "batch", "tags", "yc_slug", "regions"]) {
          if (keep[col] === null && r[col] !== null) {
            conn.prepare(`UPDATE companies SET ${col} = ? WHERE id = ?`).run(r[col] as string | number, keep.id);
            keep[col] = r[col];
          }
        }
        conn.prepare("UPDATE jobs SET company_id = ? WHERE company_id = ?").run(keep.id, r.id);
        conn.prepare("UPDATE drafts SET company_id = ? WHERE company_id = ?").run(keep.id, r.id);
        // people: move unless the keeper already has someone with that name
        conn
          .prepare("DELETE FROM people WHERE company_id = ? AND full_name IN (SELECT full_name FROM people WHERE company_id = ?)")
          .run(r.id, keep.id);
        conn.prepare("UPDATE people SET company_id = ? WHERE company_id = ?").run(keep.id, r.id);
        if (r.status === "skipped" || keep.status === "skipped") {
          // a skip on either record wins only if neither has a draft
          const hasDraft = conn.prepare("SELECT 1 FROM drafts WHERE company_id = ?").get(keep.id);
          if (!hasDraft) conn.prepare("UPDATE companies SET status = 'skipped' WHERE id = ?").run(keep.id);
        }
        conn.prepare("DELETE FROM companies WHERE id = ?").run(r.id);
        merged++;
      }
    }
  });
  tx();
  return merged;
}

/**
 * Marks postings as closed when their source no longer lists them.
 * `scope` limits it to what was actually re-read (one YC company, one job board, one source);
 * `postedAfter` to the part of a long list that was: older roles have only moved further down it.
 */
export function closeUnseen(scope: { source?: string; board?: string; boardPrefix?: string; companyId?: number; postedAfter?: string }, since: string): number {
  const where: string[] = ["closed_at IS NULL", "(last_seen_at IS NULL OR last_seen_at < @since)"];
  if (scope.source) where.push("source = @source");
  if (scope.board) where.push("board = @board");
  if (scope.boardPrefix) where.push("board LIKE @prefix");
  if (scope.companyId) where.push("company_id = @companyId");
  if (scope.postedAfter) where.push("posted_at > @postedAfter");
  return db()
    .prepare(`UPDATE jobs SET closed_at = @now WHERE ${where.join(" AND ")}`)
    .run({ since, now: now(), source: scope.source ?? null, board: scope.board ?? null, prefix: `${scope.boardPrefix ?? ""}%`, companyId: scope.companyId ?? null, postedAfter: scope.postedAfter ?? null }).changes;
}

/** Remembers when a slug / board / site was last read, so daily refreshes stay quick and polite. */
export function lastChecked(source: string, key: string): { checked_at: string; ok: number; note: string | null } | undefined {
  return db().prepare("SELECT checked_at, ok, note FROM source_checks WHERE source = ? AND key = ?").get(source, key) as
    | { checked_at: string; ok: number; note: string | null }
    | undefined;
}

export function markChecked(source: string, key: string, ok: boolean, note: string | null = null): void {
  db()
    .prepare(
      `INSERT INTO source_checks (source, key, checked_at, ok, note) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(source, key) DO UPDATE SET checked_at = excluded.checked_at, ok = excluded.ok, note = excluded.note`,
    )
    .run(source, key, now(), ok ? 1 : 0, note);
}

/** An opening turns out to have been posted before the day its board gave: the earlier day counts. */
export function postedBefore(source: string, sourceId: string, postedAt: string): void {
  db().prepare("UPDATE jobs SET posted_at = @at WHERE source = @source AND source_id = @id AND posted_at > @at").run({ at: postedAt, source, id: sourceId });
}

export function checkedWithinDays(source: string, key: string, days: number): boolean {
  const c = lastChecked(source, key);
  return Boolean(c && Date.now() - Date.parse(c.checked_at) < days * 86_400_000);
}

function blank(c: CompanyInput) {
  return {
    website: c.website ?? null,
    domain: c.domain ?? null,
    one_liner: c.one_liner ?? null,
    description: c.description ?? null,
    location: c.location ?? null,
    country: c.country ?? null,
    team_size: c.team_size ?? null,
    batch: c.batch ?? null,
    tags: c.tags ?? null,
    yc_slug: c.yc_slug ?? null,
    regions: c.regions ?? null,
  };
}

export interface PersonInput {
  full_name: string;
  title?: string | null;
  bio?: string | null;
  linkedin_url?: string | null;
  twitter_url?: string | null;
  hn_user?: string | null;
  email?: string | null;
  email_status?: EmailStatus;
  email_source?: string | null;
  is_founder?: boolean;
}

const EMAIL_RANK: Record<EmailStatus, number> = { public: 4, verified: 3, site: 2, guess: 1, none: 0 };

export function upsertPerson(companyId: number, input: PersonInput): number {
  const p = cleanStrings(input);
  const conn = db();
  const existing = conn
    .prepare("SELECT id, email_status FROM people WHERE company_id = ? AND full_name = ?")
    .get(companyId, p.full_name) as { id: number; email_status: EmailStatus } | undefined;
  const status = p.email ? (p.email_status ?? "guess") : "none";
  if (existing) {
    const better = EMAIL_RANK[status] > EMAIL_RANK[existing.email_status];
    conn
      .prepare(
        `UPDATE people SET
           title = COALESCE(@title, title), bio = COALESCE(@bio, bio),
           linkedin_url = COALESCE(@linkedin_url, linkedin_url), twitter_url = COALESCE(@twitter_url, twitter_url),
           hn_user = COALESCE(@hn_user, hn_user),
           email = CASE WHEN @better THEN @email ELSE email END,
           email_status = CASE WHEN @better THEN @email_status ELSE email_status END,
           email_source = CASE WHEN @better THEN @email_source ELSE email_source END,
           is_founder = MAX(is_founder, @is_founder)
         WHERE id = @id`,
      )
      .run({
        id: existing.id,
        title: p.title ?? null,
        bio: p.bio ?? null,
        linkedin_url: p.linkedin_url ?? null,
        twitter_url: p.twitter_url ?? null,
        hn_user: p.hn_user ?? null,
        email: p.email ?? null,
        email_status: status,
        email_source: p.email_source ?? null,
        better: better ? 1 : 0,
        is_founder: p.is_founder ? 1 : 0,
      });
    return existing.id;
  }
  return Number(
    (conn
      .prepare(
        `INSERT INTO people (company_id, full_name, title, bio, linkedin_url, twitter_url, hn_user, email, email_status, email_source, is_founder)
         VALUES (@company_id, @full_name, @title, @bio, @linkedin_url, @twitter_url, @hn_user, @email, @email_status, @email_source, @is_founder) RETURNING id`,
      )
      .get({
        company_id: companyId,
        full_name: p.full_name,
        title: p.title ?? null,
        bio: p.bio ?? null,
        linkedin_url: p.linkedin_url ?? null,
        twitter_url: p.twitter_url ?? null,
        hn_user: p.hn_user ?? null,
        email: p.email ?? null,
        email_status: status,
        email_source: p.email_source ?? null,
        is_founder: p.is_founder ? 1 : 0,
      }) as { id: number }).id,
  );
}

export interface JobInput {
  source: JobSource;
  source_id: string;
  company_id: number;
  title?: string | null;
  location?: string | null;
  remote?: string | null;
  visa?: string | null;
  salary?: string | null;
  experience?: string | null;
  url?: string | null;
  apply_url?: string | null;
  text?: string | null;
  posted_at?: string | null;
  contact_emails?: string[];
  poster?: string | null;
  board?: string | null;
}

export function upsertJob(input: JobInput): number {
  const j = cleanStrings(input);
  const conn = db();
  const row = {
    source: j.source,
    source_id: j.source_id,
    company_id: j.company_id,
    title: j.title ?? null,
    location: j.location ?? null,
    remote: j.remote ?? null,
    visa: j.visa ?? null,
    salary: j.salary ?? null,
    experience: j.experience ?? null,
    url: j.url ?? null,
    apply_url: j.apply_url ?? null,
    text: j.text ?? null,
    posted_at: tidyPosted(j.posted_at ?? null),
    contact_emails: JSON.stringify(j.contact_emails ?? []),
    poster: j.poster ?? null,
    board: j.board ?? null,
    t: now(),
  };
  conn
    .prepare(
      `INSERT INTO jobs (source, source_id, company_id, title, location, remote, visa, salary, experience, url, apply_url, text, posted_at, contact_emails, poster, board, last_seen_at, created_at)
       VALUES (@source, @source_id, @company_id, @title, @location, @remote, @visa, @salary, @experience, @url, @apply_url, @text, @posted_at, @contact_emails, @poster, @board, @t, @t)
       ON CONFLICT(source, source_id) DO UPDATE SET
         board = COALESCE(excluded.board, jobs.board), last_seen_at = excluded.last_seen_at, closed_at = NULL,
         company_id = excluded.company_id, title = excluded.title, location = excluded.location, remote = excluded.remote,
         visa = excluded.visa, salary = excluded.salary, experience = excluded.experience, url = excluded.url,
         apply_url = excluded.apply_url, text = COALESCE(excluded.text, jobs.text), posted_at = COALESCE(jobs.posted_at, excluded.posted_at),
         contact_emails = excluded.contact_emails, poster = excluded.poster,
         reading_v = CASE WHEN jobs.title IS excluded.title AND jobs.location IS excluded.location AND jobs.remote IS excluded.remote AND jobs.experience IS excluded.experience AND (jobs.source <> 'yc' OR jobs.visa IS excluded.visa)
           AND (excluded.text IS NULL OR jobs.text IS excluded.text) THEN jobs.reading_v END,
         ai_reading = CASE WHEN jobs.title IS excluded.title AND jobs.location IS excluded.location AND (excluded.text IS NULL OR jobs.text IS excluded.text) THEN jobs.ai_reading END`,
    )
    .run(row);
  return (conn.prepare("SELECT id FROM jobs WHERE source = ? AND source_id = ?").get(j.source, j.source_id) as { id: number }).id;
}
