import { z } from "zod";
import { aiJson } from "../ai";
import { parseJson } from "../db";
import { normalizeEmail } from "../email-check";
import { asData, checkNotes, humanize, postAsks, scrubTraps } from "../post-asks";
import { CONTRACTOR_APPLICATION, FREELANCE_PROPOSAL, MIXED_PROPOSAL, writeChecked, type Template } from "../prompts";
import { currentTenant } from "../tenant";
import { MODES, PROFILE_TYPES, isProfileType, type Work, type WorkspaceMode } from "../workspace-types";
import { channelFor, type Channel } from "./channel";
import { advanceTo, clientForOpportunity, getClient, LISTING_KIND, listingBelongs, setStage, type Client } from "./crm";
import { belongsWith, type Belongs } from "./kinds";
import { getBusinessProfile, profileGaps, type BusinessProfile } from "./profile";
import { ProposalError } from "./proposal-error";
import { freelanceDb } from "./schema";
import type { SendState } from "./send-states";
import { insertSend, LIVE_SQL, liveSend, type Send } from "./sends";
import { seekerOf } from "./match";
import { NO_STANDS, standing, standingBlock } from "../relevance/stand";
import { getOpportunity, setOpportunityStatus, whoIsLooking, type Opportunity } from "./store";
import { aboutFigures, textChecks, unbackedFigures, type Backing } from "../text-checks";

/**
 * Proposals of a contractor or freelance workspace: written by the workspace's own AI (Gemini, or
 * Claude when that's set up there) from its business profile and the project, never from the
 * personal résumé. You edit them and send them: by email when the post asks for one
 * (lib/freelance/outbox.ts), otherwise on the project's own page. Nothing goes by itself unless you
 * switched that on (lib/freelance/automation.ts). Nothing is invented: figures, links and skills
 * that nothing backs up are flagged for you to check.
 */

export { ProposalError } from "./proposal-error";
export { channelFor, type Channel } from "./channel";
export { unbackedFigures } from "../text-checks";


const ProposalSchema = z.object({
  subject: z.string().describe("a short email subject naming the project or role, plain words, no 'Proposal for'"),
  body: z.string().describe("the proposal, plain text paragraphs, ending with the signature given"),
  questions: z.array(z.string()).optional().describe("up to 3 short questions the post leaves open that would change the plan or the price"),
});


/** Who it's written for, from their profile only. A contractor is one person: a team or case studies stay out. */
export function businessBrief(p: BusinessProfile, kind: string, mode: WorkspaceMode): string {
  const one = mode === "contractor"; // what only a business has isn't one person's to claim
  const items = (xs: { title: string; url: string; summary: string }[]) => xs.map((x) => `- ${x.title}${x.url ? ` (${x.url})` : ""}${x.summary ? `: ${x.summary}` : ""}`).join("\n");
  return [
    `Name: ${p.displayName}`,
    `What they are: ${kind}`,
    p.description && `About: ${p.description}`,
    p.services.length && `${one ? "Work they take on" : "Services"}: ${p.services.join(", ")}`,
    p.skills.length && `Skills: ${p.skills.join(", ")}`,
    p.experience && `Experience: ${p.experience}`,
    !one && p.team && `Team: ${p.team}`,
    p.portfolio.length && `${one ? "Projects" : "Portfolio"}:\n${items(p.portfolio)}`,
    !one && p.caseStudies.length && `Case studies:\n${items(p.caseStudies)}`,
    p.certifications.length && `Certifications: ${p.certifications.join(", ")}`,
    p.website && `Website: ${p.website}`,
    p.github && `GitHub: ${p.github}`,
    p.linkedin && `LinkedIn: ${p.linkedin}`,
    p.hourlyRate && (p.ratePer === "hour" ? `Hourly rate: ${p.hourlyRate} ${p.currency}` : `Rate: ${p.hourlyRate} ${p.currency} per ${p.ratePer}`),
    !one && p.minimumBudget && `Smallest project taken: ${p.minimumBudget} ${p.currency}`,
    p.availability && `Availability: ${p.availability}`,
    p.countries.length && `${one ? "Can work in" : "Works with clients in"}: ${p.countries.join(", ")}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Ends the text with the whole signature from the profile, exactly once (in place of a partial one). */
export function withSignature(body: string, signature: string): string {
  const sig = signature.replace(/\r/g, "").trim();
  const b = body.replace(/\r/g, "").trim();
  if (!sig || b.endsWith(sig)) return b;
  const first = sig.split("\n")[0].trim();
  const lines = b.split("\n");
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 4); i--) if (lines[i].trim() === first) return [...lines.slice(0, i), sig].join("\n");
  return `${b}\n\n${sig}`;
}

export interface Proposal {
  id: number;
  clientId: number | null;
  opportunityId: number | null;
  channel: Channel;
  toEmail: string | null;
  subject: string;
  body: string;
  questions: string[];
  unchecked: string[];
  status: "draft" | "sent" | "archived";
  model: string | null;
  /** written by the automation, not because you asked for it */
  auto: boolean;
  /** why it waits for you instead of going by itself, or why it came back; "" when it passed every check */
  held: string | null;
  /** who gave the address: the post, or you */
  toBy: "post" | "you" | null;
  /** what to look at before it goes, besides the figures */
  checks: string[];
  /** your file goes along (null: as the workspace usually does) */
  attach: boolean | null;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
}

interface Row {
  id: number;
  client_id: number | null;
  opportunity_id: number | null;
  channel: Channel;
  to_email: string | null;
  subject: string;
  body: string;
  questions: string;
  unchecked: string;
  status: Proposal["status"];
  model: string | null;
  auto: number | null;
  held: string | null;
  to_by: "post" | "you" | null;
  checks: string | null;
  with_file: number | null;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
}

const fromRow = (r: Row): Proposal => ({
  id: r.id,
  clientId: r.client_id,
  opportunityId: r.opportunity_id,
  channel: r.channel,
  toEmail: r.to_email,
  subject: r.subject,
  body: r.body,
  questions: parseJson<string[]>(r.questions, []),
  unchecked: parseJson<string[]>(r.unchecked, []),
  status: r.status,
  model: r.model,
  auto: Boolean(r.auto),
  held: r.held,
  toBy: r.to_by ?? (r.to_email ? "post" : null),
  checks: parseJson<string[]>(r.checks, []),
  attach: r.with_file === null || r.with_file === undefined ? null : Boolean(r.with_file),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  sentAt: r.sent_at,
});

export function getProposal(id: number): Proposal | null {
  const r = freelanceDb().prepare("SELECT * FROM proposals WHERE id = ?").get(id) as Row | undefined;
  return r ? fromRow(r) : null;
}

export interface ListedProposal extends Proposal {
  client: string | null;
  belongs: Belongs;
  /** on its way or arrived: which of those, and when */
  live: { state: SendState; dueAt: string | null; sentAt: string | null } | null;
  /** its listing was taken down */
  closed: boolean;
}

/** Every proposal with its client's name, which kind of work it is, and whether it's on its way. */
export function listProposals(status: "draft" | "sent" | "archived" | "all" = "all"): ListedProposal[] {
  const rows = freelanceDb()
    .prepare(
      `SELECT p.*, c.name AS client_name, c.work AS client_work, ${LISTING_KIND}, o.closed_at AS o_closed, s.state AS s_state, s.due_at AS s_due, s.sent_at AS s_sent
       FROM proposals p LEFT JOIN clients c ON c.id = p.client_id LEFT JOIN opportunities o ON o.id = p.opportunity_id
       LEFT JOIN proposal_sends s ON s.proposal_id = p.id AND s.state IN ${LIVE_SQL}
       ${status === "all" ? "WHERE p.status <> 'archived'" : "WHERE p.status = ?"} ORDER BY p.updated_at DESC LIMIT 300`,
    )
    .all(...(status === "all" ? [] : [status])) as (Row & { client_name: string | null; client_work: Work | null; o_closed: string | null; s_state: SendState | null; s_due: string | null; s_sent: string | null } & Parameters<
    typeof listingBelongs
  >[0])[];
  return rows.map((r) => ({
    ...fromRow(r),
    client: r.client_name,
    belongs: belongsWith(r.client_work, listingBelongs(r)),
    live: r.s_state && { state: r.s_state, dueAt: r.s_due, sentAt: r.s_sent },
    closed: Boolean(r.o_closed),
  }));
}

export function proposalsForClient(clientId: number): Proposal[] {
  return (freelanceDb().prepare("SELECT * FROM proposals WHERE client_id = ? ORDER BY created_at DESC").all(clientId) as Row[]).map(fromRow);
}

/** Who the writer is, when the workspace doesn't say more exactly. */
const WHO: Record<WorkspaceMode, string> = {
  contractor: "An independent contractor (one person)",
  freelance: "A freelancer or agency (the profile says which)",
  combined: "A freelancer, contractor or agency (the profile says which)",
};

/** An application and a proposal are told different things: one person for a contract, or a business for a project (lib/prompts.ts). */
const TASK: Record<WorkspaceMode, Template> = { contractor: CONTRACTOR_APPLICATION, freelance: FREELANCE_PROPOSAL, combined: MIXED_PROPOSAL };

/** The project, as the AI gets it. */
const projectText = (o: Opportunity): string =>
  `${o.title}\nClient: ${o.client || "not named"}\nWhere: ${o.location || "not stated"}\nKind of work: ${o.employment || o.cls}\n${
    o.budget ? `Budget given in the post: ${[o.budget.min, o.budget.max].filter(Boolean).join("–")} ${o.budget.currency ?? ""}${o.budget.period ? ` per ${o.budget.period}` : ""}` : "No budget given."
  }\n\n${o.description.slice(0, 6000)}`;

/** What the AI may go by, for checking what it wrote: the profile, and the post. */
function sourcesFor(o: Opportunity | null, p: BusinessProfile, mode: WorkspaceMode, kind = ""): Backing {
  // a client whose name is an address (Cal.com) can be named without that being a link
  return { profile: `${businessBrief(p, kind, mode)}\n${p.signature}\n${p.email}\n${o?.client ?? ""}`, post: o ? projectText(o) : "", missing: o?.missing ?? [], starts: Boolean(p.availability.trim()) };
}

/** What's still missing from the profile before anything can be written from it. */
export function writingGaps(p: BusinessProfile = getBusinessProfile(), mode: WorkspaceMode = currentTenant()?.workspace?.mode ?? "combined"): string[] {
  return profileGaps(p, mode).filter((g) => !/portfolio/.test(g) || (!p.experience && !p.portfolio.length && !p.caseStudies.length));
}

/** The AI writes a draft for this opportunity; its client card moves to "Proposal drafted". `auto`: the automation asked for it. */
export async function writeProposal(opportunityId: number, { auto = false }: { auto?: boolean } = {}): Promise<Proposal> {
  const o = getOpportunity(opportunityId);
  if (!o) throw new ProposalError("That opportunity isn't here any more.");
  const p = getBusinessProfile();
  const ws = currentTenant()?.workspace;
  const mode = ws?.mode ?? "combined";
  const words = MODES[mode];
  const gaps = writingGaps(p, mode);
  if (gaps.length) throw new ProposalError(`Fill in your ${words.profile.toLowerCase()} first (${gaps.join(", ")}): ${mode === "contractor" ? "an application" : "a proposal"} can only use what's there.`);
  const kind = ws && isProfileType(ws.profileType) ? PROFILE_TYPES[ws.profileType] : WHO[mode];
  const route = channelFor(o);
  const signature = p.signature || p.displayName;
  const brief = businessBrief(p, kind, mode);
  // where they work from, whether the post takes people there, how far apart the hours are: by rules, never guessed
  const stands = o.facts?.reading ? standing(o.facts.reading, seekerOf(whoIsLooking()), mode === "contractor" ? "contractor" : "sender") : NO_STANDS;
  const prompt = `<business>\n${brief}\n</business>\n\n<project>\n${asData(projectText(o))}\n</project>\n\n${standingBlock(stands)}\n\n<how_it_goes>\n${
    route.channel === "email" ? "Sent as an email to the address in the post." : "Pasted into the application or message box on the project's page."
  }\n</how_it_goes>\n\nSignature to end with:\n${signature}`;
  // you've had one for this before: another version is wanted, not the same one again
  const fresh = Boolean(freelanceDb().prepare("SELECT 1 FROM proposals WHERE opportunity_id = ? LIMIT 1").get(o.id));
  // the same safety nets as the job search's emails: no planted phrase gets through, and checks the
  // post asks applicants to pass become a note for you to decide on
  const asks = postAsks(o.description);
  const write = async (fix: string) => {
    const { data, model } = await aiJson(ProposalSchema, { purpose: mode === "contractor" ? "application" : "proposal", urgent: !auto /* you're waiting for it, or nobody is */, template: TASK[mode], prompt: prompt + fix, fresh });
    const subject = humanize(scrubTraps(data.subject, asks, { singleLine: true }), { singleLine: true }).slice(0, 160) || o.title.slice(0, 120);
    return { out: { subject, body: withSignature(humanize(scrubTraps(data.body, asks)), signature), questions: data.questions ?? [] }, model };
  };
  const known = sourcesFor(o, p, mode, kind);
  const k = { ...known, profile: [known.profile, ...stands.mine].join("\n") };
  const figures = (t: { subject: string; body: string }) => unbackedFigures(`${t.subject}\n${t.body}`, `${k.profile}\n${k.post}`);
  // one nobody asked for is written again once when something in it isn't backed up; when you're
  // waiting for it, you get it at once with what to check marked on the page
  const { out, model } = auto
    ? await writeChecked(write, (t) => {
        const f = figures(t);
        return [...(f.length ? [aboutFigures(f)] : []), ...textChecks(t, k)];
      })
    : await write("");
  const { subject } = out;
  const notes = checkNotes(out.body, asks);
  const body = notes ? `${out.body}\n\n${notes}` : out.body;
  const unchecked = figures({ subject, body });
  const checks = textChecks({ subject, body }, k);
  const questions = out.questions.map((q) => humanize(q, { singleLine: true }).slice(0, 200)).filter(Boolean).slice(0, 3);

  const client = clientForOpportunity(o);
  const t = new Date().toISOString();
  const id = (
    freelanceDb()
      .prepare(
        "INSERT INTO proposals (client_id, opportunity_id, channel, to_email, to_by, subject, body, questions, unchecked, checks, auto, status, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?) RETURNING id",
      )
      .get(client.id, o.id, route.channel, route.to, route.to ? "post" : null, subject, body, JSON.stringify(questions), JSON.stringify(unchecked), JSON.stringify(checks), auto ? 1 : 0, model, t, t) as { id: number }
  ).id;
  freelanceDb().prepare("INSERT INTO client_events (client_id, kind, body, at) VALUES (?, 'proposal', ?, ?)").run(client.id, `Proposal drafted${auto ? " by itself" : ""} (${route.channel === "email" ? "email" : "for the project's page"})`, t);
  advanceTo(client.id, "proposal_drafted", "a proposal was written");
  if (o.status === "new") setOpportunityStatus(o.id, "saved"); // it's being worked on: kept with the saved ones
  return getProposal(id)!;
}

/** Its own words for a proposal that's on its way or has arrived. */
function notNow(s: Send): string {
  if (s.state === "scheduled") return "It's approved and planned. Take it back first to change it.";
  if (s.state === "sending") return "It's being sent right now.";
  if (s.state === "unknown") return "It isn't sure yet whether it went out. Settle that first.";
  return "It was sent already.";
}

export interface ProposalEdit {
  subject: string;
  body: string;
  /** the address, when the form has the field; empty: it goes on their page */
  to?: string;
  /** your file goes along */
  attach?: boolean;
}

/** Your edits: figures, links and skills are checked again against the profile and the post. */
export function saveProposal(id: number, input: ProposalEdit): Proposal {
  const pr = getProposal(id);
  if (!pr) throw new ProposalError("That proposal isn't here any more.");
  const live = liveSend(id);
  if (live) throw new ProposalError(notNow(live));
  if (pr.status === "sent") throw new ProposalError("It was sent already.");
  const subject = String(input.subject ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
  const body = String(input.body ?? "").replace(/\r/g, "").trim().slice(0, 8000);
  if (!subject || !body) throw new ProposalError("A subject and some text are needed.");
  let { channel, toEmail, toBy } = pr;
  if (input.to !== undefined) {
    const typed = input.to.trim();
    const to = typed ? normalizeEmail(typed) : null;
    if (typed && !to) throw new ProposalError("That address doesn't look right.");
    if (to !== (pr.toEmail?.toLowerCase() ?? null)) (channel = to ? "email" : "link"), (toEmail = to), (toBy = to ? "you" : null);
  }
  const o = pr.opportunityId ? getOpportunity(pr.opportunityId) : null;
  const k = sourcesFor(o, getBusinessProfile(), currentTenant()?.workspace?.mode ?? "combined");
  const unchecked = unbackedFigures(`${subject}\n${body}`, `${k.profile}\n${k.post}`);
  const checks = textChecks({ subject, body }, k);
  freelanceDb()
    .prepare("UPDATE proposals SET subject = ?, body = ?, unchecked = ?, checks = ?, channel = ?, to_email = ?, to_by = ?, with_file = COALESCE(?, with_file), held = CASE WHEN auto = 1 THEN 'You changed it, so it waits for you to send it.' END, updated_at = ? WHERE id = ?")
    .run(subject, body, JSON.stringify(unchecked), JSON.stringify(checks), channel, toEmail, toBy, input.attach === undefined ? null : input.attach ? 1 : 0, new Date().toISOString(), id);
  return getProposal(id)!;
}

export const holdProposal = (id: number, why: string | null): void => void freelanceDb().prepare("UPDATE proposals SET held = ?, updated_at = ? WHERE id = ?").run(why?.slice(0, 400) ?? null, new Date().toISOString(), id);

/** Writes a line on the client's timeline. */
export function proposalEvent(clientId: number | null, line: string): void {
  if (clientId) freelanceDb().prepare("INSERT INTO client_events (client_id, kind, body, at) VALUES (?, 'proposal', ?, ?)").run(clientId, line.slice(0, 400), new Date().toISOString());
}

/** It went out: the proposal is sent, the opportunity applied to, and the client's card at Submitted. */
export function recordSent(id: number, o: { at?: string | null; via?: string | null; messageId?: string | null; line: string; why: string }): Client | null {
  const pr = getProposal(id);
  if (!pr) return null;
  const t = new Date().toISOString();
  freelanceDb()
    .prepare("UPDATE proposals SET status = 'sent', held = NULL, sent_at = COALESCE(sent_at, ?), sent_via = COALESCE(?, sent_via), message_id = COALESCE(?, message_id), updated_at = ? WHERE id = ?")
    .run(o.at ?? t, o.via ?? null, o.messageId ?? null, t, id);
  if (pr.opportunityId) setOpportunityStatus(pr.opportunityId, "applied");
  if (!pr.clientId) return null;
  proposalEvent(pr.clientId, o.line);
  return advanceTo(pr.clientId, "submitted", o.why);
}

/** It had gone, and came back: a draft again with the reason on it, and the client isn't "submitted to" any more. */
export function recordCameBack(id: number, why: string, line: string): void {
  const pr = getProposal(id);
  if (!pr) return;
  const t = new Date().toISOString();
  freelanceDb().prepare("UPDATE proposals SET status = 'draft', sent_at = NULL, sent_via = NULL, message_id = NULL, held = ?, updated_at = ? WHERE id = ? AND status = 'sent'").run(why.slice(0, 1000), t, id);
  if (pr.opportunityId) setOpportunityStatus(pr.opportunityId, "saved");
  if (!pr.clientId) return;
  proposalEvent(pr.clientId, line);
  const others = freelanceDb().prepare(`SELECT 1 AS ok FROM proposal_sends WHERE client_id = ? AND proposal_id <> ? AND state IN ${LIVE_SQL} LIMIT 1`).get(pr.clientId, id);
  if (!others && getClient(pr.clientId)?.stage === "submitted") setStage(pr.clientId, "proposal_drafted", "the email came back");
}

/**
 * You sent it yourself, by email or on the project's page. That's what's written down: "sent by you",
 * not "confirmed". `confirmed`: their page or an email from them said so.
 */
export function markProposalSent(id: number, { confirmed = false }: { confirmed?: boolean } = {}): Client | null {
  const pr = getProposal(id);
  if (!pr) throw new ProposalError("That proposal isn't here any more.");
  const live = liveSend(id);
  if (live && live.state !== "manual") throw new ProposalError(notNow(live));
  const t = new Date().toISOString();
  if (live) {
    if (confirmed) freelanceDb().prepare("UPDATE proposal_sends SET state = 'submitted', confirmed_at = ?, updated_at = ? WHERE id = ? AND state = 'manual'").run(t, t, live.id);
    return pr.clientId ? advanceTo(pr.clientId, "submitted", "you sent the proposal") : null;
  }
  insertSend({ proposalId: id, opportunityId: pr.opportunityId, clientId: pr.clientId, channel: pr.channel, state: confirmed ? "submitted" : "manual", to: pr.toEmail, subject: pr.subject, body: pr.body, sentAt: t });
  return recordSent(id, { at: t, line: `Proposal sent by you: ${pr.subject}`, why: "you sent the proposal" });
}

/** Puts it away. One that's on its way isn't: it's taken back first. */
export function archiveProposal(id: number): void {
  const live = liveSend(id);
  if (live && live.state !== "manual" && live.state !== "submitted") throw new ProposalError(notNow(live));
  freelanceDb().prepare("UPDATE proposals SET status = 'archived', updated_at = ? WHERE id = ? AND status <> 'sent'").run(new Date().toISOString(), id);
}
