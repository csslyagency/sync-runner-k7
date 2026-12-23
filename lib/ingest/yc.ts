import { db } from "../db";
import { getJson, getText, inertiaProps } from "../http";
import { pool, sleep, type RunLogger } from "../runner";
import { decodeEntities, domainOf, relativeAgeToDays, truncate } from "../text";
import { now } from "../db";
import { checkedWithinDays, closeUnseen, markChecked, upsertCompany, upsertJob, upsertPerson } from "./store";

/**
 * Y Combinator startups that are hiring now.
 *   1. yc-oss/api "hiring.json" (a free daily mirror of YC's directory, ~1,400 companies
 *      flagged as hiring) tells us who is hiring and where they hire (regions).
 *   2. YC's public job board (ycombinator.com/jobs/role/...) adds companies with fresh posts.
 *   3. Each company page (ycombinator.com/companies/<slug>) names the founders with
 *      LinkedIn / X links and lists open roles; each job page has the full description.
 * robots.txt allows /jobs/* and /companies/<slug>, but YC's terms of use forbid robots and scraping
 * (ycombinator.com/legal, checked 23 Dec 2026), so this runs only with YC's written permission
 * (COLDDOOR_YC_PERMISSION=1: see ycPagesAllowed).
 */

interface FeedCompany {
  name: string;
  slug: string;
  website?: string;
  one_liner?: string;
  long_description?: string;
  team_size?: number;
  batch?: string;
  status?: string;
  isHiring?: boolean;
  regions?: string[];
  industries?: string[];
  tags?: string[];
  all_locations?: string;
  stage?: string;
}

interface YcJob {
  id: number;
  title: string;
  url: string;
  location?: string;
  role?: string;
  roleSpecificType?: string;
  salaryRange?: string;
  equityRange?: string;
  minExperience?: string;
  visa?: string;
  skills?: { name?: string }[] | string[];
  companyUrl?: string;
  createdAt?: string;
  lastActive?: string;
  description?: string;
}

interface YcFounder {
  full_name: string;
  title?: string;
  founder_bio?: string;
  linkedin_url?: string | null;
  twitter_url?: string | null;
  is_active?: boolean;
}

interface YcCompany {
  slug: string;
  name: string;
  batch_name?: string;
  one_liner?: string;
  website?: string;
  long_description?: string;
  tags?: string[];
  team_size?: number;
  location?: string;
  country?: string;
  founders?: YcFounder[];
}

const BASE = "https://www.ycombinator.com";
const FEED = "https://yc-oss.github.io/api/companies/hiring.json";

// Each board page shows a sample of ~35 postings (and ignores ?page=), so read several.
const BOARD_PATHS = [
  "software-engineer/remote",
  "software-engineer/india",
  "software-engineer",
  "software-engineer/full-stack",
  "software-engineer/frontend",
  "software-engineer/backend",
  "software-engineer/machine-learning",
  "software-engineer/san-francisco",
  "software-engineer/new-york",
];

/** How promising a hiring company is for someone in India open to remote or relocation. */
function priority(c: FeedCompany): number {
  const regions = (c.regions ?? []).map((r) => r.toLowerCase());
  const tags = [...(c.tags ?? []), ...(c.industries ?? [])].map((t) => t.toLowerCase());
  let p = 0;
  if (regions.some((r) => r === "india" || r === "south asia")) p += 5;
  if (regions.includes("fully remote")) p += 4;
  else if (regions.includes("remote")) p += 2;
  else if (regions.includes("partly remote")) p += 1;
  if (regions.some((r) => ["southeast asia", "singapore", "united arab emirates", "middle east and north africa"].includes(r))) p += 1;
  if (tags.some((t) => /saas|b2b|developer tools|artificial intelligence|generative ai|ai\b|fintech|e-commerce|ecommerce|marketplace|consumer|productivity|crm|sales|payments|education/.test(t))) p += 2;
  if (tags.some((t) => /hard tech|hardware|biotech|robotics|manufacturing|aerospace|drug|therapeutics|climate hardware|semiconductors/.test(t))) p -= 3;
  if ((c.team_size ?? 0) >= 2 && (c.team_size ?? 0) <= 150) p += 1;
  const year = Number(/(\d{4})/.exec(c.batch ?? "")?.[1] ?? 0);
  if (year >= 2023) p += 1;
  return p;
}

function shortBatch(batch?: string): string | null {
  if (!batch) return null;
  const m = /(Winter|Summer|Fall|Spring|X)\s*(\d{4})/i.exec(batch);
  if (!m) return batch;
  return `${m[1][0].toUpperCase()}${m[2].slice(2)}`;
}

function remoteOf(location: string): string | null {
  if (!/remote/i.test(location)) return null;
  const m = /remote\s*\(([^)]+)\)/i.exec(location);
  return m ? `Remote (${m[1]})` : "Remote";
}

function skillsText(skills: YcJob["skills"]): string {
  if (!Array.isArray(skills)) return "";
  return skills
    .map((s) => (typeof s === "string" ? s : s?.name ?? ""))
    .filter(Boolean)
    .join(", ");
}

/** Without that permission nothing checks the roles read from YC's pages before: each goes three weeks after it was last seen. */
export const closeUnchecked = (): number => closeUnseen({ source: "yc", boardPrefix: "yc:" }, new Date(Date.now() - 21 * 86_400_000).toISOString());

const isEngineering = (j: YcJob) => j.role === "eng" || /engineer|developer|swe\b|programmer/i.test(j.title);

export async function collectYc(
  log: RunLogger,
  { maxAgeDays = 60, maxCompanies = 2000, recheckDays = 3 } = {},
): Promise<{ postings: number; companies: number }> {
  // 1. Who is hiring (feed)
  const feed = (await getJson<FeedCompany[]>(FEED, { timeoutMs: 60_000 })) ?? [];
  const feedBySlug = new Map(feed.map((c) => [c.slug, c]));
  log(`YC hiring feed: ${feed.length} companies flagged as hiring`);

  // 2. Fresh posts on YC's own job board
  const boardSlugs = new Set<string>();
  for (const path of BOARD_PATHS) {
    const r = await getText(`${BASE}/jobs/role/${path}`);
    const props = r.ok ? inertiaProps<{ jobPostings?: YcJob[] }>(r.text) : null;
    for (const j of props?.jobPostings ?? []) {
      const age = relativeAgeToDays(j.createdAt);
      const slug = j.companyUrl?.split("/").pop();
      if (slug && age !== null && age <= maxAgeDays) boardSlugs.add(slug);
    }
    await sleep(500);
  }
  log(`YC job board: ${boardSlugs.size} companies with posts under ${maxAgeDays} days old`);

  // 3. Read every hiring company (most promising for you first), plus board companies
  const ranked = feed
    .filter((c) => c.isHiring !== false && (c.status ?? "Active") === "Active")
    .map((c) => ({ slug: c.slug, p: priority(c) }))
    .sort((a, b) => b.p - a.p);
  // Daily runs re-read job-board companies every time and everyone else every `recheckDays`.
  const due = ranked.slice(0, maxCompanies).map((x) => x.slug).filter((s) => !checkedWithinDays("yc", s, recheckDays));
  const slugs = [...new Set([...boardSlugs, ...due])];
  log(`Reading ${slugs.length} YC company pages (${boardSlugs.size} with fresh job-board posts, the rest not checked in ${recheckDays} days)…`);

  let companies = 0;
  let postings = 0;
  let read = 0;
  await pool(slugs, 3, async (slug) => {
    const started = now();
    const board = `yc:${slug}`;
    const r = await getText(`${BASE}/companies/${slug}`);
    await sleep(400);
    const props = r.ok ? inertiaProps<{ company?: YcCompany; jobPostings?: YcJob[] }>(r.text) : null;
    const c = props?.company;
    if (!c) {
      read++;
      if (r.status === 404) closeUnseen({ board }, started);
      return;
    }
    markChecked("yc", slug, true);
    const jobs = (props?.jobPostings ?? []).filter((j) => {
      const age = relativeAgeToDays(j.createdAt);
      return isEngineering(j) && age !== null && age <= maxAgeDays;
    });
    if (!jobs.length) {
      closeUnseen({ board }, started); // its earlier roles are gone or older than the cut-off
      read++; // hiring flag but no fresh engineering role: not worth an email
      if (read % 100 === 0) log(`  ${read}/${slugs.length} pages read · ${companies} companies with a fresh engineering role (${postings} roles)`);
      return;
    }
    const f = feedBySlug.get(slug);
    const companyId = upsertCompany({
      name: c.name,
      website: c.website ?? f?.website ?? null,
      domain: domainOf(c.website ?? f?.website),
      one_liner: c.one_liner ?? f?.one_liner ?? null,
      description: c.long_description ? truncate(decodeEntities(c.long_description), 3000) : f?.long_description ? truncate(f.long_description, 3000) : null,
      location: c.location ?? f?.all_locations ?? null,
      country: c.country ?? null,
      team_size: c.team_size ?? f?.team_size ?? null,
      batch: shortBatch(c.batch_name ?? f?.batch),
      tags: [...new Set([...(c.tags ?? []), ...(f?.industries ?? [])])].join(", ") || null,
      yc_slug: slug,
      regions: (f?.regions ?? []).join(", ") || null,
    });
    for (const founder of c.founders ?? []) {
      if (founder.is_active === false || !founder.full_name) continue;
      upsertPerson(companyId, {
        full_name: founder.full_name.trim(),
        title: founder.title || "Founder",
        bio: founder.founder_bio ? truncate(decodeEntities(founder.founder_bio), 1200) : null,
        linkedin_url: founder.linkedin_url || null,
        twitter_url: founder.twitter_url || null,
        is_founder: true,
      });
    }
    for (const j of jobs.slice(0, 6)) {
      // Job descriptions don't change; only fetch the ones we don't have yet.
      const known = db().prepare("SELECT text FROM jobs WHERE source = 'yc' AND source_id = ?").get(String(j.id)) as { text: string | null } | undefined;
      let description = "";
      if (!known?.text || known.text.length < 400) {
        const jr = await getText(`${BASE}${j.url}`);
        await sleep(350);
        description = (jr.ok ? inertiaProps<{ job?: YcJob }>(jr.text)?.job?.description : "") ?? "";
      }
      const age = relativeAgeToDays(j.createdAt) ?? 0;
      upsertJob({
        source: "yc",
        source_id: String(j.id),
        company_id: companyId,
        title: j.title,
        location: j.location ?? null,
        remote: remoteOf(j.location ?? ""),
        visa: j.visa ?? null,
        salary: [j.salaryRange, j.equityRange && `${j.equityRange} equity`].filter(Boolean).join(" · ") || null,
        experience: j.minExperience ?? null,
        url: `${BASE}${j.url}`,
        apply_url: `${BASE}${j.url}`,
        text: known?.text && known.text.length >= 400
          ? known.text
          : [
              c.one_liner,
              j.roleSpecificType && `Role type: ${j.roleSpecificType}`,
              skillsText(j.skills) && `Skills: ${skillsText(j.skills)}`,
              description ? truncate(decodeEntities(description), 6000) : null,
            ]
              .filter(Boolean)
              .join("\n\n"),
        posted_at: new Date(Date.now() - age * 86_400_000).toISOString(),
        contact_emails: [],
        poster: null,
        board,
      });
      postings++;
    }
    closeUnseen({ board }, started);
    companies++;
    read++;
    if (read % 100 === 0) log(`  ${read}/${slugs.length} pages read · ${companies} companies with a fresh engineering role (${postings} roles)`);
  });
  return { postings, companies };
}
