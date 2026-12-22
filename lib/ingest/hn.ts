import { get } from "../freelance/fetch";
import type { RunLogger } from "../runner";
import {
  domainOf,
  extractEmails,
  htmlToText,
  isCompanyHost,
  isGenericEmail,
  isPersonalDomain,
  truncate,
} from "../text";
import { db, now } from "../db";
import { closeUnseen, upsertCompany, upsertJob, upsertPerson } from "./store";

/**
 * Hacker News "Ask HN: Who is hiring?" — posted on the first weekday of each month.
 * Posts are usually written by founders or the hiring engineer, and many include an
 * email address offered for applications, which makes them the best source of
 * founder contacts that are fine to write to.
 */

interface AlgoliaHit {
  objectID: string;
  title: string;
  created_at: string;
  num_comments: number;
}

interface AlgoliaItem {
  id: number;
  author: string | null;
  created_at: string;
  text: string | null;
  children?: AlgoliaItem[];
}

const ROLE_RE =
  /\b(engineer(ing)?|developer|dev\b|swe|sde|programmer|full[\s-]?stack|front[\s-]?end|back[\s-]?end|devops|sre|platform|infra(structure)?|data|ml|ai\b|llm|machine learning|scientist|research|designer|product|founding|mobile|ios|android|web|architect|cto|intern|staff|principal|senior|lead|head of|manager|qa|security|technical)\b/i;
const SALARY_RE = /([$€£₹]\s?\d)|(\d+\s?[kK]\b)|\b(salary|equity|lpa|lakh|ote|comp(ensation)?)\b/i;
const REMOTE_RE = /\b(remote|onsite|on-site|on site|hybrid|in[-\s]office|in[-\s]person|wfh|distributed)\b/i;
const URL_RE = /(https?:\/\/\S+|www\.\S+|\b[a-z0-9-]+\.(com|io|ai|co|dev|app|org|net|so|xyz|tech|sh|inc|health|bio|fm|us|uk|de|in)\b\/?\S*)/i;

function classifyRemote(header: string, body: string): string | null {
  const h = header.toLowerCase();
  const b = body.slice(0, 4000);
  const isRemote =
    /\bremote\b|\bdistributed\b|\bwfh\b|\banywhere\b/.test(h) ||
    /\b(fully remote|remote[- ]first|100% remote|remote[- ]friendly|work remotely|remote (position|role|team|ok))\b/i.test(b);
  const isHybrid = /\bhybrid\b/.test(h);
  const isOnsite = /\bonsite\b|\bon-site\b|\bon site\b|\bin[-\s]office\b|\bin[-\s]person\b/.test(h);
  if (!isRemote) return isHybrid ? "Hybrid" : isOnsite ? "Onsite" : null;
  // Only look at the header and sentences that talk about remote work, so that
  // "customers worldwide" or "join us" do not decide where you can work from.
  const remoteSentences = (b.match(/[^.\n]*\b(remote|remotely|anywhere|time ?zones?|distributed)\b[^.\n]*/gi) ?? []).join(" ");
  const scopeText = `${header} ${remoteSentences}`;
  let scope = "";
  if (/\b(worldwide|anywhere|global(ly)?|any time ?zone|all time ?zones|international(ly)?|any country)\b/i.test(scopeText)) scope = "worldwide";
  else if (/\b(India|APAC|Asia|IST)\b/.test(scopeText)) scope = "India/APAC";
  else if (/\b(US|U\.S\.|USA|United States|EST|PST|CST|ET|PT)\b/.test(scopeText)) scope = "US";
  else if (/\b(EU|Europe|European|UK|EMEA|CET|GMT)\b/.test(scopeText)) scope = "Europe";
  else if (/\b(Canada|Americas|LATAM|North America|South America|Mexico|Brazil)\b/i.test(scopeText)) scope = "Americas";
  const base = isOnsite || isHybrid ? "Remote or onsite" : "Remote";
  return scope ? `${base} (${scope})` : base;
}

export function classifyVisa(header: string, body: string): string | null {
  const all = `${header}\n${body}`;
  if (/\b(no visa|not (able to )?sponsor|cannot sponsor|can't sponsor|unable to sponsor|without (visa )?sponsorship|no sponsorship|must (already )?have (the )?right to work)\b/i.test(all))
    return "No visa sponsorship";
  if (/\bvisa\b|\bsponsor(ship|s)?\b.*\bvisas?\b|\brelocation (assistance|support|package|help)\b|\bwe (will )?relocate\b/i.test(all)) return "Visa/relocation mentioned";
  return null;
}

export function experienceAsk(text: string): string | null {
  let max = 0;
  for (const m of text.matchAll(/(\d{1,2})\s*\+?\s*(?:-\s*\d{1,2}\s*)?(?:years?|yrs?)\b(?:\s+of)?(?:\s+\w+){0,4}?\s+(?:experience|exp\b)/gi)) {
    const n = Number(m[1]);
    if (n > max && n < 30) max = n;
  }
  return max ? `${max}+ years` : null;
}

function founderHint(text: string): boolean {
  return /\b(i'?m|i am|i’m)\s+(the\s+|a\s+|one of the\s+)?(co-?founder|founder|ceo|cto)\b|\bfounder here\b|\b(co-?founder|ceo|cto),?\s+here\b|\bemail me\b|\breach out to me\b|\bmy email\b|\bdm me\b/i.test(
    text,
  );
}

function nameFromEmail(email: string): string | null {
  const local = email.split("@")[0].split("+")[0];
  if (isGenericEmail(email)) return null;
  const parts = local.split(/[._-]/).filter(Boolean);
  if (!parts.length || parts.some((p) => !/^[a-z]{2,15}$/.test(p))) return null;
  if (parts.length === 1 && parts[0].length < 3) return null;
  return parts.slice(0, 2).map((p) => p[0].toUpperCase() + p.slice(1)).join(" ");
}

export interface ParsedHnPost {
  company: string;
  batch: string | null;
  title: string;
  location: string | null;
  remote: string | null;
  visa: string | null;
  salary: string | null;
  experience: string | null;
  website: string | null;
  domain: string | null;
  applyUrl: string | null;
  emails: string[];
  text: string;
  founderPoster: boolean;
}

export function parseHnPost(html: string): ParsedHnPost | null {
  const text = htmlToText(html);
  const header = htmlToText(html.split(/<p>/i)[0]).split("\n")[0].trim();
  let parts = header.split(/\s*\|\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) parts = header.split(/\s+[–—-]\s+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2 || header.length > 400) return null;

  const rawCompany = parts[0];
  const batch = /\(\s*YC\s*([WSFX]\d{2})\s*\)/i.exec(rawCompany)?.[1]?.toUpperCase() ?? /\bYC\s*([WSFX]\d{2})\b/i.exec(header)?.[1]?.toUpperCase() ?? null;
  const company = truncate(
    rawCompany
      .replace(/\(.*?\)/g, "")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/\s+\(?(https?|www)\S*$/i, "")
      .trim(),
    80,
  );
  if (!company || company.length < 2) return null;
  // People looking for work sometimes post in the hiring thread, and some headers start with the role.
  if (/^(seeking|looking for|available|location:|remote\b|hiring\b|we('| a)re hiring|\*)/i.test(company)) return null;
  if (/^(senior |junior |lead |staff |principal )?(software|full[\s-]?stack|front[\s-]?end|back[\s-]?end|ml|ai|data|devops|platform) (engineer|developer)s?\b/i.test(company)) return null;

  const roles: string[] = [];
  const locs: string[] = [];
  let salary: string | null = null;
  let website: string | null = null;
  for (const p of parts.slice(1)) {
    const urlMatch = URL_RE.exec(p);
    if (urlMatch && p.length < 120 && !ROLE_RE.test(p.replace(urlMatch[0], ""))) {
      website ??= urlMatch[0].replace(/[),.]+$/, "");
      continue;
    }
    if (SALARY_RE.test(p) && /\d/.test(p)) {
      salary ??= truncate(p, 80);
      continue;
    }
    if (REMOTE_RE.test(p) || /\bvisa\b/i.test(p)) {
      locs.push(p);
      continue;
    }
    if (ROLE_RE.test(p) && p.length < 160) {
      roles.push(p);
      continue;
    }
    if (p.length < 80) locs.push(p);
  }

  const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&#x2F;/g, "/").replace(/&amp;/g, "&"));
  const companyLinks = links.filter((u) => {
    const d = domainOf(u);
    return d && isCompanyHost(d);
  });
  const applyUrl =
    links.find((u) => /job|career|apply|greenhouse|lever|ashby|workable|recruitee|hiring|join|position|opening|work-with-us|wellfound|workatastartup/i.test(u)) ?? null;
  const emails = extractEmails(text);

  let domain = domainOf(website);
  if (domain && !isCompanyHost(domain)) domain = null;
  if (!domain) {
    const emailDomain = emails.map((e) => e.split("@")[1]).find((d) => !isPersonalDomain(d));
    domain = emailDomain ?? domainOf(companyLinks[0]) ?? null;
  }
  if (domain) domain = domain.replace(/^(careers|jobs|apply|boards)\./, "");
  if (!website && domain) website = `https://${domain}`;
  if (website && !/^https?:/i.test(website)) website = `https://${website}`;

  return {
    company,
    batch,
    title: roles.length ? truncate(roles.join(" / "), 200) : "Engineering roles (see post)",
    location: locs.length ? truncate(locs.join(" | "), 160) : null,
    remote: classifyRemote(header, text),
    visa: classifyVisa(header, text),
    salary,
    experience: experienceAsk(text),
    website,
    domain,
    applyUrl,
    emails,
    text,
    founderPoster: founderHint(text),
  };
}

/** Picks who to write to: a named person at the company first, then a hiring inbox. */
function pickContact(emails: string[], domain: string | null): string | null {
  if (!emails.length) return null;
  const score = (e: string) => {
    const d = e.split("@")[1];
    let s = 0;
    if (domain && (d === domain || d.endsWith(`.${domain}`))) s += 4;
    if (!isGenericEmail(e)) s += 2;
    if (isPersonalDomain(d)) s += 1;
    return s;
  };
  return [...emails].sort((a, b) => score(b) - score(a))[0];
}

export async function collectHackerNews(log: RunLogger, { threads = 2 } = {}): Promise<{ posts: number; kept: number }> {
  const list = (await get("https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=20", "json")) as { hits?: AlgoliaHit[] } | null;
  const hiring = (list?.hits ?? []).filter((h) => /who is hiring/i.test(h.title)).slice(0, Math.max(1, threads));
  if (!hiring.length) throw new Error("Could not find a 'Who is hiring?' thread on Hacker News");
  let posts = 0;
  let kept = 0;
  const boards: string[] = [];
  for (const thread of hiring) {
    const started = now();
    const board = `hn:${thread.objectID}`;
    log(`Reading "${thread.title}" (${thread.num_comments} comments)`);
    const item = (await get(`https://hn.algolia.com/api/v1/items/${thread.objectID}`, "json", { timeoutMs: 90_000 })) as AlgoliaItem | null;
    const children = item?.children ?? [];
    for (const c of children) {
      if (!c.text || !c.author) continue;
      posts++;
      const p = parseHnPost(c.text);
      if (!p) continue;
      const companyId = upsertCompany({
        name: p.company,
        website: p.website,
        domain: p.domain,
        batch: p.batch,
        one_liner: null,
      });
      const contactEmail = pickContact(p.emails, p.domain);
      if (contactEmail) {
        const named = nameFromEmail(contactEmail);
        upsertPerson(companyId, {
          full_name: named ?? `${c.author} (HN)`,
          title: p.founderPoster ? "Founder / hiring lead (posted on HN)" : "Hiring contact (from HN post)",
          hn_user: c.author,
          email: contactEmail,
          email_status: "public",
          email_source: "Written in their Hacker News job post",
          is_founder: p.founderPoster,
        });
      }
      upsertJob({
        source: "hn",
        source_id: String(c.id),
        company_id: companyId,
        title: p.title,
        location: p.location,
        remote: p.remote,
        visa: p.visa,
        salary: p.salary,
        experience: p.experience,
        url: `https://news.ycombinator.com/item?id=${c.id}`,
        apply_url: p.applyUrl,
        text: p.text,
        posted_at: c.created_at,
        contact_emails: p.emails,
        poster: c.author,
        board,
      });
      kept++;
    }
    if (children.length) {
      boards.push(board);
      closeUnseen({ board }, started); // posts deleted from the thread
    }
    log(`  ${children.length} posts read, ${kept} stored so far`);
  }
  // Threads older than the last N months drop out of the list.
  if (boards.length) {
    const closed = db()
      .prepare(`UPDATE jobs SET closed_at = ? WHERE source = 'hn' AND closed_at IS NULL AND (board IS NULL OR board NOT IN (${boards.map(() => "?").join(",")}))`)
      .run(now(), ...boards).changes;
    if (closed) log(`  ${closed} posts from older threads closed`);
  }
  return { posts, kept };
}
