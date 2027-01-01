import { db } from "../db";
import { get, SourceError, sourceCode, type SourceCode } from "../freelance/fetch";
import { sleep, type RunLogger } from "../runner";
import { domainOf, extractEmails, isCompanyHost, isPersonalDomain, truncate } from "../text";
import type { JobSource } from "../types";
import { visaLabel } from "../relevance/open";
import { experienceAsk } from "./hn";
import type { BoardId, Source } from "./names";
import { closeUnseen, upsertCompany, upsertJob } from "./store";

/**
 * Reading one job board or job API: what it gave is kept even when a fault stops the read half-way,
 * the fault is told (it used to pass for "no jobs"), and only a role the read should have shown and
 * didn't counts as gone. Requests carry ColdDoor's own name, and a board that asks for a pause gets it.
 */

/** A role as a board gives it. */
export interface Candidate {
  source: JobSource;
  sourceId: string;
  company: string;
  title: string;
  url: string;
  applyUrl?: string | null; // some boards require their own application link on Apply buttons
  postedAt: string | null;
  remote: string | null;
  location: string;
  salary: string | null;
  text: string;
  website: string | null;
  /** its YC batch, when it says so */
  batch?: string;
  /** which list it came from, when that isn't the source as a whole */
  board?: string;
}

export interface Look {
  maxAgeDays: number;
  /** when it was last read, for a short look at what's new since; null reads all of it */
  since: number | null;
  add: (c: Candidate) => void;
  /** it showed every role posted after this moment (0: every role it has), so one it didn't show is gone */
  covers: (from: number) => void;
}

/** How one source's read went, for the Health page. `count` is null when it failed. */
export interface SourceOutcome {
  source: Source | BoardId;
  startedAt: number;
  ms: number;
  count: number | null;
  error?: SourceCode;
  /** how long it asked to be left alone */
  retryAfterMs?: number | null;
}

export interface Seen {
  id: BoardId;
  outcome: SourceOutcome;
  found: Candidate[];
  /** see Look.covers; null when this read can't tell what's gone */
  from: number | null;
}

export async function lookAt(id: BoardId, how: Pick<Look, "maxAgeDays" | "since">, read: (look: Look) => Promise<void>): Promise<Seen> {
  const startedAt = Date.now();
  const found: Candidate[] = [];
  let from: number | null = null;
  let fault: unknown = null;
  try {
    await read({ ...how, add: (c) => void found.push(c), covers: (t) => void (from = t) });
  } catch (err) {
    fault = err;
  }
  const code = fault === null ? undefined : sourceCode(fault);
  // half of it is better than nothing; but one that asked for a pause gets it, whatever it gave first
  const failed = code !== undefined && (!found.length || code === "rate_limited");
  return {
    id,
    outcome: { source: id, startedAt, ms: Date.now() - startedAt, count: failed ? null : found.length, ...(failed && { error: code, retryAfterMs: fault instanceof SourceError ? fault.retryAfterMs : null }) },
    found,
    from: fault === null ? from : null,
  };
}

/** Between two requests to the same site (none when tests stand in for it). */
export const pause = (ms: number): Promise<unknown> => sleep(process.env.COLDDOOR_FREELANCE_TEST_BASE ? 0 : ms);

export const json = <T>(url: string): Promise<T> => get(url, "json") as Promise<T>;

/** A page after the first: past the end some sites answer 404, which is just the end. */
export async function nextPage<T>(url: string): Promise<T | null> {
  try {
    return await json<T>(url);
  } catch (err) {
    if (sourceCode(err) === "http_404") return null;
    throw err;
  }
}

/** Keeps a role; false when the same one is there from another source already. */
export function keepRole(c: Candidate, maxText = 6000): boolean {
  let domain = domainOf(c.website);
  if (domain && (!isCompanyHost(domain) || isPersonalDomain(domain))) domain = null;
  const companyId = upsertCompany({
    name: truncate(c.company.trim(), 80),
    website: domain ? `https://${domain}` : null,
    domain,
    batch: c.batch,
  });
  // the same role found through another source already: keep one
  const twin = db()
    .prepare("SELECT 1 AS ok FROM jobs WHERE company_id = ? AND lower(trim(title)) = lower(trim(?)) AND closed_at IS NULL AND source != ? LIMIT 1")
    .get(companyId, truncate(c.title, 200), c.source);
  if (twin) return false;
  upsertJob({
    source: c.source,
    source_id: c.sourceId,
    company_id: companyId,
    title: truncate(c.title, 200),
    location: c.location || null,
    remote: c.remote,
    visa: visaLabel(c.text),
    salary: c.salary,
    experience: experienceAsk(c.text),
    url: c.url,
    apply_url: c.applyUrl || c.url,
    text: truncate(c.text, maxText),
    posted_at: c.postedAt,
    contact_emails: extractEmails(c.text).filter((e) => domain && e.endsWith(`@${domain}`)),
    poster: null,
    board: c.board ?? c.source,
  });
  return true;
}

/** Their lists are in no date order, so one read can't show what's gone: a role goes after days without being seen. */
const UNSEEN_DAYS: Partial<Record<BoardId, number>> = { workablejobs: 4, fourdayweek: 4, jooble: 4, jsearch: 14 }; // the last one's searches take a week of turns

/** Closes the roles this read should have shown and didn't. `started`: when this round of reads began. */
export function closeGone(seen: Seen, started: string): number {
  if (!seen.found.length || seen.outcome.count === null) return 0; // an empty answer is more likely an outage than zero jobs
  if (seen.from !== null) return closeUnseen({ source: seen.id, postedAfter: seen.from ? new Date(seen.from).toISOString() : undefined }, started);
  const days = UNSEEN_DAYS[seen.id];
  return days ? closeUnseen({ source: seen.id }, new Date(Date.parse(started) - days * 86_400_000).toISOString()) : 0;
}
