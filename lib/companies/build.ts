import type { db } from "../db";
import type { Found } from "../freelance/fetch";
import { COMPANY_BOARDS } from "../freshness";
import { appSetting, setAppSetting } from "../accounts";
import type { Country } from "../places";
import { readPost, unpackReading } from "../relevance/read";
import { hqOf, STAFFING_NAME } from "../relevance/regular";
import { companyKey, truncate } from "../text";
import { forgetOldChanges, keysByName, saveCompanies, type BookEntry } from "./book";
import { factsOf, REMOTE_FIRST_LIKE, type CompanyListing } from "./signals";

/** Fills the company directory (book.ts) from what the scheduled runs have read already: no request to anybody. */

type Conn = ReturnType<typeof db>;
/** A listing that's gone still counts for what the company says about itself for this long. */
const REMEMBER_DAYS = 60;
const DAY = 86_400_000;
/** Names that belong to nobody in particular. */
const NOBODY = /^(?:confidential|stealth(?: startup| mode| company)?|undisclosed|private (?:client|company|advertiser)|anonymous|client|company|startup|tbd|n\/a|-|)$/i;

interface CompanyRow {
  id: number;
  key: string;
  name: string;
  domain: string | null;
  website: string | null;
  one_liner: string | null;
  location: string | null;
  country: string | null;
  team_size: number | null;
  batch: string | null;
  tags: string | null;
  funded_at: string | null;
  funding: string | null;
}
interface JobRow {
  company_id: number;
  title: string | null;
  url: string | null;
  apply_url: string | null;
  board: string | null;
  posted_at: string | null;
  created_at: string;
  last_seen_at: string | null;
  closed_at: string | null;
  reading: string | null;
  words: string | null;
}

/** YC's batch, the last round it told the press about, and how many people: whichever its own details say. */
function stageOf(c: CompanyRow, at: number): string[] {
  const out: string[] = [];
  if (c.batch) out.push(`YC ${c.batch}`);
  if (c.funded_at && at - Date.parse(c.funded_at) < 3 * 365 * DAY) out.push(`Raised ${c.funding ? `${c.funding}, ` : "money, "}${new Date(c.funded_at).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" })}`);
  if (c.team_size) out.push(`${c.team_size.toLocaleString("en")} people`);
  return out;
}
function kindsOf(c: CompanyRow, industries: string[], middlemen: number): string[] {
  const about = `${c.tags ?? ""} ${c.one_liner ?? ""}`;
  return [
    ...(c.batch || c.funded_at || (c.team_size && c.team_size <= 200) ? ["startup"] : []),
    ...(industries.includes("ai") || /\b(?:ai|artificial intelligence|machine learning|generative ai)\b/i.test(about) ? ["ai"] : []),
    ...(/\bsaas\b|\bsoftware as a service\b/i.test(about) ? ["saas"] : []),
    ...(STAFFING_NAME.test(c.name) || middlemen >= 0.5 ? ["staffing"] : []),
  ];
}

/** What these companies' listings in the job catalogue say; "all" of them, or the ones whose listings just changed. */
export function companiesIn(conn: Conn, which: number[] | "all", at = Date.now()): BookEntry[] {
  const since = new Date(at - REMEMBER_DAYS * DAY).toISOString();
  const some = which === "all" ? "" : "AND company_id IN (SELECT value FROM json_each(?))";
  const ids = which === "all" ? [] : [JSON.stringify(which)];
  const jobs = conn
    .prepare(
      `SELECT company_id, title, url, apply_url, board, posted_at, created_at, last_seen_at, closed_at, reading,
              CASE WHEN ${REMOTE_FIRST_LIKE.map(() => "text LIKE ?").join(" OR ")} THEN substr(text, 1, 7000) END AS words
       FROM jobs WHERE reading IS NOT NULL AND (closed_at IS NULL OR closed_at > ?) ${some}`,
    )
    .all(...REMOTE_FIRST_LIKE, since, ...ids) as JobRow[];
  const by = new Map<number, JobRow[]>();
  for (const j of jobs) by.set(j.company_id, [...(by.get(j.company_id) ?? []), j]);
  const companies = conn.prepare(`SELECT id, "key", name, domain, website, one_liner, location, country, team_size, batch, tags, funded_at, funding FROM companies ${which === "all" ? "" : "WHERE id IN (SELECT value FROM json_each(?))"}`).all(...ids) as CompanyRow[];
  const out: BookEntry[] = [];
  for (const c of companies) {
    const mine = by.get(c.id);
    if (!mine || NOBODY.test(c.name.trim())) continue;
    let middlemen = 0;
    const listings: CompanyListing[] = mine.flatMap((j) => {
      const reading = unpackReading(j.reading);
      const url = j.url ?? j.apply_url;
      if (!reading || !url || !/^https?:\/\//.test(url)) return [];
      if (reading.middleman) middlemen++;
      return [{ title: j.title ?? "", url, on: (j.closed_at ?? j.last_seen_at ?? j.created_at).slice(0, 10), open: !j.closed_at, postedAt: j.posted_at, reading, text: j.words }];
    });
    if (!listings.length) continue;
    const facts = factsOf(listings);
    const boards = new Map<string, number>();
    for (const j of mine) if (!j.closed_at && j.board?.includes(":") && (COMPANY_BOARDS as readonly string[]).includes(j.board.split(":")[0])) boards.set(j.board, (boards.get(j.board) ?? 0) + 1);
    const hq = hqOf(c.country, c.location);
    out.push({
      key: c.key, name: c.name, domain: c.domain, website: c.website, board: [...boards].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null, oneLiner: c.one_liner ? truncate(c.one_liner, 200) : null,
      hq: hq.length === 1 ? hq[0] : null, stage: stageOf(c, at), kinds: kindsOf(c, facts.industries, middlemen / listings.length), facts,
    });
  }
  return out;
}

const EVERYTHING = "company_book_full_at";
/** After a refresh: the companies whose listings changed, and all of them once a day (what nobody says any more goes then). */
export function noteCompanies(conn: Conn, changed: number[], at = Date.now()): { added: number; changed: number; news: number } {
  const full = !(at - Date.parse(appSetting(EVERYTHING, "")) < DAY - 3_600_000);
  if (!full && !changed.length) return { added: 0, changed: 0, news: 0 };
  const r = saveCompanies(companiesIn(conn, full ? "all" : changed, at), "jobs", at);
  if (full) {
    setAppSetting(EVERYTHING, new Date(at).toISOString());
    forgetOldChanges(at);
  }
  return r;
}

/** The same from contract and project work: who takes contractors, freelancers or agencies from abroad. Companies' own boards are in the catalogue already. */
export function noteClients(found: Found[], at = Date.now()): { added: number; changed: number; news: number } {
  const by = new Map<string, Found[]>();
  for (const f of found) {
    const name = f.client.trim();
    if (f.source === "boards" || name.length < 2 || NOBODY.test(name) || !companyKey(name, null)) continue;
    if (f.postedAt && at - Date.parse(f.postedAt) > 14 * DAY) continue;
    by.set(name.toLowerCase(), [...(by.get(name.toLowerCase()) ?? []), f]);
  }
  const known = keysByName([...by.keys()]);
  const day = new Date(at).toISOString().slice(0, 10);
  return saveCompanies(
    [...by].map(([lower, list]) => {
      const facts = factsOf(list.map((f) => ({ title: f.title, url: f.url, on: day, open: true, postedAt: f.postedAt, reading: readPost({ title: f.title, text: f.text, location: f.location, places: f.places, client: f.client, employment: f.employment, tags: f.tags }), text: f.text })));
      const name = list[0].client.trim();
      return { key: known.get(lower) ?? companyKey(name, null), name, domain: null, website: null, board: null, oneLiner: null, hq: null as Country | null, stage: [], kinds: STAFFING_NAME.test(name) ? ["staffing"] : [], facts };
    }),
    "work",
    at,
  );
}
