import { db, now } from "./db";

type Row = Record<string, unknown>;

/**
 * Copies what a refresh found or changed in the job catalogue into one person's database (their
 * working copy). Rows are matched by what they are (a company's key, a job's source and id, a
 * person's name at a company), never by the catalogue's row numbers, so each database keeps its own
 * ids. Only catalogue fields are written: their match scores, Gemini's notes, a company's status and
 * any email they entered themselves stay as they are.
 */
export function replayCatalog(master: { companies: Row[]; jobs: Row[]; people: Row[] }, masterCompanies: Map<number, Row>): { companies: number; jobs: number; people: number } {
  const conn = db();
  const out = { companies: 0, jobs: 0, people: 0 };
  const idByKey = new Map<string, number>();
  const localCompany = (masterId: unknown): number | null => {
    const c = masterCompanies.get(Number(masterId));
    if (!c) return null;
    const key = String(c.key);
    const known = idByKey.get(key);
    if (known) return known;
    const row = conn
      .prepare(
        `INSERT INTO companies ("key", name, website, domain, one_liner, description, location, country, team_size, batch, tags, yc_slug, regions, enriched_at, funded_at, funding, funding_url, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)
         ON CONFLICT("key") DO UPDATE SET name = excluded.name, website = excluded.website, domain = excluded.domain, one_liner = excluded.one_liner,
           description = excluded.description, location = excluded.location, country = excluded.country, team_size = excluded.team_size, batch = excluded.batch,
           tags = excluded.tags, yc_slug = excluded.yc_slug, regions = excluded.regions, enriched_at = excluded.enriched_at, funded_at = excluded.funded_at,
           funding = excluded.funding, funding_url = excluded.funding_url, updated_at = excluded.updated_at
         RETURNING id`,
      )
      .get(key, c.name, c.website, c.domain, c.one_liner, c.description, c.location, c.country, c.team_size, c.batch, c.tags, c.yc_slug, c.regions, c.enriched_at ?? null, c.funded_at ?? null, c.funding ?? null, c.funding_url ?? null, c.created_at ?? now(), c.updated_at ?? now()) as { id: number };
    idByKey.set(key, row.id);
    return row.id;
  };

  for (const c of master.companies) if (localCompany(c.id)) out.companies++;

  const job = conn.prepare(
    `INSERT INTO jobs (source, source_id, company_id, title, location, remote, visa, salary, experience, url, apply_url, text, posted_at, contact_emails, poster, created_at, board, last_seen_at, closed_at, reading, reading_v, reading_of)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(source, source_id) DO UPDATE SET company_id = excluded.company_id, title = excluded.title, location = excluded.location, remote = excluded.remote,
       visa = excluded.visa, salary = excluded.salary, experience = excluded.experience, url = excluded.url, apply_url = excluded.apply_url, text = excluded.text,
       posted_at = excluded.posted_at, contact_emails = excluded.contact_emails, poster = excluded.poster, board = excluded.board,
       last_seen_at = excluded.last_seen_at, closed_at = excluded.closed_at,
       reading = excluded.reading, reading_v = excluded.reading_v, reading_of = excluded.reading_of,
       ai_reading = CASE WHEN jobs.title IS excluded.title AND jobs.location IS excluded.location AND jobs.text IS excluded.text THEN jobs.ai_reading END`, // what their AI read in it goes when the listing changes
  );
  for (const j of master.jobs) {
    const cid = localCompany(j.company_id);
    if (!cid) continue;
    job.run(j.source, j.source_id, cid, j.title, j.location, j.remote, j.visa, j.salary, j.experience, j.url, j.apply_url, j.text, j.posted_at, j.contact_emails, j.poster, j.created_at, j.board ?? null, j.last_seen_at ?? null, j.closed_at ?? null, j.reading ?? null, j.reading_v ?? null, j.reading_of ?? null);
    out.jobs++;
  }

  const person = conn.prepare(
    `INSERT INTO people (company_id, full_name, title, bio, linkedin_url, twitter_url, hn_user, email, email_status, email_source, is_founder)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(company_id, full_name) DO UPDATE SET title = COALESCE(excluded.title, people.title), bio = COALESCE(excluded.bio, people.bio),
       linkedin_url = COALESCE(excluded.linkedin_url, people.linkedin_url), twitter_url = COALESCE(excluded.twitter_url, people.twitter_url),
       hn_user = COALESCE(excluded.hn_user, people.hn_user),
       email = CASE WHEN people.email_source = 'Entered by you' OR excluded.email IS NULL THEN people.email ELSE excluded.email END,
       email_status = CASE WHEN people.email_source = 'Entered by you' OR excluded.email IS NULL THEN people.email_status ELSE excluded.email_status END,
       email_source = CASE WHEN people.email_source = 'Entered by you' OR excluded.email IS NULL THEN people.email_source ELSE excluded.email_source END,
       is_founder = MAX(people.is_founder, excluded.is_founder)`,
  );
  for (const p of master.people) {
    const cid = localCompany(p.company_id);
    if (!cid) continue;
    person.run(cid, p.full_name, p.title, p.bio, p.linkedin_url, p.twitter_url, p.hn_user, p.email, p.email_status, p.email_source, p.is_founder ?? 0);
    out.people++;
  }
  return out;
}
