import { wantedSql } from "../freshness";
import { db, now, parseJson } from "../db";
import { freelanceDb } from "../freelance/schema";
import { countryName, type Country } from "../places";
import { currentTenant } from "../tenant";
import { Told } from "../told";
import { changesAt, companiesByKey, HQ_CHOICES, KIND_CHOICES, keysOf, newestChange, sayChange, tidyFilter, type BookFilter } from "./book";

/**
 * Companies somebody watches: picked by hand, or by a list that fills itself (a filter of the company
 * directory, like "US startups that take people from India"). Each account and each workspace of
 * client work has its own. News is written down once per thing it's about, so nothing is told twice:
 * a change in what a company says about hiring, a company that joins a list, a new role that's for you.
 */
export const MOST_COMPANIES = 100;
export const MOST_LISTS = 10;
export class WatchError extends Told {}

export interface WatchedCompany {
  key: string;
  name: string;
  board: string | null;
  from_change: number;
  added_at: string;
}
export interface WatchList {
  id: number;
  name: string;
  rule: BookFilter;
  known: string[];
  addedAt: string;
}
export interface CompanyNews {
  id: number;
  about: string;
  key: string;
  name: string;
  say: string;
  quote: string | null;
  url: string | null;
  ref_id: number | null;
  at: string;
  seen_at: string | null;
  sent_at: string | null;
}

export const watchedCompanies = (): WatchedCompany[] => db().prepare(`SELECT "key", name, board, from_change, added_at FROM watched_companies ORDER BY lower(name)`).all() as WatchedCompany[];
export const watchLists = (): WatchList[] =>
  (db().prepare("SELECT id, name, rule, known, added_at FROM watch_lists ORDER BY id").all() as { id: number; name: string; rule: string; known: string; added_at: string }[]).map((r) => ({
    id: r.id, name: r.name, rule: tidyFilter(parseJson(r.rule, {})), known: parseJson<string[]>(r.known, []), addedAt: r.added_at,
  }));

export function watchCompany(key: string): string {
  const c = companiesByKey([key]).get(key);
  if (!c) throw new WatchError("That company isn't in the directory any more.");
  const conn = db();
  if ((conn.prepare("SELECT COUNT(*) AS n FROM watched_companies").get() as { n: number }).n >= MOST_COMPANIES) throw new WatchError(`You can watch up to ${MOST_COMPANIES} companies.`);
  conn.prepare(`INSERT INTO watched_companies ("key", name, board, from_change, added_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT ("key") DO NOTHING`).run(c.key, c.name, c.board, newestChange(), now());
  return c.name;
}
export const unwatchCompany = (key: string): void => void db().prepare(`DELETE FROM watched_companies WHERE "key" = ?`).run(key);

/** "US startups that take people from India": what a filter finds, in words. */
export function sayRule(f: BookFilter, home: Country[]): string {
  const from = f.hq ? (HQ_CHOICES.find(([v]) => v === f.hq)?.[1] ?? countryName(f.hq)) : "";
  const kinds = f.kinds.map((k) => KIND_CHOICES.find(([v]) => v === k)?.[1] ?? "").filter(Boolean);
  const out = [kinds.join(", ") || "Companies", from && `from ${from}`, f.takes === "mine" && home.length ? `with roles for people in ${home.slice(0, 2).map(countryName).join(" or ")}` : "", f.q && `named “${f.q}”`];
  return out.filter(Boolean).join(" ");
}

export function addWatchList(raw: Parameters<typeof tidyFilter>[0], name: string, home: Country[]): string {
  const rule = tidyFilter(raw);
  if (!rule.kinds.length && !rule.hq && !rule.q) throw new WatchError("Pick what the list is for first: a kind of company, or where it's from.");
  const conn = db();
  const have = watchLists();
  if (have.length >= MOST_LISTS) throw new WatchError(`You can have up to ${MOST_LISTS} lists.`);
  if (have.some((l) => JSON.stringify(l.rule) === JSON.stringify(rule))) throw new WatchError("You have that list already.");
  const title = name.replace(/\s+/g, " ").trim().slice(0, 80) || sayRule(rule, home);
  const known = keysOf(rule, home);
  conn.prepare("INSERT INTO watch_lists (name, rule, known, added_at) VALUES (?, ?, ?, ?)").run(title, JSON.stringify(rule), JSON.stringify(known), now());
  return `Watching “${title}”: ${known.length.toLocaleString("en")} ${known.length === 1 ? "company" : "companies"} now, and every one that joins.`;
}
export const removeWatchList = (id: number): void => void db().prepare("DELETE FROM watch_lists WHERE id = ?").run(id);

// ---------------------------------------------------------------- news

const DAY = 86_400_000;
/** How much one run writes down: news is read by a person. */
const PER_RUN = 40;
type Item = Omit<CompanyNews, "id" | "seen_at" | "sent_at">;

/** New roles at these companies since they were watched, by what this account or workspace has found and compared. */
function newRoles(picked: Map<string, string>, listed: Map<string, string>, names: Map<string, string>): Item[] {
  const work = currentTenant()?.workspace?.kind === "freelance";
  const keys = [...new Set([...picked.keys(), ...listed.keys()])];
  if (!keys.length) return [];
  const since = [...picked.values(), ...listed.values()].reduce((a, b) => (a < b ? a : b));
  type R = { id: number; k: string; title: string; at: string; good: number; url: string | null };
  const rows = work
    ? (freelanceDb()
        .prepare(
          `SELECT id, lower(trim(client)) AS k, title, first_seen_at AS at, can = 'yes' AS good, url FROM opportunities
           WHERE status IN ('new', 'saved') AND can IN ('yes', 'check') AND first_seen_at > ? AND lower(trim(client)) IN (SELECT value FROM json_each(?)) ORDER BY first_seen_at DESC LIMIT 200`,
        )
        .all(since, JSON.stringify(keys.map((k) => names.get(k)?.toLowerCase().trim()).filter(Boolean))) as R[])
    : (db()
        .prepare(
          `SELECT j.id, c."key" AS k, j.title, j.created_at AS at, j.verdict = 'fit' AS good, j.url FROM jobs j JOIN companies c ON c.id = j.company_id
           WHERE j.closed_at IS NULL AND ${wantedSql("j")} AND j.created_at > ? AND c.status <> 'skipped' AND c."key" IN (SELECT value FROM json_each(?)) ORDER BY j.created_at DESC LIMIT 200`,
        )
        .all(since, JSON.stringify(keys)) as R[]);
  const byName = new Map([...names].map(([k, name]) => [name.toLowerCase().trim(), k]));
  return rows.flatMap((r) => {
    const key = work ? byName.get(r.k) : r.k;
    if (!key) return [];
    const from = picked.get(key);
    // a company picked by hand: also what's to be checked first. One that's only on a list: what passed every check
    if (!(from && r.at > from) && !(listed.has(key) && r.good && r.at > listed.get(key)!)) return [];
    return [{ about: `role:${r.id}`, key, name: names.get(key) ?? key, say: r.good ? "has a new role for you" : "has a new role to check first", quote: r.title, url: r.url, ref_id: r.id, at: r.at }];
  });
}

/**
 * Writes down what's new at the companies this account or workspace watches. Runs after each
 * delivery of new listings; `home` is where they work from (lists look for companies that take
 * people from there). Running it twice adds nothing.
 */
export function gatherNews(home: Country[]): number {
  const conn = db();
  // most watch nothing yet, and every question is a trip to a database far away: one settles it
  const some = conn.prepare("SELECT EXISTS (SELECT 1 FROM watched_companies) OR EXISTS (SELECT 1 FROM watch_lists) AS some").get() as { some: number };
  if (!Number(some.some)) return 0;
  const picked = watchedCompanies();
  const lists = watchLists();
  const items: Item[] = [];
  const names = new Map(picked.map((c) => [c.key, c.name]));
  const listed = new Map<string, string>();
  for (const l of lists) {
    const keys = keysOf(l.rule, home);
    const before = new Set(l.known);
    const joined = keys.filter((k) => !before.has(k));
    const found = companiesByKey(keys.filter((k) => !names.has(k)));
    for (const [k, c] of found) names.set(k, c.name);
    for (const k of keys) if (!listed.has(k) || listed.get(k)! > l.addedAt) listed.set(k, l.addedAt);
    if (!joined.length) continue;
    for (const k of joined.slice(0, 10)) items.push({ about: `joins:${l.id}:${k}`, key: k, name: names.get(k) ?? k, say: `is new on your list “${l.name}”`, quote: null, url: null, ref_id: null, at: now() });
    conn.prepare("UPDATE watch_lists SET known = ? WHERE id = ?").run(JSON.stringify([...l.known, ...joined].slice(-3000)), l.id);
  }
  const from = new Map(picked.map((c) => [c.key, c.from_change]));
  for (const c of changesAt([...from.keys()], picked.length ? Math.min(...from.values()) : 0))
    if (c.id > from.get(c.key)!) items.push({ about: `change:${c.id}`, key: c.key, name: names.get(c.key) ?? c.key, say: sayChange(c.what), quote: c.quote, url: c.url, ref_id: null, at: c.at });
  items.push(...newRoles(new Map(picked.map((c) => [c.key, c.added_at])), listed, names));
  const put = conn.prepare(`INSERT INTO company_news (about, "key", name, say, quote, url, ref_id, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (about) DO NOTHING`);
  const known = new Set((conn.prepare("SELECT about FROM company_news WHERE about IN (SELECT value FROM json_each(?))").all(JSON.stringify(items.map((i) => i.about))) as { about: string }[]).map((r) => r.about));
  let added = 0;
  for (const i of items) {
    if (known.has(i.about) || added >= PER_RUN) continue;
    added += put.run(i.about, i.key, i.name, i.say, i.quote, i.url, i.ref_id, i.at).changes;
  }
  if (added) conn.prepare("DELETE FROM company_news WHERE at < ? AND seen_at IS NOT NULL").run(new Date(Date.now() - 120 * DAY).toISOString());
  return added;
}

export const companyNews = (most = 30): CompanyNews[] => db().prepare(`SELECT id, about, "key", name, say, quote, url, ref_id, at, seen_at, sent_at FROM company_news ORDER BY seen_at IS NOT NULL, at DESC, id DESC LIMIT ?`).all(most) as CompanyNews[];
export const unseenNews = (): number => (db().prepare("SELECT COUNT(*) AS n FROM company_news WHERE seen_at IS NULL").get() as { n: number }).n;
export const markNewsSeen = (): void => void db().prepare("UPDATE company_news SET seen_at = ? WHERE seen_at IS NULL").run(now());
/** Changes and joinings nobody was told of on Telegram yet; new roles go out as job alerts. */
export const newsToSend = (): CompanyNews[] => db().prepare(`SELECT id, about, "key", name, say, quote, url, ref_id, at, seen_at, sent_at FROM company_news WHERE sent_at IS NULL AND seen_at IS NULL AND about NOT LIKE 'role:%' ORDER BY id LIMIT 10`).all() as CompanyNews[];
export const markNewsSent = (ids: number[]): void => void db().prepare("UPDATE company_news SET sent_at = ? WHERE id IN (SELECT value FROM json_each(?))").run(now(), JSON.stringify(ids));
