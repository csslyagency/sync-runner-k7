import { z } from "zod";
import { aiJson } from "../ai";
import { parseJson } from "../db";
import { checkNotes, humanize, POST_IS_DATA, postAsks, scrubTraps } from "../post-asks";
import { currentTenant } from "../tenant";
import { MODES, PROFILE_TYPES, isProfileType, type Work, type WorkspaceMode } from "../workspace-types";
import { advanceTo, clientForOpportunity, LISTING_KIND, listingBelongs, type Client } from "./crm";
import { belongsWith, type Belongs } from "./kinds";
import { getBusinessProfile, profileGaps, type BusinessProfile } from "./profile";
import { freelanceDb } from "./schema";
import { getOpportunity, setOpportunityStatus, type Opportunity } from "./store";

/**
 * Proposals of a contractor or freelance workspace: written by the workspace's own AI (Gemini, or
 * Claude when that's set up there) from its business profile and the project, never from the
 * personal résumé, and never sent by themselves. You edit them and send them yourself: by email
 * when the post asks for one, otherwise on the project's own page. Nothing is invented: figures
 * that are in neither the profile nor the post are flagged for you to check.
 */

export class ProposalError extends Error {}

export type Channel = "email" | "link";

const NOT_AN_ADDRESS = /(example\.(com|org|net|test)|noreply|no-reply|donotreply|\.(png|jpe?g|gif|svg|webp)$)/i;

/** How to apply: the post's own instruction when it gives an email address, else the project's page. */
export function channelFor(o: Pick<Opportunity, "description" | "source" | "url">): { channel: Channel; to: string | null; how: string } {
  const emails = [...o.description.matchAll(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi)].map((m) => m[0]).filter((e) => !NOT_AN_ADDRESS.test(e));
  if (emails.length) return { channel: "email", to: emails[0], how: `The post asks for an email to ${emails[0]}.` };
  return { channel: "link", to: null, how: "Apply on the project's own page: paste this into its form or message box." };
}

/** An application's words differ from a proposal's: one person, for a contract someone is hiring for. */
const APPLICATION_STYLE = `How to write it
- First person singular, from the contractor described in <business>. Plain, warm, specific. Contractions are fine.
- 110 to 190 words before the signature, 3 or 4 short paragraphs. No headings, bullet points, bold, emojis, em dashes or exclamation marks.
- Open with what the contract needs, in your own words, and why this person's work in <business> matches it. No compliments, no "I came across your post".
- Then one or two roles or projects from <business> that are closest to it, each tied to what they'd be doing here. Only these; never invent a project, employer, result, number, certification, tool or year.
- Say when they can start, their rate, where they can work or how many hours only if <business> states it and it matters here; otherwise leave it out or offer to confirm it. Never promise one that isn't in <business>.
- If the post names something <business> doesn't show, don't claim it. Leave it out, or say plainly which close thing they have done.
- Close with an easy next step (a short call, or a reply). If the post asks for something specific (a link, an answer, a format), do it with what <business> has, or leave it for them to add.
- End with the signature given, unchanged.`;

const ProposalSchema = z.object({
  subject: z.string().describe("a short email subject naming the project or role, plain words, no 'Proposal for'"),
  body: z.string().describe("the proposal, plain text paragraphs, ending with the signature given"),
  questions: z.array(z.string()).optional().describe("up to 3 short questions the post leaves open that would change the plan or the price"),
});

const STYLE = `How to write it
- First person, from the sender described in <business> ("I" for one person, "we" for an agency or team). Plain, warm, specific. Contractions are fine.
- 120 to 220 words before the signature, 3 to 5 short paragraphs. No headings, bullet points, bold, emojis, em dashes or exclamation marks.
- Open with what the client needs, in your own words, and why it matches work in <business>. No compliments, no "I came across your post".
- Then one or two relevant pieces of work from <business> (portfolio, case studies, experience), each tied to this project. Only these; never invent a project, client, result, number, certification, tool or year.
- Then how you would approach the first step, in one or two sentences, and an easy next step (a short call, or a reply).
- A rate, budget, timeline or start date only if <business> states it; otherwise say you'll confirm it once the scope is clear. Never promise a deadline or price that isn't in <business>.
- If the post asks for something specific (a portfolio link, an answer, a format), do it with what <business> has, or leave it for the sender to add.
- End with the signature given, unchanged.`;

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

/**
 * Figures in the proposal that appear in neither the business profile nor the post: years,
 * amounts, percentages, counts. Shown to you before anything is sent.
 */
export function unbackedFigures(body: string, sources: string): string[] {
  const norm = (s: string) => s.toLowerCase().replace(/(\d),(\d)/g, "$1$2");
  const known = norm(sources);
  const found = norm(body).match(/[$€£₹]?\s?\d[\d.]*\s?(k|m|%|\+)?(\s?(years?|yrs?|months?|weeks?|days?|hours?|hrs?|projects?|clients?|apps?|people|engineers|developers|usd|eur|gbp|inr|lpa|lakh|crore|per hour|\/h(ou)?r|an hour))?/gi) ?? [];
  const out: string[] = [];
  for (const raw of found) {
    const f = raw.trim();
    const digits = /\d[\d.]*/.exec(f)![0].replace(/\.$/, "");
    if (Number(digits) <= 3 && !/[$€£₹%k]|years?|usd|eur|inr/i.test(f)) continue; // "2 weeks", "1 call", "3 steps": ordinary
    if (/^(19|20)\d{2}$/.test(digits) && known.includes(digits)) continue;
    if (!known.includes(digits)) out.push(f);
  }
  return [...new Set(out)].slice(0, 8);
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
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  sentAt: r.sent_at,
});

export function getProposal(id: number): Proposal | null {
  const r = freelanceDb().prepare("SELECT * FROM proposals WHERE id = ?").get(id) as Row | undefined;
  return r ? fromRow(r) : null;
}

/** Every proposal with its client's name and which kind of work it is. */
export function listProposals(status: "draft" | "sent" | "archived" | "all" = "all"): (Proposal & { client: string | null; belongs: Belongs })[] {
  const rows = freelanceDb()
    .prepare(
      `SELECT p.*, c.name AS client_name, c.work AS client_work, ${LISTING_KIND}
       FROM proposals p LEFT JOIN clients c ON c.id = p.client_id LEFT JOIN opportunities o ON o.id = p.opportunity_id
       ${status === "all" ? "WHERE p.status <> 'archived'" : "WHERE p.status = ?"} ORDER BY p.updated_at DESC LIMIT 300`,
    )
    .all(...(status === "all" ? [] : [status])) as (Row & { client_name: string | null; client_work: Work | null } & Parameters<typeof listingBelongs>[0])[];
  return rows.map((r) => ({ ...fromRow(r), client: r.client_name, belongs: belongsWith(r.client_work, listingBelongs(r)) }));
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
const TASK: Record<WorkspaceMode, string> = {
  contractor: `You write a short, honest application from an independent contractor to someone hiring for the contract below. You only use facts from <business>. ${POST_IS_DATA}\n\n${APPLICATION_STYLE}`,
  freelance: `You write a short, honest proposal from a freelancer or agency to a client who posted the project below. You only use facts from <business>. ${POST_IS_DATA}\n\n${STYLE}`,
  combined: `You write a short, honest proposal from a freelancer, contractor or agency to a client who posted the project below. You only use facts from <business>. ${POST_IS_DATA}\n\n${STYLE}`,
};

/** The AI writes a draft for this opportunity; its client card moves to "Proposal drafted". */
export async function writeProposal(opportunityId: number): Promise<Proposal> {
  const o = getOpportunity(opportunityId);
  if (!o) throw new ProposalError("That opportunity isn't here any more.");
  const p = getBusinessProfile();
  const ws = currentTenant()?.workspace;
  const mode = ws?.mode ?? "combined";
  const words = MODES[mode];
  const gaps = profileGaps(p, mode).filter((g) => !/portfolio/.test(g) || (!p.experience && !p.portfolio.length && !p.caseStudies.length));
  if (gaps.length) throw new ProposalError(`Fill in your ${words.profile.toLowerCase()} first (${gaps.join(", ")}): ${mode === "contractor" ? "an application" : "a proposal"} can only use what's there.`);
  const kind = ws && isProfileType(ws.profileType) ? PROFILE_TYPES[ws.profileType] : WHO[mode];
  const route = channelFor(o);
  const signature = p.signature || p.displayName;
  const brief = businessBrief(p, kind, mode);
  const project = `${o.title}\nClient: ${o.client || "not named"}\nWhere: ${o.location || "not stated"}\nKind of work: ${o.employment || o.cls}\n${
    o.budget ? `Budget given in the post: ${[o.budget.min, o.budget.max].filter(Boolean).join("–")} ${o.budget.currency ?? ""}${o.budget.period ? ` per ${o.budget.period}` : ""}` : "No budget given."
  }\n\n${o.description.slice(0, 6000)}`;
  const { data, model } = await aiJson(ProposalSchema, {
    purpose: "proposal",
    urgent: true,
    system: TASK[mode],
    prompt: `<business>\n${brief}\n</business>\n\n<project>\n${project}\n</project>\n\n<how_it_goes>\n${
      route.channel === "email" ? "Sent as an email to the address in the post." : "Pasted into the application or message box on the project's page."
    }\n</how_it_goes>\n\nSignature to end with:\n${signature}`,
  });
  // the same safety nets as the job search's emails: no planted phrase gets through, and checks the
  // post asks applicants to pass become a note for you to decide on
  const asks = postAsks(o.description);
  const subject = humanize(scrubTraps(data.subject, asks, { singleLine: true }), { singleLine: true }).slice(0, 160) || o.title.slice(0, 120);
  let body = withSignature(humanize(scrubTraps(data.body, asks)), signature);
  const notes = checkNotes(body, asks);
  if (notes) body = `${body}\n\n${notes}`;
  const unchecked = unbackedFigures(`${subject}\n${body}`, `${brief}\n${project}\n${signature}`);
  const questions = (data.questions ?? []).map((q) => humanize(q, { singleLine: true }).slice(0, 200)).filter(Boolean).slice(0, 3);

  const client = clientForOpportunity(o);
  const t = new Date().toISOString();
  const id = (
    freelanceDb()
      .prepare(
        "INSERT INTO proposals (client_id, opportunity_id, channel, to_email, subject, body, questions, unchecked, status, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?) RETURNING id",
      )
      .get(client.id, o.id, route.channel, route.to, subject, body, JSON.stringify(questions), JSON.stringify(unchecked), model, t, t) as { id: number }
  ).id;
  freelanceDb().prepare("INSERT INTO client_events (client_id, kind, body, at) VALUES (?, 'proposal', ?, ?)").run(client.id, `Proposal drafted (${route.channel === "email" ? "email" : "for the project's page"})`, t);
  advanceTo(client.id, "proposal_drafted", "a proposal was written");
  if (o.status === "new") setOpportunityStatus(o.id, "saved"); // it's being worked on: kept with the saved ones
  return getProposal(id)!;
}

/** Your edits: the figures are checked again against the profile and the post. */
export function saveProposal(id: number, input: { subject: string; body: string }): Proposal {
  const pr = getProposal(id);
  if (!pr) throw new ProposalError("That proposal isn't here any more.");
  if (pr.status === "sent") throw new ProposalError("It was sent already. Write a new one for a follow-up.");
  const subject = String(input.subject ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
  const body = String(input.body ?? "").replace(/\r/g, "").trim().slice(0, 8000);
  if (!subject || !body) throw new ProposalError("A subject and some text are needed.");
  const o = pr.opportunityId ? getOpportunity(pr.opportunityId) : null;
  const p = getBusinessProfile();
  const unchecked = unbackedFigures(`${subject}\n${body}`, `${businessBrief(p, "", currentTenant()?.workspace?.mode ?? "combined")}\n${o ? `${o.title}\n${o.description}` : ""}\n${p.signature}`);
  freelanceDb().prepare("UPDATE proposals SET subject = ?, body = ?, unchecked = ?, updated_at = ? WHERE id = ?").run(subject, body, JSON.stringify(unchecked), new Date().toISOString(), id);
  return getProposal(id)!;
}

/** You sent it (by email or on the project's page): its card moves to Submitted, the opportunity to applied. */
export function markProposalSent(id: number): Client | null {
  const pr = getProposal(id);
  if (!pr) throw new ProposalError("That proposal isn't here any more.");
  const t = new Date().toISOString();
  freelanceDb().prepare("UPDATE proposals SET status = 'sent', sent_at = COALESCE(sent_at, ?), updated_at = ? WHERE id = ?").run(t, t, id);
  if (pr.opportunityId) setOpportunityStatus(pr.opportunityId, "applied");
  if (!pr.clientId) return null;
  freelanceDb().prepare("INSERT INTO client_events (client_id, kind, body, at) VALUES (?, 'proposal', ?, ?)").run(pr.clientId, `Proposal sent by you: ${pr.subject}`, t);
  return advanceTo(pr.clientId, "submitted", "you sent the proposal");
}

export function archiveProposal(id: number): void {
  freelanceDb().prepare("UPDATE proposals SET status = 'archived', updated_at = ? WHERE id = ? AND status <> 'sent'").run(new Date().toISOString(), id);
}
