import type { AsyncBuffer, FileMetaData } from "hyparquet";
import crypto from "node:crypto";
import { db, now } from "../db";
import { isHosted } from "../hosted";
import { getText, keptOut, UA } from "../http";
import { jsonChunks } from "../batch";
import { countryName, placesIn, type Country } from "../places";
import { asking, wantsPlace, wantsTitle, wantsWork } from "../relevance/asking";
import { workOf, type Field } from "../relevance/fields";
import { lacksMust, titled } from "../relevance/must";
import { visaLabel } from "../relevance/open";
import { readPost } from "../relevance/read";
import { pool, sleep, type RunLogger } from "../runner";
import { decodeEntities, domainOf, isCompanyHost, isPersonalDomain, stripTags, truncate } from "../text";
import type { JobSource } from "../types";
import { experienceAsk } from "./hn";
import { closeUnseen, lastChecked, markChecked, upsertCompany, upsertJob } from "./store";

/**
 * Stapply's open list of jobs (storage.stapply.ai, made anew each day): what large companies' hiring systems
 * list, one file each. Its terms (28 Dec 2026) put everything but the postings' own words under CC0 1.0, job
 * boards named among the uses; the words stay the employers', as with every careers page read here, and each
 * opening links to the employer's own page. Nothing is asked of the hiring systems themselves, several of
 * which (Workday first) soon ask a program to slow down.
 *
 * Only systems ColdDoor doesn't read itself are taken. Those whose own rules keep programs out (Personio,
 * SmartRecruiters) and job sites that do (Wellfound and the rest of KEEP_OUT) stay out, whoever lists them.
 *
 * A file is a Parquet table: the short columns are read whole, the words only where a part of it (some
 * 16,000 rows) has an opening that is new. That is about a gigabyte on a day when every file changed, at no cost to either side.
 */
export const SYSTEMS = ["darwinbox", "eightfold", "oracle", "phenom", "talentbrew", "avature", "workday"] as const satisfies readonly JobSource[];
/** Smallest first: Workday alone has more than a run takes. */
export type System = (typeof SYSTEMS)[number];

const HOME = "https://storage.stapply.ai/jobs/v1/";
/** New openings taken in one run: the first day has thousands, and every account compares each of them. The rest follow an hour later. */
export const MOST_NEW = 1500;
/** …and whose words are read to find those: most turn out to ask for more years than anybody here has. */
export const MOST_READ = 6000;
/** One employer puts up two thousand openings of the same name and the same must-have: two of them say it all. */
export const OF_EACH = 2;
/** No further file is begun after this long: the hourly run has accounts to update too. */
const ENOUGH_MS = 10 * 60_000;
/** A file with less than this share of the rows it had is a bad day there, not thousands of jobs filled at once: nothing is closed by it. */
const WHOLE = 0.6;
export const boardOf = (system: System): string => `stapply:${system}`;

export interface OpenListFiles {
  manifest(): Promise<unknown>;
  open(url: string, size: number): AsyncBuffer;
}

interface FileAt {
  url: string;
  size: number;
  rows: number;
  /** changes whenever the file does */
  mark: string;
}

/** Where a system's file is and which one it is, or null: left out, gone stale, or not where it should be. */
export function fileOf(manifest: unknown, system: System): FileAt | null {
  const m = manifest as { stale_sources?: Record<string, unknown>; by_ats?: Record<string, Record<string, unknown>> } | null;
  const f = m?.by_ats && Object.hasOwn(m.by_ats, system) ? m.by_ats[system] : null;
  if (!f || (m!.stale_sources && Object.hasOwn(m!.stale_sources, system))) return null;
  const { parquet: url, parquet_size_bytes: size, parquet_sha256: mark, rows } = f;
  if (typeof url !== "string" || !url.startsWith(HOME) || typeof mark !== "string" || typeof size !== "number" || typeof rows !== "number" || size <= 0 || rows <= 0) return null;
  return { url, size, rows, mark: mark.slice(0, 32) };
}

/** A part of a file, asked for by its bytes; three tries. */
async function part(url: string, start: number, end: number): Promise<ArrayBuffer> {
  let why = "";
  for (let i = 0; i < 3; i++) {
    if (i) await sleep(1500 * i);
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA, Range: `bytes=${start}-${end - 1}` }, redirect: "error", signal: AbortSignal.timeout(60_000) });
      if (res.status === 206) {
        const got = await res.arrayBuffer();
        if (got.byteLength === end - start) return got;
        why = "cut short";
      } else {
        await res.body?.cancel(); // 200 would be the whole file, hundreds of megabytes
        why = `answered ${res.status}`;
        if (res.status === 429 || res.status === 403) break;
      }
    } catch {
      why = "no answer";
    }
  }
  throw new Error(`The open job list ${why}`);
}

const ONLINE: OpenListFiles = {
  async manifest() {
    const r = await getText(`${HOME}manifest.json`, { accept: "application/json", timeoutMs: 30_000, maxBytes: 5_000_000 });
    if (!r.ok) throw new Error(`The open job list answered ${r.status}`);
    return JSON.parse(r.text);
  },
  open: (url, size) => ({ byteLength: size, slice: (start, end = size) => part(url, start < 0 ? size + start : start, end) }),
};

interface Row {
  global_id: string;
  ats_id: string | null;
  url: string;
  title: string;
  company: string;
  location: string | null;
  country_iso: string | null;
  is_remote: boolean | null;
  workplace_type: string | null;
  posted_at: string | Date | null;
  requisition_id: string | null;
  company_website: string | null;
  is_stale: boolean | null;
}
const SHORT = ["global_id", "ats_id", "url", "title", "company", "location", "country_iso", "is_remote", "workplace_type", "posted_at", "requisition_id", "company_website", "is_stale"];

export interface Listed {
  /** its row in the file, where its words are */
  row: number;
  id: string;
  url: string;
  title: string;
  company: string;
  location: string;
  remote: boolean | null;
  posted: number;
  website: string | null;
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** One row as an opening, whoever it's for; null when it can't be one here. */
export function listedFrom(r: Partial<Row>, row: number, system: System): Listed | null {
  const title = decodeEntities(text(r.title));
  const company = decodeEntities(text(r.company));
  const key = text(r.ats_id) || text(r.global_id);
  const posted = r.posted_at ? new Date(r.posted_at).getTime() : NaN;
  if (!title || !company || !key || r.is_stale || !Number.isFinite(posted)) return null; // without a day nobody can tell how old it is
  let url: URL;
  try {
    url = new URL(text(r.url));
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || keptOut(url.hostname)) return null;
  // the same name a Workday board read by ColdDoor itself gives it, so it's never there twice
  const requisition = text(r.requisition_id);
  const id = system === "workday" && requisition ? `${url.hostname.split(".")[0].toLowerCase()}:${requisition}` : key;
  const iso = text(r.country_iso).toUpperCase();
  const place = decodeEntities(text(r.location));
  const country = /^[A-Z]{2}$/.test(iso) ? countryName(iso as Country) : "";
  const location = country && country !== iso && !place.toLowerCase().includes(country.toLowerCase()) ? [place, country].filter(Boolean).join(", ") : place;
  const way = text(r.workplace_type).toLowerCase();
  return { row, id: id.slice(0, 300), url: url.href, title, company, location, remote: way === "remote" || r.is_remote === true ? true : way === "onsite" || way === "hybrid" ? false : null, posted, website: text(r.company_website) || null };
}

const shortOf = (id: string): string => crypto.createHash("sha1").update(id).digest("base64url").slice(0, 8);

/**
 * In a country somebody here lives in or would move to, open to anywhere, or saying nothing of where. "Remote,
 * Texas" of a large employer is for people in Texas; and an office elsewhere helps with a visa now and then, but
 * tens of thousands of texts would be read to find those few.
 */
function near(j: Listed): boolean {
  const a = asking();
  const { countries, anywhere } = placesIn(j.location);
  return anywhere || a.unplaced || !countries.length || countries.some((c) => a.homes.includes(c) || a.abroad.includes(c));
}

/**
 * Plainly the work somebody here looks for. Large employers call a hotel's handyman and a road builder
 * "engineer" too, so a title alone isn't enough: for software the text has to speak of building it.
 */
export function plainly(title: string, words: string): boolean {
  const w = workOf({ title, text: words });
  if (!wantsWork(w)) return false;
  // "FEA & CAD engineer" has a half that could be software: what it mostly is decides here
  if (w.field !== "software") return w.sure >= 0.75 && (asking().unsaid || w.field === "ai_training" || asking().fields.includes(w.field as Field));
  return w.builds >= 3 || (w.sure >= 0.75 && (w.builds > 0 || /\b(?:software|developer|full[- ]?stack|front[- ]?end|back[- ]?end)\b/i.test(title)));
}

/** What everybody here asks for, in short: when it changes, what was nobody's may be somebody's. */
const askedFor = (a = asking()): string => shortOf(JSON.stringify([a.fields, a.homes, a.abroad, a.moves, a.near, a.training, a.top, a.cap, a.skills]));

/** The company's own site, when that's what was given: not its page at the hiring system. */
function siteOf(website: string | null): { website: string; domain: string } | null {
  const host = domainOf(website);
  return host && !keptOut(host) && isCompanyHost(host) && !isPersonalDomain(host) ? { website: `https://${host}`, domain: host } : null;
}

async function reader(file: AsyncBuffer) {
  const [{ parquetMetadataAsync, parquetReadObjects }, { compressors }] = await Promise.all([import("hyparquet"), import("hyparquet-compressors")]);
  const metadata: FileMetaData = await parquetMetadataAsync(file);
  const has = new Set(metadata.schema.slice(1).map((s) => s.name));
  const groups: { from: number; to: number }[] = [];
  let at = 0;
  for (const g of metadata.row_groups) groups.push({ from: at, to: (at += Number(g.num_rows)) });
  const read = (columns: string[], rowStart: number, rowEnd: number) =>
    parquetReadObjects({ file, metadata, compressors, columns: columns.filter((c) => has.has(c)), rowStart, rowEnd }) as Promise<Record<string, unknown>[]>;
  return { groups, rows: at, read };
}

export interface OpenListRead {
  /** files that were new since the last look */
  files: number;
  kept: number;
  closed: number;
  /** openings that wait for the next run */
  waiting: number;
  /** there are files it didn't get to */
  more: boolean;
}

/** Reads what's new in the list. A system's trouble is its own: the others go on, and what it had stays. */
export async function collectOpenList(log: RunLogger, { maxAgeDays = 30, most = MOST_NEW, reads = MOST_READ, files = ONLINE }: { maxAgeDays?: number; most?: number; reads?: number; files?: OpenListFiles } = {}): Promise<OpenListRead> {
  const out: OpenListRead = { files: 0, kept: 0, closed: 0, waiting: 0, more: false };
  if (isHosted()) return out; // minutes of reading: the scheduled run's work
  const manifest = await files.manifest();
  let faults = 0;
  let room = most;
  let left = reads;
  const began = Date.now();
  for (const system of SYSTEMS) {
    const f = fileOf(manifest, system);
    const last = lastChecked("openlist", system);
    const [mark, had] = (last?.note ?? "").split("|");
    if (!f || mark === f.mark) continue;
    if (room <= 0 || left <= 0 || Date.now() - began > ENOUGH_MS) {
      out.more = true; // not looked at: this run has its fill
      continue;
    }
    try {
      const r = await readSystem(system, f, { maxAgeDays, most: room, reads: left, had: Number(had) || 0, files });
      room -= r.kept;
      left -= r.taken;
      out.files++;
      out.kept += r.kept;
      out.closed += r.closed;
      out.waiting += r.waiting;
      // unfinished: the same file is looked at again next time
      markChecked("openlist", system, true, `${r.waiting ? "" : f.mark}|${r.whole ? f.rows : had || ""}`);
      log(`  Open job list, ${system}: ${f.rows.toLocaleString("en")} listed, ${r.kept} new for somebody here, ${r.known} known${r.closed ? `, ${r.closed} closed` : ""}${r.waiting ? `, ${r.waiting} wait for the next run` : ""}`);
    } catch (err) {
      faults++;
      log(`  Open job list, ${system}: failed (${err instanceof Error ? err.message : "unknown"}); what it had stays`);
    }
  }
  if (faults && !out.files) throw new Error("The open job list couldn't be read");
  return out;
}

/** What makes two openings of one employer the same to whoever looks through a list. */
const roleOf = (company: string, title: string): string => `${company}|${title}`.toLowerCase().replace(/\s+/g, " ");

/** Short names of openings, kept from one file to the next. */
function keptNames(key: string): Set<string> {
  const [of, ...names] = lastChecked("openlist", key)?.note?.split(" ") ?? [];
  return new Set(of === askedFor() ? names : []);
}
const keepNames = (key: string, names: Set<string>): void => markChecked("openlist", key, true, [askedFor(), ...names].join(" "));

async function readSystem(
  system: System,
  f: FileAt,
  { maxAgeDays, most, reads, had, files }: { maxAgeDays: number; most: number; reads: number; had: number; files: OpenListFiles },
) {
  const started = now();
  const t = await reader(files.open(f.url, f.size));
  const oldest = Date.now() - maxAgeDays * 86_400_000;
  // what was read before and turned out to be for nobody here, or one of a great many alike: its words aren't fetched every day again
  const nobodys = keptNames(`${system}:no`);
  const alike = keptNames(`${system}:alike`);
  const still = { nobodys: new Set<string>(), alike: new Set<string>() };
  const mine = boardOf(system);
  const stored = new Map(
    (db().prepare("SELECT source_id, board, title FROM jobs WHERE source = ?").all(system) as { source_id: string; board: string | null; title: string }[]).map((j) => [j.source_id, j]),
  );
  const listed: string[] = [];
  /** how many of each role are there already, by the names they were kept under */
  const there = new Map<string, number>();
  const count = (role: string) => there.set(role, (there.get(role) ?? 0) + 1);
  const fresh = new Map<string, Listed>();
  const spare = new Map<string, Listed>();
  let rows = 0;
  await pool(t.groups, 3, async (g) => {
    const list = await t.read(SHORT, g.from, g.to);
    rows += list.length;
    list.forEach((r, i) => {
      const j = listedFrom(r as Partial<Row>, g.from + i, system);
      if (!j) return;
      const known = stored.get(j.id);
      if (known) {
        if (known.board === mine) listed.push(j.id); // one from a board ColdDoor reads itself is that board's to keep or close
        count(roleOf(j.company, known.title));
        return;
      }
      if (j.posted < oldest || j.posted > Date.now() + 2 * 86_400_000 || !wantsTitle(j.title)) return;
      const short = shortOf(j.id);
      if (nobodys.has(short)) return void still.nobodys.add(short);
      if (near(j) && wantsPlace({ title: j.title, location: j.location, remoteFlag: j.remote }).keep) (alike.has(short) ? spare : fresh).set(j.id, j);
    });
  });
  const whole = rows === t.rows && rows >= had * WHOLE;
  for (const part of jsonChunks(listed, { maxRows: 2000 })) db().prepare("UPDATE jobs SET last_seen_at = ?, closed_at = NULL WHERE source = ? AND source_id IN (SELECT value FROM json_each(?))").run(now(), system, part);
  // the ones alike wait until the two that stand for them are gone
  const names = new Set([...there.keys()].flatMap((k) => [k, k.replace(/ \([^()]*\)$/, "")])); // with and without the must-have beside it
  for (const j of spare.values()) {
    if (names.has(roleOf(j.company, j.title))) still.alike.add(shortOf(j.id));
    else fresh.set(j.id, j);
  }

  const all = [...fresh.values()].sort((a, b) => b.posted - a.posted);
  const take = all.slice(0, Math.max(0, reads));
  const inGroup = new Map<number, Listed[]>();
  for (const j of take) {
    const g = t.groups.findIndex((x) => j.row < x.to);
    inGroup.set(g, [...(inGroup.get(g) ?? []), j]);
  }
  const suit: (Listed & { words: string; place: string | null })[] = [];
  const skills = new Set(asking().skills ?? []);
  await pool([...inGroup.values()], 2, async (jobs) => {
    const first = Math.min(...jobs.map((j) => j.row));
    const texts = await t.read(["description"], first, Math.max(...jobs.map((j) => j.row)) + 1);
    for (const j of jobs) {
      const words = truncate(stripTags(decodeEntities(text(texts[j.row - first]?.description))), 6000);
      const place = wantsPlace({ title: j.title, text: words, location: j.location, remoteFlag: j.remote });
      const said = words && place.keep ? readPost({ title: j.title, text: words, location: j.location }) : null;
      if (!said || (said.years !== null && said.years > (asking().cap ?? Infinity)) || lacksMust(said.must ?? "", skills, [...skills]) || !plainly(j.title, words)) still.nobodys.add(shortOf(j.id));
      else suit.push({ ...j, title: titled(j.title, words), words, place: place.remote });
    }
  });
  let kept = 0;
  let waiting = all.length - take.length;
  const companies = new Map<string, number>();
  for (const j of suit.sort((a, b) => b.posted - a.posted)) {
    const role = roleOf(j.company, truncate(j.title, 200));
    if ((there.get(role) ?? 0) >= OF_EACH) {
      still.alike.add(shortOf(j.id));
      continue;
    }
    if (kept >= most) {
      waiting++;
      continue;
    }
    let company = companies.get(j.company);
    if (!company) companies.set(j.company, (company = upsertCompany({ name: truncate(j.company, 80), ...siteOf(j.website) })));
    upsertJob({
      source: system,
      source_id: j.id,
      company_id: company,
      title: truncate(j.title, 200),
      location: truncate(j.location, 160) || null,
      remote: j.place,
      visa: visaLabel(j.words),
      salary: null,
      experience: experienceAsk(j.words),
      url: j.url,
      apply_url: j.url,
      text: j.words,
      posted_at: new Date(j.posted).toISOString(),
      contact_emails: [],
      poster: null,
      board: mine,
    });
    count(role);
    kept++;
  }
  keepNames(`${system}:no`, still.nobodys);
  keepNames(`${system}:alike`, still.alike);
  return { taken: take.length, kept, known: listed.length, waiting, whole, closed: whole ? closeUnseen({ board: mine }, started) : 0 };
}
