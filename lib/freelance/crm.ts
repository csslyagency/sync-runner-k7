import { parseJson } from "../db";
import type { Work } from "../workspace-types";
import type { OpportunityClass } from "./classify";
import { belongs, belongsWith } from "./kinds";
import { freelanceDb } from "./schema";
import { isStage, OPEN_STAGES, STAGES, stageLabel, type Client, type Stage } from "./stages";
import type { Opportunity } from "./store";
import { Told } from "../told";

/**
 * The client CRM of a contractor or freelance workspace: one card per client or project, from the
 * first look to won or lost, with what was said and agreed. Kept in the workspace's own database,
 * apart from the job search's application history. Values are only what you type: a quote stays
 * an estimate until you mark the work won with a confirmed amount.
 */

export { STAGES, OPEN_STAGES, isStage, stageLabel, type Client, type Stage } from "./stages";
const ORDER = new Map(STAGES.map((s, i) => [s.id as Stage, i]));

interface Row {
  id: number;
  name: string;
  contact_name: string;
  contact_email: string;
  stage: Stage;
  opportunity_id: number | null;
  project: string;
  source: string;
  url: string;
  requirements: string;
  tags: string;
  proposed_value: number | null;
  confirmed_value: number | null;
  currency: string;
  next_step: string;
  remind_on: string | null;
  created_at: string;
  updated_at: string;
  stage_at: string;
  work: Work | null;
  // its listing's kind (null when it was added by hand)
  o_class: OpportunityClass | null;
  o_confidence: number | null;
  o_reason: string | null;
  o_kind_set: OpportunityClass | null;
}

/** A card with what its listing is, in one request. */
export const LISTING_KIND = "o.class AS o_class, o.confidence AS o_confidence, o.reason AS o_reason, o.kind_set AS o_kind_set";
const CARDS = `SELECT c.*, ${LISTING_KIND} FROM clients c LEFT JOIN opportunities o ON o.id = c.opportunity_id`;
export const listingBelongs = (r: Pick<Row, "o_class" | "o_confidence" | "o_reason" | "o_kind_set">) =>
  r.o_class ? belongs({ cls: r.o_class, confidence: r.o_confidence ?? 0, reason: r.o_reason ?? "", kindSet: r.o_kind_set }) : null;

const fromRow = (r: Row): Client => ({
  id: r.id,
  name: r.name,
  contactName: r.contact_name,
  contactEmail: r.contact_email,
  stage: r.stage,
  opportunityId: r.opportunity_id,
  project: r.project,
  source: r.source,
  url: r.url,
  requirements: r.requirements,
  tags: parseJson<string[]>(r.tags, []),
  proposedValue: r.proposed_value,
  confirmedValue: r.confirmed_value,
  currency: r.currency,
  nextStep: r.next_step,
  remindOn: r.remind_on,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  stageAt: r.stage_at,
  belongs: belongsWith(r.work, listingBelongs(r)),
});

const now = () => new Date().toISOString();

export class CrmError extends Told {}

function event(clientId: number, kind: "note" | "stage" | "proposal" | "value", body: string): void {
  freelanceDb().prepare("INSERT INTO client_events (client_id, kind, body, at) VALUES (?, ?, ?, ?)").run(clientId, kind, body.slice(0, 4000), now());
}

export function getClient(id: number): Client | null {
  const r = freelanceDb().prepare(`${CARDS} WHERE c.id = ?`).get(id) as Row | undefined;
  return r ? fromRow(r) : null;
}

export function clientForOpportunityId(opportunityId: number): Client | null {
  const r = freelanceDb().prepare(`${CARDS} WHERE c.opportunity_id = ?`).get(opportunityId) as Row | undefined;
  return r ? fromRow(r) : null;
}

/** The opportunity's card, made when you first act on it (a proposal, "I applied"). */
export function clientForOpportunity(o: Opportunity): Client {
  const had = clientForOpportunityId(o.id);
  if (had) return had;
  const t = now();
  const name = o.client || "Client from " + o.source;
  const id = Number(
    (freelanceDb()
      .prepare(
        "INSERT INTO clients (name, stage, opportunity_id, project, source, url, requirements, tags, currency, created_at, updated_at, stage_at) VALUES (?, 'new', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
      )
      .get(name.slice(0, 120), o.id, o.title.slice(0, 200), o.source, o.url, o.description.slice(0, 2000), JSON.stringify(o.tags.slice(0, 8)), o.budget?.currency ?? "USD", t, t, t) as { id: number }).id,
  );
  event(id, "note", `Added from Opportunities: ${o.title}`);
  return getClient(id)!;
}

/** Moves a card forward to this stage, never back (a later stage you set yourself stays). */
export function advanceTo(id: number, stage: Stage, why: string): Client | null {
  const c = getClient(id);
  if (!c) return null;
  if (c.stage === "won" || c.stage === "lost" || c.stage === "archived" || (ORDER.get(c.stage) ?? 0) >= (ORDER.get(stage) ?? 0)) return c;
  return setStage(id, stage, why);
}

export function setStage(id: number, stage: Stage, why = ""): Client | null {
  const c = getClient(id);
  if (!c || !isStage(stage)) return c;
  if (c.stage === stage) return c;
  const t = now();
  freelanceDb().prepare("UPDATE clients SET stage = ?, stage_at = ?, updated_at = ? WHERE id = ?").run(stage, t, t, id);
  event(id, "stage", `${stageLabel(c.stage)} → ${stageLabel(stage)}${why ? ` (${why})` : ""}`);
  return getClient(id);
}

const text = (v: unknown, max: number) => String(v ?? "").replace(/\r/g, "").trim().slice(0, max);
const amount = (v: unknown): number | null | "bad" => {
  const raw = String(v ?? "").replace(/[,\s]/g, "");
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n < 1e12 ? Math.round(n * 100) / 100 : "bad";
};

export interface ClientInput {
  name?: unknown;
  contactName?: unknown;
  contactEmail?: unknown;
  stage?: unknown;
  project?: unknown;
  url?: unknown;
  requirements?: unknown;
  tags?: unknown;
  proposedValue?: unknown;
  confirmedValue?: unknown;
  currency?: unknown;
  nextStep?: unknown;
  remindOn?: unknown;
}

function checked(input: ClientInput, base?: Client) {
  const name = input.name === undefined ? (base?.name ?? "") : text(input.name, 120);
  if (!name) throw new CrmError("Give the client a name (a company or a person).");
  const email = input.contactEmail === undefined ? (base?.contactEmail ?? "") : text(input.contactEmail, 200);
  if (email && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) throw new CrmError("That email doesn't look right.");
  const stage = input.stage === undefined ? (base?.stage ?? "new") : input.stage;
  if (!isStage(stage)) throw new CrmError("Pick a stage from the list.");
  const proposed = input.proposedValue === undefined ? (base?.proposedValue ?? null) : amount(input.proposedValue);
  const confirmed = input.confirmedValue === undefined ? (base?.confirmedValue ?? null) : amount(input.confirmedValue);
  if (proposed === "bad" || confirmed === "bad") throw new CrmError("Amounts are numbers, like 2500 (the currency is set beside them).");
  const currency = input.currency === undefined ? (base?.currency ?? "USD") : text(input.currency, 12).toUpperCase() || "USD";
  if (!/^[A-Z]{3}$/.test(currency)) throw new CrmError("Currency is a three-letter code, like USD, EUR or INR.");
  const remind = input.remindOn === undefined ? (base?.remindOn ?? null) : text(input.remindOn, 10) || null;
  if (remind && !/^\d{4}-\d{2}-\d{2}$/.test(remind)) throw new CrmError("Pick a reminder date.");
  let url = input.url === undefined ? (base?.url ?? "") : text(input.url, 500);
  if (url) {
    try {
      const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
      url = u.protocol === "https:" || u.protocol === "http:" ? u.toString() : "";
    } catch {
      url = "";
    }
  }
  const tags =
    input.tags === undefined
      ? (base?.tags ?? [])
      : [
          ...new Set(
            text(input.tags, 600)
              .split(/[,\n]/)
              .map((t) => t.trim().slice(0, 30))
              .filter(Boolean),
          ),
        ].slice(0, 12);
  return {
    name,
    contactName: input.contactName === undefined ? (base?.contactName ?? "") : text(input.contactName, 120),
    contactEmail: email,
    stage,
    project: input.project === undefined ? (base?.project ?? "") : text(input.project, 200),
    url,
    requirements: input.requirements === undefined ? (base?.requirements ?? "") : text(input.requirements, 4000),
    tags,
    proposedValue: proposed,
    confirmedValue: confirmed,
    currency,
    nextStep: input.nextStep === undefined ? (base?.nextStep ?? "") : text(input.nextStep, 300),
    remindOn: remind,
  };
}

/** A card you add yourself (a referral, an email, a call). */
export function createClient(input: ClientInput): Client {
  const v = checked(input);
  const t = now();
  const id = Number(
    (freelanceDb()
      .prepare(
        `INSERT INTO clients (name, contact_name, contact_email, stage, project, url, requirements, tags, proposed_value, confirmed_value, currency, next_step, remind_on, created_at, updated_at, stage_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      )
      .get(v.name, v.contactName, v.contactEmail, v.stage, v.project, v.url, v.requirements, JSON.stringify(v.tags), v.proposedValue, v.confirmedValue, v.currency, v.nextStep, v.remindOn, t, t, t) as { id: number }).id,
  );
  event(id, "note", "Added by you");
  return getClient(id)!;
}

export function updateClient(id: number, input: ClientInput): Client {
  const c = getClient(id);
  if (!c) throw new CrmError("That client isn't here any more.");
  const v = checked(input, c);
  const t = now();
  freelanceDb()
    .prepare(
      `UPDATE clients SET name = ?, contact_name = ?, contact_email = ?, project = ?, url = ?, requirements = ?, tags = ?, proposed_value = ?, confirmed_value = ?, currency = ?, next_step = ?, remind_on = ?, updated_at = ? WHERE id = ?`,
    )
    .run(v.name, v.contactName, v.contactEmail, v.project, v.url, v.requirements, JSON.stringify(v.tags), v.proposedValue, v.confirmedValue, v.currency, v.nextStep, v.remindOn, t, id);
  const money = (n: number | null) => (n === null ? "none" : `${v.currency} ${n.toLocaleString("en")}`);
  if (v.proposedValue !== c.proposedValue) event(id, "value", `Quoted: ${money(v.proposedValue)}`);
  if (v.confirmedValue !== c.confirmedValue) event(id, "value", `Confirmed: ${money(v.confirmedValue)}`);
  if (v.stage !== c.stage) setStage(id, v.stage);
  return getClient(id)!;
}

/** You say which kind of work a card is (null: go by its listing again). Kept on its timeline. */
export function setClientWork(id: number, work: Work | null): Client | null {
  const c = getClient(id);
  if (!c) return null;
  const t = now();
  freelanceDb().prepare("UPDATE clients SET work = ?, work_at = ?, updated_at = ? WHERE id = ?").run(work, work ? t : null, t, id);
  event(id, "note", work ? `Marked as ${work} work` : "Kind of work: goes by its listing again");
  return getClient(id);
}

export function addNote(id: number, note: string): void {
  const body = text(note, 4000);
  if (!body) throw new CrmError("Write something first.");
  if (!getClient(id)) throw new CrmError("That client isn't here any more.");
  event(id, "note", body);
  freelanceDb().prepare("UPDATE clients SET updated_at = ? WHERE id = ?").run(now(), id);
}

export function clientEvents(id: number): { id: number; kind: string; body: string; at: string }[] {
  return freelanceDb().prepare("SELECT id, kind, body, at FROM client_events WHERE client_id = ? ORDER BY at DESC, id DESC LIMIT 200").all(id) as {
    id: number;
    kind: string;
    body: string;
    at: string;
  }[];
}

export function listClients({ archived = false }: { archived?: boolean } = {}): Client[] {
  return (
    freelanceDb()
      .prepare(`${CARDS} WHERE ${archived ? "1" : "c.stage <> 'archived'"} ORDER BY c.stage_at DESC, c.id DESC LIMIT 1000`)
      .all() as Row[]
  ).map(fromRow);
}

/** For the Overview: cards per stage, open quotes and confirmed work (never mixed), reminders due. */
export function pipelineSummary(today = new Date().toISOString().slice(0, 10)): {
  byStage: Record<string, number>;
  quoted: Record<string, number>;
  confirmed: Record<string, number>;
  due: Client[];
  total: number;
} {
  const rows = listClients();
  const byStage: Record<string, number> = {};
  const quoted: Record<string, number> = {};
  const confirmed: Record<string, number> = {};
  for (const c of rows) {
    byStage[c.stage] = (byStage[c.stage] ?? 0) + 1;
    if (OPEN_STAGES.includes(c.stage) && c.proposedValue) quoted[c.currency] = (quoted[c.currency] ?? 0) + c.proposedValue;
    if (c.stage === "won" && c.confirmedValue) confirmed[c.currency] = (confirmed[c.currency] ?? 0) + c.confirmedValue;
  }
  const due = rows.filter((c) => c.remindOn && c.remindOn <= today && OPEN_STAGES.includes(c.stage)).sort((a, b) => (a.remindOn! < b.remindOn! ? -1 : 1));
  return { byStage, quoted, confirmed, due, total: rows.length };
}
