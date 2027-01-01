import dns from "node:dns/promises";
import { db } from "./db";
import { ITS_JOBS } from "./freshness";
import { getJson, getText } from "./http";
import { robotsAllows } from "./robots";
import { pool, type RunLogger } from "./runner";
import { getSettings } from "./settings";
import { extractEmails, firstName, isGenericEmail } from "./text";
import type { CompanyRow, PersonRow } from "./types";

/**
 * Finding the founder's email, most trustworthy first:
 *   public   – written in their own job post (HN). Offered for applications.
 *   site     – printed on the company's own website (careers / contact / about).
 *   verified – confirmed by Hunter.io (only if you add HUNTER_API_KEY).
 *   guess    – first@domain, with a working mail server. Unverified: bulk send skips
 *              these unless you allow them, because bounces hurt your sender reputation.
 * We never probe mail servers (SMTP RCPT checks); that is unreliable and gets IPs blocked.
 */

const mxCache = new Map<string, boolean>();

export async function hasMailServer(domain: string): Promise<boolean> {
  if (mxCache.has(domain)) return mxCache.get(domain)!;
  let ok = false;
  try {
    const mx = await dns.resolveMx(domain);
    ok = mx.some((r) => r.exchange && r.exchange !== ".");
  } catch {
    ok = false;
  }
  mxCache.set(domain, ok);
  return ok;
}

const SITE_PATHS = ["", "/careers", "/jobs", "/about", "/contact", "/team"];

export async function emailsOnSite(domain: string): Promise<string[]> {
  const found = new Set<string>();
  for (const path of SITE_PATHS) {
    if (!(await robotsAllows(domain, path || "/"))) continue;
    const r = await getText(`https://${domain}${path}`, { timeoutMs: 8000, maxBytes: 600_000 });
    if (!r.ok) continue;
    const mailtos = [...r.text.matchAll(/mailto:([^"'?>\s]+)/gi)].map((m) => decodeURIComponent(m[1]).toLowerCase());
    for (const e of [...mailtos, ...extractEmails(r.text)]) {
      const d = e.split("@")[1] ?? "";
      if (d === domain || d.endsWith(`.${domain}`)) found.add(e);
    }
    if (found.size >= 6) break;
  }
  return [...found];
}

function guessFor(fullName: string, domain: string): string | null {
  const first = firstName(fullName)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  return first.length >= 2 ? `${first}@${domain}` : null;
}

async function hunterFind(fullName: string, domain: string): Promise<{ email: string; score: number } | null> {
  const key = process.env.HUNTER_API_KEY?.trim();
  if (!key) return null;
  const [first, ...rest] = fullName.trim().split(/\s+/);
  const params = new URLSearchParams({ domain, first_name: first, last_name: rest.join(" "), api_key: key });
  const r = await getJson<{ data?: { email?: string; score?: number } }>(`https://api.hunter.io/v2/email-finder?${params}`);
  const email = r?.data?.email;
  return email ? { email: email.toLowerCase(), score: r?.data?.score ?? 0 } : null;
}

/**
 * Fills in emails for one company: founders first; if nobody named is reachable,
 * the hiring inbox printed on their site (jobs@, careers@, founders@ …).
 * Returns how many contacts gained an email.
 */
export async function enrichCompany(company: CompanyRow): Promise<number> {
  const conn = db();
  if (!company.domain) return 0;
  const people = conn.prepare("SELECT * FROM people WHERE company_id = ?").all(company.id) as PersonRow[];
  const missing = people.filter((p) => p.email_status === "none" || p.email_status === "guess");
  const reachable = people.some((p) => ["public", "site", "verified"].includes(p.email_status));
  conn.prepare("UPDATE companies SET enriched_at = ? WHERE id = ?").run(new Date().toISOString(), company.id);
  if (reachable && !missing.length) return 0;
  if (!(await hasMailServer(company.domain))) return 0;

  const siteEmails = await emailsOnSite(company.domain);
  const update = conn.prepare("UPDATE people SET email = ?, email_status = ?, email_source = ? WHERE id = ?");
  let filled = 0;
  for (const p of missing) {
    const first = firstName(p.full_name).toLowerCase();
    const onSite = siteEmails.find((e) => {
      const local = e.split("@")[0];
      return first.length >= 2 && (local === first || local.startsWith(`${first}.`) || local.startsWith(first));
    });
    if (onSite) {
      update.run(onSite, "site", `Listed on ${company.domain}`, p.id);
      filled++;
      continue;
    }
    const hunter = await hunterFind(p.full_name, company.domain);
    if (hunter && hunter.score >= 70) {
      update.run(hunter.email, "verified", `Hunter.io (confidence ${hunter.score})`, p.id);
      filled++;
      continue;
    }
    if (p.email_status === "none") {
      const guess = guessFor(p.full_name, company.domain);
      if (guess) {
        update.run(guess, "guess", `Pattern first@${company.domain} (unverified)`, p.id);
        filled++;
      }
    }
  }
  // A hiring inbox on the site is a useful fallback when no founder email is known.
  const preferred = ["jobs", "careers", "hiring", "founders", "talent", "recruiting", "team", "hello", "contact"];
  const inbox = siteEmails
    .filter((e) => isGenericEmail(e))
    .sort((a, b) => {
      const ia = preferred.indexOf(a.split("@")[0]);
      const ib = preferred.indexOf(b.split("@")[0]);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    })[0];
  if (inbox && !people.some((p) => p.email === inbox)) {
    const r = conn
      .prepare(
        "INSERT OR IGNORE INTO people (company_id, full_name, title, email, email_status, email_source, is_founder) VALUES (?, ?, ?, ?, 'site', ?, 0)",
      )
      .run(company.id, `${company.name} hiring inbox`, "Team inbox", inbox, `Listed on ${company.domain}`);
    filled += r.changes;
  }
  return filled;
}

/** The companies worth looking up next: good matches without a published or verified email. */
export function enrichmentCandidates(limit: number): CompanyRow[] {
  return db()
    .prepare(
            `SELECT c.* FROM companies c
             WHERE c.status != 'skipped' AND c.domain IS NOT NULL
               AND COALESCE(c.ai_score, c.best_score, 0) >= ?
               AND (c.enriched_at IS NULL OR julianday(c.enriched_at) < julianday('now', '-7 days'))
               AND (
                 EXISTS (SELECT 1 FROM people p WHERE p.company_id = c.id AND p.email_status IN ('none','guess'))
                 OR NOT EXISTS (SELECT 1 FROM people p WHERE p.company_id = c.id AND p.email_status IN ('public','site','verified'))
               )
             -- large companies from the open list (applied to on their own site) after everybody else; roles that are for you before ones to check first
             ORDER BY NOT EXISTS (SELECT 1 FROM ${ITS_JOBS} WHERE j.company_id = c.id AND j.closed_at IS NULL AND COALESCE(j.board, '') NOT LIKE 'stapply:%') ASC,
               EXISTS (SELECT 1 FROM ${ITS_JOBS} WHERE j.company_id = c.id AND j.closed_at IS NULL AND j.verdict = 'fit') DESC, COALESCE(c.ai_score, c.best_score, 0) DESC LIMIT ?`,
    )
    .all(Math.max(0, getSettings().min_score - 10), limit) as CompanyRow[];
}

export async function enrichCompanies(log: RunLogger, companyIds?: number[], limit = 400): Promise<number> {
  const conn = db();
  const rows = (
    companyIds?.length ? conn.prepare(`SELECT * FROM companies WHERE id IN (${companyIds.map(() => "?").join(",")})`).all(...companyIds) : enrichmentCandidates(limit)
  ) as CompanyRow[];
  log(`Looking for founder emails at ${rows.length} companies (their own sites first)…`);
  let filled = 0;
  let done = 0;
  await pool(rows, 4, async (c) => {
    const n = await enrichCompany(c); // not `filled += await …`, which loses updates across workers
    filled += n;
    done++;
    if (done % 10 === 0) log(`  ${done}/${rows.length} sites checked, ${filled} emails found or guessed`);
  });
  return filled;
}
