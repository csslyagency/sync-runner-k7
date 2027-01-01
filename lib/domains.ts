import dns from "node:dns/promises";
import { db, now } from "./db";
import { freshJobSql, ITS_JOBS } from "./freshness";
import { getText } from "./http";
import { mayRead } from "./robots";
import { pool, type RunLogger } from "./runner";
import { getSettings } from "./settings";
import { isCompanyHost } from "./text";

/**
 * Finds the website of companies ColdDoor knows only by name (most come from job boards: Ashby,
 * Greenhouse, Keka, Lever, Zoho…), so their founder's address can be looked up like everyone
 * else's. On 18 Dec, 1,026 of 1,096 good recent matches without a trusted address had no known
 * website, so they were never looked up; that's why the hourly runs kept finding "No new matches".
 *
 * Where it looks, best first:
 *  1. the job's own links: an application page on the company's own domain;
 *  2. the job post's text and its page on the careers service (most show the company's site in
 *     the header, or in their data);
 *  3. a guess from the name (acme.com, acme.io, getacme.com…), only kept when the site answers
 *     and its title names the company.
 * A site is only taken when it matches the company's name (in the domain, or the home page's
 * title), and never when another company in ColdDoor already has it (no second email to the same
 * team). Each company is checked at most once every 14 days (source_checks, kept between runs).
 */

const RECHECK_DAYS = 14;

/** The registrable part of a host: careers.acme.co.in → acme.co.in, jobs.acme.com → acme.com. */
export function siteOf(host: string): string {
  const h = host.toLowerCase().replace(/^www\./, "");
  const parts = h.split(".");
  const twoPart = /^(co|com|org|net|ac|gov|edu)\.[a-z]{2}$/.test(parts.slice(-2).join("."));
  return parts.slice(twoPart ? -3 : -2).join(".");
}

// hosts on almost every page that are never a company's own site: CDNs, trackers, social, tools, job sites
const NEVER =
  /(^|\.)(cloudflare|cloudfront|amazonaws|akamai|fastly|jsdelivr|unpkg|googleapis|gstatic|google|googletagmanager|google-analytics|doubleclick|facebook|fbcdn|instagram|linkedin|twitter|x|youtube|ytimg|vimeo|tiktok|wikipedia|github|gitlab|apple|microsoft|office|live|hubspot|hsforms|hs-scripts|segment|sentry|intercom|zendesk|freshdesk|wordpress|wp|wix|squarespace|shopify|stripe|w3|schema|gravatar|typekit|fontawesome|bootstrapcdn|jquery|mailchimp|calendly|glassdoor|indeed|naukri|crunchbase|angel|wellfound|ycombinator|producthunt|notion|medium|substack|whatsapp|telegram|t|me|cookiebot|onetrust|recaptcha|hcaptcha|vercel|netlify|herokuapp|webflow|framer|figma|canva|ashbyhq|greenhouse|lever|keka|zohorecruit|zoho|workable|recruitee|smartrecruiters|breezy|teamtailor|bamboohr|rippling|personio|jobvite|pinpointhq|comeet|myworkdayjobs|workday|icims|successfactors|taleo|oraclecloud|darwinbox|freshteam|kekahr|join|careers-page|applytojob|jazzhr|gem|dover|otta|welcometothejungle|remoteok|remotive|weworkremotely|himalayas|jobicy|adzuna|jooble|cutshort|instahyre|hirist|iimjobs|foundit|monsterindia|shine|apna|internshala)\.[a-z.]+$/i;

const GENERIC_WORDS = /\b(inc|llc|ltd|limited|gmbh|pvt|private|technologies|technology|tech|labs|lab|hq|co|corp|corporation|company|software|systems|solutions|services|group|global|the|and|of|india|ai|io|app|apps)\b/g;

/** "Acme Robotics Pvt Ltd" → ["acmerobotics", "acme", "robotics"]: what a domain or a title should contain. */
export function nameTokens(name: string): { compact: string; words: string[] } {
  const clean = name
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/\.(com|io|ai|co|in|net|org|app|dev)\b/g, " ") // "Hear.com" is Hear
    .replace(/&/g, " and ");
  const words = clean
    .replace(GENERIC_WORDS, " ")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);
  return { compact: words.join(""), words };
}

// what may follow a company's name in its domain (pditechnologies.com, acmehq.com)
const NAME_SUFFIX = /^(technologies|technology|tech|labs|lab|hq|inc|app|apps|ai|io|software|systems|solutions|global|group|games|studio|studios|health|data|cloud|security|network|networks|team|works)?$/;

/**
 * The domain starts with the company's name (acme.com, getacme.com, acmerobotics.ai,
 * pditechnologies.com). Strict on purpose: a wrong website means writing to the wrong founder.
 */
export function domainMatchesName(domain: string, name: string): boolean {
  const label = domain.split(".")[0].replace(/-/g, "");
  const bare = label.replace(/^(get|try|use|join|hello|go|my|with|the|hey|meet)(?=.{3,})/, "");
  const { compact, words } = nameTokens(name);
  if (compact.length < 3) return false;
  if (label === compact || bare === compact) return true;
  if (bare.startsWith(compact) && (compact.length >= 4 || NAME_SUFFIX.test(bare.slice(compact.length)))) return true; // acmerobotics(hq)
  if (compact.startsWith(bare) && bare.length >= 4 && words.length > 1 && bare.startsWith(words[0])) return true; // acme.com for Acme Robotics
  return false;
}

/** The company's full name without legal endings or places: "Invisible Technologies Pvt Ltd (India)" → "invisibletechnologies". */
export function fullName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/\.(com|io|ai|co|in|net|org|app|dev)\b/g, " ")
    .replace(/\b(inc|llc|ltd|limited|gmbh|pvt|private|corp|corporation|co|plc|sa|ag|bv|india|usa|us|uk|emea|apac)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "");
}

/** A page's title (and og:site_name) names the company; `strict`: its full name, not only the first word. */
export function titleNames(html: string, name: string, { strict = false } = {}): boolean {
  const title = (/<title[^>]*>([\s\S]{0,300}?)<\/title>/i.exec(html)?.[1] ?? "").toLowerCase();
  const site = (/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']{1,120})/i.exec(html)?.[1] ?? "").toLowerCase();
  const text = `${title} ${site}`.replace(/[^a-z0-9]+/g, "");
  if (strict) return fullName(name).length >= 4 && text.includes(fullName(name));
  const { compact, words } = nameTokens(name);
  if (compact.length >= 4 && text.includes(compact)) return true;
  return words.length > 0 && words.every((w) => text.includes(w));
}

/** The company sites a text mentions, with how often (job boards, CDNs and social sites left out). */
export function sitesIn(text: string, weight = 1, into = new Map<string, number>()): Map<string, number> {
  // also "https:\/\/acme.com" (inside JSON on the page)
  for (const m of text.matchAll(/https?:(?:\\?\/){2}([a-z0-9][a-z0-9.-]*\.[a-z]{2,})(?=[/:?#"'\s<>\\)]|$)/gi)) {
    const host = m[1].toLowerCase();
    if (!isCompanyHost(host) || NEVER.test(host)) continue;
    const site = siteOf(host);
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(site)) continue;
    into.set(site, (into.get(site) ?? 0) + weight);
  }
  return into;
}

async function resolves(domain: string): Promise<boolean> {
  try {
    const answer = await Promise.race([dns.resolve4(domain), new Promise<never>((_, no) => setTimeout(() => no(new Error("slow")), 4000))]);
    return answer.length > 0;
  } catch {
    return false;
  }
}

/** The site answers and its home page names the company (and, for a guess, says it hires). */
async function homeNames(domain: string, name: string, { hiring = false } = {}): Promise<boolean> {
  if (!(await resolves(domain)) || !(await mayRead(`https://${domain}/`))) return false;
  const page = await getText(`https://${domain}`, { timeoutMs: 8000, maxBytes: 400_000 });
  if (!page.ok || !page.text) return false;
  // a parked or for-sale domain, or one that sends you elsewhere, isn't the company's site
  if (/domain (is )?for sale|buy this domain|parked (free|domain)|sedo|dan\.com|hugedomains/i.test(page.text.slice(0, 20_000))) return false;
  const landed = (() => {
    try {
      return siteOf(new URL(page.finalUrl).hostname);
    } catch {
      return domain;
    }
  })();
  if (landed !== domain && !domainMatchesName(landed, name)) return false;
  if (!titleNames(page.text, name, { strict: hiring })) return false; // a guess: the full name
  // a guessed site must also show it hires: a company with open roles links its careers or jobs page
  return !hiring || /\b(careers?|jobs|join (us|our team)|we'?re hiring|open (roles|positions))\b/i.test(page.text);
}

interface Lookup {
  id: number;
  key: string;
  name: string;
  jobs: { url: string | null; apply_url: string | null; text: string | null; source?: string | null }[];
}

// careers services whose pages show the company's site: when the page didn't, a guess from the name is too risky
const SHOWS_SITE = /^(greenhouse|lever|ashby|workable|smartrecruiters|recruitee|teamtailor|personio|bamboohr|rippling|jobvite|pinpoint|comeet|breezy|workday)$/;

/** One company's website, or null (and why). */
export async function findDomain(c: Lookup): Promise<{ domain: string | null; how: string }> {
  const seen = new Map<string, number>();
  // 1. the application page itself, on the company's own domain (weighted most)
  for (const j of c.jobs) for (const u of [j.apply_url, j.url]) if (u) sitesIn(`${u} `, 5, seen);
  // 2. links in the posts
  for (const j of c.jobs) if (j.text) sitesIn(j.text, 1, seen);
  const pick = () => [...seen.entries()].sort((a, b) => b[1] - a[1]).map(([d]) => d);
  const named = pick().find((d) => domainMatchesName(d, c.name));
  if (named && (await resolves(named))) return { domain: named, how: "job links" };
  // 3. the job's page on the careers service: its header or data usually carries the company's site
  const page = c.jobs.map((j) => j.url).find((u): u is string => Boolean(u && /^https?:\/\//.test(u)));
  if (page && (await mayRead(page))) {
    const r = await getText(page, { timeoutMs: 10_000, maxBytes: 1_500_000 });
    if (r.ok && r.text) {
      sitesIn(r.text, 2, seen);
      const fromPage = pick();
      const hit = fromPage.find((d) => domainMatchesName(d, c.name));
      if (hit && (await resolves(hit))) return { domain: hit, how: "careers page" };
      // a site the page points to often, whose home page names the company
      for (const d of fromPage.slice(0, 2)) if (await homeNames(d, c.name)) return { domain: d, how: "careers page, checked" };
    }
  }
  // 4. a guess from the name, kept only when the site names the company; not for companies on a
  //    careers service that shows the site (if its page didn't, the guess is likely someone else's)
  const { compact } = nameTokens(c.name);
  const guessable = !c.jobs.some((j) => SHOWS_SITE.test(j.source ?? ""));
  if (guessable && compact.length >= 4 && compact.length <= 24) {
    for (const d of [`${compact}.com`, `${compact}.io`, `${compact}.ai`, `get${compact}.com`, `${compact}hq.com`]) {
      if (await homeNames(d, c.name, { hiring: true })) return { domain: d, how: "name, checked" };
    }
  }
  return { domain: null, how: "not found" };
}

/**
 * Companies worth a website search for this person: a recent role that fits (score at least 10
 * under your minimum, like the email search), no email from you yet, no website known.
 */
export function domainCandidates(limit: number): { key: string; score: number }[] {
  const min = Math.max(0, getSettings().min_score - 10);
  return db()
    .prepare(
      `SELECT c."key" AS "key", COALESCE(c.ai_score, c.best_score, 0) AS score FROM companies c
       WHERE c.status != 'skipped' AND (c.domain IS NULL OR c.domain = '')
         AND NOT EXISTS (SELECT 1 FROM drafts d WHERE d.company_id = c.id AND d.kind = 'first')
         AND EXISTS (SELECT 1 FROM ${ITS_JOBS} WHERE j.company_id = c.id AND ${freshJobSql("j")} AND (j.rule_score >= ? OR c.ai_score >= ?))
       ORDER BY score DESC LIMIT ?`,
    )
    .all(min, min, limit) as { key: string; score: number }[];
}

/**
 * Looks for the websites of these companies (in the shared catalogue, by id), saves the ones it
 * finds, and notes every check so a company isn't searched again for 14 days. Returns the ids
 * that got a website. Logs counts only (the run logs are public).
 */
export async function findDomains(log: RunLogger, ids: number[], { budgetMs = 4 * 60_000, max = 40 } = {}): Promise<number[]> {
  const conn = db();
  const checked = new Set(
    (
      conn
        .prepare(`SELECT "key" FROM source_checks WHERE source = 'domain' AND julianday(checked_at) > julianday('now', ?)`)
        .all(`-${RECHECK_DAYS} days`) as { key: string }[]
    ).map((r) => r.key),
  );
  const todo: Lookup[] = [];
  for (const id of ids) {
    const c = conn.prepare(`SELECT id, "key", name, domain FROM companies WHERE id = ?`).get(id) as { id: number; key: string; name: string; domain: string | null } | undefined;
    if (!c || c.domain || checked.has(c.key)) continue;
    if (todo.length >= max) break; // best matches first; the rest wait for the next run
    const jobs = conn.prepare("SELECT url, apply_url, text, source FROM jobs WHERE company_id = ? ORDER BY COALESCE(posted_at, created_at) DESC LIMIT 4").all(id) as Lookup["jobs"];
    todo.push({ id: c.id, key: c.key, name: c.name, jobs });
  }
  if (!todo.length) return [];
  log(`Finding websites for ${todo.length} companies with good roles and no known site…`);
  const started = Date.now();
  const found: number[] = [];
  let taken = 0;
  const how = new Map<string, number>();
  await pool(todo, 4, async (c) => {
    if (Date.now() - started > budgetMs) return; // the rest wait for the next run
    let result: { domain: string | null; how: string };
    try {
      result = await findDomain(c);
    } catch {
      result = { domain: null, how: "error" };
    }
    let note = result.how;
    if (result.domain) {
      const other = conn.prepare("SELECT id FROM companies WHERE (domain = ? OR domain LIKE ?) AND id != ? LIMIT 1").get(result.domain, `%.${result.domain}`, c.id) as { id: number } | undefined;
      if (other) {
        taken++;
        note = "site already belongs to another company";
      } else {
        conn.prepare("UPDATE companies SET domain = ?, website = COALESCE(NULLIF(website, ''), ?), updated_at = ? WHERE id = ? AND (domain IS NULL OR domain = '')").run(result.domain, `https://${result.domain}`, now(), c.id);
        found.push(c.id);
        how.set(result.how, (how.get(result.how) ?? 0) + 1);
      }
    }
    conn
      .prepare(`INSERT OR REPLACE INTO source_checks (source, "key", checked_at, ok, note) VALUES ('domain', ?, ?, ?, ?)`)
      .run(c.key, now(), result.domain && note === result.how ? 1 : 0, result.domain ? `${result.domain} (${note})` : note);
  });
  log(`  Websites found for ${found.length} of ${todo.length}${taken ? ` (${taken} already belonged to another company)` : ""}${how.size ? `: ${[...how.entries()].map(([k, v]) => `${v} from ${k}`).join(", ")}` : ""}`);
  return found;
}
