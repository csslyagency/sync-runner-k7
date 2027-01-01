import { homeDb, setAppSettings, type UserRow } from "../accounts";
import { forgetConnection, keepStatements, openDatabase } from "../db";
import { pool, sleep } from "../runner";
import { planNow } from "../db-usage";
import { beginRun, endRun, faultCode, isDue, lastBegan, LeaseLost, recordReads, sourceHealth, steady, takeLease, type ReadResult } from "../scheduler";
import { runAs } from "../tenant";
import { allFreelanceWorkspaces, tenantIn, type Workspace } from "../workspaces";
import { closedOnCompanyBoards, READERS, sourceCode, SourceError } from "./fetch";
import { funnelOf, keepFunnels, sayFunnel } from "./funnel";
import { JSearchError, jsearchDue, readJSearch } from "./jsearch";
import { drawSince, newestSeq, pourIn, preparePool, tidyPool, type Delivery, type PoolConn, type Poured, type SourceRead } from "./pool";
import { prepareFound, type Prepared } from "./prepare";
import { askOf, collectingFor, forSomebody, type Asking } from "../relevance/asking";
import { soughtByWorkspaces } from "../relevance/everybody";
import { noteClients } from "../companies/build";
import { gatherNews } from "../companies/watch";
import { seekerOf } from "./match";
import { integratedSources, type SourceInfo } from "./sources";
import { learnWork } from "./results";
import { rescoreOpportunities, takePrepared, whoIsLooking, type Taken } from "./store";

/**
 * The scheduled freelance pass (scripts/freelance-pass.ts), in two halves that don't wait for each
 * other's failures:
 *
 * 1. **Sources → pool.** Each shared source that's due is read once for everybody, a few at a time,
 *    and compared with the shared pool (lib/freelance/pool.ts). A source that fails rests a while.
 * 2. **Pool → workspaces.** Each workspace is given what changed since its own checkpoint. One whose
 *    database doesn't answer gets another try after the others. If that fails too, it keeps its
 *    checkpoint and catches up later.
 *
 * The log is public (GitHub): counts, times and short codes only.
 */

export interface PassOptions {
  log?: (line: string) => void;
  /** no new workspace is started after this long; those left go first next time */
  budgetMs?: number;
  /** what started it, for the Health page ("visit", "web_cron"); on GitHub it knows by itself */
  trigger?: string;
  /** how long to wait before the second try at a database that didn't answer */
  patienceMs?: number;
  now?: () => number;
}
export interface PassResult {
  status: "done" | "partial" | "failed" | "skipped";
  /** waiting: due, but the job refresh hasn't left its copy of the catalogue this time */
  sources: { read: number; failed: number; waiting: number };
  listings: { read: number; added: number; changed: number; closed: number };
  workspaces: { total: number; given: number; upToDate: number; failed: number; left: number };
  added: number;
  /** which workspaces were given something new, for what they do by themselves next (lib/freelance/work-pass.ts) */
  fresh: number[];
}

const HOUR = 3_600_000;
const LEASE = "freelance-pass";

// ---------------------------------------------------------------- reading a source

/** One read, and one more try after a moment when the network hiccuped. */
async function readSource(s: SourceInfo): Promise<SourceRead> {
  const read = async (): Promise<SourceRead> => {
    const found = await READERS[s.id]();
    return s.id === "boards" ? { source: s.id, found, closed: await closedOnCompanyBoards() } : { source: s.id, found };
  };
  try {
    return await read();
  } catch (err) {
    const code = sourceCode(err);
    if (code !== "network" && code !== "timeout" && !/^http_5/.test(code)) throw err;
    if (err instanceof SourceError && err.retryAfterMs) throw err;
    await sleep(1000 + Math.random() * 2000);
    return read();
  }
}

// ---------------------------------------------------------------- each workspace's checkpoint

interface Feed {
  workspace_id: number;
  cursor: number;
  checked_at: string | null;
  filled_at: string | null;
  failures: number;
  retry_at: string | null;
}

function feeds(): Map<number, Feed> {
  const rows = homeDb().prepare('SELECT workspace_id, "cursor", checked_at, filled_at, failures, retry_at FROM workspace_feeds').all() as Feed[];
  return new Map(rows.map((r) => [r.workspace_id, r]));
}

/** Everything open is offered again about once a day, which mends whatever a day of small deliveries could have missed. */
const FULL_EVERY = 24 * HOUR;
/** A workspace with nothing new is still opened once an hour (its own Google for Jobs search may be due). */
const LOOK_EVERY = 55 * 60_000;

/**
 * `was`: when it last had a full look, as read at the start of the pass. If that was cleared meanwhile
 * (its owner changed what it collects, lib/workspaces.ts offerEverythingAgain), it stays cleared, so
 * the next pass offers it everything by the new choice.
 */
function saveFeed(id: number, f: { cursor: number; full: boolean; was: string | null; taken: Taken }, at: number): void {
  const t = new Date(at).toISOString();
  homeDb()
    .prepare(
      `INSERT INTO workspace_feeds (workspace_id, "cursor", checked_at, filled_at, last_added, last_updated, last_error, failures, retry_at) VALUES (?, ?, ?, ?, ?, ?, NULL, 0, NULL)
       ON CONFLICT (workspace_id) DO UPDATE SET "cursor" = excluded."cursor", checked_at = excluded.checked_at,
         filled_at = CASE WHEN workspace_feeds.filled_at IS NOT ? THEN workspace_feeds.filled_at ELSE COALESCE(excluded.filled_at, workspace_feeds.filled_at) END,
         last_added = excluded.last_added, last_updated = excluded.last_updated, last_error = NULL, failures = 0, retry_at = NULL`,
    )
    .run(id, f.cursor, t, f.full ? t : null, f.taken.added, f.taken.updated, f.was);
}

function noteFailure(id: number, code: string, failures: number, at: number): void {
  const retry = new Date(at + Math.min(6 * HOUR, 10 * 60_000 * 2 ** Math.min(failures, 6))).toISOString();
  homeDb()
    .prepare(
      `INSERT INTO workspace_feeds (workspace_id, checked_at, last_error, failures, retry_at) VALUES (?, ?, ?, 1, ?)
       ON CONFLICT (workspace_id) DO UPDATE SET checked_at = excluded.checked_at, last_error = excluded.last_error, failures = workspace_feeds.failures + 1, retry_at = excluded.retry_at`,
    )
    .run(id, new Date(at).toISOString(), code, retry);
}

// ---------------------------------------------------------------- giving a workspace its listings

const JSEARCH_WHY: Record<string, string> = { key: "its key was refused", limit: "its request limit is reached", other: "unreachable" };

type Space = Workspace & { user: UserRow };

async function give(w: Space, d: Delivery, now: () => number): Promise<{ taken: Taken; note: string }> {
  const tenant = tenantIn(w.user, w);
  const lost = () => forgetConnection(tenant);
  // this workspace's own searches first (never repeated for a lost connection: each one is a request of its plan)
  let own: Prepared[] = [];
  let note = "";
  if (await steady(() => runAs(tenant, () => jsearchDue(now())), lost)) {
    try {
      const found = await runAs(tenant, () => readJSearch());
      own = prepareFound(found);
      note = `; Google for Jobs: ${found.length} listings`;
    } catch (err) {
      note = `; Google for Jobs: not read (${JSEARCH_WHY[err instanceof JSearchError ? err.kind : "other"]})`;
    }
  }
  const taken = await steady(() => runAs(tenant, () => takePrepared([...d.items, ...own], { at: now(), closed: d.closed })), lost);
  // what's new at the companies this workspace watches, and twice a day what its own results show; its listings are in either way
  const after = () => {
    gatherNews(seekerOf(whoIsLooking()).where.home);
    if (learnWork(now())) rescoreOpportunities({ at: now() });
  };
  await steady(() => runAs(tenant, after), lost).catch(() => undefined);
  return { taken, note };
}

// ---------------------------------------------------------------- the pass

function openPool(): { conn: PoolConn; again: () => void } {
  const url = process.env.FOUNDERLINE_CATALOG_DB_URL?.trim();
  if (!url) throw new Error("FOUNDERLINE_CATALOG_DB_URL is needed: the shared listings are kept next to the job catalogue.");
  const open = () => keepStatements(openDatabase(url, { authToken: process.env.FOUNDERLINE_GROUP_TOKEN?.trim() ?? "" })) as unknown as PoolConn;
  let conn = open();
  return {
    conn: { exec: (sql) => conn.exec(sql), prepare: (sql) => conn.prepare(sql) },
    again: () => {
      conn = open();
    },
  };
}

export async function freelancePass({ log = () => {}, budgetMs = 10 * 60_000, trigger, patienceMs = 5_000, now = Date.now }: PassOptions = {}): Promise<PassResult> {
  const started = now();
  const r: PassResult = {
    status: "done",
    sources: { read: 0, failed: 0, waiting: 0 },
    listings: { read: 0, added: 0, changed: 0, closed: 0 },
    workspaces: { total: 0, given: 0, upToDate: 0, failed: 0, left: 0 },
    added: 0,
    fresh: [],
  };
  const spaces = allFreelanceWorkspaces();
  r.workspaces.total = spaces.length;
  if (!spaces.length) {
    log("Freelance: no freelance workspaces yet.");
    return { ...r, status: "skipped" };
  }
  // nearly out of the month's database reads: the big rounds are made less often (lib/db-usage.ts)
  const reads0 = planNow();
  const lastRun = lastBegan("freelance");
  if (reads0.level === "stop") {
    log("Freelance: database reads in the background are stopped.");
    return { ...r, status: "skipped" };
  }
  if (reads0.every && lastRun !== null && started - lastRun < reads0.every * HOUR - 5 * 60_000) {
    log(`Freelance: waiting, to save database reads (every ${reads0.every} hours until they're enough again).`);
    return { ...r, status: "skipped" };
  }
  const lease = takeLease(LEASE);
  if (!lease) {
    log("Freelance: another run is on it; nothing to do.");
    return { ...r, status: "skipped" };
  }
  const run = beginRun("freelance", started, trigger);
  let error: string | null = null;
  try {
    // -------------------------------------------------- 1. sources → pool
    const health = sourceHealth("freelance");
    const ready = integratedSources().filter((s) => isDue(health.get(s.id), now()));
    // what everybody looks for and from where (lib/relevance/asking.ts): the sources are asked for that, and what's
    // nobody's here isn't kept
    const sought: Asking = ready.length ? await soughtByWorkspaces(spaces) : askOf([]);
    const needed = (s: SourceInfo) => !s.only || sought.unsaid || sought.training || sought.fields.includes(s.only);
    const due = ready.filter(needed);
    if (ready.length) setAppSettings([["freelance_unneeded", JSON.stringify(integratedSources().filter((s) => !needed(s)).map((s) => s.id))]]);
    if (!due.length) log(`Freelance: no shared source due yet (${spaces.length} workspace${spaces.length === 1 ? "" : "s"} waiting).`);
    const results: ReadResult[] = [];
    const reads: SourceRead[] = [];
    const went: Record<string, ReturnType<typeof funnelOf>> = {};
    await collectingFor(sought, () => pool(due, 4, async (s) => {
      const startedAt = now();
      const base = { source: s.id, everyMinutes: s.everyMinutes ?? 60, startedAt };
      try {
        const read = await readSource(s);
        const found = read.found.filter((f) => forSomebody(f, sought));
        reads.push({ ...read, found, seen: read.found.length });
        const f = funnelOf(read.found, sought, now());
        went[s.id] = f;
        results.push({ ...base, ms: now() - startedAt, count: read.found.length });
        log(`Freelance: ${s.name}: ${read.found.length} listings${found.length < read.found.length ? `, ${found.length} that may be for somebody here` : ""}${read.found.length ? ` (${sayFunnel(f)})` : ""}`);
      } catch (err) {
        const code = sourceCode(err);
        // the catalogue's copy comes with the job refresh: nobody's fault, and it's due again next time
        if (code === "not_ready") {
          log(`Freelance: ${s.name}: waiting for the job refresh`);
          r.sources.waiting++;
          return;
        }
        log(`Freelance: ${s.name}: failed (${code})`);
        results.push({ ...base, ms: now() - startedAt, count: null, error: code, retryAfterMs: err instanceof SourceError ? err.retryAfterMs : null });
        r.sources.failed++;
      }
    }));
    r.sources.read = reads.length;
    lease.check();

    const shared = openPool();
    const poured: Map<string, Poured> = await steady(() => {
      preparePool(shared.conn);
      return pourIn(shared.conn, reads, now(), now());
    }, shared.again);
    for (const p of poured.values()) {
      r.listings.read += p.read;
      r.listings.added += p.added;
      r.listings.changed += p.changed;
      r.listings.closed += p.closed;
    }
    // only now: a source counts as read once its listings are kept
    recordReads("freelance", results.map((x) => ({ ...x, added: poured.get(x.source)?.added, changed: poured.get(x.source)?.changed })), health, now());
    if (reads.length) {
      keepFunnels(Object.fromEntries(Object.entries(went).map(([id, f]) => [id, { ...f, added: poured.get(id)?.added ?? 0, changed: poured.get(id)?.changed ?? 0 }])));
      const t = new Date(now()).toISOString();
      setAppSettings(reads.map((x) => [`freelance_read:${x.source}`, t])); // what the previous version goes by, should it come back
      log(`Freelance: pool: ${r.listings.added} new, ${r.listings.changed} changed, ${r.listings.closed} taken down, of ${r.listings.read} read`);
      try {
        noteClients(reads.flatMap((x) => x.found), now()); // who takes contractors, freelancers or agencies from abroad
      } catch (err) {
        log(`Freelance: company directory not updated this time (${faultCode(err)})`);
      }
    }

    // -------------------------------------------------- 2. pool → workspaces
    const newest = await steady(() => newestSeq(shared.conn), shared.again);
    const known = feeds();
    const t0 = now();
    const list = spaces.map((w, i) => {
      const f = known.get(w.id);
      // spread by workspace, so the daily full look doesn't fall on every workspace in one run
      const full = !f?.filled_at || t0 - Date.parse(f.filled_at) > FULL_EVERY + (w.id % 12) * 10 * 60_000;
      const resting = Boolean(f?.retry_at && Date.parse(f.retry_at) > t0);
      const looked = Date.parse(f?.checked_at ?? "");
      const needs = !resting && (full || (f?.cursor ?? 0) < newest || !Number.isFinite(looked) || t0 - looked > LOOK_EVERY);
      return { w, n: i + 1, f, full, resting, needs };
    });
    r.workspaces.upToDate = list.filter((x) => !x.needs && !x.resting).length;
    // whoever has waited longest goes first; one that keeps failing goes last
    const turn = list.filter((x) => x.needs).sort((a, b) => (a.f?.failures ?? 0) - (b.f?.failures ?? 0) || (a.f?.checked_at ?? "").localeCompare(b.f?.checked_at ?? ""));
    const drawn = new Map<number, Delivery>();
    const away: typeof turn = [];
    const serve = async (x: (typeof turn)[number], second: boolean): Promise<void> => {
      if (now() - started > budgetMs) {
        r.workspaces.left++;
        return;
      }
      lease.check();
      const from = x.full ? 0 : (x.f?.cursor ?? 0);
      const line = `Freelance: workspace ${x.n} of ${spaces.length}`;
      try {
        let d = drawn.get(from);
        if (!d) drawn.set(from, (d = await steady(() => drawSince(shared.conn, from), shared.again)));
        const { taken, note } = await give(x.w, d, now);
        saveFeed(x.w.id, { cursor: Math.max(d.upTo, x.f?.cursor ?? 0), full: x.full, was: x.f?.filled_at ?? null, taken }, now());
        r.workspaces.given++;
        r.added += taken.added;
        if (taken.added) r.fresh.push(x.w.id);
        log(`${line}: ${taken.added} new, ${taken.updated} changed, ${taken.unchanged} already here, ${taken.repeats} repeats, ${taken.skipped} not its kind of work or too old${taken.closed ? `, ${taken.closed} taken down` : ""}${note}`);
      } catch (err) {
        if (err instanceof LeaseLost) throw err;
        const code = faultCode(err);
        if (code === "connection" && !second) {
          away.push(x);
          log(`${line}: no connection; once more after the others`);
          return;
        }
        r.workspaces.failed++;
        log(`${line}: failed (${code}); it catches up next time`);
        noteFailure(x.w.id, code, x.f?.failures ?? 0, now());
      }
    };
    for (const x of turn) await serve(x, false);
    // a database that was away for some seconds is mostly back by now
    if (away.length) await sleep(patienceMs);
    for (const x of away) await serve(x, true);
    if (r.workspaces.upToDate) log(`Freelance: ${r.workspaces.upToDate} of ${spaces.length} workspaces already up to date`);
    if (r.workspaces.left) log(`Freelance: out of time; ${r.workspaces.left} workspaces go first next run`);
    if (new Date(now()).getUTCHours() === 3) tidyPool(shared.conn, now());
    if (r.workspaces.failed || r.sources.failed || r.workspaces.left) r.status = "partial";
  } catch (err) {
    r.status = "failed";
    error = err instanceof LeaseLost ? "lease_lost" : faultCode(err);
    throw err;
  } finally {
    try {
      endRun(run, r.status === "skipped" ? "skipped" : r.status, { sources: r.sources.read, failedSources: r.sources.failed, waitingSources: r.sources.waiting, read: r.listings.read, new: r.listings.added, changed: r.listings.changed, closed: r.listings.closed, workspaces: r.workspaces.given, upToDate: r.workspaces.upToDate, failedWorkspaces: r.workspaces.failed, left: r.workspaces.left, added: r.added, ms: now() - started }, error);
    } finally {
      lease.release();
    }
  }
  return r;
}
