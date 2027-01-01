import { jobsInTheAir } from "./apply-attempts";
import { mayDo, siteOf } from "./apply-sites";
import { db, parseJson } from "./db";
import { comparedNow, fitSql, maxJobAgeDays } from "./freshness";
import type { JobMark } from "./jobs";
import { dayKey, myZone } from "./day";
import { putSetting, setting } from "./settings";

/**
 * Today's apply list (Dashboard): the best-fit open roles to apply to on their careers pages
 * today, one per company, your saved jobs first. Picked once a day (your own day, from the
 * location on your Profile) so it doesn't reshuffle with every refresh; what you apply to
 * stays on it with a tick. "Applied today" counts every job you mark applied, on the list or not.
 */

export const APPLY_PER_DAY_DEFAULT = 10;
const MAX_PER_DAY = 40;

export function applyPerDay(): number {
  const raw = setting("apply_per_day");
  if (raw === null || raw.trim() === "") return APPLY_PER_DAY_DEFAULT;
  const n = Math.round(Number(raw));
  return Number.isFinite(n) ? Math.max(0, Math.min(MAX_PER_DAY, n)) : APPLY_PER_DAY_DEFAULT;
}

export function setApplyPerDay(n: number): void {
  putSetting("apply_per_day", String(Math.max(0, Math.min(MAX_PER_DAY, Math.round(n)))));
}

export interface ApplyCounts {
  today: number;
  total: number;
}

/** Jobs you marked applied today (your day) and in all. */
export function appliedCounts(): ApplyCounts {
  const tz = myZone();
  const today = dayKey(Date.now(), tz);
  const r = db()
    .prepare(
      `SELECT COALESCE(SUM(status IN ('applied','interview','offer','rejected')), 0) AS total,
         json_group_array(applied_at) FILTER (WHERE applied_at > ?) AS recent FROM job_marks`,
    )
    .get(new Date(Date.now() - 2 * 86_400_000).toISOString()) as { total: number; recent: string };
  const recent = JSON.parse(r.recent) as string[];
  return { today: recent.filter((at) => dayKey(Date.parse(at), tz) === today).length, total: Number(r.total) };
}

export interface ApplyItem {
  id: number;
  title: string;
  company: string;
  company_id: number;
  score: number | null;
  apply: string | null;
  place: string | null;
  mark: JobMark | null;
  /** Submit was pressed for it, and nobody knows whether it arrived: not filled again until you've said */
  open: boolean;
  /** how the extension may fill its form: with your whole list, only on a page you've opened, or not at all (the site takes applications from its own members, or rules tools out) */
  fills: "list" | "press" | "no";
  /** why not, for you to read */
  yourself: string | null;
}

/** What the extension may do on a job's page, by its site's rule (extension/sites.js). */
function filling(url: string | null): Pick<ApplyItem, "fills" | "yourself"> {
  if (!url || !/^https?:\/\//i.test(url)) return { fills: "no", yourself: null };
  const site = siteOf([url]);
  if (mayDo(site, "list")) return { fills: "list", yourself: null };
  return mayDo(site, "press") ? { fills: "press", yourself: null } : { fills: "no", yourself: site.why };
}

interface Stored {
  day: string;
  ids: number[];
}

/** Of a day's list, at most one in so many is on a site where you have to apply by hand, while there are others. */
const BY_HAND_ONE_IN = 4;

/**
 * Picks up to n roles to apply to: saved first, then the best of those that passed every check; fresh, one
 * per company, never a company you applied to.
 */
function pick(n: number, except: Set<number>): number[] {
  if (n <= 0) return [];
  const rows = db()
    .prepare(
      // the best 400 from the index alone (idx_jobs_list), and only those are opened for their link
      `WITH best AS (
         SELECT j.id FROM jobs j JOIN companies c ON c.id = j.company_id LEFT JOIN job_marks m ON m.job_id = j.id
         WHERE j.closed_at IS NULL AND c.status != 'skipped'
           AND (m.status = 'saved' OR (m.status IS NULL AND ${fitSql("j")}))
           AND julianday(COALESCE(j.posted_at, j.created_at)) > julianday('now', CASE WHEN m.status = 'saved' THEN '-30 days' ELSE ? END)
           AND j.company_id NOT IN (SELECT j2.company_id FROM job_marks m2 JOIN jobs j2 ON j2.id = m2.job_id WHERE m2.status IN ('applied','interview','offer','rejected'))
         ORDER BY m.status = 'saved' DESC, COALESCE(j.rule_score, 0) DESC, COALESCE(j.posted_at, j.created_at) DESC
         LIMIT 400)
       SELECT j.id, j.company_id, COALESCE(j.apply_url, j.url) AS url, m.status = 'saved' AS saved FROM best JOIN jobs j ON j.id = best.id LEFT JOIN job_marks m ON m.job_id = j.id
       WHERE COALESCE(j.apply_url, j.url) IS NOT NULL
       ORDER BY m.status = 'saved' DESC, COALESCE(j.rule_score, 0) DESC, COALESCE(j.posted_at, j.created_at) DESC`,
    )
    .all(`-${maxJobAgeDays() || 30} days`) as { id: number; company_id: number; url: string; saved: number | null }[];
  const taken = new Set<number>(); // companies already on the list
  if (except.size) {
    const ids = [...except];
    const placeholders = ids.map(() => "?").join(",");
    for (const r of db().prepare(`SELECT company_id FROM jobs WHERE id IN (${placeholders})`).all(...ids) as { company_id: number }[]) taken.add(r.company_id);
  }
  const out: number[] = [];
  const take = (r: { id: number; company_id: number }) => {
    if (out.length >= n || except.has(r.id) || taken.has(r.company_id)) return false;
    taken.add(r.company_id);
    return out.push(r.id) > 0;
  };
  let byHand = Math.ceil(n / BY_HAND_ONE_IN);
  const later: typeof rows = [];
  for (const r of rows) {
    const hand = !r.saved && filling(r.url).fills === "no";
    if (hand && byHand <= 0) later.push(r);
    else if (take(r) && hand) byHand--;
  }
  for (const r of later) take(r); // nothing else left: better these than a short list
  return out;
}

function load(ids: number[]): ApplyItem[] {
  if (!ids.length) return [];
  const placeholders = ids.map(() => "?").join(",");
  const rows = db()
    .prepare(
      `SELECT j.id, COALESCE(j.title, 'Role') AS title, c.name AS company, c.id AS company_id, j.rule_score AS score, j.verdict,
              COALESCE(j.apply_url, j.url) AS apply, COALESCE(j.remote, j.location) AS place, m.status AS mark, j.closed_at,
              julianday('now') - julianday(COALESCE(j.posted_at, j.created_at)) AS age
       FROM jobs j JOIN companies c ON c.id = j.company_id LEFT JOIN job_marks m ON m.job_id = j.id
       WHERE j.id IN (${placeholders})`,
    )
    .all(...ids) as (ApplyItem & { closed_at: string | null; age: number | null; verdict: string | null })[];
  const inTheAir = jobsInTheAir();
  const byId = new Map(rows.map((r) => [r.id, { ...r, open: inTheAir.has(r.id), ...filling(r.apply) }]));
  const maxAge = maxJobAgeDays();
  // what you applied to stays with its tick; one that went past your age limit since it was picked goes, and so does one that turned out not to be for you
  const yours = (r: ApplyItem) => Boolean(r.mark && r.mark !== "saved" && r.mark !== "hidden");
  const tooOld = (r: { age: number | null; mark: JobMark | null; verdict: string | null }) => r.mark !== "saved" && (Boolean(maxAge && r.age !== null && r.age > maxAge) || r.verdict !== "fit" || !comparedNow());
  return ids
    .map((id) => byId.get(id))
    .filter((r): r is ApplyItem & { closed_at: string | null; age: number | null; verdict: string | null } => Boolean(r) && r!.mark !== "hidden" && (!r!.closed_at || yours(r!)) && (yours(r!) || !tooOld(r!)))
    .map(({ closed_at: _closed, age: _age, verdict: _verdict, ...r }) => r);
}

export interface ApplyToday {
  day: string;
  target: number;
  items: ApplyItem[];
  counts: ApplyCounts;
}

/** Today's list (picked on the first look of the day). */
export function applyToday(): ApplyToday {
  const target = applyPerDay();
  const day = dayKey(Date.now(), myZone());
  let stored = parseJson<Stored | null>(setting("apply_list"), null);
  // an empty one isn't a choice: it was picked while the jobs waited to be compared (after a release, or a save), or when nothing fitted yet
  if (!stored || stored.day !== day || (!stored.ids.length && target > 0)) {
    const ids = comparedNow() ? pick(target, jobsInTheAir()) : [];
    const had = stored?.day === day;
    stored = { day, ids };
    if (ids.length || (!had && comparedNow())) putSetting("apply_list", JSON.stringify(stored));
  }
  return { day, target, items: load(stored.ids), counts: appliedCounts() };
}

/** Adds n more roles to today's list. */
export function addToApplyToday(n = 5): number {
  const t = applyToday();
  const current = parseJson<Stored | null>(setting("apply_list"), null) ?? { day: t.day, ids: [] };
  const more = pick(Math.max(1, Math.min(20, n)), new Set([...current.ids, ...jobsInTheAir()]));
  putSetting("apply_list", JSON.stringify({ day: t.day, ids: [...current.ids, ...more] } satisfies Stored));
  return more.length;
}

/**
 * Roles on today's list you can apply to now: not applied to, and none that may have gone out already.
 */
export const toApply = (): ApplyItem[] => applyToday().items.filter((i) => Boolean(i.apply && /^https?:\/\//i.test(i.apply)) && (!i.mark || i.mark === "saved") && !i.open);

/**
 * The next of them (the browser extension's "Next job"), skipping the ones given. Adds a few more to
 * the list when it runs out.
 */
export function nextOnApplyList(skip: number[]): ApplyItem | null {
  const seen = new Set(skip);
  const find = () => toApply().find((i) => i.fills !== "no" && !seen.has(i.id)) ?? null;
  return find() ?? (addToApplyToday(5) > 0 ? find() : null);
}
