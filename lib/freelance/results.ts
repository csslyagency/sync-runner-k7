import { parseJson } from "../db";
import { LEARN_EVERY, LEARNED_KEY, learnedFrom, learnFrom, traitsOf, type Attempt, type Result } from "../relevance/learning";
import { homeOf } from "../relevance/open";
import { readPost } from "../relevance/read";
import { setting } from "../settings";
import { seekerOf } from "./match";
import { isMachine, type WorkReplyKind } from "./reply-kinds";
import { freelanceDb, putWorkSetting } from "./schema";
import { SOURCE_NAME } from "./source-names";
import { WENT } from "./send-states";
import { whoIsLooking } from "./store";

/** What became of everything this workspace sent about a listing, as its own records have it. */

const DAY = 86_400_000;
export const WAIT_DAYS = 14;
const GOOD = new Set<WorkReplyKind>(["meeting", "accepted", "interested", "info", "pricing", "negotiation"]);

interface Row {
  at: string;
  channel: string;
  stage: string | null;
  kinds: string | null;
  replied: number;
  source: string;
  title: string;
  client: string;
  description: string;
  employment: string;
  tags: string;
  location: string;
  places: string | null;
  posted_at: string | null;
  score: number | null;
}

export function workAttempts(at = Date.now(), days = 365): Attempt[] {
  const rows = freelanceDb()
    .prepare(
      `SELECT COALESCE(s.sent_at, s.created_at) AS at, s.channel, c.stage, (SELECT GROUP_CONCAT(DISTINCT r.kind) FROM work_replies r WHERE r.send_id = s.id AND r.dropped_at IS NULL) AS kinds, s.replied_at IS NOT NULL AS replied,
              o.source, o.title, o.client, substr(o.description, 1, 7000) AS description, o.employment, o.tags, o.location, o.places, o.posted_at, o.score
         FROM proposal_sends s JOIN opportunities o ON o.id = s.opportunity_id LEFT JOIN clients c ON c.id = s.client_id
        WHERE s.state IN (${WENT.map((x) => `'${x}'`).join(", ")}) AND COALESCE(s.sent_at, s.created_at) >= ? ORDER BY s.id DESC LIMIT 3000`,
    )
    .all(new Date(at - days * DAY).toISOString()) as Row[];
  const me = seekerOf(whoIsLooking(new Date(at)));
  return rows.flatMap((r) => {
    const went = Date.parse(r.at);
    if (!Number.isFinite(went)) return [];
    const kinds = (r.kinds ?? "").split(",").filter((k) => k && !isMachine(k as WorkReplyKind)) as WorkReplyKind[];
    const good = kinds.some((k) => GOOD.has(k)) || ["meeting", "negotiation", "won"].includes(r.stage ?? "");
    const result: Result = good ? "good" : kinds.length || r.replied || r.stage === "replied" ? "answered" : at - went < WAIT_DAYS * DAY ? "waiting" : "none";
    const reading = readPost({ title: r.title, text: r.description, location: r.location, places: parseJson<string[] | undefined>(r.places, undefined), client: r.client, employment: r.employment, tags: parseJson<string[]>(r.tags, []) });
    const got = r.stage === "won" ? "won" : kinds.includes("meeting") || kinds.includes("negotiation") || r.stage === "meeting" || r.stage === "negotiation" ? "talk" : null;
    return [{ at: new Date(went).toISOString(), result, ...(got ? { got } : {}), from: homeOf([], reading.open), traits: traitsOf({ source: r.source, reading, hq: [], postedAt: r.posted_at, channel: r.channel === "email" ? "direct" : "link", maxYears: me.maxYears, home: me.where.home, score: r.score }, went) }];
  });
}

/** Works out again what this workspace's results show; true when that changed what's added to a fit. */
export function learnWork(at = Date.now(), { now = false } = {}): boolean {
  const had = learnedFrom(setting(LEARNED_KEY));
  if (!now && had && at - Date.parse(had.at) < LEARN_EVERY) return false;
  const next = learnFrom(workAttempts(at), new Date(at), (id) => SOURCE_NAME[id] ?? id);
  putWorkSetting(LEARNED_KEY, JSON.stringify(next));
  return JSON.stringify(had?.lessons ?? []) !== JSON.stringify(next.lessons);
}
