import { db, now, parseJson } from "./db";
import { draftSql, INTERVIEWS } from "./draft-sql";
import { dueFollowups, pickRecipient } from "./drafts";
import { wantedSql } from "./freshness";
import { attachmentPlan } from "./resume-versions";
import { ATS_SOURCE_LIST, BOARD_SOURCES } from "./sources";
import { deleteSetting, getSettings, putSetting, setting } from "./settings";
import type { CompanyRow, DraftRow, EmailStatus, JobRow, PersonRow } from "./types";
import { tenantBag } from "./tenant";

/**
 * Page queries. On Vercel every query is a network round trip to Turso, so each page
 * asks for exactly the rows it shows: filters, sorting and paging run inside the
 * database, and a match's top role, people and draft come back in the same query.
 */

export interface MatchView {
  company: CompanyRow;
  score: number;
  job: JobRow | null;
  jobCount: number;
  reasons: string[];
  people: PersonRow[];
  recipient: PersonRow | null;
  draft: Pick<DraftRow, "id" | "status"> | null;
}

export type MatchFilter = "best" | "new" | "remote" | "india" | "visa" | "email" | "yc" | "hn" | "boards" | "companyboards" | "funded" | "all";

const list = (xs: string[]) => xs.map((x) => `'${x.replace(/'/g, "''")}'`).join(",");
const OPEN = `j.company_id = c.id AND j.closed_at IS NULL AND ${wantedSql("j")}`;
const TOP = (col: string) => `(SELECT j.${col} FROM jobs j WHERE ${OPEN} ORDER BY j.rule_score DESC, j.id LIMIT 1)`;
const HAS_JOB = (cond: string) => `EXISTS (SELECT 1 FROM jobs j WHERE ${OPEN} AND ${cond})`;
const SCORE = "COALESCE(c.ai_score, c.best_score)";

function where(filter: MatchFilter, q: string, minScore: number): { sql: string; args: (string | number)[] } {
  // recently funded startups count even before they post a role
  const parts = [filter === "funded" ? "c.funded_at IS NOT NULL AND julianday(c.funded_at) > julianday('now', '-90 days')" : "c.best_score IS NOT NULL"];
  const args: (string | number)[] = [];
  if (filter !== "all") parts.push("c.status != 'skipped'");
  switch (filter) {
    case "best":
      parts.push(`${SCORE} >= ?`, "EXISTS (SELECT 1 FROM people p WHERE p.company_id = c.id AND (p.email IS NOT NULL OR p.is_founder = 1))");
      args.push(minScore);
      break;
    case "new":
      parts.push(`${SCORE} >= ?`, HAS_JOB("julianday(j.created_at) > julianday('now', '-1 day')"));
      args.push(minScore - 10);
      break;
    case "remote": {
      const r = `lower(COALESCE(${TOP("remote")}, ''))`;
      parts.push(`${r} LIKE '%remote%'`, `${r} NOT LIKE '%(us)%'`, `${r} NOT LIKE '%(europe)%'`, `${r} NOT LIKE '%(americas)%'`);
      break;
    }
    case "india":
      parts.push(`COALESCE(${TOP("rule_reasons")}, '') GLOB '*India*'`);
      break;
    case "visa":
      parts.push(HAS_JOB("(lower(j.visa) LIKE '%visa/relocation%' OR lower(j.visa) LIKE '%will sponsor%' OR lower(j.visa) LIKE '%not required%')"));
      break;
    case "email":
      parts.push("EXISTS (SELECT 1 FROM people p WHERE p.company_id = c.id AND p.email_status IN ('public','site','verified'))");
      break;
    case "yc":
    case "hn":
      parts.push(HAS_JOB(`j.source = '${filter}'`));
      break;
    case "boards":
      parts.push(HAS_JOB(`j.source IN (${list(BOARD_SOURCES)})`));
      break;
    case "companyboards":
      parts.push(HAS_JOB(`j.source IN (${list(ATS_SOURCE_LIST)})`));
      break;
    case "funded":
      break;
  }
  const needle = q.trim().toLowerCase().replace(/[%_]/g, "");
  if (needle) {
    parts.push(
      `(lower(c.name) LIKE ? OR lower(COALESCE(c.one_liner, '')) LIKE ? OR lower(COALESCE(c.tags, '')) LIKE ? OR ${HAS_JOB("lower(COALESCE(j.title, '')) LIKE ?")})`,
    );
    const like = `%${needle}%`;
    args.push(like, like, like, like);
  }
  return { sql: parts.join(" AND "), args };
}

type MatchRow = Record<string, unknown> & { id: number; j_id: number | null; job_count: number; people_json: string | null; draft_json: string | null };

function toView(r: MatchRow): MatchView {
  const company = {
    id: r.id,
    key: "",
    name: r.name,
    website: r.website,
    domain: r.domain,
    one_liner: r.one_liner,
    description: null,
    location: r.location,
    country: null,
    team_size: r.team_size,
    batch: r.batch,
    tags: r.tags,
    yc_slug: r.yc_slug,
    regions: r.regions,
    status: r.status,
    best_score: r.best_score,
    ai_score: r.ai_score,
    ai_reason: r.ai_reason,
    ai_angle: r.ai_angle,
    created_at: "",
    updated_at: "",
  } as CompanyRow;
  const job = r.j_id
    ? ({
        id: r.j_id,
        source: r.j_source,
        source_id: "",
        company_id: company.id,
        title: r.j_title,
        location: r.j_location,
        remote: r.j_remote,
        visa: r.j_visa,
        salary: r.j_salary,
        experience: r.j_experience,
        url: r.j_url,
        apply_url: null,
        text: null,
        posted_at: r.j_posted_at,
        contact_emails: null,
        poster: null,
        rule_score: r.j_rule_score,
        rule_reasons: r.j_rule_reasons,
        created_at: r.j_created_at,
        board: null,
        last_seen_at: null,
        closed_at: null,
      } as JobRow)
    : null;
  const people = parseJson<PersonRow[]>(r.people_json, []).filter((p) => p && p.id);
  return {
    company,
    score: Number(company.ai_score ?? company.best_score ?? 0),
    job,
    jobCount: Number(r.job_count) || 0,
    reasons: parseJson<string[]>(job?.rule_reasons, []),
    people,
    recipient: pickRecipient(people),
    draft: parseJson<Pick<DraftRow, "id" | "status"> | null>(r.draft_json, null),
  };
}

/** One page of matches, best first, with everything a card shows (one round trip). */
export function matches(filter: MatchFilter = "best", limit = 40, q = "", offset = 0): MatchView[] {
  const w = where(filter, q, getSettings().min_score);
  const rows = db()
    .prepare(
      `WITH page AS (
         SELECT c.id, ${SCORE} AS sc, c.best_score AS bs FROM companies c
         WHERE ${w.sql}
         ORDER BY sc DESC, bs DESC, c.id
         LIMIT ? OFFSET ?
       )
       SELECT c.id, c.name, c.website, c.domain, c.one_liner, c.location, c.team_size, c.batch, c.tags, c.yc_slug, c.regions,
              c.status, c.best_score, c.ai_score, c.ai_reason, c.ai_angle,
              tj.id AS j_id, tj.source AS j_source, tj.title AS j_title, tj.location AS j_location, tj.remote AS j_remote, tj.visa AS j_visa,
              tj.salary AS j_salary, tj.experience AS j_experience, tj.url AS j_url, tj.posted_at AS j_posted_at, tj.rule_score AS j_rule_score,
              tj.rule_reasons AS j_rule_reasons, tj.created_at AS j_created_at,
              (SELECT COUNT(*) FROM jobs j WHERE ${OPEN}) AS job_count,
              (SELECT json_group_array(json_object('id', p.id, 'company_id', p.company_id, 'full_name', p.full_name, 'title', p.title, 'email', p.email,
                        'email_status', p.email_status, 'is_founder', p.is_founder, 'linkedin_url', p.linkedin_url, 'twitter_url', p.twitter_url))
                 FROM (SELECT * FROM people p2 WHERE p2.company_id = c.id ORDER BY p2.is_founder DESC, p2.id) p) AS people_json,
              (SELECT json_object('id', d.id, 'status', d.status) FROM drafts d WHERE d.company_id = c.id AND d.kind = 'first' ORDER BY d.id DESC LIMIT 1) AS draft_json
       FROM page JOIN companies c ON c.id = page.id
       LEFT JOIN jobs tj ON tj.id = (SELECT j.id FROM jobs j WHERE ${OPEN} ORDER BY j.rule_score DESC, j.id LIMIT 1)
       ORDER BY page.sc DESC, page.bs DESC, c.id`,
    )
    .all(...w.args, limit, offset) as MatchRow[];
  return rows.map(toView);
}

export function countMatches(filter: MatchFilter = "all", q = ""): number {
  const w = where(filter, q, getSettings().min_score);
  return (db().prepare(`SELECT COUNT(*) AS n FROM companies c WHERE ${w.sql}`).get(...w.args) as { n: number }).n;
}

type GlobalWithStats = { __flStats?: { at: number; value: Record<string, number | string | null> } };
const STATS_TTL_MS = 10 * 60_000;

/** The job and company totals: heavy (they scan every job), so cached for 30 minutes in memory and in the database. */
function heavyStats(): Record<string, number | string | null> {
  const g = tenantBag<GlobalWithStats>();
  if (g.__flStats && Date.now() - g.__flStats.at < STATS_TTL_MS) return g.__flStats.value;
  const conn = db();
  const parsed = parseJson<{ at: number; value: Record<string, number | string | null> } | null>(setting("stats_cache"), null);
  if (parsed && Date.now() - parsed.at < STATS_TTL_MS) {
    g.__flStats = parsed;
    return parsed.value;
  }
  // One pass over open jobs, one over companies, one over people (Turso bills rows scanned).
  const boards = `source IN (${list(BOARD_SOURCES)})`;
  const ats = `source IN (${list(ATS_SOURCE_LIST)})`;
  const j = conn
    .prepare(
      `SELECT COUNT(*) AS jobs,
              SUM(source = 'hn') AS hnJobs,
              COUNT(DISTINCT CASE WHEN source = 'yc' THEN company_id END) AS ycCompanies,
              SUM(${boards}) AS boardJobs,
              COUNT(DISTINCT CASE WHEN ${boards} THEN company_id END) AS boardCompanies,
              SUM(${ats}) AS atsJobs,
              COUNT(DISTINCT CASE WHEN ${ats} THEN company_id END) AS atsCompanies,
              COUNT(DISTINCT CASE WHEN julianday(created_at) > julianday('now', '-1 day') THEN company_id END) AS newToday
       FROM jobs WHERE closed_at IS NULL`,
    )
    .get() as Record<string, number | null>;
  const c = conn
    .prepare(
      `SELECT (SELECT COUNT(*) FROM companies WHERE best_score IS NOT NULL) AS companies,
              (SELECT COUNT(*) FROM companies WHERE ai_score IS NOT NULL) AS aiScored,
              (SELECT COUNT(*) FROM jobs WHERE closed_at > ?) AS closedToday,
              (SELECT COUNT(DISTINCT company_id) FROM people WHERE email_status IN ('public','site','verified')) AS reachable,
              (SELECT COUNT(DISTINCT p.company_id) FROM people p WHERE p.email_status = 'guess'
                 AND NOT EXISTS (SELECT 1 FROM people q WHERE q.company_id = p.company_id AND q.email_status IN ('public','site','verified'))) AS guessed,
              (SELECT finished_at FROM runs WHERE kind = 'ingest' AND status = 'done' ORDER BY id DESC LIMIT 1) AS lastRefresh`,
    )
    .get(new Date(Date.now() - 86_400_000).toISOString()) as Record<string, number | string | null>;
  const value: Record<string, number | string | null> = { ...j, ...c };
  g.__flStats = { at: Date.now(), value };
  try {
    putSetting("stats_cache", JSON.stringify(g.__flStats));
  } catch {
    // read-only moment: the in-memory copy still serves
  }
  return value;
}

/** Forget the cached totals (after a refresh or a skip). */
export function clearStatsCache() {
  tenantBag<GlobalWithStats>().__flStats = undefined;
  try {
    deleteSetting("stats_cache");
  } catch {
    // fine: it expires on its own
  }
}

/** Every number the Matches page shows: cached totals, and the emails counted as the Dashboard and the Outbox count them. */
export function stats() {
  const r = heavyStats();
  const is = draftSql();
  const live = db()
    .prepare(
      `SELECT COALESCE(SUM(${is.went} AND sent_at <= ?), 0) AS sent,
              COUNT(DISTINCT CASE WHEN ${is.answered} THEN company_id END) AS replied,
              ${INTERVIEWS} AS interviews,
              COALESCE(SUM(${is.toReview}), 0) AS review,
              COALESCE(SUM(${is.approved}), 0) AS approved,
              COALESCE(SUM(${is.planned}), 0) AS planned
       FROM drafts`,
    )
    .get(now()) as Record<"sent" | "replied" | "interviews" | "review" | "approved" | "planned", number>;
  const num = (k: string) => Number(r[k] ?? 0);
  return {
    companies: num("companies"),
    jobs: num("jobs"),
    hnJobs: num("hnJobs"),
    ycCompanies: num("ycCompanies"),
    boardJobs: num("boardJobs"),
    boardCompanies: num("boardCompanies"),
    atsJobs: num("atsJobs"),
    atsCompanies: num("atsCompanies"),
    newToday: num("newToday"),
    closedToday: num("closedToday"),
    reachable: num("reachable"),
    guessed: num("guessed"),
    aiScored: num("aiScored"),
    emails: {
      sent: Number(live.sent),
      /** companies a person answered from */
      replied: Number(live.replied),
      interviews: Number(live.interviews),
      toReview: Number(live.review),
      approved: Number(live.approved),
      scheduled: Number(live.planned),
    },
    lastRefresh: (r.lastRefresh as string | null) ?? null,
  };
}

export type OutboxTab = "drafts" | "approved" | "scheduled" | "sent" | "followups" | "skipped";

/** Planned through your own Gmail: it goes out when Google's sender or the scheduled run sends it, not by its time passing. */
const OWN_MAIL = "COALESCE(provider, '') = 'gmail'";

/**
 * Emails Brevo holds are sent by Brevo at their time: once it has passed they're recorded as sent
 * (one write, only when needed). Emails planned through your own Gmail are recorded when Google
 * says so (lib/gas.ts) or when they're sent (lib/mailer.ts), never because their time passed.
 */
export function settleScheduled(): number {
  return db().prepare(`UPDATE drafts SET status = 'sent', updated_at = ? WHERE status = 'scheduled' AND sent_at <= ? AND NOT (${OWN_MAIL})`).run(now(), now()).changes;
}

export type OutboxDraft = DraftRow & {
  company_name: string;
  score: number | null;
  email_status: EmailStatus | null;
  followup_due: boolean;
  job_title?: string | null;
  job_text?: string | null;
  attach_label?: string;
  attach_href?: string | null;
};

/** Google's script sends every 10 minutes and hands back what's 90 minutes late: longer without an answer, and something isn't running. */
const LATE_MS = 2 * 3_600_000;

/** Emails are shown this many at a time, on every tab. */
export const HISTORY_PAGE = 40;

const outboxCond = (tab: OutboxTab, due: Set<number>): string => {
  const cond: Record<OutboxTab, string> = {
    drafts: draftSql("d").toReview,
    approved: draftSql("d").approved,
    scheduled: draftSql("d").planned,
    sent: draftSql("d").went,
    followups: due.size ? `d.id IN (${[...due].map(Number).join(",")})` : "0",
    skipped: "d.status = 'skipped'",
  };
  return cond[tab];
};

/** Words typed into the search: the company, the person, the address or the subject has them. */
const FIND = "instr(lower(c.name || ' ' || COALESCE(d.to_name, '') || ' ' || COALESCE(d.to_email, '') || ' ' || d.subject), ?) > 0";
const findArgs = (q: string): string[] => (q ? [q.toLowerCase()] : []);

/** Every email of a tab (or of a search in it), also those further down than the page shows: how many, and which can be ticked. */
export function outboxIds(tab: OutboxTab, dueIds: number[], q = ""): { total: number; ids: number[] } {
  const rows = db()
    .prepare(`SELECT d.id, d.status FROM drafts d JOIN companies c ON c.id = d.company_id WHERE ${outboxCond(tab, new Set(dueIds))} ${q ? `AND ${FIND}` : ""} LIMIT 5000`)
    .all(...findArgs(q)) as { id: number; status: string }[];
  return { total: rows.length, ids: rows.filter((r) => r.status !== "sending").map((r) => r.id) };
}

export function outbox(tab: OutboxTab, dueIds: number[], show = HISTORY_PAGE, q = ""): OutboxDraft[] {
  const due = new Set(dueIds);
  const order: Record<OutboxTab, string> = {
    drafts: `${draftSql("d").unsure} DESC, score DESC, d.id`,
    approved: "score DESC, d.id",
    scheduled: "d.sent_at, d.id",
    sent: "d.sent_at DESC",
    followups: "d.sent_at",
    skipped: "d.updated_at DESC",
  };
  const rows = db()
    .prepare(
      `SELECT d.*, c.name AS company_name, COALESCE(c.ai_score, c.best_score) AS score,
              (SELECT p.email_status FROM people p WHERE p.id = d.person_id) AS email_status,
              (SELECT j.title FROM jobs j WHERE j.id = d.job_id) AS job_title,
              (SELECT substr(COALESCE(j.text, ''), 1, 1500) FROM jobs j WHERE j.id = d.job_id) AS job_text
       FROM drafts d JOIN companies c ON c.id = d.company_id
       WHERE ${outboxCond(tab, due)} ${q ? `AND ${FIND}` : ""}
       ORDER BY ${order[tab]}
       LIMIT ?`,
    )
    .all(...findArgs(q), Math.min(2000, Math.max(HISTORY_PAGE, show))) as Omit<OutboxDraft, "followup_due">[];
  return rows.map((r) => {
    const plan = r.kind === "first" ? attachmentPlan(r) : { label: "", href: null };
    return { ...r, followup_due: due.has(r.id), attach_label: plan.label, attach_href: plan.href, job_text: null };
  });
}

/** Tab counts in one query; overdueScheduled: at Brevo, past their time; late: from your Gmail, hours past their time and not confirmed; unsure: no answer came back. */
export function outboxCounts(dueCount: number): Record<OutboxTab, number> & { overdueScheduled: number; late: number; unsure: number } {
  const r = db()
    .prepare(
      `SELECT
        COALESCE(SUM(${draftSql().toReview}), 0) AS drafts,
        COALESCE(SUM(${draftSql().approved}), 0) AS approved,
        COALESCE(SUM(${draftSql().planned}), 0) AS scheduled,
        COALESCE(SUM(${draftSql().went}), 0) AS sent,
        COALESCE(SUM(status = 'skipped'), 0) AS skipped,
        COALESCE(SUM(status = 'scheduled' AND sent_at <= ? AND NOT (${OWN_MAIL})), 0) AS overdueScheduled,
        COALESCE(SUM(status = 'scheduled' AND sent_at <= ? AND ${OWN_MAIL}), 0) AS late,
        COALESCE(SUM(${draftSql().unsure}), 0) AS unsure
       FROM drafts`,
    )
    .get(now(), new Date(Date.now() - LATE_MS).toISOString()) as Record<string, number | null>;
  const n = (k: string) => Number(r[k] ?? 0);
  return {
    drafts: n("drafts"),
    approved: n("approved"),
    scheduled: n("scheduled"),
    sent: n("sent"),
    followups: dueCount,
    skipped: n("skipped"),
    overdueScheduled: n("overdueScheduled"),
    late: n("late"),
    unsure: n("unsure"),
  };
}

export { dueFollowups };
