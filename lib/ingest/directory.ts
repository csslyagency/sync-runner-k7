import type Database from "libsql";
import fs from "node:fs";
import path from "node:path";
import { db, now, openDatabase } from "../db";
import { isHosted } from "../hosted";
import { getText } from "../http";
import { pool, sleep, type RunLogger } from "../runner";
import { decodeEntities, stripTags, truncate } from "../text";
import { wantsPlace, wantsTitle } from "../relevance/asking";
import { visaLabel } from "../relevance/open";
import { boardsIn, parseDate, readBoard, type Provider } from "./ats";
import { experienceAsk } from "./hn";
import { robotsAllows } from "../robots";
import { BOARD_HOURS, moodOf } from "./names";
import { upsertCompany, upsertJob } from "./store";

/**
 * The big board directory, read a slice at a time (only on the Mac, never from the website):
 *
 *   1. Stapply's open directory of company job boards (storage.stapply.ai, CC0 1.0, refreshed
 *      weekly here): ~56,000 boards on the hiring systems we can read. Each is read once; boards
 *      with relevant roles are then read about daily, the rest every two weeks, gone ones every
 *      two months. Indian systems (Keka, Zoho Recruit) go first, then startup ones.
 *   2. VC firms' portfolio job boards (Getro: Accel, Insight, Battery, Khosla, General Catalyst,
 *      Redpoint, Notable, Craft, Point Nine, Techstars). Their sitemaps list every job page;
 *      recent engineering ones are opened at one page a second (their robots.txt asks for that).
 *      A role hosted on a hiring system moves that company's whole board to the front of the
 *      queue, so it is read in full; a role on the company's own page is stored as it is.
 *
 * Progress lives in data/directory.db on this Mac, not in the shared database, so the ~56,000
 * rows of bookkeeping never count against the free plan. Only the openings found are shared.
 */

const STATE_PATH = path.join(process.cwd(), "data", "directory.db");
const DAY = 86_400_000;

type Conn = InstanceType<typeof Database>;
let conn: Conn | null = null;
function state(): Conn {
  if (conn) return conn;
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  conn = openDatabase(STATE_PATH);
  conn.exec(`
    CREATE TABLE IF NOT EXISTS boards (
      key TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      slug TEXT NOT NULL,
      name TEXT,
      domain TEXT,
      origin TEXT NOT NULL,
      priority INTEGER NOT NULL DEFAULT 0,
      checked_at TEXT,
      next_at TEXT,
      status INTEGER,
      total INTEGER,
      kept INTEGER
    );
    CREATE INDEX IF NOT EXISTS boards_next ON boards (next_at);
    CREATE TABLE IF NOT EXISTS vc_jobs (
      url TEXT PRIMARY KEY,
      host TEXT NOT NULL,
      company TEXT NOT NULL,
      lastmod TEXT,
      seen_at TEXT,
      read_at TEXT,
      state TEXT,
      job_id INTEGER
    );
    CREATE INDEX IF NOT EXISTS vc_jobs_read ON vc_jobs (read_at);
    CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
  `);
  return conn;
}
const getMeta = (k: string) => (state().prepare("SELECT v FROM meta WHERE k = ?").get(k) as { v: string } | undefined)?.v ?? null;
const setMeta = (k: string, v: string) => state().prepare("INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)").run(k, v);
const olderThan = (iso: string | null, ms: number) => !iso || Date.now() - Date.parse(iso) > ms;
const later = (ms: number) => new Date(Date.now() + ms).toISOString();

/** One request at a time per site, at least `gapMs` apart (for sites whose robots.txt sets a crawl delay). */
function lane(gapMs: number) {
  let chain: Promise<unknown> = Promise.resolve();
  let last = 0;
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(async () => {
      const wait = last + gapMs - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      return fn();
    });
    chain = run.catch(() => undefined);
    return run;
  };
}

// ---------------------------------------------------------------- Stapply's directory

const STAPPLY = "https://storage.stapply.ai/jobs/v1";
/** Stapply's name for a hiring system, ours, and how early its boards are read. */
const STAPPLY_ATS: [string, Provider, number][] = [
  ["keka", "keka", 90],
  ["zoho_recruit", "zohorecruit", 80],
  ["ashby", "ashby", 70],
  ["greenhouse", "greenhouse", 70],
  ["gem", "gem", 70],
  ["lever", "lever", 60],
  ["workable", "workable", 60],
  ["rippling", "rippling", 50],
  ["recruitee", "recruitee", 40],
  ["breezy", "breezy", 40],
  ["teamtailor", "teamtailor", 40],
  ["workday", "workday", 20],
  ["bamboohr", "bamboohr", 10],
];
/** Most boards of one system read in one run: Lever asks for one request a second, Workday boards take many. */
const PER_RUN_CAP: Partial<Record<Provider, number>> = { lever: 50, workday: 10, bamboohr: 60 };
const DEFAULT_CAP = 150;

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (c !== "\r") field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Loads Stapply's board lists for the systems we read (weekly; ~8 MB in all). */
async function importStapply(log: RunLogger): Promise<void> {
  if (!olderThan(getMeta("stapply_at"), 7 * DAY)) return;
  const st = state();
  const add = st.prepare(
    `INSERT INTO boards (key, provider, slug, name, origin, priority) VALUES (?, ?, ?, ?, 'stapply', ?)
     ON CONFLICT(key) DO UPDATE SET name = COALESCE(boards.name, excluded.name), priority = MAX(boards.priority, excluded.priority)`,
  );
  let total = 0;
  let failed = 0;
  for (const [theirs, ours, priority] of STAPPLY_ATS) {
    const r = await getText(`${STAPPLY}/${theirs}/companies.csv`, { timeoutMs: 90_000, maxBytes: 40_000_000, accept: "text/csv,*/*" });
    if (!r.ok) {
      failed++;
      continue;
    }
    const rows = parseCsv(r.text);
    const head = rows.shift() ?? [];
    const iName = head.indexOf("name");
    const iUrl = head.indexOf("url");
    if (iName < 0 || iUrl < 0) {
      failed++;
      continue;
    }
    st.transaction(() => {
      for (const row of rows) {
        const b = boardsIn(row[iUrl] ?? "").find((x) => x.provider === ours);
        if (!b) continue;
        add.run(`${ours}:${b.slug.toLowerCase()}`, ours, b.slug, truncate((row[iName] ?? "").trim(), 80) || null, priority);
        total++;
      }
    })();
  }
  if (failed < STAPPLY_ATS.length) setMeta("stapply_at", now());
  const n = (st.prepare("SELECT COUNT(*) AS n FROM boards").get() as { n: number }).n;
  log(`Board directory: ${total.toLocaleString()} boards in Stapply's lists (${n.toLocaleString()} known in all)${failed ? `; ${failed} lists failed to load` : ""}`);
}

/** Boards the morning run already reads (seed list and boards found on company websites). */
async function readDaily(): Promise<Set<string>> {
  const seed = (await import("./ats-seed.json")).default as { known: Record<string, string[]> };
  const keys = new Set<string>();
  for (const [provider, slugs] of Object.entries(seed.known)) for (const slug of slugs) keys.add(`${provider}:${slug.toLowerCase()}`);
  for (const r of db().prepare("SELECT key FROM source_checks WHERE source = 'atsboard'").all() as { key: string }[]) keys.add(r.key.toLowerCase());
  return keys;
}

interface DirBoard {
  key: string;
  provider: Provider;
  slug: string;
  name: string | null;
  domain: string | null;
  kept: number | null;
}

/** Boards put aside for two weeks by an earlier version come back at the present rhythm, spread over its days. */
function sooner(): void {
  const wait = `CASE WHEN COALESCE(total, 0) > 0 THEN ${BOARD_HOURS.quiet} ELSE ${BOARD_HOURS.empty} END`;
  state()
    .prepare(
      `UPDATE boards SET next_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+' || (abs(random()) % (${wait})) || ' hours')
       WHERE origin != 'daily' AND status = 200 AND COALESCE(kept, 0) = 0 AND julianday(next_at) - julianday('now') > (${wait}) / 24.0 * 1.1`,
    )
    .run();
}

/** This run's slice: boards with roles that are due, then never-read ones (by priority), then due quiet ones. */
function pickBoards(max: number, daily: Set<string>): { picked: DirBoard[]; live: number; fresh: number; recheck: number } {
  const st = state();
  const t = now();
  const skip = st.prepare("UPDATE boards SET origin = 'daily', next_at = '9999-12-31' WHERE key = ?");
  const counts = new Map<Provider, number>();
  const picked: DirBoard[] = [];
  const take = (rows: DirBoard[], limit: number) => {
    let n = 0;
    for (const b of rows) {
      if (picked.length >= max || n >= limit) break;
      if (daily.has(b.key)) {
        skip.run(b.key);
        continue;
      }
      const c = counts.get(b.provider) ?? 0;
      if (c >= (PER_RUN_CAP[b.provider] ?? DEFAULT_CAP)) continue;
      counts.set(b.provider, c + 1);
      picked.push(b);
      n++;
    }
    return n;
  };
  const cols = "key, provider, slug, name, domain, kept";
  const live = take(st.prepare(`SELECT ${cols} FROM boards WHERE kept > 0 AND next_at <= ? ORDER BY next_at LIMIT 2000`).all(t) as DirBoard[], max);
  // never-read boards: those a VC board pointed to first, then each system's own share, highest priority first
  const unread = `checked_at IS NULL AND (next_at IS NULL OR next_at <= ?)`;
  let fresh = take(st.prepare(`SELECT ${cols} FROM boards WHERE ${unread} AND priority >= 100 ORDER BY random() LIMIT 1000`).all(t) as DirBoard[], max);
  for (const [, provider] of STAPPLY_ATS) {
    if (provider === "workday") continue; // it soon asks to slow down: new ones come with the open list instead (open-list.ts); those already read go on
    const room = (PER_RUN_CAP[provider] ?? DEFAULT_CAP) - (counts.get(provider) ?? 0);
    if (room <= 0 || picked.length >= max) continue;
    fresh += take(st.prepare(`SELECT ${cols} FROM boards WHERE ${unread} AND provider = ? ORDER BY random() LIMIT ?`).all(t, provider, room + 50) as DirBoard[], room);
  }
  const recheck = take(
    st.prepare(`SELECT ${cols} FROM boards WHERE checked_at IS NOT NULL AND COALESCE(kept, 0) = 0 AND next_at <= ? ORDER BY next_at LIMIT 2000`).all(t) as DirBoard[],
    max,
  );
  return { picked, live, fresh, recheck };
}

// ---------------------------------------------------------------- VC portfolio job boards (Getro)

const VC_BOARDS: { host: string; name: string }[] = [
  { host: "jobs.accel.com", name: "Accel" },
  { host: "jobs.insightpartners.com", name: "Insight Partners" },
  { host: "jobs.battery.com", name: "Battery Ventures" },
  { host: "jobs.khoslaventures.com", name: "Khosla Ventures" },
  { host: "jobs.generalcatalyst.com", name: "General Catalyst" },
  { host: "careers.redpoint.com", name: "Redpoint Ventures" },
  { host: "jobs.notablecap.com", name: "Notable Capital" },
  { host: "jobs.craftventures.com", name: "Craft Ventures" },
  { host: "jobs.pointnine.com", name: "Point Nine" },
  { host: "jobs.techstars.com", name: "Techstars" },
];
const lanes = new Map<string, ReturnType<typeof lane>>();
/** Their robots.txt sets Crawl-delay: 1, so each site gets one request at a time, 1.1 s apart. */
const vcGet = (host: string, url: string, opts: Parameters<typeof getText>[1] = {}) => {
  if (!lanes.has(host)) lanes.set(host, lane(1100));
  return lanes.get(host)!(() => getText(url, { timeoutMs: 30_000, ...opts }));
};
const JOB_PATH = /\/companies\/([^/]+)\/jobs\/(\d+)-([a-z0-9-]+)/;
/** Hiring systems we don't read (robots.txt says no), so a board on one isn't worth remembering. */
const NOT_READ = new Set<Provider>(["personio", "smartrecruiters"]);

/** example.co.uk → example.co.uk, jobs.example.com → example.com */
function registrable(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, "").split(".");
  if (parts.length >= 3 && /^(co|com|org|net|ac|gov|edu)$/.test(parts[parts.length - 2])) return parts.slice(-3).join(".");
  return parts.slice(-2).join(".");
}
const hostOf = (url: string): string | null => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
};
const STOP = /^(inc|llc|ltd|the|and|labs|lab|technologies|technology|tech|corp|company|group|software|systems|careers|jobs|global|holdings)$/;
/**
 * A VC board lists roles at companies its firm backed long ago too; when one was bought, its
 * "jobs" are the buyer's (Nimble Storage → HPE). A board is credited to the portfolio company
 * only when its name plainly is that company's.
 */
function boardIsOrgs(slug: string, orgName: string, domain: string | null): boolean {
  const s = slug.toLowerCase().replace(/[^a-z0-9]/g, "");
  const keys = [
    ...orgName
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3 && !STOP.test(t)),
    ...(domain ? [domain.split(".")[0].replace(/[^a-z0-9]/g, "")] : []),
  ];
  return keys.some((k) => k.length >= 3 && s.includes(k));
}

/** Weekly: every job page in each board's sitemap, keeping recent engineering ones. */
async function refreshVcSitemaps(log: RunLogger): Promise<void> {
  const st = state();
  const due = VC_BOARDS.filter((b) => olderThan(getMeta(`vcmap:${b.host}`), 7 * DAY));
  if (!due.length) return;
  const upsert = st.prepare(
    `INSERT INTO vc_jobs (url, host, company, lastmod, seen_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(url) DO UPDATE SET lastmod = excluded.lastmod, seen_at = excluded.seen_at`,
  );
  await pool(due, 3, async (b) => {
    if (!(await robotsAllows(b.host, "/companies/"))) return;
    const started = now();
    const index = await vcGet(b.host, `https://${b.host}/sitemap.xml`, { accept: "application/xml,text/xml", maxBytes: 30_000_000 });
    if (!index.ok) return;
    // big boards split their sitemap into job sitemaps; small ones list every page in one
    const maps = [...index.text.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map((m) => m[1]).filter((u) => /sitemap_jobs\d*\.xml/.test(u));
    const flat = !maps.length && /<url>/.test(index.text);
    let recent = 0;
    let ok = maps.length > 0 || flat;
    for (const map of flat ? [null] : maps) {
      const r = map ? await vcGet(b.host, map, { accept: "application/xml,text/xml", maxBytes: 30_000_000 }) : index;
      if (!r.ok) {
        ok = false;
        continue;
      }
      const rows: [string, string, string, string, string][] = [];
      for (const m of r.text.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
        const loc = /<loc>\s*([^<]+?)\s*<\/loc>/.exec(m[1])?.[1];
        const lastmod = /<lastmod>\s*([^<]+?)\s*<\/lastmod>/.exec(m[1])?.[1] ?? "";
        if (!loc || !lastmod || olderThan(lastmod, 45 * DAY)) continue;
        const p = JOB_PATH.exec(loc);
        if (!p) continue;
        const words = p[3].replace(/-/g, " ");
        if (!wantsTitle(words)) continue;
        rows.push([decodeEntities(loc), b.host, p[1], new Date(Date.parse(lastmod)).toISOString(), started]);
      }
      st.transaction(() => {
        for (const row of rows) upsert.run(...row);
      })();
      recent += rows.length;
    }
    if (!ok) return; // a sitemap failed to load: don't treat its jobs as gone
    // stored roles that left the sitemap (filled, or no longer recent): closed
    const gone = st.prepare("SELECT url, job_id FROM vc_jobs WHERE host = ? AND state = 'imported' AND (seen_at IS NULL OR seen_at < ?)").all(b.host, started) as {
      url: string;
      job_id: number | null;
    }[];
    for (const g of gone) {
      if (g.job_id) db().prepare("UPDATE jobs SET closed_at = ? WHERE id = ? AND closed_at IS NULL").run(now(), g.job_id);
      st.prepare("UPDATE vc_jobs SET state = 'gone' WHERE url = ?").run(g.url);
    }
    setMeta(`vcmap:${b.host}`, now());
    log(`  ${b.name} job board: ${recent} recent engineering roles listed${gone.length ? `, ${gone.length} gone` : ""}`);
  });
}

interface GetroJob {
  id?: number | string;
  title?: string;
  url?: string;
  status?: string;
  closedAt?: string | null;
  deactivatedAt?: string | null;
  postedAt?: string | number | null;
  description?: string | null;
  workMode?: string | null;
  locations?: ({ name?: string } | string)[];
  organization?: { name?: string; domain?: string | null } | null;
}

function getroDate(v: string | number | null | undefined): string | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (Number.isFinite(n) && n > 1e9 && n < 1e11) return new Date(n * 1000).toISOString();
  const t = parseDate(String(v));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** Opens job pages (new ones first, then stored ones weekly) and learns each company's hiring system. */
async function readVcJobs(log: RunLogger, maxPages: number, maxAgeDays: number): Promise<{ pages: number; boards: number; stored: number }> {
  const st = state();
  const weekAgo = new Date(Date.now() - 7 * DAY).toISOString();
  const queue = st
    .prepare(
      `SELECT url, host, company, state, job_id FROM vc_jobs
        WHERE read_at IS NULL OR (state = 'imported' AND read_at < ?)
        ORDER BY (read_at IS NULL) DESC, lastmod DESC LIMIT 3000`,
    )
    .all(weekAgo) as { url: string; host: string; company: string; state: string | null; job_id: number | null }[];
  // one page per company is enough to learn its hiring system; spread the pages across the boards
  const byHost = new Map<string, typeof queue>();
  const companiesSeen = new Set<string>();
  const boardOf = st.prepare("SELECT 1 FROM vc_jobs WHERE host = ? AND company = ? AND state = 'board' LIMIT 1");
  const markBoard = st.prepare("UPDATE vc_jobs SET read_at = ?, state = 'board' WHERE url = ?");
  for (const q of queue) {
    const co = `${q.host}|${q.company}`;
    if (q.state !== "imported" && boardOf.get(q.host, q.company)) {
      markBoard.run(now(), q.url); // its company's whole board is read already
      continue;
    }
    if (q.state !== "imported" && companiesSeen.has(co)) continue;
    companiesSeen.add(co);
    if (!byHost.has(q.host)) byHost.set(q.host, []);
    byHost.get(q.host)!.push(q);
  }
  const perHost = Math.max(10, Math.ceil(maxPages / Math.max(1, byHost.size)));
  let pages = 0;
  let boards = 0;
  let stored = 0;
  const addBoard = st.prepare(
    `INSERT INTO boards (key, provider, slug, name, domain, origin, priority) VALUES (?, ?, ?, ?, ?, ?, 100)
     ON CONFLICT(key) DO UPDATE SET priority = MAX(boards.priority, 100), name = COALESCE(boards.name, excluded.name),
       domain = COALESCE(boards.domain, excluded.domain),
       next_at = CASE WHEN boards.checked_at IS NULL THEN NULL ELSE boards.next_at END`,
  );
  const setRead = st.prepare("UPDATE vc_jobs SET read_at = ?, state = ?, job_id = COALESCE(?, job_id) WHERE url = ?");
  await pool([...byHost.entries()], 3, async ([host, items]) => {
    for (const q of items.slice(0, perHost)) {
      const r = await vcGet(host, q.url, { maxBytes: 4_000_000 });
      pages++;
      const closeStored = () => {
        if (q.job_id) db().prepare("UPDATE jobs SET closed_at = ? WHERE id = ? AND closed_at IS NULL").run(now(), q.job_id);
      };
      if (r.status === 404 || r.status === 410) {
        closeStored();
        setRead.run(now(), "gone", null, q.url);
        continue;
      }
      if (!r.ok) continue; // try again next run
      const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(r.text);
      let job: GetroJob | null = null;
      try {
        job = m ? ((JSON.parse(m[1])?.props?.pageProps?.initialState?.jobs?.currentJob as GetroJob) ?? null) : null;
      } catch {
        job = null;
      }
      if (!job?.title) {
        setRead.run(now(), "unreadable", null, q.url);
        continue;
      }
      const open = !job.closedAt && !job.deactivatedAt && (!job.status || job.status === "active");
      if (!open) {
        closeStored();
        setRead.run(now(), "closed", null, q.url);
        continue;
      }
      const org = job.organization ?? {};
      const domain = (org.domain ?? "").toLowerCase().replace(/^www\./, "") || null;
      const found = boardsIn(job.url ?? "");
      if (found.length) {
        for (const b of found) {
          if (NOT_READ.has(b.provider)) continue;
          const theirs = boardIsOrgs(b.slug, org.name ?? "", domain);
          addBoard.run(`${b.provider}:${b.slug.toLowerCase()}`, b.provider, b.slug, theirs ? truncate((org.name ?? "").trim(), 80) || null : null, theirs ? domain : null, `vc:${host}`);
          boards++;
        }
        setRead.run(now(), "board", null, q.url);
        continue;
      }
      // a role on the company's own page (or its Notion page): stored as it is
      const title = job.title.trim();
      const where = (job.locations ?? []).map((l) => (typeof l === "string" ? l : (l.name ?? ""))).filter(Boolean).join("; ");
      const text = stripTags(decodeEntities(job.description ?? ""));
      const remoteFlag = job.workMode === "remote" || /\bremote\b/i.test(where) ? true : null;
      const posted = getroDate(job.postedAt);
      const fresh = !posted || (Date.now() - Date.parse(posted)) / DAY <= maxAgeDays;
      const p = wantsPlace({ title, location: where, remoteFlag, text });
      const pageHost = hostOf(job.url ?? "");
      // the company's own site, its Notion page, or the VC board itself (startups post there directly);
      // not LinkedIn / Indeed links, and not a buyer's careers site for a company bought long ago
      const ownPage =
        !!pageHost && (pageHost === host || (!!domain && (registrable(pageHost) === registrable(domain) || /\.notion\.(site|so)$/.test(pageHost))));
      if (!wantsTitle(title) || !p.keep || !fresh || !org.name || !ownPage) {
        closeStored();
        setRead.run(now(), "skipped", null, q.url);
        continue;
      }
      const companyId = upsertCompany({ name: truncate(org.name.trim(), 80), ...(domain ? { website: `https://${domain}`, domain } : {}) });
      const jobId = upsertJob({
        source: "vcboard",
        source_id: `${host}:${job.id ?? q.url}`.slice(0, 300),
        company_id: companyId,
        title: truncate(title, 200),
        location: truncate(where, 160) || null,
        remote: p.remote,
        visa: visaLabel(text),
        salary: null,
        experience: experienceAsk(text),
        url: job.url || q.url,
        apply_url: job.url || q.url,
        text: truncate(text, 6000),
        posted_at: posted,
        contact_emails: [],
        poster: null,
        board: `vc:${host}`,
      });
      stored++;
      setRead.run(now(), "imported", jobId, q.url);
    }
  });
  if (pages) log(`  VC job boards: ${pages} job pages read, ${boards} hiring-system boards learned, ${stored} roles stored from company pages`);
  return { pages, boards, stored };
}

// ---------------------------------------------------------------- the slice

export async function collectDirectory(
  log: RunLogger,
  { maxBoards = 450, maxVcPages = 150, maxAgeDays = 30 }: { maxBoards?: number; maxVcPages?: number; maxAgeDays?: number } = {},
): Promise<{ read: number; withJobs: number; kept: number; checked: number; known: number }> {
  const empty = { read: 0, withJobs: 0, kept: 0, checked: 0, known: 0 };
  if (isHosted()) {
    log("Board directory: read from the Mac's hourly refresh only");
    return empty;
  }
  await importStapply(log);
  await refreshVcSitemaps(log);
  await readVcJobs(log, maxVcPages, maxAgeDays);

  const daily = await readDaily();
  sooner();
  const { picked, live, fresh, recheck } = pickBoards(maxBoards, daily);
  if (!picked.length) return empty;
  log(`Board directory: reading ${picked.length} boards (${live} with roles, ${fresh} for the first time, ${recheck} quiet ones due again)…`);
  const st = state();
  const save = st.prepare("UPDATE boards SET checked_at = ?, status = ?, total = ?, kept = ?, next_at = ? WHERE key = ?");
  const companyCache = new Map<string, number>();
  let withJobs = 0;
  let kept = 0;
  await pool(picked, 8, async (b) => {
    const r = await readBoard({ provider: b.provider, slug: b.slug, companyId: null, name: b.name, domain: b.domain }, { maxAgeDays, companyCache });
    if (r.status === 429) {
      st.prepare("UPDATE boards SET next_at = ? WHERE key = ?").run(later(DAY), b.key); // asked to slow down
      return;
    }
    const next =
      r.status === 200 ? later(BOARD_HOURS[moodOf(r)] * 3_600_000 * (0.9 + Math.random() * 0.15)) : r.status === 404 || r.status === 410 ? later(60 * DAY) : later(3 * DAY);
    // a board that had roles and now fails keeps its old count, so it is retried like a live one
    save.run(now(), r.status, r.status === 200 ? r.total : null, r.status === 200 ? r.kept : (b.kept ?? 0), next, b.key);
    if (r.kept) {
      withJobs++;
      kept += r.kept;
    }
  });
  const totals = st.prepare("SELECT COUNT(*) AS known, SUM(checked_at IS NOT NULL) AS checked, SUM(kept > 0) AS live FROM boards WHERE origin != 'daily' AND NOT (provider = 'workday' AND checked_at IS NULL)").get() as {
    known: number;
    checked: number;
    live: number;
  };
  log(
    `Board directory done: ${withJobs} of ${picked.length} boards had relevant roles (${kept} stored) · ${Number(totals.checked).toLocaleString()} of ${Number(totals.known).toLocaleString()} read at least once, ${Number(totals.live).toLocaleString()} with roles`,
  );
  return { read: picked.length, withJobs, kept, checked: Number(totals.checked), known: Number(totals.known) };
}
