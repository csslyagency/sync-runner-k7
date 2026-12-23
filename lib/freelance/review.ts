import type { Work } from "../workspace-types";
import { LISTING_KIND, listingBelongs } from "./crm";
import { belongsWith, workSql, type Belongs } from "./kinds";
import { freelanceDb } from "./schema";
import { opportunityCounts, type WorkCounts } from "./store";

/**
 * What's in a workspace, told apart: contractor work, freelance work, or unclear. For workspaces
 * from before the two had their own, so their owner can see what they'd be splitting. It only
 * reads; sorting something (by you) writes your answer beside what the rules said, nothing else.
 */

/** A client card's or a proposal's kind: what you said, else its listing's (kinds.ts, belongsWith). */
const inherited = `CASE WHEN c.work IS NOT NULL THEN c.work WHEN o.id IS NULL THEN 'unclear' ELSE ${workSql("o")} END`;

const none = (): WorkCounts => ({ contractor: 0, freelance: 0, unclear: 0 });

export interface UnclearRow {
  what: "client" | "opportunity";
  id: number;
  title: string;
  about: string;
  belongs: Belongs;
}

export interface Review {
  waiting: WorkCounts;
  saved: WorkCounts;
  applied: WorkCounts;
  drafts: WorkCounts;
  sent: WorkCounts;
  clients: WorkCounts;
  /** the unclear ones you've already worked on (not the hundreds only listed) */
  unclear: UnclearRow[];
  /** how many of those there are in all */
  unclearTotal: number;
}

const SHOWN = 60;

export function review(): Review {
  const conn = freelanceDb();
  const opp = opportunityCounts().byWork;
  const r: Review = { waiting: opp.new, saved: opp.saved, applied: opp.applied, drafts: none(), sent: none(), clients: none(), unclear: [], unclearTotal: 0 };
  const proposals = conn
    .prepare(
      `SELECT p.status, ${inherited} AS work, COUNT(*) AS n FROM proposals p
       LEFT JOIN clients c ON c.id = p.client_id LEFT JOIN opportunities o ON o.id = COALESCE(p.opportunity_id, c.opportunity_id)
       WHERE p.status <> 'archived' GROUP BY 1, 2`,
    )
    .all() as { status: "draft" | "sent"; work: Belongs["work"]; n: number }[];
  for (const x of proposals) r[x.status === "sent" ? "sent" : "drafts"][x.work] += x.n;

  type Card = { id: number; name: string; project: string; work: Work | null } & Parameters<typeof listingBelongs>[0];
  const cards = conn
    .prepare(`SELECT c.id, c.name, c.project, c.work, ${LISTING_KIND} FROM clients c LEFT JOIN opportunities o ON o.id = c.opportunity_id WHERE c.stage <> 'archived' ORDER BY c.updated_at DESC`)
    .all() as Card[];
  const unclear: UnclearRow[] = [];
  for (const c of cards) {
    const b = belongsWith(c.work, listingBelongs(c));
    r.clients[b.work]++;
    if (b.work === "unclear") unclear.push({ what: "client", id: c.id, title: c.name, about: c.project, belongs: b });
  }
  // saved and applied ones that have no client card (with one, the card's answer is enough)
  const lone = conn
    .prepare(
      `SELECT o.id, o.title, o.client, ${LISTING_KIND} FROM opportunities o
       WHERE o.status IN ('saved', 'applied') AND ${workSql("o")} = 'unclear' AND NOT EXISTS (SELECT 1 FROM clients c WHERE c.opportunity_id = o.id AND c.stage <> 'archived')
       ORDER BY o.updated_at DESC`,
    )
    .all() as ({ id: number; title: string; client: string } & Parameters<typeof listingBelongs>[0])[];
  for (const o of lone) unclear.push({ what: "opportunity", id: o.id, title: o.title, about: o.client, belongs: listingBelongs(o)! });
  r.unclearTotal = unclear.length;
  r.unclear = unclear.slice(0, SHOWN);
  return r;
}
