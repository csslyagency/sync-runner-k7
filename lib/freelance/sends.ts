import crypto from "node:crypto";
import { mailboxKey } from "../mailbox-key";
import { freelanceDb } from "./schema";
import type { SendState } from "./send-states";

/**
 * The table of what was approved to go (proposal_sends): one row per approval, holding exactly what
 * was approved. Two unique indexes keep it honest: a proposal is on its way once, and a person is
 * written to once. Whoever sends one takes it first, and only the one who has it may say what
 * became of it (lib/freelance/outbox.ts does both).
 */

export interface Send {
  id: number;
  proposalId: number;
  opportunityId: number | null;
  clientId: number | null;
  channel: "email" | "link";
  state: SendState;
  /** approved by the rules you switched on, not by you one by one */
  auto: boolean;
  mailbox: "personal" | "business" | null;
  /** whose personal Gmail it goes from */
  mailboxUser: number | null;
  from: string | null;
  fromName: string | null;
  replyTo: string | null;
  to: string | null;
  subject: string;
  body: string;
  file: { ref: string; name: string; hash: string } | null;
  dueAt: string | null;
  dueWhy: string | null;
  claimedAt: string | null;
  messageId: string | null;
  /** what the mail server answered */
  said: string | null;
  error: string | null;
  approvedAt: string | null;
  sentAt: string | null;
  confirmedAt: string | null;
  lookedAt: string | null;
  repliedAt: string | null;
  /** Gmail's number for the conversation it began; "" when it was looked for and isn't known */
  thread: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SendRow {
  id: number;
  proposal_id: number;
  opportunity_id: number | null;
  client_id: number | null;
  channel: "email" | "link";
  state: SendState;
  auto: number;
  mailbox: "personal" | "business" | null;
  mailbox_user: number | null;
  from_email: string | null;
  from_name: string | null;
  reply_to: string | null;
  to_email: string | null;
  subject: string;
  body: string;
  file_ref: string | null;
  file_name: string | null;
  file_hash: string | null;
  due_at: string | null;
  due_why: string | null;
  claimed_at: string | null;
  message_id: string | null;
  said: string | null;
  error: string | null;
  approved_at: string | null;
  sent_at: string | null;
  confirmed_at: string | null;
  looked_at: string | null;
  replied_at: string | null;
  thread_ref: string | null;
  created_at: string;
  updated_at: string;
}

export const sendFromRow = (r: SendRow): Send => ({
  id: r.id,
  proposalId: r.proposal_id,
  opportunityId: r.opportunity_id,
  clientId: r.client_id,
  channel: r.channel,
  state: r.state,
  auto: Boolean(r.auto),
  mailbox: r.mailbox,
  mailboxUser: r.mailbox_user,
  from: r.from_email,
  fromName: r.from_name,
  replyTo: r.reply_to,
  to: r.to_email,
  subject: r.subject,
  body: r.body,
  file: r.file_ref && r.file_hash ? { ref: r.file_ref, name: r.file_name ?? "file.pdf", hash: r.file_hash } : null,
  dueAt: r.due_at,
  dueWhy: r.due_why,
  claimedAt: r.claimed_at,
  messageId: r.message_id,
  said: r.said,
  error: r.error,
  approvedAt: r.approved_at,
  sentAt: r.sent_at,
  confirmedAt: r.confirmed_at,
  lookedAt: r.looked_at,
  repliedAt: r.replied_at,
  thread: r.thread_ref,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** The states in which a proposal is on its way or has arrived (as in the unique index). */
export const LIVE_SQL = "('scheduled', 'sending', 'unknown', 'accepted', 'confirmed', 'manual', 'submitted')";

const now = () => new Date().toISOString();

export function getSend(id: number): Send | null {
  const r = freelanceDb().prepare("SELECT * FROM proposal_sends WHERE id = ?").get(id) as SendRow | undefined;
  return r ? sendFromRow(r) : null;
}

/** The one that's on its way or has arrived, if there is one. */
export function liveSend(proposalId: number): Send | null {
  const r = freelanceDb().prepare(`SELECT * FROM proposal_sends WHERE proposal_id = ? AND state IN ${LIVE_SQL}`).get(proposalId) as SendRow | undefined;
  return r ? sendFromRow(r) : null;
}

/** Everything that was ever approved for a proposal, newest first. */
export function sendsOf(proposalId: number): Send[] {
  return (freelanceDb().prepare("SELECT * FROM proposal_sends WHERE proposal_id = ? ORDER BY id DESC LIMIT 20").all(proposalId) as SendRow[]).map(sendFromRow);
}

export interface NewSend {
  proposalId: number;
  opportunityId: number | null;
  clientId: number | null;
  channel: "email" | "link";
  state: "scheduled" | "manual" | "submitted" | "dryrun";
  auto?: boolean;
  mailbox?: "personal" | "business" | null;
  mailboxUser?: number | null;
  from?: string | null;
  fromName?: string | null;
  replyTo?: string | null;
  to?: string | null;
  subject: string;
  body: string;
  file?: Send["file"];
  dueAt?: string | null;
  dueWhy?: string | null;
  sentAt?: string | null;
}

/**
 * Writes down an approval. Null: it can't be, because this proposal is on its way already or that
 * person was already written to (the database says so, so two clicks or two runs can't both win).
 */
export function insertSend(s: NewSend): Send | null {
  const t = now();
  // you sent it yourself, perhaps to someone ColdDoor wrote to before: that's yours to do, so it isn't refused
  const key = s.channel === "email" && s.to && s.state !== "dryrun" ? mailboxKey(s.to) : null;
  const add = (toKey: string | null) =>
    freelanceDb()
      .prepare(
        `INSERT INTO proposal_sends (proposal_id, opportunity_id, client_id, channel, state, auto, mailbox, mailbox_user, from_email, from_name, reply_to, to_email, to_key,
           subject, body, file_ref, file_name, file_hash, due_at, due_why, approved_at, sent_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id`,
      )
      .get(
        s.proposalId, s.opportunityId, s.clientId, s.channel, s.state, s.auto ? 1 : 0, s.mailbox ?? null, s.mailboxUser ?? null, s.from ?? null, s.fromName ?? null, s.replyTo ?? null, s.to ?? null, toKey,
        s.subject, s.body, s.file?.ref ?? null, s.file?.name ?? null, s.file?.hash ?? null, s.dueAt ?? null, s.dueWhy ?? null, t, s.sentAt ?? null, t, t,
      ) as { id: number } | undefined;
  const r = add(key) ?? (s.state === "manual" || s.state === "submitted" ? add(null) : undefined);
  return r ? getSend(r.id) : null;
}

export interface SendClaim {
  id: number;
  token: string;
}

/** Takes one that's planned, if nobody else has. Its Message-ID is written down before anything leaves. */
export function claimSend(id: number, messageId: string): SendClaim | null {
  const token = crypto.randomUUID();
  const t = now();
  const mine = freelanceDb()
    .prepare("UPDATE proposal_sends SET state = 'sending', claim = ?, claimed_at = ?, message_id = ?, error = NULL, updated_at = ? WHERE id = ? AND state = 'scheduled'")
    .run(token, t, messageId, t, id).changes;
  return mine === 1 ? { id, token } : null;
}

type Outcome = { sentAt?: string | null; said?: string | null; error?: string | null; dueAt?: string | null };

/** What became of it: only the one who has it may say. */
export function settleSend(c: SendClaim, state: SendState, o: Outcome = {}): boolean {
  return (
    freelanceDb()
      .prepare("UPDATE proposal_sends SET state = ?, claim = NULL, error = ?, said = COALESCE(?, said), sent_at = COALESCE(?, sent_at), due_at = COALESCE(?, due_at), updated_at = ? WHERE id = ? AND claim = ?")
      .run(state, o.error ?? null, o.said ?? null, o.sentAt ?? null, o.dueAt ?? null, now(), c.id, c.token).changes === 1
  );
}

/** Changes a state nobody holds, and only from one of these. */
export function moveSend(id: number, from: SendState[], to: SendState, o: Outcome & { confirmedAt?: string | null } = {}): boolean {
  return (
    freelanceDb()
      .prepare(
        `UPDATE proposal_sends SET state = ?, claim = NULL, error = ?, sent_at = COALESCE(?, sent_at), confirmed_at = COALESCE(?, confirmed_at), due_at = COALESCE(?, due_at), updated_at = ?
          WHERE id = ? AND state IN (${from.map(() => "?").join(", ")})`,
      )
      .run(to, o.error ?? null, o.sentAt ?? null, o.confirmedAt ?? null, o.dueAt ?? null, now(), id, ...from).changes === 1
  );
}

/** Gmail's number for a letter's conversation, so answers in it are found whoever writes them ("": looked for, and not found). One you sent yourself gets its Message-ID here too. */
export const noteThread = (id: number, thread: string, messageId: string | null = null): void =>
  void freelanceDb().prepare("UPDATE proposal_sends SET thread_ref = ?, message_id = COALESCE(message_id, ?) WHERE id = ? AND COALESCE(thread_ref, '') = ''").run(thread, messageId, id);

export const noteSend = (id: number, error: string | null): void => void freelanceDb().prepare("UPDATE proposal_sends SET error = ?, updated_at = ? WHERE id = ?").run(error, now(), id);
export const lookedFor = (ids: number[]): void => void freelanceDb().prepare("UPDATE proposal_sends SET looked_at = ? WHERE id IN (SELECT value FROM json_each(?))").run(now(), JSON.stringify(ids));
