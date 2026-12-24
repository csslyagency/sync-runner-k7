import type { Country } from "../places";
import { compareKinds, type Attempt } from "./learning";
import { byMonth, cellsSince, foundFrom, inPlace, placeChoices, resultsOf, tidyPlace } from "./numbers";
import type { Seeker } from "./seeker";

export const PERIODS = [
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 365, label: "12 months" },
] as const;
export type PeriodDays = (typeof PERIODS)[number]["days"];

/** What both Numbers pages show, for a period and a country: what came in and whom it was for, what was sent and what came back. */
export function pageNumbers(sp: { days?: string; place?: string }, me: Seeker, highFit: number, attempts: (days: number) => Attempt[], at = Date.now()) {
  const { days, label } = PERIODS.find((p) => String(p.days) === sp.days) ?? PERIODS[0];
  const place = tidyPlace(sp.place);
  const home: Country[] = me.where.home;
  const since = new Date(at - (days - 1) * 86_400_000).toISOString().slice(0, 10); // whole days, today included
  // a year of results whatever the period: few are too few to compare
  const year = attempts(365).filter((a) => inPlace(a, place));
  const mine = year.filter((a) => a.at.slice(0, 10) >= since);
  return { days, label, place, places: placeChoices([...home, ...me.countries, ...(/^[A-Z]{2}$/.test(place) ? [place] : [])]), found: foundFrom(cellsSince(since, highFit, at), home, place), results: resultsOf(mine), months: byMonth(year), kinds: compareKinds(year), since };
}
