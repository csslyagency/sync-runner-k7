import type { Country } from "../places";

/**
 * What a listing says about where, as SQL over the reading kept with each job (lib/relevance/read.ts).
 * A job nobody has read yet goes by its own columns until the next refresh reads it.
 */

/** remote, hybrid or onsite; '' when it doesn't say */
export const MODE = `COALESCE(j.reading->>'$.open.mode', CASE WHEN j.remote IS NOT NULL THEN 'remote' WHEN lower(COALESCE(j.location, '') || ' ' || COALESCE(j.title, '')) LIKE '%hybrid%' THEN 'hybrid' ELSE '' END)`;
/** Open to people in one of these countries. Codes only, so nothing of a request ever reaches the SQL. */
export const openTo = (codes: Country[]): string => `(${codes.filter((c) => /^[A-Z]{2}$/.test(c)).map((c) => `j.reading->'$.open.only' LIKE '%"${c}"%'`).join(" OR ") || "0"})`;
/** Remote, and open to people there: everywhere, or their country by name. */
export const remoteFor = (codes: Country[]): string => `${MODE} = 'remote' AND (j.reading->>'$.open.anywhere' = 1 OR ${openTo(codes)})`;
/** At an office, in one of these countries. */
export const officeIn = (codes: Country[]): string => `${MODE} <> 'remote' AND ${openTo(codes)}`;
/** …or at one in a country that isn't among these. */
export const officeElsewhere = (codes: Country[]): string => `${MODE} <> 'remote' AND j.reading->'$.open.only' IS NOT NULL AND NOT ${openTo(codes)}`;
/** Offers help with a visa, or with moving when it doesn't rule a visa out. */
export const VISA_HELP = "(j.reading->>'$.open.visa' = 'yes' OR (j.reading->>'$.open.moving' = 1 AND j.reading->>'$.open.visa' IS NULL))";
