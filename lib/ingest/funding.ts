import crypto from "node:crypto";
import { aiReady, fundingRounds, QuotaError } from "../ai";
import { getText } from "../http";
import type { RunLogger } from "../runner";
import { pool } from "../runner";
import { robotsAllows } from "./jsonld";
import { checkedWithinDays, markChecked, upsertCompany } from "./store";

/**
 * Recently funded startups, from public news feeds (made for feed readers): Inc42 (and its weekly
 * funding round-up), Entrackr, YourStory, Economic Times funding, TechCrunch (venture and funding),
 * Crunchbase News, TheSaaSNews, EU-Startups, and Google News searches for rounds in India and the US.
 * Gemini's light model reads the headlines in one batch and says who raised what; each startup's
 * website comes from the article's links or a few likely domains whose page names the company.
 * Feeds that refuse automated readers (Entrackr, FinSMEs, VentureBeat on 12 Dec) aren't used.
 */

const gnews = (gl: "IN" | "US") =>
  `https://news.google.com/rss/search?q=${encodeURIComponent(
    'startup (raises OR raised OR secures OR bags) ("pre-seed" OR seed OR "Series A" OR "Series B" OR funding) when:3d',
  )}&hl=en-${gl}&gl=${gl}&ceid=${gl}:en`;

const FEEDS = [
  // India
  { name: "Inc42", url: "https://inc42.com/feed/" },
  { name: "Inc42 funding round-up", url: "https://inc42.com/tag/funding-galore/feed/" },
  { name: "Entrackr", url: "https://entrackr.com/rss" },
  { name: "YourStory", url: "https://yourstory.com/feed" },
  { name: "Economic Times funding", url: "https://economictimes.indiatimes.com/tech/funding/rssfeeds/78570540.cms" },
  { name: "Google News India", url: gnews("IN") },
  // global
  { name: "TechCrunch venture", url: "https://techcrunch.com/category/venture/feed/" },
  { name: "TechCrunch funding", url: "https://techcrunch.com/tag/funding/feed/" },
  { name: "Crunchbase News", url: "https://news.crunchbase.com/feed/" },
  { name: "TheSaaSNews", url: "https://www.thesaasnews.com/rss" },
  { name: "EU-Startups", url: "https://www.eu-startups.com/feed/" },
  { name: "Google News US", url: gnews("US") },
];

const FUNDING_WORDS = /\b(raises?|raised|secures?|bags|nets|lands|closes|funding|pre-?seed|seed round|series [a-f])\b/i;
const MEDIA = /(techcrunch|inc42|yourstory|google|twitter|x\.com|linkedin|facebook|instagram|youtube|crunchbase|medium|bloomberg|reuters|forbes|economictimes|livemint|moneycontrol|businesswire|prnewswire|apple\.com|wikipedia|github\.com|tracxn|pitchbook)/i;

type Item = { title: string; link: string | null; date: string; feed: string };

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&#8217;|&rsquo;/g, "'")
    .replace(/&#8216;|&lsquo;/g, "'")
    .replace(/&#8220;|&#8221;|&ldquo;|&rdquo;|&quot;/g, '"')
    .replace(/&#8211;|&#8212;|&ndash;|&mdash;/g, "-")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/<[^>]+>/g, "")
    .trim();

function parseFeed(xml: string, feed: string): Item[] {
  const out: Item[] = [];
  for (const m of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)) {
    const body = m[1];
    const title = decode(/<title\b[^>]*>([\s\S]*?)<\/title>/.exec(body)?.[1] ?? "").replace(/\s+-\s+[^-]{2,40}$/, ""); // "… - TechCrunch"
    const link = decode(/<link\b[^>]*>([\s\S]*?)<\/link>/.exec(body)?.[1] ?? "") || null;
    const when = Date.parse(decode(/<pubDate>([\s\S]*?)<\/pubDate>/.exec(body)?.[1] ?? ""));
    if (title && FUNDING_WORDS.test(title)) out.push({ title, link, date: Number.isFinite(when) ? new Date(when).toISOString() : new Date().toISOString(), feed });
  }
  return out;
}

const slugs = (name: string) => {
  const base = name.toLowerCase().replace(/\b(inc|ltd|limited|llc|pvt|private|technologies|technology|labs|ai|hq|corp|co)\b\.?/g, " ").trim();
  const full = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const short = base.replace(/[^a-z0-9]/g, "");
  return [...new Set([short, full].filter((s) => s.length >= 3))];
};

const looksLike = (domain: string, name: string) => {
  const label = domain.replace(/^www\./, "").split(".")[0].replace(/^(get|try|use|join)|(hq|app)$/g, "");
  return slugs(name).some((s) => label === s || (label.length >= 4 && (s.includes(label) || label.includes(s))));
};

async function pageNames(domain: string, name: string): Promise<boolean> {
  const r = await getText(`https://${domain}`, { timeoutMs: 6000, maxBytes: 120_000 });
  if (!r.ok) return false;
  const first = name.toLowerCase().split(/\s+/)[0];
  const head = r.text.slice(0, 60_000).toLowerCase();
  return head.includes(name.toLowerCase()) || (first.length >= 4 && head.includes(first));
}

/** The startup's own website: from the article's outbound links, else a few likely domains that name it. */
async function findSite(name: string, articleUrl: string | null): Promise<string | null> {
  if (articleUrl && !/news\.google\.com/.test(articleUrl)) {
    try {
      const host = new URL(articleUrl).hostname;
      if (await robotsAllows(host, new URL(articleUrl).pathname)) {
        const r = await getText(articleUrl, { timeoutMs: 8000, maxBytes: 600_000 });
        if (r.ok) {
          const domains = [...r.text.matchAll(/href="https?:\/\/(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})(?:[/"?#])/gi)].map((m) => m[1].toLowerCase());
          const hit = domains.find((d) => !d.endsWith(host.replace(/^www\./, "")) && !MEDIA.test(d) && looksLike(d, name));
          if (hit) return hit;
        }
      }
    } catch {
      // fall through to likely domains
    }
  }
  // short names ("Exa", "TBX") match too many unrelated sites: only the article's own link counts for them
  for (const s of slugs(name).slice(0, 2).filter((x) => x.length >= 5)) {
    for (const d of [`${s}.com`, `${s}.ai`, `${s}.io`, `${s}.co`, `${s}.in`, `${s}.app`, `get${s}.com`, `try${s}.com`]) {
      if (await pageNames(d, name)) return d;
    }
  }
  return null;
}

/** Reads the feeds, records each new round once, and returns the startups to look at next. */
export async function collectFunding(log: RunLogger, { maxNew = 120 } = {}): Promise<{ headlines: number; rounds: number; withSite: number; companyIds: number[] }> {
  const items: Item[] = [];
  for (const f of FEEDS) {
    const r = await getText(f.url, { timeoutMs: 15_000, maxBytes: 2_000_000, accept: "application/rss+xml,application/xml,text/xml" });
    if (!r.ok) {
      log(`  ${f.name}: HTTP ${r.status}, skipped`);
      continue;
    }
    items.push(...parseFeed(r.text, f.name));
  }
  const seen = new Set<string>();
  const fresh = items.filter((it) => {
    const key = crypto.createHash("sha1").update(it.title.toLowerCase().replace(/[^a-z0-9]/g, "")).digest("hex").slice(0, 16);
    if (seen.has(key) || checkedWithinDays("funding", key, 45)) return false;
    seen.add(key);
    (it as Item & { key: string }).key = key;
    return true;
  }).slice(0, maxNew) as (Item & { key: string })[];
  log(`Funding news: ${items.length} headlines in ${FEEDS.length} feeds, ${fresh.length} new`);
  if (!fresh.length) return { headlines: items.length, rounds: 0, withSite: 0, companyIds: [] };

  // Who raised what: Gemini's light model for the batch; without it, "<Name> raises …" headlines only
  let rounds: { i: number; company: string; startup: boolean; round: string; amount: string; software?: boolean }[] = [];
  if (aiReady()) {
    try {
      for (let at = 0; at < fresh.length; at += 40) {
        const batch = fresh.slice(at, at + 40);
        rounds.push(...(await fundingRounds(batch.map((b) => b.title))).map((r) => ({ ...r, i: r.i + at })));
      }
    } catch (err) {
      log(`  Gemini couldn't read the headlines (${err instanceof QuotaError ? "free quota used up" : err instanceof Error ? err.message : err}); using simple patterns`);
      rounds = [];
    }
  }
  if (!rounds.length)
    rounds = fresh
      .map((it, i) => {
        const m = /^(?:[\w\s,'-]*?\b(?:startup|platform|company|firm)\s+)?([A-Z][\w.&'-]*(?:\s[A-Z][\w.&'-]*){0,3})\s+(?:raises|raised|secures|bags|nets|lands|closes)\s+([^,]+?)(?:\s+(?:in|to|led|from|for)\b|$)/.exec(it.title);
        return m ? { i, company: m[1], startup: !/fund\b|capital\b|ventures\b|partners\b/i.test(m[1]), round: /series [a-f]|pre-?seed|seed/i.exec(it.title)?.[0] ?? "", amount: m[2] } : null;
      })
      .filter((r): r is NonNullable<typeof r> => Boolean(r));

  const companyIds: number[] = [];
  let withSite = 0;
  let count = 0;
  await pool(
    // only startups that build software (they're the ones hiring engineers); unknown when Gemini isn't there
    rounds.filter((r) => r.startup && r.software !== false && r.company && fresh[r.i]),
    4,
    async (r) => {
      const it = fresh[r.i];
      count++;
      const domain = await findSite(r.company, it.link);
      if (!domain) {
        markChecked("funding", it.key, false, `${r.company}: no website found`);
        return;
      }
      withSite++;
      const funding = [r.amount, r.round].filter(Boolean).join(" ").trim() || null;
      const id = upsertCompany({ name: r.company, website: `https://${domain}`, domain, funded_at: it.date, funding, funding_url: it.link });
      companyIds.push(id);
      markChecked("funding", it.key, true, `${r.company} (${domain})`);
      log(`  ${r.company} (${domain}) raised ${funding ?? "a round"} · ${it.feed}`);
    },
  );
  for (const it of fresh) if (!checkedWithinDays("funding", it.key, 45)) markChecked("funding", it.key, false, "not a startup round");
  return { headlines: items.length, rounds: count, withSite, companyIds };
}
