import { parseJson } from "../db";
import { setting } from "../settings";
import { isAutoMode, MOST_DRAFTS, MOST_SENDS, type AutoMode } from "./auto-modes";
import { putWorkSetting } from "./schema";

/**
 * What this workspace may do by itself. Off until its owner switches it on, and each further step
 * is a choice of its own. Sending by itself also needs their word for one address (`consent`):
 * another mailbox chosen later isn't covered by it.
 */
export interface Automation {
  mode: AutoMode;
  /** written a day at most */
  drafts: number;
  /** sent by itself a day at most */
  sends: number;
  /** only matches at least this good (0–100) */
  minScore: number;
  /** only listings posted within this many hours, with a posting time the source gave */
  maxAgeHours: number;
  /** sending hours, in the client's day when the listing says where they are */
  start: number;
  end: number;
  weekdays: boolean;
  consent: { address: string; user: number; at: string } | null;
  /** since when everything automatic here is stopped */
  stoppedAt: string | null;
}

export const NO_AUTOMATION: Automation = { mode: "off", drafts: 5, sends: 5, minScore: 60, maxAgeHours: 72, start: 9, end: 17, weekdays: true, consent: null, stoppedAt: null };

const KEY = "work_automation";
const whole = (v: unknown, least: number, most: number, usual: number): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(most, Math.max(least, n)) : usual;
};

/** Whatever was stored or typed, within the limits. */
export function tidyAutomation(x: Partial<Automation>): Automation {
  const d = NO_AUTOMATION;
  const start = whole(x.start, 0, 22, d.start);
  return {
    mode: isAutoMode(x.mode) ? x.mode : "off",
    drafts: whole(x.drafts, 1, MOST_DRAFTS, d.drafts),
    sends: whole(x.sends, 1, MOST_SENDS, d.sends),
    minScore: whole(x.minScore, 30, 95, d.minScore),
    maxAgeHours: whole(x.maxAgeHours, 6, 24 * 14, d.maxAgeHours),
    start,
    end: Math.max(start + 1, whole(x.end, 1, 24, d.end)),
    weekdays: x.weekdays !== false,
    consent: x.consent?.address && x.consent.at ? { address: String(x.consent.address), user: Number(x.consent.user) || 0, at: String(x.consent.at) } : null,
    stoppedAt: x.stoppedAt || null,
  };
}

export const getAutomation = (): Automation => tidyAutomation(parseJson<Partial<Automation>>(setting(KEY), {}));
export function putAutomation(a: Partial<Automation>): Automation {
  const next = tidyAutomation({ ...getAutomation(), ...a });
  putWorkSetting(KEY, JSON.stringify(next));
  return next;
}

/** Why it's resting, and until when: the AI's limit was reached, or it didn't answer. */
export interface Rest {
  until: string;
  why: string;
}
const REST = "work_rest";
export function resting(at = Date.now()): Rest | null {
  const r = parseJson<Rest | null>(setting(REST), null);
  return r?.until && Date.parse(r.until) > at ? r : null;
}
export const rest = (why: string, until: number): void => putWorkSetting(REST, JSON.stringify({ why: why.slice(0, 300), until: new Date(until).toISOString() }));
export const wakeUp = (): void => putWorkSetting(REST, "");
