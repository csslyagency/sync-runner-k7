import { db, now } from "../db";
import { SourceError } from "../freelance/fetch";
import type { RunLogger } from "../runner";
import { domainOf, htmlToText, isCompanyHost, isPersonalDomain } from "../text";
import { NOT_ROLE, ROLE } from "./ats";
import { json, keepRole, pause } from "./found";
import { checkedWithinDays, closeUnseen, markChecked, upsertCompany } from "./store";

/**
 * YC startups' job ads, from Hacker News's official API (github.com/HackerNews/API: public, no key).
 * They're one line each ("Acme (YC S24) Is Hiring a Founding Engineer in NYC") with a link: a link to
 * a hiring system has that company's whole board read, one to its own site has its careers page looked at.
 */

const API = "https://hacker-news.firebaseio.com/v0";
const BOARD = "hnjobs";
const DAY = 86_400_000;

interface HnItem {
  id: number;
  by?: string;
  time?: number;
  title?: string;
  url?: string;
  text?: string;
  dead?: boolean;
  deleted?: boolean;
}

/** An ad's title in its parts; null for anything else YC puts there. */
export function parseJobAd(title: string): { company: string; batch: string; role: string; location: string } | null {
  const m = /^(.{2,60}?) ?\(YC ([A-Z]{1,2}\d{2})\) (?:is|are) (?:now |still )?hiring\b[ :–—-]*(.{0,200})$/i.exec(title.slice(0, 300).replace(/\s+/g, " ").trim());
  if (!m) return null;
  let location = "";
  const cut = (_: string, where: string) => ((location ||= where.trim()), "");
  const role = m[3]
    .replace(/^(?:an?|our|its|the|for) (?:first )?/i, "")
    .replace(/ ?\(([^()]{2,40})\)$/, cut)
    .replace(/ in ([A-Z][\w .,/&-]{1,38})$/, cut)
    .trim();
  return { company: m[1].trim(), batch: m[2].toUpperCase(), role: role && role[0].toUpperCase() + role.slice(1), location };
}

/** One of the roles it names is an engineer's ("ML, product & design engineers", "MTS"). */
const wanted = (role: string) =>
  role
    .replace(/\bmembers? of (?:the )?technical staff\b|\bMTS\b/gi, "engineer")
    .split(/,|\/|&| and /i)
    .some((part) => ROLE.test(part) && !NOT_ROLE.test(part));

/** Stores one ad; false when it isn't an engineering role (its startup is remembered all the same). */
function keepAd(ad: HnItem, maxAgeDays: number): boolean {
  const p = parseJobAd(ad.title ?? "");
  if (!p || !ad.time || ad.dead || ad.deleted || Date.now() - ad.time * 1000 > maxAgeDays * DAY) return false;
  const link = /^https?:\/\//.test(ad.url ?? "") ? ad.url! : `https://news.ycombinator.com/item?id=${ad.id}`;
  const host = domainOf(link)?.replace(/^(?:careers|jobs)\./, "");
  const site = host && isCompanyHost(host) && !isPersonalDomain(host) ? `https://${host}` : null;
  if (!wanted(p.role)) {
    if (site) upsertCompany({ name: p.company, website: site, domain: domainOf(site), batch: p.batch });
    return false;
  }
  return keepRole({
    source: "yc",
    sourceId: `hn-${ad.id}`,
    board: BOARD,
    batch: p.batch,
    company: p.company,
    title: p.role,
    url: link,
    postedAt: new Date(ad.time * 1000).toISOString(),
    remote: /\bremote\b/i.test(ad.title!) ? "Remote" : null,
    location: p.location,
    salary: null,
    text: [ad.title, ad.text ? htmlToText(ad.text) : ""].filter(Boolean).join("\n\n"),
    website: site,
  });
}

export async function collectJobAds(log: RunLogger, { maxAgeDays = 45 } = {}): Promise<{ listed: number; added: number }> {
  const started = now();
  const ids = await json<unknown>(`${API}/jobstories.json`);
  if (!Array.isArray(ids)) throw new SourceError("Hacker News: its job ads aren't a list", "format");
  const listed = ids.filter((id) => Number.isSafeInteger(id)).slice(0, 200) as number[];
  const have = new Set((db().prepare("SELECT source_id FROM jobs WHERE source = 'yc' AND board = ?").all(BOARD) as { source_id: string }[]).map((j) => j.source_id));
  const again = db().prepare("UPDATE jobs SET last_seen_at = ?, closed_at = NULL WHERE source = 'yc' AND source_id = ?");
  let added = 0;
  for (const id of listed) {
    if (have.has(`hn-${id}`)) again.run(now(), `hn-${id}`);
    else if (!checkedWithinDays("hnjob", String(id), 90)) {
      // each ad is opened once
      const ad = await json<HnItem | null>(`${API}/item/${id}.json`);
      const kept = Boolean(ad && keepAd(ad, maxAgeDays));
      markChecked("hnjob", String(id), kept);
      if (kept) added++;
      await pause(100);
    }
  }
  const closed = listed.length ? closeUnseen({ board: BOARD }, started) : 0;
  log(`YC startups' job ads on Hacker News: ${listed.length} listed, ${added} new engineering roles${closed ? `, ${closed} gone` : ""}`);
  return { listed: listed.length, added };
}
