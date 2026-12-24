import { homeDb } from "../accounts";
import { jsonChunks } from "../batch";
import { parseJson } from "../db";
import { countryName, myCountries, type Country } from "../places";
import { isField, type Field } from "../relevance/fields";
import { carriedOver, changesBetween, isSignal, lastSeen, NO_FACTS, SIGNAL_IDS, SIGNALS, takesFrom, together, withoutDays, worthKeeping, type CompanyFacts, type Signal } from "./signals";
import type { SearchKind } from "../relevance/searches";

/**
 * The company directory: companies that hire in other countries, by what their own public listings
 * say (lib/companies/signals.ts). One for everybody, in the accounts database, since nothing in it is
 * about a user: names, countries, links and quotes. It's filled by the scheduled runs from what they
 * read anyway (build.ts), so it costs no request to anybody.
 */

export interface BookEntry {
  key: string;
  name: string;
  domain: string | null;
  website: string | null;
  /** its own careers board, as ColdDoor reads it: "greenhouse:acme" */
  board: string | null;
  oneLiner: string | null;
  hq: Country | null;
  stage: string[];
  /** ai, saas, startup, staffing: from its own details */
  kinds: string[];
  facts: CompanyFacts;
}
export interface Company extends Omit<BookEntry, "kinds"> {
  tags: string[];
  /** countries it takes people from, by its listings; "*" for anywhere */
  takes: string[];
  lastSeen: string | null;
  addedAt: string;
  changedAt: string | null;
}

interface Row {
  key: string;
  name: string;
  domain: string | null;
  website: string | null;
  board: string | null;
  one_liner: string | null;
  hq: string | null;
  stage: string | null;
  tags: string;
  takes: string;
  open: number;
  facts: string;
  work_facts: string | null;
  last_seen: string | null;
  added_at: string;
  changed_at: string | null;
}
const factsFrom = (json: string | null): CompanyFacts => ({ ...NO_FACTS, ...parseJson<Partial<CompanyFacts>>(json, {}) });
const split = (s: string): string[] => s.split(",").filter(Boolean);
const joined = (xs: string[]): string => `,${xs.join(",")},`;
const toCompany = (r: Row): Company => ({
  key: r.key, name: r.name, domain: r.domain, website: r.website, board: r.board, oneLiner: r.one_liner, hq: r.hq, stage: parseJson<string[]>(r.stage, []),
  facts: r.work_facts ? together(factsFrom(r.facts), factsFrom(r.work_facts)) : factsFrom(r.facts),
  tags: split(r.tags), takes: split(r.takes), lastSeen: r.last_seen, addedAt: r.added_at, changedAt: r.changed_at,
});

const DAY = 86_400_000;
const rowsOf = (keys: string[]): Row[] => (keys.length ? jsonChunks(keys, { maxRows: 500 }).flatMap((c) => homeDb().prepare(`SELECT * FROM company_book WHERE "key" IN (SELECT value FROM json_each(?))`).all(c) as Row[]) : []);

/**
 * Writes down what these companies' listings say. `side`: from their job boards, or from contract and
 * project work; each keeps its own half, so one never wipes what the other found. A company that says
 * nothing about hiring abroad isn't added; one that's in the directory stays, with what's still true.
 */
export function saveCompanies(entries: BookEntry[], side: "jobs" | "work", at = Date.now()): { added: number; changed: number; news: number } {
  const byKey = new Map(entries.map((e) => [e.key, e]));
  const had = new Map(rowsOf([...byKey.keys()]).map((r) => [r.key, r]));
  const t = new Date(at).toISOString();
  const rows: Record<string, unknown>[] = [];
  const news: Record<string, unknown>[] = [];
  let added = 0;
  for (const e of byKey.values()) {
    const old = had.get(e.key);
    const wasMine = old ? factsFrom(side === "jobs" ? old.facts : old.work_facts) : null;
    const other = old ? factsFrom(side === "jobs" ? old.work_facts : old.facts) : NO_FACTS;
    // nothing open right now says nothing new: what it said before stays, with its dates
    const mine = !wasMine ? e.facts : side === "work" ? carriedOver(wasMine, e.facts, new Date(at - 60 * DAY).toISOString().slice(0, 10)) : e.facts.open ? e.facts : { ...wasMine, open: 0, remote: 0, fields: {} };
    const all = side === "jobs" ? together(mine, other) : together(other, mine);
    const hq = e.hq ?? (old?.hq || null);
    if (!old && !worthKeeping(all, hq)) continue;
    const was = old ? (side === "jobs" ? together(wasMine!, other) : together(other, wasMine!)) : null;
    const seen = lastSeen(all);
    const kinds = side === "jobs" || !old ? e.kinds : split(old.tags).filter((x) => !isSignal(x));
    const tags = [...SIGNAL_IDS.filter((k) => all.says[k]), ...kinds];
    const row = {
      key: e.key, name: e.name, domain: e.domain ?? old?.domain ?? null, website: e.website ?? old?.website ?? null, board: e.board ?? old?.board ?? null, one_liner: e.oneLiner ?? old?.one_liner ?? null, hq,
      stage: e.stage.length ? JSON.stringify(e.stage) : (old?.stage ?? null), tags: joined(tags), takes: joined(takesFrom(all)), open: all.open,
      facts: JSON.stringify(side === "jobs" ? mine : other), work_facts: side === "work" ? JSON.stringify(mine) : (old?.work_facts ?? null), last_seen: seen || (old?.last_seen ?? null), added_at: old?.added_at ?? t, changed_at: old?.changed_at ?? null,
    };
    if (old) {
      const what = was ? changesBetween(was, all) : [];
      for (const c of what) news.push({ key: e.key, what: c.what, quote: c.q, url: c.u, at: t });
      if (what.length) row.changed_at = t;
      const same = JSON.stringify(withoutDays(was!)) === JSON.stringify(withoutDays(all)) && old.open === row.open && old.tags === row.tags && (["name", "domain", "website", "board", "one_liner", "hq", "stage"] as const).every((k) => (old[k] ?? null) === (row[k] ?? null));
      if (same && (!seen || Date.parse(seen) - Date.parse(old.last_seen ?? "") < 3 * DAY)) continue;
    } else added++;
    rows.push(row);
  }
  const conn = homeDb();
  for (const c of jsonChunks(rows, { maxRows: 200 }))
    conn
      .prepare(
        `INSERT INTO company_book ("key", name, domain, website, board, one_liner, hq, stage, tags, takes, open, facts, work_facts, last_seen, added_at, changed_at, written_at)
         SELECT v->>'key', v->>'name', v->>'domain', v->>'website', v->>'board', v->>'one_liner', v->>'hq', v->>'stage', v->>'tags', v->>'takes', v->>'open', v->>'facts', v->>'work_facts', v->>'last_seen', v->>'added_at', v->>'changed_at', ?
         FROM (SELECT value AS v FROM json_each(?)) WHERE true
         ON CONFLICT ("key") DO UPDATE SET name = excluded.name, domain = excluded.domain, website = excluded.website, board = excluded.board, one_liner = excluded.one_liner, hq = excluded.hq, stage = excluded.stage,
           tags = excluded.tags, takes = excluded.takes, open = excluded.open, facts = excluded.facts, work_facts = excluded.work_facts, last_seen = excluded.last_seen, changed_at = excluded.changed_at, written_at = excluded.written_at`,
      )
      .run(t, c);
  // one change is told once, also when a run is repeated: not again within two weeks
  for (const c of jsonChunks(news, { maxRows: 200 }))
    conn
      .prepare(
        `INSERT INTO company_changes ("key", what, quote, url, at) SELECT v->>'key', v->>'what', v->>'quote', v->>'url', v->>'at' FROM (SELECT value AS v FROM json_each(?))
         WHERE NOT EXISTS (SELECT 1 FROM company_changes x WHERE x."key" = v->>'key' AND x.what = v->>'what' AND julianday(x.at) > julianday(v->>'at') - 14)`,
      )
      .run(c);
  return { added, changed: rows.length - added, news: news.length };
}

/** Which of these names (lower case) the directory already has under another key, when only one company has it. */
export function keysByName(names: string[]): Map<string, string> {
  const out = new Map<string, string>();
  const twice = new Set<string>();
  for (const c of jsonChunks(names, { maxRows: 500 }))
    for (const r of homeDb().prepare(`SELECT "key" AS k, lower(name) AS n FROM company_book WHERE lower(name) IN (SELECT value FROM json_each(?))`).all(c) as { k: string; n: string }[]) out.has(r.n) ? twice.add(r.n) : out.set(r.n, r.k);
  for (const n of twice) out.delete(n);
  return out;
}

// ---------------------------------------------------------------- looking in it

export const PER_PAGE = 24;
/** Headquarters people ask for, beside any country typed. */
export const HQ_CHOICES: [value: string, label: string][] = [["US", "United States"], ["GB", "United Kingdom"], ["CA", "Canada"], ["europe", "Europe"], ["AU", "Australia"], ["AE", "United Arab Emirates"], ["SG", "Singapore"], ["IN", "India"]];
export const KIND_CHOICES: [value: string, label: string][] = [["remotefirst", "Remote-first"], ["worldwide", "Hires worldwide"], ["contractor", "Contractors abroad"], ["agency", "Agencies and outside teams"], ["eor", "Employer of Record"], ["visa", "Visa help"], ["startup", "Startups"], ["ai", "AI companies"], ["saas", "Software as a service"]];
const KINDS = new Set(KIND_CHOICES.map(([k]) => k));

export interface BookFilter {
  q: string;
  /** "mine": takes people from my countries; "": all of them */
  takes: "mine" | "";
  /** a country code, a region or "" */
  hq: string;
  kinds: string[];
}
export const NO_FILTER: BookFilter = { q: "", takes: "mine", hq: "", kinds: [] };
/** What came from an address or was saved, with only what the directory knows in it. */
export function tidyFilter(x: Partial<Record<keyof BookFilter, unknown>>): BookFilter {
  const kinds = (Array.isArray(x.kinds) ? x.kinds : typeof x.kinds === "string" ? x.kinds.split(",") : []).filter((k): k is string => typeof k === "string" && KINDS.has(k));
  const hq = typeof x.hq === "string" && (/^[A-Z]{2}$/.test(x.hq) || HQ_CHOICES.some(([v]) => v === x.hq)) ? x.hq : "";
  return { q: typeof x.q === "string" ? x.q.trim().slice(0, 60) : "", takes: x.takes === "" || x.takes === "all" ? "" : "mine", hq, kinds: [...new Set(kinds)].slice(0, 6) };
}

function whereOf(f: BookFilter, home: Country[]): { sql: string; args: (string | number)[] } {
  const parts = ["b.tags <> ',' OR b.takes <> ','"];
  const args: (string | number)[] = [];
  if (f.takes === "mine" && home.length) {
    parts.push(["b.takes LIKE '%,*,%'", ...home.map(() => "b.takes LIKE ?")].join(" OR "));
    args.push(...home.map((c) => `%,${c},%`));
  }
  if (f.hq) {
    const codes = /^[A-Z]{2}$/.test(f.hq) ? [f.hq] : myCountries([f.hq]).countries;
    parts.push(`b.hq IN (${codes.map(() => "?").join(",") || "''"})`);
    args.push(...codes);
  }
  for (const k of f.kinds) {
    parts.push("b.tags LIKE ?");
    args.push(`%,${k},%`);
  }
  const q = f.q.toLowerCase().replace(/[%_]/g, "");
  if (q) {
    parts.push("lower(b.name) LIKE ? OR lower(COALESCE(b.domain, '')) LIKE ? OR lower(COALESCE(b.one_liner, '')) LIKE ?");
    args.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  return { sql: parts.map((p) => `(${p})`).join(" AND "), args };
}
/** What matters most where: in client work, companies that say they take contractors, or agencies, come first. */
const FIRST: Record<SearchKind, Signal[]> = { jobs: [], contractor: ["contractor"], freelance: ["agency", "freelancer"], combined: ["contractor", "agency", "freelancer"] };
/** Then companies with open roles in your field, then by how lately they said it. */
const orderFor = (field: Field | null, kind: SearchKind = "jobs"): string => `${FIRST[kind].length ? `(${FIRST[kind].map((k) => `b.tags LIKE '%,${k},%'`).join(" OR ")}) DESC, ` : ""}${field && isField(field) ? `(CAST(COALESCE(b.facts->>'$.fields.${field}', 0) AS INTEGER) > 0) DESC, ` : ""}(b.open > 0) DESC, b.last_seen DESC, b.open DESC, b."key"`;

export function findCompanies(f: BookFilter, home: Country[], field: Field | null, page = 1, kind: SearchKind = "jobs"): { rows: Company[]; total: number } {
  const w = whereOf(f, home);
  const conn = homeDb();
  const rows = conn.prepare(`SELECT b.* FROM company_book b WHERE ${w.sql} ORDER BY ${orderFor(field, kind)} LIMIT ? OFFSET ?`).all(...w.args, PER_PAGE, (Math.max(1, page) - 1) * PER_PAGE) as Row[];
  const { n } = conn.prepare(`SELECT COUNT(*) AS n FROM company_book b WHERE ${w.sql}`).get(...w.args) as { n: number };
  return { rows: rows.map(toCompany), total: n };
}
/** The keys a filter finds now, for a watch list. */
export function keysOf(f: BookFilter, home: Country[], most = 400): string[] {
  const w = whereOf(f, home);
  return (homeDb().prepare(`SELECT b."key" AS k FROM company_book b WHERE ${w.sql} ORDER BY ${orderFor(null)} LIMIT ?`).all(...w.args, most) as { k: string }[]).map((r) => r.k);
}
export const companiesByKey = (keys: string[]): Map<string, Company> => new Map(rowsOf([...new Set(keys)]).map((r) => [r.key, toCompany(r)]));
export const bookSize = (): number => (homeDb().prepare("SELECT COUNT(*) AS n FROM company_book").get() as { n: number }).n;

export interface CompanyChange {
  id: number;
  key: string;
  what: string;
  quote: string | null;
  url: string | null;
  at: string;
}
/** What changed at these companies after a point in the list of changes, the oldest first. */
export function changesAt(keys: string[], after = 0, most = 300): CompanyChange[] {
  if (!keys.length) return [];
  return homeDb().prepare(`SELECT id, "key", what, quote, url, at FROM company_changes WHERE id > ? AND "key" IN (SELECT value FROM json_each(?)) ORDER BY id LIMIT ?`).all(after, JSON.stringify(keys), most) as CompanyChange[];
}
/** What changed is told within days; after half a year nobody asks for it any more. */
export const forgetOldChanges = (at = Date.now()): void => void homeDb().prepare("DELETE FROM company_changes WHERE at < ?").run(new Date(at - 180 * 86_400_000).toISOString());
export const newestChange = (): number => (homeDb().prepare("SELECT COALESCE(MAX(id), 0) AS n FROM company_changes").get() as { n: number }).n;

/** What a change is, in words, to go after the company's name. */
export function sayChange(what: string): string {
  const sign = what[0];
  const rest = what.slice(1);
  if (rest.startsWith("in:")) {
    const c = rest.slice(3).split(",").filter((x) => /^[A-Z]{2}$/.test(x));
    return `now has roles for people in ${c.slice(0, 4).map(countryName).join(", ")}${c.length > 4 ? ` and ${c.length - 4} more countries` : ""}`;
  }
  if (!isSignal(rest)) return "changed what it says about hiring";
  return sign === "+" ? `now says it ${SIGNALS[rest].says}` : `hasn't said for two months that it ${SIGNALS[rest].says}`;
}
