import type { z } from "zod";
import { db } from "../db";
import { recentJobSql } from "../freshness";
import { freelanceDb } from "../freelance/schema";
import { seekerOf } from "../freelance/match";
import { getWorkPrefs, rescoreOpportunities, whoIsLooking } from "../freelance/store";
import { countryName } from "../places";
import { asData } from "../post-asks";
import { rescoreAll } from "../score";
import { getSettings, putSetting, setting } from "../settings";
import { currentTenant } from "../tenant";
import { aiReadingOf, holdsUp, ListingSchema, saysMore, type AiReading, type Unclear } from "./ai-reading";
import { getPrefs, whoLooks } from "./regular";
import type { Seeker } from "./seeker";

/**
 * Asks your own AI about the listings the rules can't place, when you switched that on: a few a day,
 * the best fits first, each once. Only ones where words may settle it: what the work is isn't clear, or
 * who may apply isn't said plainly though the text speaks of places. The answer is checked against the
 * listing (ai-reading.ts), and the listing is compared again by the same rules as every other. Gemini's
 * small model is asked first, within your plan and limits; Claude only if you made it your paid backup.
 */
export const A_DAY = 12;
const COUNT = "ai_unclear_day";
/** Words that may say who can apply, in a way the rules didn't understand. */
const SPEAKS_OF_PLACES = /\b(?:countr(?:y|ies)|located|locations?|resid\w+|based|eligib\w+|authori[sz]\w*|visas?|sponsor\w*|relocat\w*|time ?zones?|utc|gmt|cet|est|pst|overseas|abroad|international\w*|states|wherever|anywhere|region|continent)\b/i;
const CODES = "('unclear', 'unsaid')";

const today = (at: number) => new Date(at).toISOString().slice(0, 10);
export function askedToday(at = Date.now()): number {
  const [day, n] = (setting(COUNT) ?? "").split("|");
  return day === today(at) ? Number(n) || 0 : 0;
}

/** What's sent: the listing, the titles they look for and their country. No name, no employer, nothing else of them. */
function question(p: Unclear, me: Seeker): string {
  return `<looking_for>${asData(me.aim.titles.slice(0, 8).join(", ") || "not said")}</looking_for>
<lives_in>${me.where.home.slice(0, 2).map(countryName).join(", ") || "not said"}</lives_in>
<listing title="${asData(p.title).replace(/"/g, "'").slice(0, 200)}" location="${asData(p.location).replace(/"/g, "'").slice(0, 200)}">
${asData(p.text).slice(0, 7000)}
</listing>`;
}

type Ask = (prompt: string) => Promise<{ data: z.infer<typeof ListingSchema>; model: string }>;
const askAi: Ask = async (prompt) => {
  const [{ aiJson }, { LISTING }] = await Promise.all([import("../ai"), import("../prompts")]);
  return aiJson(ListingSchema, { template: LISTING, prompt, purpose: "unclear listing", model: getSettings().gemini_fallback_model });
};

interface Waiting extends Unclear {
  id: number;
  code: string | null;
  had: string | null;
}

async function askAbout(rows: Waiting[], me: Seeker, keep: (asked: Waiting, r: AiReading) => boolean, { until, most, ask, at }: Required<Options>): Promise<number[]> {
  const news: number[] = [];
  let n = askedToday(at);
  const todo = rows.filter((r) => (r.code === "unclear" || SPEAKS_OF_PLACES.test(r.text)) && !aiReadingOf(r.had, r)).slice(0, Math.max(0, Math.min(most, A_DAY - n)));
  for (const r of todo) {
    if (Date.now() > until) break;
    let answer: Awaited<ReturnType<Ask>>;
    try {
      answer = await ask(question(r, me));
    } catch {
      break; // no key, a used-up limit, no connection: another time. The rules' answer stands meanwhile
    }
    putSetting(COUNT, `${today(at)}|${++n}`);
    const x = holdsUp(answer.data, r, answer.model);
    // also one that found nothing: it isn't asked about again. An answer about words that changed while it was asked is dropped
    if (keep(r, x) && saysMore(x)) news.push(r.id);
  }
  return news;
}

export interface Options {
  until?: number;
  most?: number;
  at?: number;
  /** tests bring their own */
  ask?: Ask;
}
const usual = (o: Options): Required<Options> => ({ until: Date.now() + 120_000, most: A_DAY, at: Date.now(), ask: askAi, ...o });

/** Unclear listings of this account or workspace, asked about; how many said something that counts. */
export async function askUnclear(options: Options = {}): Promise<number> {
  const o = usual(options);
  return currentTenant()?.workspace?.kind === "freelance" ? inClientWork(o) : inRegularJobs(o);
}

async function inRegularJobs(o: Required<Options>): Promise<number> {
  if (!getPrefs().ai || askedToday(o.at) >= A_DAY) return 0;
  const rows = db()
    .prepare(
      `SELECT j.id, COALESCE(j.title, '') AS title, COALESCE(j.location, '') AS location, j.text, j.verdict_code AS code, j.ai_reading AS had FROM jobs j JOIN companies c ON c.id = j.company_id LEFT JOIN job_marks m ON m.job_id = j.id
       WHERE j.closed_at IS NULL AND (j.verdict = 'review' OR j.verdict_code = 'unclear') AND j.verdict_code IN ${CODES} AND length(COALESCE(j.text, '')) > 80 AND c.status <> 'skipped' AND COALESCE(m.status, 'saved') = 'saved' AND ${recentJobSql("j")}
       ORDER BY j.verdict_code = 'unclear' DESC, j.rule_score DESC, j.id DESC LIMIT 80`,
    )
    .all() as Waiting[];
  const put = db().prepare("UPDATE jobs SET ai_reading = ? WHERE id = ? AND COALESCE(title, '') = ? AND COALESCE(location, '') = ? AND text = ?");
  const news = await askAbout(rows, whoLooks(), (p, r) => put.run(JSON.stringify(r), p.id, p.title, p.location, p.text).changes > 0, o);
  if (news.length) rescoreAll(Date.now(), news);
  return news.length;
}

async function inClientWork(o: Required<Options>): Promise<number> {
  if (!getWorkPrefs().ai || askedToday(o.at) >= A_DAY) return 0;
  const c = freelanceDb();
  const rows = c
    .prepare(
      `SELECT id, title, location, description AS text, why_code AS code, ai_reading AS had FROM opportunities
       WHERE status IN ('new', 'saved') AND (can = 'check' OR why_code = 'unclear') AND why_code IN ${CODES} AND length(description) > 80 AND (expires_at IS NULL OR expires_at > ?) ORDER BY why_code = 'unclear' DESC, score DESC, id DESC LIMIT 80`,
    )
    .all(new Date(o.at).toISOString()) as Waiting[];
  const put = c.prepare("UPDATE opportunities SET ai_reading = ? WHERE id = ? AND title = ? AND location = ? AND description = ?");
  const news = await askAbout(rows, seekerOf(whoIsLooking()), (p, r) => put.run(JSON.stringify(r), p.id, p.title, p.location, p.text).changes > 0, o);
  if (news.length) rescoreOpportunities({ only: news });
  return news.length;
}

