import crypto from "node:crypto";
import { safeText } from "../batch";
import { classify, fingerprint, riskFlags, type OpportunityClass } from "./classify";
import { factsOf, type Facts } from "./facts";
import type { Found } from "./fetch";

/**
 * What a listing is, worked out once for everyone: its kind of work, warning signs, the key it's
 * compared by, and a hash of what it says. Nothing here depends on a workspace; how well it fits
 * a business is worked out per workspace (lib/freelance/store.ts).
 */

export interface Prepared {
  f: Found;
  cls: OpportunityClass;
  confidence: number;
  reason: string;
  flags: string[];
  /** what it says about pay, length, hours and place */
  facts: Facts;
  /** the same role on another source has the same one (client and title, tidied) */
  fingerprint: string;
  /** where its Apply button really goes, tidied: two sources that lead to one page have the same opening */
  linkKey: string | null;
  /** changes when what the listing says changes; not when only its dates move */
  hash: string;
}

export interface ListingKey {
  source: string;
  externalId: string;
}
export const keyOf = (k: ListingKey): string => `${k.source}\u0001${k.externalId}`;

const tidy = (f: Found): Found => ({
  ...f,
  externalId: safeText(f.externalId),
  url: safeText(f.url),
  applyUrl: f.applyUrl === null ? null : safeText(f.applyUrl),
  title: safeText(f.title),
  client: safeText(f.client),
  text: safeText(f.text),
  employment: safeText(f.employment),
  tags: f.tags.map(safeText),
  location: safeText(f.location),
});

const TRACKING = /^(utm_.*|ref|refid|referrer|referer|source|src|trk|trackingid|gclid|fbclid|msclkid|mc_[a-z]+|gh_src|lever-source.*|lever-origin|ashby_.*|via|campaign|_hs.*)$/i;

/** A listing's address without what varies between visitors: null when it isn't a page of its own. */
export function canonicalUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    const path = u.pathname.replace(/\/+$/, "").replace(/\/(apply|application|apply-now)$/i, "");
    const query = [...u.searchParams].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    if (!path && !query.length) return null; // a home page says nothing about which opening it is
    return `${u.host.toLowerCase().replace(/^www\./, "")}${path}${query.length ? `?${query.map(([k, v]) => `${k}=${v}`).join("&")}` : ""}`;
  } catch {
    return null;
  }
}

/** A hash of what the listing says. Posting and expiry dates are compared on their own. */
export function contentHash(f: Found): string {
  return crypto
    .createHash("sha1")
    .update(JSON.stringify([f.url, f.applyUrl, f.title, f.client, f.text, f.employment, f.tags, f.location, f.budget && [f.budget.min, f.budget.max, f.budget.currency, f.budget.period]]))
    .digest("base64url");
}

const DAY = 86_400_000;
/**
 * When it was posted, in one form (UTC), so listings from every source sort together. A bare day
 * stays a day. A time still to come is a clock or a time zone off: it counts as now; days ahead, as
 * not known. Nothing gets a date from when ColdDoor found it.
 */
export function tidyPosted(v: string | null, at = Date.now()): string | null {
  const t = Date.parse(v ?? "");
  if (!v || !Number.isFinite(t)) return null;
  if (t > at + 60_000) return t - at <= 1.1 * DAY ? new Date(at).toISOString() : null;
  return /^\d{4}-\d\d-\d\d$/.test(v.trim()) ? v.trim() : new Date(t).toISOString();
}

/** A listing as it's kept: text a database takes, and one form of date. */
export const tidyFound = (found: Found): Found => ({ ...tidy(found), postedAt: tidyPosted(found.postedAt) });

export function prepareOne(found: Found): Prepared {
  const f = tidyFound(found);
  const k = classify(f);
  return { f, cls: k.cls, confidence: k.confidence, reason: k.reason, flags: riskFlags(f), facts: factsOf(f), fingerprint: fingerprint(f), linkKey: canonicalUrl(f.applyUrl ?? f.url), hash: contentHash(f) };
}

/** Every listing once (a source can give the same one twice in a read; the first answer counts). */
export function prepareFound(found: Found[]): Prepared[] {
  const seen = new Set<string>();
  const out: Prepared[] = [];
  for (const f of found) {
    const key = keyOf(f);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(prepareOne(f));
  }
  return out;
}

/**
 * Did the expiry move enough to be worth writing down? Some sources give "still listed" as a date
 * that moves with every read (AI Trainer, OpenTrain): writing every small step would rewrite each
 * listing on each read. An earlier date always counts; a later one from six hours.
 */
export const EXPIRY_STEP_MS = 6 * 3_600_000;
export function expiryMoved(had: string | null, got: string | null): boolean {
  if (had === got) return false;
  const a = Date.parse(had ?? "");
  const b = Date.parse(got ?? "");
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.isFinite(a) !== Number.isFinite(b);
  return b < a - 60_000 || b >= a + EXPIRY_STEP_MS;
}

/**
 * When it was posted, given what was known before: the earlier of the two. A source that renews an
 * old listing's date doesn't make it a new posting.
 */
export function earliestPosted(had: string | null, got: string | null): string | null {
  const a = Date.parse(had ?? "");
  const b = Date.parse(got ?? "");
  if (!Number.isFinite(b)) return had;
  if (!Number.isFinite(a)) return got;
  return b < a ? got : had;
}

// ---------------------------------------------------------------- is it the same opening?

const ANYWHERE = /^(remote|anywhere|worldwide|global|hybrid|on-?site|in office|flexible|home ?office|work from home|n\/a|\d+ (countries|locations|regions))$/;
const COUNTRY_ALIASES = ["usa", "us", "u.s.", "u.s.a.", "united states of america", "uk", "u.k.", "great britain", "england", "scotland", "wales", "uae", "ksa", "europe", "eu", "european union", "emea", "apac", "latam", "asia", "africa", "americas", "north america", "south america", "latin america", "middle east", "gulf", "gcc", "oceania", "nordics", "dach", "benelux", "mena"];
let countries: Set<string> | null = null;
function isCountry(s: string): boolean {
  if (!countries) {
    countries = new Set(COUNTRY_ALIASES);
    const names = new Intl.DisplayNames(["en"], { type: "region" });
    for (let a = 65; a < 91; a++)
      for (let b = 65; b < 91; b++) {
        const code = String.fromCharCode(a, b);
        try {
          const n = names.of(code);
          if (n && n !== code) countries.add(n.toLowerCase());
        } catch {
          // not a region code
        }
      }
  }
  return countries.has(s);
}
/** The cities a location names ("Remote · Berlin, Germany" → berlin); none for a country or "Remote". */
const cities = (location: string): string[] =>
  location
    .toLowerCase()
    .replace(/\(([^)]*)\)/g, ",$1,")
    .split(/[,·|/;]+|\s-\s|\s–\s|\bor\b|\band\b/)
    .map((s) => s.trim())
    .filter((s) => s.length > 2 && !ANYWHERE.test(s) && !isCountry(s));

/**
 * Two listings with the same client and title can still be two openings (one in Berlin, one in
 * Munich). They're taken as different only when both name cities and none of them is shared.
 */
export function placesDiffer(a: string, b: string): boolean {
  const x = cities(a);
  const y = cities(b);
  return x.length > 0 && y.length > 0 && !x.some((p) => y.some((q) => p === q || p.includes(q) || q.includes(p)));
}
