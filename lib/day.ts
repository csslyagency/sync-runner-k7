import { parseJson } from "./db";
import { PREFS_KEY, prefsOf } from "./relevance/prefs";
import { offsetOf } from "./places";
import { getProfile } from "./profile";
import { setting } from "./settings";
import { currentTenant, tenantBag } from "./tenant";

/**
 * Whose day it is (30 Dec 2026). "Today" used to be the UTC day for sent emails, any 24 hours for the
 * limit beside it, and your own day for applications: three answers on one page. Now there's one: your
 * day begins at midnight where you are, from the time zone in Preferences, else the place on your Profile.
 */

const ZONES: [RegExp, string][] = [
  [/india|bengaluru|bangalore|mumbai|delhi|gurgaon|gurugram|noida|pune|hyderabad|chennai|kolkata|\bist\b/i, "Asia/Kolkata"],
  [/singapore|malaysia|kuala lumpur|philippines|manila|indonesia|jakarta|vietnam|hong kong|taiwan/i, "Asia/Singapore"],
  [/dubai|\buae\b|abu dhabi|saudi|riyadh|qatar|doha|bahrain|oman|kuwait/i, "Asia/Dubai"],
  [/japan|tokyo|korea|seoul/i, "Asia/Tokyo"],
  [/australia|sydney|melbourne|new zealand|auckland/i, "Australia/Sydney"],
  [/israel|tel aviv/i, "Asia/Jerusalem"],
  [/london|\buk\b|united kingdom|england|scotland|ireland|dublin|lisbon|portugal/i, "Europe/London"],
  [/berlin|germany|munich|paris|france|amsterdam|netherlands|spain|madrid|barcelona|italy|milan|europe|\beu\b|stockholm|sweden|zurich|switzerland|vienna|austria|poland|warsaw|prague|copenhagen|denmark|oslo|norway|brussels|belgium|finland|helsinki|estonia|tallinn/i, "Europe/Berlin"],
  [/toronto|new york|nyc|boston|miami|atlanta|washington|philadelphia|montreal|\best\b|eastern time/i, "America/New_York"],
  [/austin|chicago|dallas|houston|minneapolis|denver|central time/i, "America/Chicago"],
  [/san francisco|\bsf\b|bay area|palo alto|mountain view|menlo park|oakland|san jose|los angeles|\bla\b|seattle|portland|california|vancouver|\bpst\b|pacific time/i, "America/Los_Angeles"],
];

/** Best guess at the recipient's time zone from the company and post; US Central when unknown (most posts are US). */
export function guessTimeZone(text: string): string {
  return knownTimeZone(text) ?? "America/Chicago";
}

/** The time zone the text names (a city, country or "Pacific time"), or null when it names none. */
export function knownTimeZone(text: string): string | null {
  for (const [re, tz] of ZONES) if (re.test(text)) return tz;
  return null;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Your time zone: the one you chose, else your Profile's place, else UTC. A workspace of client work plans by its clients' hours and any 24 hours. */
export function myZone(): string {
  if (currentTenant()?.workspace) return "UTC";
  const bag = tenantBag<{ __flZone?: { at: number; zone: string } }>();
  if (bag.__flZone && Date.now() - bag.__flZone.at < 2000) return bag.__flZone.zone;
  const zone = prefsOf(parseJson<unknown>(setting(PREFS_KEY), {})).zone || knownTimeZone(getProfile().location.trim()) || "UTC";
  bag.__flZone = { at: Date.now(), zone };
  return zone;
}

const shifts = new Map<string, number>();
/** How far that zone is ahead of UTC at that moment, in ms (kept by the hour: summer time changes it). */
function shift(t: number, zone: string): number {
  if (zone === "UTC") return 0;
  const key = `${zone}|${Math.floor(t / HOUR)}`;
  let v = shifts.get(key);
  if (v === undefined) {
    v = Math.round((offsetOf(zone, new Date(t)) ?? 0) * HOUR);
    if (shifts.size > 5000) shifts.clear();
    shifts.set(key, v);
  }
  return v;
}

/** Midnight at the start of the day t falls in. */
export function dayStart(t = Date.now(), zone = myZone()): number {
  const off = shift(t, zone);
  const local = t + off;
  const start = local - (((local % DAY) + DAY) % DAY) - off;
  // on a day the clocks change, midnight has the other offset
  return start + off - shift(start, zone);
}
/** Midnight at its end: a day the clocks change has 23 or 25 hours. */
export const dayEnd = (t = Date.now(), zone = myZone()): number => dayStart(dayStart(t, zone) + 36 * HOUR, zone);

/** "2026-12-30", as your calendar has it. */
export const dayKey = (t = Date.now(), zone = myZone()): string => new Date(t + shift(t, zone)).toISOString().slice(0, 10);

/** Turns a time kept in UTC into your day, inside a question to the database. */
export const daySql = (column: string, zone = myZone()): string => `substr(strftime('%Y-%m-%dT%H:%M', ${column}, '${Math.round(shift(Date.now(), zone) / 60_000)} minutes'), 1, 10)`;

/** "Kolkata", for the small print. */
export const zoneName = (zone = myZone()): string => (zone === "UTC" ? "UTC" : (zone.split("/").pop() ?? zone).replace(/_/g, " "));
