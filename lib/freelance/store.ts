import { bandsSql, type YearBand } from "../relevance/years";
import { homeFromJobs } from "../accounts";
import { tidyPosted } from "../bands";
import { jsonChunks, jsonRows } from "../batch";
import { parseJson } from "../db";
import { currentTenant } from "../tenant";
import { setting } from "../settings";
import { classify, FREELANCE_CLASSES, freshness, riskFlags, type Freshness, type OpportunityClass } from "./classify";
import { factsOf, hourly, type Facts, type KeptFacts, type WorkMode } from "./facts";
import type { Budget, Found } from "./fetch";
import { belongs, KINDS_OF, tidyKinds, workSql, type Belongs, kindFor } from "./kinds";
import { keptFacts, matchOne, type Match } from "./match";
import { earliestPosted, expiryMoved, keyOf, placesDiffer, prepareFound, prepareOne, type ListingKey, type Prepared } from "./prepare";
import { getBusinessProfile } from "./profile";
import { freelanceDb, putWorkSetting } from "./schema";
import { freshPart, isReason, type Reason } from "../relevance/judge";
import { sortedFrom, type Sorted } from "../relevance/sorted";
import { packParts, total, unpackParts, type PartScore } from "../relevance/weights";
import { prefsOf, type OpportunityPrefs } from "../relevance/prefs";
import { getWorkSearch, meFrom, type Me } from "./search";
import { myCountries } from "../places";
import { aiReadingOf, sayAi } from "../relevance/ai-reading";
import { LEARNED_KEY, learnedFrom } from "../relevance/learning";

/**
 * A contractor or freelance workspace's opportunities, in its own database (lib/freelance/schema.ts:
 * never in a job search's). One row per listing; the same role from another source is kept once,
 * with every source's link.
 */

const conn = freelanceDb;

export type OpportunityStatus = "new" | "saved" | "dismissed" | "applied";

export interface Opportunity {
  id: number;
  source: string;
  url: string;
  applyUrl: string | null;
  title: string;
  client: string;
  description: string;
  postedAt: string | null;
  expiresAt: string | null;
  employment: string;
  tags: string[];
  location: string;
  budget: Budget | null;
  /** what kind of work it is: what you said, else what the rules made of it */
  cls: OpportunityClass;
  confidence: number;
  reason: string;
  /** set when you said yourself what kind it is */
  kindSet: OpportunityClass | null;
  /** contractor or freelance work, who says so and why */
  belongs: Belongs;
  flags: string[];
  score: number | null;
  scoreWhy: string[];
  /** what it says about pay, length, hours and place; null until it's been read by the present rules */
  facts: KeptFacts | null;
  /** may you take it, by what the post says and the limits you set */
  can: Match["can"] | null;
  canWhy: string[];
  missing: string[];
  sure: Match["sure"] | null;
  /** what the score is made of (lib/relevance/weights.ts), and what kind of reason `canWhy` starts with */
  parts: PartScore[];
  whyCode: Reason | null;
  alsoOn: { source: string; url: string }[];
  status: OpportunityStatus;
  firstSeenAt: string;
  /** when its source took it down, if it did */
  closedAt: string | null;
  /** what this workspace's AI read where the rules couldn't tell */
  aiSaid?: { label: string; said: string }[];
  freshness: Freshness;
}

interface Row {
  id: number;
  source: string;
  url: string;
  apply_url: string | null;
  title: string;
  client: string;
  description: string;
  posted_at: string | null;
  expires_at: string | null;
  employment: string;
  tags: string;
  location: string;
  budget: string | null;
  class: OpportunityClass;
  confidence: number;
  reason: string;
  flags: string;
  score: number | null;
  score_why: string;
  also_on: string;
  status: OpportunityStatus;
  first_seen_at: string;
  closed_at: string | null;
  kind_set: OpportunityClass | null;
  facts: string | null;
  can: Match["can"] | null;
  can_why: string | null;
  missing: string | null;
  sure: Match["sure"] | null;
  fit_parts: string | null;
  why_code: string | null;
  places: string | null;
  ai_reading?: string | null;
  access?: string | null;
  from_country?: string | null;
}

const fromRow = (r: Row): Opportunity => ({
  id: r.id,
  source: r.source,
  url: r.url,
  applyUrl: r.apply_url,
  title: r.title,
  client: r.client,
  description: r.description,
  postedAt: r.posted_at,
  expiresAt: r.expires_at,
  employment: r.employment,
  tags: parseJson<string[]>(r.tags, []),
  location: r.location,
  budget: parseJson<Budget | null>(r.budget, null),
  cls: r.kind_set ?? r.class,
  confidence: r.confidence,
  reason: r.reason,
  kindSet: r.kind_set,
  belongs: belongs({ cls: r.class, confidence: r.confidence, reason: r.reason, kindSet: r.kind_set }),
  aiSaid: r.ai_reading ? sayAi(aiReadingOf(r.ai_reading, { title: r.title, text: r.description, location: r.location })) : [],
  flags: parseJson<string[]>(r.flags, []),
  score: r.score,
  scoreWhy: parseJson<string[]>(r.score_why, []),
  facts: parseJson<KeptFacts | null>(r.facts, null),
  can: r.can,
  canWhy: parseJson<string[]>(r.can_why, []),
  missing: parseJson<string[]>(r.missing, []),
  sure: r.sure,
  parts: unpackParts(r.fit_parts),
  whyCode: isReason(r.why_code) ? r.why_code : null,
  alsoOn: parseJson<{ source: string; url: string }[]>(r.also_on, []),
  status: r.status,
  firstSeenAt: r.first_seen_at,
  closedAt: r.closed_at,
  freshness: freshness(r.posted_at),
});

const KINDS_SETTING = "collect_kinds";

/** The kinds of work this workspace collects: what its owner picked, else what its mode is for. */
export function collectedKinds(): OpportunityClass[] {
  const picked = tidyKinds(parseJson<unknown>(setting(KINDS_SETTING), []));
  return picked.length ? picked : KINDS_OF[currentTenant()?.workspace?.mode ?? "combined"];
}

/** Picks them; none (or exactly the usual ones) goes back to what the mode is for. */
export function setCollectedKinds(kinds: unknown): OpportunityClass[] {
  const usual = KINDS_OF[currentTenant()?.workspace?.mode ?? "combined"];
  const picked = tidyKinds(kinds);
  const own = picked.length > 0 && picked.join() !== tidyKinds(usual).join();
  putWorkSetting(KINDS_SETTING, own ? JSON.stringify(picked) : "");
  return collectedKinds();
}

/** Listings older than this aren't kept (unless you saved or applied to them). */
export const KEEP_DAYS = 30;

/** What a delivery of listings did in this workspace. */
export interface Taken {
  /** new here */
  added: number;
  /** already here, and the listing itself changed (its text, pay, links or dates) */
  updated: number;
  /** already here and the same: nothing was written */
  unchanged: number;
  /** the same opening from another source: noted on the first */
  repeats: number;
  /** not the kind of work this workspace collects, expired or too old */
  skipped: number;
  /** taken down by its source */
  closed: number;
}

interface Known {
  id: number;
  source: string;
  external_id: string;
  fingerprint: string;
  link_key: string | null;
  location: string;
  posted_at: string | null;
  expires_at: string | null;
  closed_at: string | null;
  status: OpportunityStatus;
  content_hash: string | null;
  also_on: string;
  kind_set: OpportunityClass | null;
}

const KNOWN = "o.id, o.source, o.external_id, o.fingerprint, o.link_key, o.location, o.posted_at, o.expires_at, o.closed_at, o.status, o.content_hash, o.also_on, o.kind_set";
// the keys come first and each is looked up by index, so the reads grow with the delivery, not with the workspace
const FIND = `SELECT ${KNOWN} FROM json_each(?) AS k CROSS JOIN opportunities AS o WHERE o.source = k.value->>0 AND o.external_id = k.value->>1
UNION ALL SELECT ${KNOWN} FROM json_each(?) AS k CROSS JOIN opportunities AS o WHERE o.fingerprint = k.value
UNION ALL SELECT ${KNOWN} FROM json_each(?) AS k CROSS JOIN opportunities AS o WHERE o.link_key = k.value`;

const FIELDS = ["source", "external_id", "url", "apply_url", "title", "client", "description", "posted_at", "expires_at", "employment", "tags", "location", "budget", "class", "confidence", "reason", "flags", "score", "score_why", "facts", "can", "can_why", "missing", "sure", "fit_parts", "why_code", "access", "from_country", "places", "fingerprint", "link_key", "content_hash", "also_on"] as const;
const ADD = `INSERT INTO opportunities (${FIELDS.join(", ")}, first_seen_at, updated_at)
SELECT ${FIELDS.map((f) => `v->>'${f}'`).join(", ")}, ?, ? FROM (SELECT value AS v FROM json_each(?)) WHERE true
ON CONFLICT (source, external_id) DO NOTHING`;

/** What a listing was found to be when it came in, counted for the Numbers page (the arrived_as table). */
interface Arrived {
  source: string;
  can: string | null;
  why_code: string | null;
  access: string | null;
  from_country: string | null;
  score: number | null;
}
function tallyAs(c: ReturnType<typeof conn>, day: string, rows: Arrived[]): void {
  const high = getWorkPrefs().highFit;
  const by = new Map<string, number>();
  for (const r of rows) {
    const k = JSON.stringify([r.source, r.can ?? "", r.why_code ?? "", r.access ?? "", r.from_country ?? "", r.can === "yes" && (r.score ?? 0) >= high ? 1 : 0]);
    by.set(k, (by.get(k) ?? 0) + 1);
  }
  for (const part of jsonChunks([...by].map(([k, n]) => [...(JSON.parse(k) as unknown[]), n])))
    c.prepare(
      `INSERT INTO arrived_as (day, source, can, code, access, from_country, high, n) SELECT ?, v->>0, v->>1, v->>2, v->>3, v->>4, v->>5, v->>6 FROM (SELECT value AS v FROM json_each(?)) WHERE true
       ON CONFLICT (day, source, can, code, access, from_country, high) DO UPDATE SET n = arrived_as.n + excluded.n`,
    ).run(day, part);
}

/** Adds to what a source brought that day (the arrivals table): [source, how many][] as JSON. */
const TALLY = `INSERT INTO arrivals (day, source, n) SELECT ?, v->>0, v->>1 FROM (SELECT value AS v FROM json_each(?)) WHERE true
ON CONFLICT (day, source) DO UPDATE SET n = n + excluded.n`;

const CONTENT = FIELDS.filter((f) => f !== "source" && f !== "external_id" && f !== "also_on");
const REWRITE = `UPDATE opportunities SET ${CONTENT.map((f) => `${f} = j.v->>'${f}'`).join(", ")}, closed_at = NULL, updated_at = ?
FROM (SELECT value AS v FROM json_each(?)) AS j WHERE opportunities.id = j.v->>'id'`;
const DATES = `UPDATE opportunities SET posted_at = j.v->>'posted_at', expires_at = j.v->>'expires_at', closed_at = NULL
FROM (SELECT value AS v FROM json_each(?)) AS j WHERE opportunities.id = j.v->>'id'`;
const ALSO = `UPDATE opportunities SET also_on = j.v->>'also_on', updated_at = ? FROM (SELECT value AS v FROM json_each(?)) AS j WHERE opportunities.id = j.v->>'id'`;
const CLOSE = `UPDATE opportunities SET closed_at = ?, expires_at = ? FROM (SELECT value AS v FROM json_each(?)) AS j
WHERE opportunities.source = j.v->>0 AND opportunities.external_id = j.v->>1 AND opportunities.closed_at IS NULL`;
// each branch has its index: only the rows that go are read (the + keeps the first from going through every new one by its status). A dismissed one stays (hidden) until it's
// old, so a source that still lists it can't bring it back.
const TIDY = `DELETE FROM opportunities WHERE id IN (
  SELECT id FROM opportunities WHERE +status = 'new' AND expires_at IS NOT NULL AND expires_at < ?
  UNION SELECT id FROM opportunities WHERE status IN ('new', 'dismissed') AND posted_at < ?
  UNION SELECT id FROM opportunities WHERE status IN ('new', 'dismissed') AND posted_at IS NULL AND first_seen_at < ?)`;

/** Listings looked up in one request. */
const FIND_AT_ONCE = 1000;

function findKnown(c: ReturnType<typeof conn>, items: Prepared[]): Known[] {
  const byId = new Map<number, Known>();
  for (let i = 0; i < items.length; i += FIND_AT_ONCE) {
    const part = items.slice(i, i + FIND_AT_ONCE);
    const rows = c.prepare(FIND).all(
      jsonRows(part.map((p) => [p.f.source, p.f.externalId])),
      jsonRows([...new Set(part.map((p) => p.fingerprint).filter(meaningful))]),
      jsonRows([...new Set(part.map((p) => p.linkKey).filter((k) => k !== null))]),
    ) as Known[];
    for (const r of rows) byId.set(r.id, r);
  }
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/** A fingerprint with a client or a title in it. */
const meaningful = (fp: string) => fp.replace(/\|/g, "").trim() !== "";

/** You, as listings are compared with: what you look for and your profile. */
export function whoIsLooking(at = new Date()): Me {
  const me: Me = { ...meFrom(getWorkSearch(), getBusinessProfile(), at, getWorkPrefs(), currentTenant()?.workspace?.mode ?? "combined"), learned: learnedFrom(setting(LEARNED_KEY)) };
  if (me.from.length) return me;
  // the same person: the country of their job search holds until this workspace names one. Nothing else of it is used here
  const from = homeFromJobs(currentTenant()?.userId ?? 0);
  return from.length ? { ...me, from, fromJobs: true } : me;
}

/** This workspace's own opportunity preferences, beside what it looks for (lib/relevance/prefs.ts). */
export const getWorkPrefs = (): OpportunityPrefs => prefsOf(parseJson<unknown>(setting(PREFS_KEY), {}));
export const saveWorkPrefs = (p: OpportunityPrefs): void => putWorkSetting(PREFS_KEY, JSON.stringify(p));
const PREFS_KEY = "opportunity_prefs";

/** The columns that say whether a listing is for you and how well it suits you. */
function judged(f: Parameters<typeof matchOne>[0], cls: OpportunityClass, facts: Facts, me: Me, at = Date.now()) {
  const m = matchOne(f, cls, facts, me, at);
  return { fit_parts: packParts(m.parts), why_code: m.code, access: m.access, from_country: m.from, score: m.score, score_why: JSON.stringify(m.why), facts: JSON.stringify(keptFacts(facts, me)), can: m.can, can_why: JSON.stringify(m.canWhy), missing: JSON.stringify(m.missing), sure: m.sure };
}

/** What a row says of its listing: everything but where it came from and its dates. */
function listed(p: Prepared, me: Me, kind: OpportunityClass | null = null) {
  const { f } = p;
  return {
    url: f.url,
    apply_url: f.applyUrl,
    title: f.title,
    client: f.client,
    description: f.text,
    employment: f.employment,
    tags: JSON.stringify(f.tags),
    location: f.location,
    places: f.places?.length ? JSON.stringify(f.places) : null,
    budget: f.budget ? JSON.stringify(f.budget) : null,
    class: p.cls,
    confidence: p.confidence,
    reason: p.reason,
    flags: JSON.stringify(p.flags),
    ...judged(f, kind ?? p.cls, p.facts, me),
    fingerprint: p.fingerprint,
    link_key: p.linkKey,
    content_hash: p.hash,
  };
}

/** Bump when the rules for kinds, facts or fit change: a workspace's listings are then read again by them, once. */
const RULES = "8";

/** Listings compared by an older version's rules are compared again, once, before anything is done with them. */
export function byPresentRules(at = Date.now()): void {
  conn();
  if (setting("match_rules") === RULES) return;
  rescoreOpportunities({ kinds: true, at });
  if (!setting("arrived_as_since")) {
    // from before what they were found to be was counted: the ones still here, by the day they came
    const c = conn();
    const days = new Map<string, Arrived[]>();
    for (const r of c.prepare("SELECT substr(first_seen_at, 1, 10) AS on_day, source, can, why_code, access, from_country, score FROM opportunities").all() as (Arrived & { on_day: string })[]) days.set(r.on_day, [...(days.get(r.on_day) ?? []), r]);
    for (const [day, rows] of days) tallyAs(c, day, rows);
    putWorkSetting("arrived_as_since", new Date(at).toISOString());
  }
  putWorkSetting("match_rules", RULES);
}
/** Are its listings compared by the present rules? Until the next look for work has done that, a page says so instead of comparing thousands itself. */
export const comparedByPresentRules = (): boolean => {
  const c = conn();
  return setting("match_rules") === RULES || !c.prepare("SELECT 1 FROM opportunities LIMIT 1").get();
};
/** Which rules this version compares by: planned proposals from before them are looked at again (lib/freelance/outbox.ts). */
export const RULES_NOW = RULES;

const FOLLOWED = "fit_followed_at";
const FOLLOW_EVERY = 6 * 3_600_000;
/**
 * A listing gets older whether or not it changes: its fit follows, for the ones that may be for you. That reads
 * all of them, so it's done every six hours and not with every look (every 20 minutes): its age moves a fit by a
 * point or two a day, and what's new or changed has its fit worked out as it comes in anyway.
 */
function followTime(c: ReturnType<typeof conn>, at: number): void {
  const last = Date.parse(setting(FOLLOWED) ?? "");
  if (last <= at && at - last < FOLLOW_EVERY) return;
  putWorkSetting(FOLLOWED, new Date(at).toISOString());
  const rows = c.prepare("SELECT id, posted_at, score, fit_parts FROM opportunities WHERE status IN ('new', 'saved') AND can <> 'no' AND score IS NOT NULL AND fit_parts IS NOT NULL").all() as { id: number; posted_at: string | null; score: number; fit_parts: string }[];
  const moved = rows.flatMap((r) => {
    const was = unpackParts(r.fit_parts);
    const parts = was.map((p) => (p.id === "fresh" ? { ...p, ...freshPart(r.posted_at, at) } : p));
    const score = total(parts);
    return score === r.score && packParts(parts) === r.fit_parts ? [] : [{ id: r.id, score, fit_parts: packParts(parts) }];
  });
  for (const part of jsonChunks(moved)) c.prepare("UPDATE opportunities SET score = j.v->>'score', fit_parts = j.v->>'fit_parts' FROM (SELECT value AS v FROM json_each(?)) AS j WHERE opportunities.id = j.v->>'id'").run(part);
}

type Link = { source: string; url: string };
/** An opening that's here or about to be, for spotting the same one from another source. */
interface Opening {
  source: string;
  location: string;
  also: Link[];
  /** its row, when it has one already */
  id: number | null;
}

/**
 * Takes a delivery of listings into this workspace: only the kinds of work it collects (collectedKinds), not expired,
 * not older than KEEP_DAYS. New ones are added; ones it has are written again only when the listing
 * changed (what you saved, applied to or dismissed stays yours); the same opening from another
 * source is noted on the first; ones their source took down are closed. A handful of requests
 * whatever the number of listings, and safe to run again: a second time changes nothing.
 */
export function takePrepared(delivered: Prepared[], { at = Date.now(), closed = [] }: { at?: number; closed?: ListingKey[] } = {}): Taken {
  const c = conn();
  byPresentRules(at);
  const me = whoIsLooking(new Date(at));
  const now = new Date(at).toISOString();
  const past = new Date(at - 1).toISOString();
  const oldest = at - KEEP_DAYS * 86_400_000;
  const collects = new Set(collectedKinds());
  const items = delivered.map((p) => kindFor(p, p.f.employment, [...collects]));
  const t: Taken = { added: 0, updated: 0, unchanged: 0, repeats: 0, skipped: 0, closed: 0 };

  const known = items.length ? findKnown(c, items) : [];
  const byKey = new Map(known.map((k) => [keyOf({ source: k.source, externalId: k.external_id }), k]));
  const openings = new Map<string, Opening[]>();
  const remember = (o: Opening, ...keys: (string | null)[]) => {
    for (const k of keys) if (k) (openings.get(k) ?? openings.set(k, []).get(k)!).push(o);
  };
  const fpKey = (fp: string) => (meaningful(fp) ? `f:${fp}` : null);
  const linkKey = (l: string | null) => (l ? `l:${l}` : null);
  for (const k of known) remember({ source: k.source, location: k.location, also: parseJson<Link[]>(k.also_on, []), id: k.id }, fpKey(k.fingerprint), linkKey(k.link_key));

  const add: { row: Record<string, unknown>; o: Opening }[] = [];
  const rewrite: Record<string, unknown>[] = [];
  const dates: Record<string, unknown>[] = [];
  const noted = new Set<Opening>();
  for (const p of items) {
    const { f } = p;
    const posted = Date.parse(f.postedAt ?? "");
    const expires = Date.parse(f.expiresAt ?? "");
    const open = !(Number.isFinite(posted) && posted < oldest) && !(Number.isFinite(expires) && expires < at);
    const had = byKey.get(keyOf(f));
    // one that's here stays while it's client work of any kind: a workspace that now collects fewer
    // kinds keeps what it has (it's under "Other kinds")
    const wanted = open && (had ? FREELANCE_CLASSES.includes(p.cls) : collects.has(p.cls));
    if (!had && !wanted) {
      t.skipped++;
      continue;
    }
    if (had) {
      const postedAt = earliestPosted(had.posted_at, f.postedAt);
      // a new one that turned out not to be this kind of work after all goes; yours stays, whatever it says now
      const expiresAt = !wanted && had.status === "new" ? past : f.expiresAt;
      const moved = postedAt !== had.posted_at || expiryMoved(had.expires_at, expiresAt) || had.closed_at !== null;
      // what you applied to stays as it was when you did; what you dismissed needs no upkeep
      if (had.content_hash !== p.hash && (had.status === "new" || had.status === "saved")) {
        rewrite.push({ id: had.id, posted_at: postedAt, expires_at: expiresAt, ...listed(p, me, had.kind_set) });
        t.updated++;
      } else if (moved && had.status !== "dismissed") {
        dates.push({ id: had.id, posted_at: postedAt, expires_at: expiresAt });
        t.updated++;
      } else t.unchanged++;
      continue;
    }
    const same = [...(openings.get(fpKey(p.fingerprint) ?? "") ?? []), ...(openings.get(linkKey(p.linkKey) ?? "") ?? [])].find((o) => o.source !== f.source && !placesDiffer(o.location, f.location));
    if (same) {
      if (!same.also.some((x) => x.url === f.url) && same.also.length < 8) {
        same.also.push({ source: f.source, url: f.url });
        noted.add(same);
      }
      t.repeats++;
      continue;
    }
    const o: Opening = { source: f.source, location: f.location, also: [], id: null };
    remember(o, fpKey(p.fingerprint), linkKey(p.linkKey));
    add.push({ row: { source: f.source, external_id: f.externalId, posted_at: f.postedAt, expires_at: f.expiresAt, ...listed(p, me) }, o });
  }

  for (const part of jsonChunks(add.map(({ row, o }) => ({ ...row, also_on: JSON.stringify(o.also) })))) t.added += c.prepare(ADD).run(now, now, part).changes;
  if (t.added) {
    // one that arrived meanwhile from another run was already here, and that run has counted it
    const sources = t.added === add.length ? add.map(({ row }) => String(row.source)) : (c.prepare("SELECT source FROM opportunities WHERE first_seen_at = ?").all(now) as { source: string }[]).map((r) => r.source);
    const counts = new Map<string, number>();
    for (const x of sources) counts.set(x, (counts.get(x) ?? 0) + 1);
    c.prepare(TALLY).run(now.slice(0, 10), JSON.stringify([...counts]));
    const rows = t.added === add.length ? add.map(({ row }) => row as unknown as Arrived) : (c.prepare("SELECT source, can, why_code, access, from_country, score FROM opportunities WHERE first_seen_at = ?").all(now) as Arrived[]);
    tallyAs(c, now.slice(0, 10), rows);
  }
  t.unchanged += add.length - t.added;
  for (const part of jsonChunks(rewrite)) c.prepare(REWRITE).run(now, part);
  for (const part of jsonChunks(dates)) c.prepare(DATES).run(part);
  for (const part of jsonChunks([...noted].filter((o) => o.id !== null).map((o) => ({ id: o.id, also_on: JSON.stringify(o.also) })))) c.prepare(ALSO).run(now, part);
  // taken down: a new one goes with the tidying below, yours stays and says so
  for (const part of jsonChunks(closed.map((k) => [k.source, k.externalId]))) t.closed += c.prepare(CLOSE).run(now, past, part).changes;
  const cut = new Date(oldest).toISOString();
  c.prepare(TIDY).run(now, cut, cut);
  followTime(c, at);
  return t;
}

/** Listings you added yourself. */
export const BY_HAND = "manual";
/**
 * One you found yourself: kept under Saved whatever the rules make of it, and only once. `kind` is
 * what you say it is; without it the rules sort it, and one they'd call a permanent job or not an
 * offer at all is kept as unclear.
 */
export function addListing(found: Omit<Found, "source" | "externalId">, kind: OpportunityClass | null): { id: number; already: boolean } {
  const c = conn();
  const p = prepareOne({ ...found, source: BY_HAND, externalId: "" });
  p.f.externalId = p.linkKey ?? p.hash; // the same link, or the same words, is the same listing
  const known = findKnown(c, [p]).find((k) => (p.linkKey !== null && k.link_key === p.linkKey) || (k.source === BY_HAND && k.external_id === p.f.externalId));
  const t = new Date().toISOString();
  if (known) {
    if (known.status === "new" || known.status === "dismissed") setOpportunityStatus(known.id, "saved");
    return { id: known.id, already: true };
  }
  const said = kind ?? (FREELANCE_CLASSES.includes(p.cls) ? null : "uncertain");
  const row = { source: BY_HAND, external_id: p.f.externalId, posted_at: p.f.postedAt, expires_at: null, also_on: "[]", ...listed(p, whoIsLooking(), said) };
  if (c.prepare(ADD).run(t, t, JSON.stringify([row])).changes) {
    c.prepare(TALLY).run(t.slice(0, 10), JSON.stringify([[BY_HAND, 1]]));
    tallyAs(c, t.slice(0, 10), [row as unknown as Arrived]);
  }
  const { id } = c.prepare("SELECT id FROM opportunities WHERE source = ? AND external_id = ?").get(BY_HAND, p.f.externalId) as { id: number };
  c.prepare("UPDATE opportunities SET status = 'saved', kind_set = ?, kind_set_at = ?, updated_at = ? WHERE id = ?").run(said, said ? t : null, t, id);
  return { id, already: false };
}

/** Takes listings straight from a source (this workspace's own Google for Jobs searches). */
export const takeFound = (found: Found[], at = Date.now()): Taken => takePrepared(prepareFound(found), { at });

/**
 * Compares everything again after your profile or what you look for changed; only what differs is
 * written. With `kinds` (the rules themselves changed) the kind of work and the warning signs of the
 * ones you haven't touched are worked out again too, and one that turns out not to be work on offer
 * (somebody advertising their own services) goes with the next tidying, as it would from its source.
 */
export function rescoreOpportunities({ kinds = false, at = Date.now(), only }: { kinds?: boolean; at?: number; only?: number[] } = {}): number {
  const c = conn();
  const me = whoIsLooking();
  const past = new Date(at - 1).toISOString();
  const rows = c
    .prepare("SELECT id, source, url, apply_url, title, description, employment, tags, location, budget, posted_at, expires_at, class, confidence, reason, flags, status, kind_set, client, score, score_why, facts, can, can_why, missing, sure, fit_parts, why_code, access, from_country, places, ai_reading FROM opportunities WHERE status <> 'dismissed'" + (only ? " AND id IN (SELECT value FROM json_each(?))" : ""))
    .all(...(only ? [JSON.stringify(only)] : [])) as Row[];
  const collects = collectedKinds();
  const SAME = ["posted_at", "expires_at", "class", "confidence", "reason", "flags", "score", "score_why", "facts", "can", "can_why", "missing", "sure", "fit_parts", "why_code", "access", "from_country"] as const;
  const changed = rows.flatMap((r) => {
    const f = { title: r.title, client: r.client, text: r.description, tags: parseJson<string[]>(r.tags, []), employment: r.employment, source: r.source, location: r.location, places: parseJson<string[] | undefined>(r.places, undefined), budget: parseJson<Budget | null>(r.budget, null), postedAt: r.posted_at, url: r.url, applyUrl: r.apply_url };
    const again = kinds && r.status === "new";
    const k = again ? kindFor(classify(f), r.employment, collects) : { cls: r.class, confidence: r.confidence, reason: r.reason };
    const next: Record<string, unknown> = { id: r.id, posted_at: kinds ? tidyPosted(r.posted_at) : r.posted_at, expires_at: again && !r.kind_set && !FREELANCE_CLASSES.includes(k.cls) ? past : r.expires_at, class: k.cls, confidence: k.confidence, reason: k.reason, flags: again ? JSON.stringify(riskFlags(f)) : r.flags, ...judged(f, r.kind_set ?? k.cls, factsOf(f, aiReadingOf(r.ai_reading, { title: r.title, text: r.description, location: r.location })), me, at) };
    return SAME.every((x) => next[x] === r[x]) ? [] : [next];
  });
  const set = SAME.map((x) => `${x} = j.v->>'${x}'`).join(", ");
  for (const part of jsonChunks(changed, { maxRows: 1000 })) c.prepare(`UPDATE opportunities SET ${set} FROM (SELECT value AS v FROM json_each(?)) AS j WHERE opportunities.id = j.v->>'id'`).run(part);
  return rows.length;
}

export interface OpportunityFilter {
  /** open: to look at; live: those and the saved ones */
  view: "open" | "saved" | "dismissed" | "applied" | "live";
  cls: OpportunityClass | "";
  source: string;
  /** "fresh": posted within 72 hours (or time unknown); "all": up to KEEP_DAYS */
  age: "fresh" | "all";
  page: number;
  /** in a workspace with both kinds of work: only one of them, or the unclear ones */
  work?: Belongs["work"] | "";
  /** those of a kind this workspace doesn't collect (kept from when it did), instead of its own */
  other?: boolean;
  /** "new" (the default): the latest posted first whatever its source, the better fit first when two were posted together */
  sort?: "new" | "fit";
  /** "" (the default): all but the ones that aren't for you; "no": only those; "all": everything; "yes": passed every check; "check": to check first */
  can?: "" | "no" | "all" | "yes" | "check";
  /** with "no" or "check": only those for this reason (lib/relevance/judge.ts, REASONS) */
  why?: string;
  /** the lowest fit to show */
  min?: number;
  q?: string;
  mode?: WorkMode | "";
  /** open to people in this country or region, as lib/places.ts names them; "anyone": with no limit at all */
  place?: string;
  /** pays at least this: only listings that name their pay in this currency */
  pay?: { amount: number | null; currency: string; per: "hour" | "day" | "month" } | null;
  length?: "" | "short" | "medium" | "long";
  /** any of these bands of years asked for */
  years?: YearBand[];
  /** hours a week at most: only listings that say */
  hours?: number | null;
  /** hours between your working day and theirs at most: only listings that name one */
  apart?: number | null;
}
export const PAGE_SIZE = 30;
/** Contract lengths to filter by, in months. */
export const LENGTHS: Record<"short" | "medium" | "long", { label: string; sql: string }> = {
  short: { label: "Up to 3 months", sql: "facts->>'$.months' <= 3" },
  medium: { label: "3 to 6 months", sql: "facts->>'$.months' > 3 AND facts->>'$.months' <= 6" },
  long: { label: "Longer than 6 months", sql: "facts->>'$.months' > 6" },
};

/** What kind it is: what you said, else what the rules made of it. */
const KIND = "COALESCE(kind_set, class)";
/** SQL for "one of these kinds" (they're our own words, never typed in). */
const oneOf = (kinds: OpportunityClass[]) => `${KIND} IN (${kinds.map((k) => `'${k}'`).join(", ")})`;
/** It isn't for you: another kind of work, closed to you, or past a limit you set. */
const NOT_OPEN = "COALESCE(can, '') = 'no'";
/** SQL for what may be shown to look at: compared by the present rules, and not left out. */
const wanted = (): string => (comparedByPresentRules() ? "can IN ('yes', 'check')" : "0");

export function listOpportunities(f: OpportunityFilter): { rows: Opportunity[]; total: number } {
  const c = conn();
  const where: string[] = [];
  const args: (string | number)[] = [];
  const only = (sql: string, ...values: (string | number)[]) => {
    where.push(sql);
    args.push(...values);
  };
  if (f.view === "open" || f.view === "live") {
    only(f.view === "open" ? "status = 'new'" : "status IN ('new', 'saved') AND closed_at IS NULL");
    only(f.other ? `NOT ${oneOf(collectedKinds())}` : oneOf(collectedKinds()));
    if (!comparedByPresentRules()) only("0"); // the next look for work sorts them anew, all in one go
    if (f.can === "no") only(NOT_OPEN);
    else if (f.can === "yes" || f.can === "check") only("can = ?", f.can);
    else if (f.can !== "all") only(wanted());
    // what doesn't say on what terms it is waits apart, under "Unclear"
    if (!f.work && !f.other && !f.can) only(`${workSql()} <> 'unclear'`);
  } else only("status = ?", f.view);
  if (f.why && isReason(f.why)) only("why_code = ?", f.why);
  if (f.min) only("score >= ?", f.min);
  if (f.cls) only(`${KIND} = ?`, f.cls);
  if (f.work) only(`${workSql()} = ?`, f.work);
  if (f.source) only("source = ?", f.source);
  if (f.age === "fresh" && f.view === "open") only("(posted_at IS NULL OR posted_at >= ?)", new Date(Date.now() - 72 * 3_600_000).toISOString());
  if (f.q?.trim()) {
    const like = `%${f.q.trim().slice(0, 80).replace(/[\\%_]/g, "\\$&")}%`;
    only("(title LIKE ? ESCAPE '\\' OR client LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')", like, like, like);
  }
  if (f.years?.length) only(bandsSql(f.years, "(facts->>'$.reading.years')", "(facts->>'$.reading.yearsTo')"));
  if (f.mode) only("facts->>'$.mode' = ?", f.mode);
  if (f.place === "anyone") only("facts->>'$.anywhere' = 1");
  else if (f.place) {
    const { countries } = myCountries([f.place]);
    if (countries.length) only(`(facts->>'$.anywhere' = 1 OR ${countries.map(() => "facts->'$.only' LIKE ?").join(" OR ")})`, ...countries.map((x) => `%"${x}"%`));
  }
  if (f.pay?.currency) {
    only("facts->>'$.pay.currency' = ?", f.pay.currency);
    const least = hourly(f.pay.amount, f.pay.per);
    if (least) only("facts->>'$.hr' >= ?", Math.floor(least * 100) / 100);
  }
  if (f.length) only(`(${LENGTHS[f.length].sql})`);
  if (f.hours) only("facts->>'$.hours' <= ?", f.hours);
  if (f.apart !== null && f.apart !== undefined) only("facts->>'$.apart' <= ?", f.apart);
  const sql = where.join(" AND ");
  const total = (c.prepare(`SELECT COUNT(*) AS n FROM opportunities WHERE ${sql}`).get(...args) as { n: number }).n;
  // by when it was posted, never by when it was found: an old post that arrives today isn't new
  const order = f.sort === "fit" ? "COALESCE(score, -1) DESC, posted_at IS NULL, posted_at DESC, id DESC" : "posted_at IS NULL, posted_at DESC, COALESCE(score, -1) DESC, id DESC";
  const rows = c.prepare(`SELECT * FROM opportunities WHERE ${sql} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args, PAGE_SIZE, Math.max(0, f.page - 1) * PAGE_SIZE) as Row[];
  return { rows: rows.map(fromRow), total };
}

/** How the open listings of the kinds this workspace collects came out (lib/relevance/judge.ts). */
export function sortedWork(): Sorted {
  const known = comparedByPresentRules() ? "can" : "NULL";
  return sortedFrom(conn().prepare(`SELECT ${known} AS verdict, why_code AS code, COUNT(*) AS n FROM opportunities WHERE status IN ('new', 'saved') AND closed_at IS NULL AND ${oneOf(collectedKinds())} GROUP BY 1, 2`).all() as { verdict: string | null; code: string | null; n: number }[]);
}

/** How many wait to be looked at, and since when (the Health page). */
export function toLookAt(): { count: number; oldest: string | null } {
  const r = conn().prepare(`SELECT COUNT(*) AS n, MIN(first_seen_at) AS at FROM opportunities WHERE status = 'new' AND ${oneOf(collectedKinds())} AND ${wanted()} AND ${workSql()} <> 'unclear'`).get() as { n: number; at: string | null };
  return { count: Number(r.n), oldest: r.at };
}

export function setOpportunityStatus(id: number, status: OpportunityStatus): void {
  conn().prepare("UPDATE opportunities SET status = ?, updated_at = ? WHERE id = ?").run(status, new Date().toISOString(), id);
}

/** What you say a listing is ("Unclear" or wrong ones), or null to go by the rules again. Its own label and words stay as they were. */
export function setOpportunityKind(id: number, kind: OpportunityClass | null): void {
  const t = new Date().toISOString();
  const c = conn();
  c.prepare("UPDATE opportunities SET kind_set = ?, kind_set_at = ?, updated_at = ? WHERE id = ?").run(kind, kind ? t : null, t, id);
  // an agency's project suits a business, not one person: whether it's open to you may change with it
  const o = getOpportunity(id);
  if (!o) return;
  const j = judged({ title: o.title, client: o.client, text: o.description, tags: o.tags, postedAt: o.postedAt, applyUrl: o.applyUrl, url: o.url }, o.cls, o.facts ?? factsOf({ title: o.title, client: o.client, employment: o.employment, tags: o.tags, text: o.description, location: o.location, budget: o.budget, postedAt: o.postedAt }), whoIsLooking());
  c.prepare("UPDATE opportunities SET score = ?, score_why = ?, facts = ?, can = ?, can_why = ?, missing = ?, sure = ?, fit_parts = ?, why_code = ?, access = ?, from_country = ? WHERE id = ?").run(j.score, j.score_why, j.facts, j.can, j.can_why, j.missing, j.sure, j.fit_parts, j.why_code, j.access, j.from_country, id);
}

// ---------------------------------------------------------------- the Numbers page

/** How long ago an open listing was posted. */
export const AGES = [
  { id: "1", days: 1, label: "24 h", name: "In the last 24 hours" },
  { id: "3", days: 3, label: "2–3 d", name: "2 to 3 days ago" },
  { id: "7", days: 7, label: "4–7 d", name: "4 to 7 days ago" },
  { id: "14", days: 14, label: "8–14 d", name: "8 to 14 days ago" },
  { id: "old", days: Infinity, label: "older", name: "More than 2 weeks ago" },
  { id: "none", days: 0, label: "no date", name: "The source gives no date" },
] as const;
export type AgeId = (typeof AGES)[number]["id"];

export interface ListingLine {
  source: string;
  /** open, of the kinds this workspace collects, not looked at yet: by how old they are */
  look: Partial<Record<AgeId, number>>;
  /** came in during the period */
  found: number;
  /** what became of those that came in during the period: each listing once, and a later step is always part of the one before (whoever said yes has answered) */
  kept: number;
  written: number;
  sent: number;
  answered: number;
  won: number;
}

/**
 * Listings by source: what's open now by age, how many came in since `day` (UTC, "2026-12-01"), and what
 * became of exactly those. `went` are the states of something that went out (lib/freelance/replies.ts).
 */
export function listingNumbers(day: string, went: string, at = Date.now()): ListingLine[] {
  const c = conn();
  const ago = (days: number) => new Date(at - days * 86_400_000).toISOString();
  const dated = AGES.filter((a) => a.days > 0 && a.days < Infinity);
  const mine = oneOf(collectedKinds());
  const rows = c
    .prepare(
      `SELECT source, status = 'new' AND ${mine} AND NOT ${NOT_OPEN} AS open_now,
         CASE WHEN posted_at IS NULL THEN 'none' ${dated.map((a) => `WHEN posted_at >= ? THEN '${a.id}'`).join(" ")} ELSE 'old' END AS age, COUNT(*) AS n,
         SUM(first_seen_at >= ? AND (status IN ('saved', 'applied') OR wrote.w_id IS NOT NULL OR gone.g_id IS NOT NULL)) AS kept,
         SUM(first_seen_at >= ? AND (wrote.w_id IS NOT NULL OR gone.g_id IS NOT NULL)) AS written,
         SUM(first_seen_at >= ? AND gone.g_id IS NOT NULL) AS sent,
         SUM(first_seen_at >= ? AND gone.g_id IS NOT NULL AND (gone.answered OR won.c_id IS NOT NULL)) AS answered,
         SUM(first_seen_at >= ? AND gone.g_id IS NOT NULL AND won.c_id IS NOT NULL) AS won
       FROM opportunities
         LEFT JOIN (SELECT DISTINCT opportunity_id AS w_id FROM proposals WHERE opportunity_id IS NOT NULL) wrote ON wrote.w_id = opportunities.id
         LEFT JOIN (SELECT opportunity_id AS g_id, MAX(replied_at IS NOT NULL) AS answered FROM proposal_sends WHERE opportunity_id IS NOT NULL AND state IN ${went} GROUP BY 1) gone ON gone.g_id = opportunities.id
         LEFT JOIN (SELECT opportunity_id AS c_id FROM clients WHERE stage = 'won' AND opportunity_id IS NOT NULL) won ON won.c_id = opportunities.id
       GROUP BY 1, 2, 3`,
    )
    .all(...dated.map((a) => ago(a.days)), day, day, day, day, day) as ({ source: string; open_now: number; age: AgeId; n: number } & Record<"kept" | "written" | "sent" | "answered" | "won", number>)[];
  const lines = new Map<string, ListingLine>();
  const line = (source: string): ListingLine => {
    const l = lines.get(source) ?? { source, look: {}, found: 0, kept: 0, written: 0, sent: 0, answered: 0, won: 0 };
    lines.set(source, l);
    return l;
  };
  for (const r of rows) {
    const l = line(r.source);
    if (Number(r.open_now)) l.look[r.age] = (l.look[r.age] ?? 0) + Number(r.n);
    for (const k of ["kept", "written", "sent", "answered", "won"] as const) l[k] += Number(r[k]);
  }
  for (const r of c.prepare("SELECT source, SUM(n) AS n FROM arrivals WHERE day >= ? GROUP BY source").all(day) as { source: string; n: number }[]) line(r.source).found = Number(r.n);
  return [...lines.values()];
}

/** The day new listings began to be counted as they arrive, when some came in before it (of those, only the ones still here are counted). */
export function countedFrom(day: string): string | null {
  const since = (setting("arrivals_since") ?? "").slice(0, 10);
  if (since <= day) return null;
  const r = conn().prepare("SELECT 1 AS yes FROM arrivals WHERE day >= ? AND day < ? LIMIT 1").get(day, since);
  return r ? since : null;
}

/** How many of a status are contractor work, freelance work, or unclear. */
export type WorkCounts = Record<Belongs["work"], number>;
export interface OpportunityCounts {
  /** to look at, of the kinds this workspace collects */
  open: number;
  fresh: number;
  /** to look at, of other kinds (kept from when it collected them) */
  other: number;
  /** of its kinds, but the post or a limit you set says it isn't for you (not counted in the others) */
  notOpen: number;
  saved: number;
  applied: number;
  byClass: Record<string, number>;
  bySource: Record<string, number>;
  byWork: Record<OpportunityStatus, WorkCounts>;
  lastFound: string | null;
}

/** What's there, by kind, source and status: one question to the database for all of it. */
export function opportunityCounts(): OpportunityCounts {
  const mine = new Set(collectedKinds());
  const sorted = comparedByPresentRules();
  const rows = conn()
    .prepare(
      `SELECT status, ${KIND} AS cls, source, ${workSql()} AS work, can = 'no' AS shut, COUNT(*) AS n, SUM(posted_at IS NULL OR posted_at >= ?) AS fresh, MAX(first_seen_at) AS newest
       FROM opportunities GROUP BY 1, 2, 3, 4, 5`,
    )
    .all(new Date(Date.now() - 72 * 3_600_000).toISOString()) as { status: OpportunityStatus; cls: OpportunityClass; source: string; work: Belongs["work"]; shut: number | null; n: number; fresh: number; newest: string | null }[];
  const none = (): WorkCounts => ({ contractor: 0, freelance: 0, unclear: 0 });
  const r: OpportunityCounts = { open: 0, fresh: 0, other: 0, notOpen: 0, saved: 0, applied: 0, byClass: {}, bySource: {}, byWork: { new: none(), saved: none(), dismissed: none(), applied: none() }, lastFound: null };
  for (const x of rows) {
    if (x.newest && (!r.lastFound || x.newest > r.lastFound)) r.lastFound = x.newest;
    if (x.status === "new" && (!sorted || x.shut === null)) continue; // nobody has sorted it yet: counted nowhere
    if (x.status !== "new" || !x.shut) r.byWork[x.status][x.work] += x.n;
    if (x.status === "saved") r.saved += x.n;
    else if (x.status === "applied") r.applied += x.n;
    else if (x.status === "new" && !mine.has(x.cls)) r.other += x.n;
    else if (x.status === "new" && x.shut) r.notOpen += x.n;
    else if (x.status === "new" && x.work === "unclear") continue; // counted in byWork
    else if (x.status === "new") {
      r.open += x.n;
      r.fresh += x.fresh;
      r.byClass[x.cls] = (r.byClass[x.cls] ?? 0) + x.n;
      r.bySource[x.source] = (r.bySource[x.source] ?? 0) + x.n;
    }
  }
  return r;
}

export function getOpportunity(id: number): Opportunity | null {
  const r = conn().prepare("SELECT * FROM opportunities WHERE id = ?").get(id) as Row | undefined;
  return r ? fromRow(r) : null;
}
