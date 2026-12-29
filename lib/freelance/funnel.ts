import { appSetting, setAppSettings } from "../accounts";
import { parseJson } from "../db";
import { forSomebody, wantsWork, type Asking } from "../relevance/asking";
import { workOf } from "../relevance/fields";
import { classify, FREELANCE_CLASSES } from "./classify";
import type { Found } from "./fetch";
import { belongs } from "./kinds";

/**
 * Where a source's listings go between being read and being shown, so a source that brings little says why:
 * jobs with an employer, other work, closed to everybody here, too old, terms left unclear, and what's left
 * for contractors and freelancers. Counts only: it's in the public log and on the Health page.
 */
export interface Funnel {
  read: number;
  employed: number;
  other: number;
  closed: number;
  old: number;
  unclear: number;
  contractor: number;
  freelance: number;
  added: number;
  changed: number;
  at: string;
}

export function funnelOf(found: Found[], a: Asking, at: number): Omit<Funnel, "added" | "changed"> {
  const f = { read: found.length, employed: 0, other: 0, closed: 0, old: 0, unclear: 0, contractor: 0, freelance: 0, at: new Date(at).toISOString() };
  for (const x of found) {
    const k = classify(x);
    const work = workOf({ title: x.title, text: x.text, tags: x.tags, client: x.client });
    if (!FREELANCE_CLASSES.includes(k.cls) || k.cls === "part_time") f.employed++;
    else if (!wantsWork(work, a) || (work.training && !a.training)) f.other++;
    else if (!forSomebody(x, a)) f.closed++;
    else if (x.postedAt && at - Date.parse(x.postedAt) > 30 * 86_400_000) f.old++;
    else f[belongs(k).work]++;
  }
  return f;
}

export const sayFunnel = (f: Omit<Funnel, "added" | "changed" | "at">): string =>
  [`${f.contractor} contractor`, `${f.freelance} freelance`, f.unclear && `${f.unclear} unclear`, f.employed && `${f.employed} with an employer`, f.other && `${f.other} other work`, f.closed && `${f.closed} not open here`, f.old && `${f.old} too old`].filter(Boolean).join(", ");

const KEY = "freelance_funnel";
export const funnels = (): Record<string, Funnel> => parseJson<Record<string, Funnel>>(appSetting(KEY, ""), {});
export const keepFunnels = (news: Record<string, Funnel>): void => setAppSettings([[KEY, JSON.stringify({ ...funnels(), ...news })]]);
