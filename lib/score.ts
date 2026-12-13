import { db } from "./db";
import { getProfile } from "./profile";
import { daysAgo } from "./text";
import type { CompanyRow, JobRow, PersonRow, Preferences } from "./types";

/**
 * Fast, explainable first-pass score (0–100) for every posting. It needs no AI,
 * so it runs on hundreds of posts in milliseconds. Gemini re-scores the best ones.
 */

function has(text: string, word: string): boolean {
  const w = word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${w}([^a-z0-9]|$)`, "i").test(text);
}

function yearsAsked(job: JobRow): number | null {
  const exp = job.experience ?? "";
  if (/any|new grad/i.test(exp)) return 0;
  const m = /(\d{1,2})\s*\+?/.exec(exp);
  return m ? Number(m[1]) : null;
}

export interface ScoreContext {
  regions?: string | null;
  companyName?: string;
  boardRoles?: number; // how many roles this company has on the remote boards
}

const BOARD = new Set(["himalayas", "remoteok", "remotive", "wwr"]);
const STAFFING_NAME = /\b(careers|staffing|recruit(ing|ment|ers)?|talent|virtual|outsourc\w*|manpower|placements?|hr services|consultan(cy|ts?)|freelanc\w*|marketplace)\b/i;

export function scoreJob(job: JobRow, prefs: Preferences, ctx: ScoreContext | string | null = null): { score: number; reasons: string[] } {
  const c: ScoreContext = typeof ctx === "string" || ctx === null ? { regions: ctx } : ctx;
  const regions = c.regions ?? null;
  const title = (job.title ?? "").toLowerCase();
  const text = `${job.title ?? ""}\n${job.location ?? ""}\n${job.remote ?? ""}\n${job.visa ?? ""}\n${job.text ?? ""}`.toLowerCase();
  const remote = (job.remote ?? "").toLowerCase();
  const where = `${job.location ?? ""} ${job.remote ?? ""}`.toLowerCase();
  const visa = (job.visa ?? "").toLowerCase();
  const reasons: string[] = [];
  let s = 30;

  // 1. Is it the right kind of role?
  if (/full[\s-]?stack/.test(title)) (s += 22), reasons.push("+ Full-stack role");
  else if (/front[\s-]?end|\bui engineer|\bweb (engineer|developer)/.test(title)) (s += 18), reasons.push("+ Frontend role");
  else if (/back[\s-]?end/.test(title)) (s += 14), reasons.push("+ Backend role");
  else if (/\b(ai|llm|genai|applied ai)\b.*\b(engineer|developer)\b|\bai product\b/.test(title)) (s += 14), reasons.push("+ AI engineering role");
  else if (/software engineer|\bswe\b|\bsde\b|developer|product engineer|founding engineer|engineers?\b/.test(title)) (s += 10), reasons.push("+ Software engineering role");
  else if (/engineering roles \(see post\)/.test(title) && /full[\s-]?stack|frontend|front-end|backend|typescript|react/.test(text)) (s += 8), reasons.push("+ Post mentions web engineering");
  if (/\b(designer|sales|marketing|account (executive|manager)|recruiter|finance|legal|customer success|support specialist|operations manager|bdr|sdr)\b/.test(title) && !/engineer|developer/.test(title))
    (s -= 35), reasons.push("− Not an engineering role");
  if (/\b(mechanical|electrical|hardware|firmware|embedded|fpga|asic|chemical|civil)\b/.test(title)) (s -= 25), reasons.push("− Hardware / non-web engineering");
  if (/\b(devops|sre|site reliability|qa|test engineer|data engineer|security engineer|systems engineer|network engineer|ml researcher|research scientist)\b/.test(title) && !/full[\s-]?stack|front[\s-]?end|back[\s-]?end|software engineer|product engineer/.test(title))
    (s -= 12), reasons.push("− Not a web product role");
  if (/\bintern(ship)?\b/.test(title) && !/full[\s-]?time|engineer\b.*,/.test(title)) (s -= 25), reasons.push("− Internship");

  // 2. Level
  if (/\b(staff|principal|director|vp|head of|engineering manager|architect)\b/.test(title)) (s -= 25), reasons.push("− Senior leadership title");
  else if (/\b(senior|sr\.?)\b/.test(title) && !/junior|mid/.test(title)) (s -= 10), reasons.push("− Senior title (a stretch)");
  else if (/\b(lead)\b/.test(title)) (s -= 15), reasons.push("− Lead title");
  else if (/\b(junior|jr\.?|associate|entry|new grad|graduate|mid[- ]level|engineer (i|ii)\b)/.test(title)) (s += 8), reasons.push("+ Junior / mid level");
  const years = yearsAsked(job);
  if (years !== null) {
    if (years === 0) (s += 6), reasons.push("+ New grads / any experience OK");
    else if (years <= prefs.max_years_required) (s += 6), reasons.push(`+ Asks ${years}+ years (fits)`);
    else (s -= 12 + (years - prefs.max_years_required) * 3), reasons.push(`− Asks ${years}+ years`);
  }

  // 3. Stack overlap
  const hits = [...new Set(prefs.skills.filter((k) => has(text, k)))];
  if (hits.length) {
    s += Math.min(hits.length * 3, 18);
    reasons.push(`+ Stack overlap: ${hits.slice(0, 6).join(", ")}`);
  }

  // 4. Can someone in India (or willing to relocate) take it?
  const sponsors = /visa\/relocation|will sponsor|not required|sponsor/.test(visa) && !/no visa|citizen\/visa only|only/.test(visa);
  const noVisa = /no visa|citizen\/visa only/.test(visa);
  const reg = (regions ?? "").toLowerCase();
  const inIndia =
    /india|apac|asia|bengaluru|bangalore|hyderabad|pune|mumbai|delhi|gurgaon|gurugram|noida|chennai/.test(where) ||
    /(^|[\s,/(])IN($|[\s,/)])/.test(job.location ?? "") ||
    (/\b(india|south asia)\b/.test(reg) && !/\((us|usa)\)/.test(remote));
  if (/worldwide/.test(remote) || /\b(anywhere|worldwide)\b/.test(where)) (s += 20), reasons.push("+ Remote worldwide");
  else if (inIndia) (s += 22), reasons.push("+ India / APAC friendly");
  else if (/americas|canada|latam/.test(remote)) (s -= 15), reasons.push("− Remote, Americas only");
  else if (/remote.*\((us|usa|united states|u\.s\.)/.test(remote) || /\(us\)|remote \(us/.test(where)) {
    if (sponsors && prefs.relocate_ok) (s += 2), reasons.push("~ Remote US, visa mentioned");
    else (s -= 18), reasons.push("− Remote, US only");
  } else if (/europe|eu\b|uk\b|emea/.test(remote)) (s -= 8), reasons.push("− Remote, Europe only");
  else if (/remote/.test(remote)) (s += /fully remote/.test(reg) ? 12 : 8), reasons.push(/fully remote/.test(reg) ? "+ Fully remote company" : "+ Remote (region not stated)");
  else if (sponsors && prefs.relocate_ok) (s += 6), reasons.push("+ Onsite with visa / relocation");
  else (s -= 12), reasons.push("− Onsite, no visa mentioned");
  if (noVisa && !/india|worldwide|anywhere/.test(where)) (s -= 8), reasons.push("− No visa sponsorship");
  if (prefs.avoid.some((w) => text.includes(w.toLowerCase()))) (s -= 30), reasons.push("− Needs citizenship / clearance");
  // Staffing firms and talent marketplaces flood the remote boards with near-identical roles.
  if (c.companyName && STAFFING_NAME.test(c.companyName)) (s -= 25), reasons.push("− Looks like a staffing or recruiting firm");
  else if (BOARD.has(job.source) && (c.boardRoles ?? 0) >= 8) (s -= 25), reasons.push(`− ${c.boardRoles} roles on job boards at once (likely staffing)`);
  // You want the founder, not a middleman.
  if (/\b(our client|on behalf of (a|our) client|recruit(ment|ing) (agency|firm)|staffing (agency|firm|company)|talent (agency|partner)|we place|placement fee|for a client)\b/.test(text))
    (s -= 20), reasons.push("− Recruiter / agency post");

  // 5. Freshness
  const age = daysAgo(job.posted_at);
  if (age !== null && age <= 14) (s += 5), reasons.push("+ Posted in the last 2 weeks");
  else if (age !== null && age > 45) (s -= 6), reasons.push("− Older than 6 weeks");

  return { score: Math.max(0, Math.min(100, Math.round(s))), reasons };
}

/** Recomputes every job score, then each company's best score (plus a bonus for a reachable founder). */
export function rescoreAll(): { jobs: number; companies: number } {
  const conn = db();
  const prefs = getProfile().preferences;
  const jobs = conn
    .prepare(
      `SELECT j.*, c.regions AS company_regions, c.name AS company_name,
              (SELECT COUNT(*) FROM jobs b WHERE b.company_id = j.company_id AND b.source IN ('himalayas','remoteok','remotive','wwr')) AS board_roles
       FROM jobs j JOIN companies c ON c.id = j.company_id`,
    )
    .all() as (JobRow & { company_regions: string | null; company_name: string; board_roles: number })[];
  // Only rows whose score changed are written: fewer writes means a faster refresh against a hosted database.
  const upd = conn.prepare("UPDATE jobs SET rule_score = ?, rule_reasons = ? WHERE id = ?");
  let changedJobs = 0;
  const tx = conn.transaction(() => {
    for (const j of jobs) {
      const { score, reasons } = scoreJob(j, prefs, { regions: j.company_regions, companyName: j.company_name, boardRoles: j.board_roles });
      const json = JSON.stringify(reasons);
      if (j.rule_score === score && j.rule_reasons === json) continue;
      upd.run(score, json, j.id);
      changedJobs++;
    }
  });
  tx();
  const companies = conn.prepare("SELECT id, best_score FROM companies").all() as Pick<CompanyRow, "id" | "best_score">[];
  const best = new Map(
    (conn.prepare("SELECT company_id, MAX(rule_score) AS m FROM jobs WHERE closed_at IS NULL GROUP BY company_id").all() as { company_id: number; m: number | null }[]).map((r) => [r.company_id, r.m]),
  );
  const reach = new Map<number, { reachable: boolean; founder: boolean }>();
  for (const p of conn.prepare("SELECT company_id, email_status, is_founder FROM people").all() as { company_id: number; email_status: string; is_founder: number }[]) {
    const r = reach.get(p.company_id) ?? { reachable: false, founder: false };
    if (["public", "site", "verified"].includes(p.email_status)) r.reachable = true;
    if (p.is_founder) r.founder = true;
    reach.set(p.company_id, r);
  }
  const updC = conn.prepare("UPDATE companies SET best_score = ? WHERE id = ?");
  conn.transaction(() => {
    for (const c of companies) {
      const m = best.get(c.id) ?? null;
      const r = reach.get(c.id);
      const next = m === null ? null : Math.min(100, m + (r?.reachable ? 6 : r?.founder ? 3 : 0)); // every role closed: drop out of the lists
      if (next !== c.best_score) updC.run(next, c.id);
    }
  })();
  return { jobs: changedJobs, companies: companies.length };
}
