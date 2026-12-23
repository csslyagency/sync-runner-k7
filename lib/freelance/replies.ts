import crypto from "node:crypto";
import { classifyWorkReplyAi } from "../ai";
import { parseJson } from "../db";
import { explainGmailError, GmailError } from "../gmail-imap";
import { LIMIT_PAUSE_MS } from "../gmail-limit";
import { mailboxKey } from "../mailbox-key";
import { cleanSnippet } from "../replies";
import type { RunLogger } from "../runner";
import { oneAtATime } from "../send-state";
import { getSettings } from "../settings";
import { cleanControl } from "../text";
import { advanceTo, getClient, isStage, setStage, type Stage } from "./crm";
import { boxOf, identity, noteLimit, sentElsewhere, wroteElsewhere, type Box } from "./mailbox";
import { answeredSo, cameBack } from "./outbox";
import { ProposalError } from "./proposal-error";
import { isMachine, isWorkReplyKind, type MatchedBy, type WorkReplyKind } from "./reply-kinds";
import { lookForAnswers, readOne, type Look } from "./reply-reader";
import { classifyWorkReply, matchLetters, ownAnswers, refsOf, type Letter, type Match, type Message, type Others } from "./reply-rules";
import { arrivesIn, keepDays, nextRead, noteRead, readableBox, readState, replyConsents, SORT_DAYS, stopReading, watchedLetters, type Watched } from "./reply-settings";
import { freelanceDb } from "./schema";
import type { SendState } from "./send-states";
import { getSend, noteThread } from "./sends";
import { currentTenant } from "../tenant";

/**
 * Answers to what a contractor or freelance workspace sent (23 Dec 2026).
 *
 * - **Only where you allowed it** (lib/freelance/reply-settings.ts), read-only, and only messages from
 *   people and companies this workspace wrote to (lib/freelance/reply-reader.ts).
 * - **An answer belongs to a letter**, not to an address: it names it, or is in its conversation. When
 *   it could be about something else (another workspace, your job search or you wrote to them from the
 *   same mailbox), it's shown as "to sort" without its text, and you say what it answers.
 * - **Your own messages are never answers**, and a machine's aren't a person's: they're kept, but not
 *   counted, and they move nothing.
 * - **A person's answer moves the client to "Client replied", and no further.** Meetings, negotiations
 *   and wins are offered as buttons. Whatever an answer moved goes back when you say it wasn't one, and
 *   each move is on the client's timeline.
 * - **A short preview is kept**, for as long as you choose; the letter itself stays in your mailbox.
 */

const MINUTE = 60_000;
const DAY = 86_400_000;
/** Answers the rules can't sort that the AI may look at in one go, when you switched that on. */
const AI_PER_LOOK = 10;
/** A letter that isn't in Sent mail this long after it went won't turn up there: one ColdDoor sent, and one you sent yourself. */
const NOT_THERE_MS = { ours: 60 * MINUTE, yours: DAY };
const HUMAN = "kind NOT IN ('auto', 'ooo')";

const now = () => new Date().toISOString();
/** What a message is known by here: a fingerprint, so one you removed isn't taken in again and leaves nothing to read. */
const keyOf = (m: Pick<Message, "messageId" | "uid">, address: string, validity: string): string =>
  crypto.createHash("sha256").update(m.messageId ? m.messageId.toLowerCase() : `${mailboxKey(address)}|${validity}|${m.uid}`).digest("hex").slice(0, 40);

interface Row {
  id: number;
  message_id: string | null;
  send_id: number | null;
  found_in: string | null;
  matched_by: MatchedBy;
  maybe: string;
  from_email: string;
  from_name: string;
  subject: string;
  snippet: string | null;
  kind: WorkReplyKind;
  kind_by: "rules" | "ai" | "you";
  at: string;
  seen_at: string | null;
  answered_at: string | null;
  done_at: string | null;
  moved_from: string | null;
  trimmed_at: string | null;
  dropped_at: string | null;
}
const rowOf = (id: number): Row | null => (freelanceDb().prepare("SELECT * FROM work_replies WHERE id = ? AND dropped_at IS NULL").get(id) as Row | undefined) ?? null;

// ---------------------------------------------------------------- what an answer changes

/** When a person first answered this letter, as far as its answers say. */
function firstAnswer(sendId: number): void {
  freelanceDb().prepare(`UPDATE proposal_sends SET replied_at = (SELECT MIN(at) FROM work_replies WHERE send_id = ? AND dropped_at IS NULL AND ${HUMAN}) WHERE id = ?`).run(sendId, sendId);
}

/** A person answered: their client's card moves to "Client replied" if it wasn't that far yet. */
function personAnswered(id: number): void {
  const r = rowOf(id);
  const s = r?.send_id ? getSend(r.send_id) : null;
  if (!r || !s || isMachine(r.kind)) return;
  answeredSo(s);
  firstAnswer(s.id);
  const before = s.clientId ? getClient(s.clientId)?.stage : undefined;
  if (!s.clientId || !before) return;
  const after = advanceTo(s.clientId, "replied", "they answered")?.stage;
  if (after !== before) freelanceDb().prepare("UPDATE work_replies SET moved_from = ? WHERE id = ?").run(before, id);
}

/** `was`: an answer as it was before you said it isn't one (or not to that letter). What it had moved goes back. */
function notAnAnswer(was: Row): void {
  const s = was.send_id ? getSend(was.send_id) : null;
  if (!s) return;
  firstAnswer(s.id);
  if (!was.moved_from || !s.clientId) return;
  const db = freelanceDb();
  db.prepare("UPDATE work_replies SET moved_from = NULL WHERE id = ?").run(was.id);
  const other = db
    .prepare(`SELECT r.id FROM work_replies r JOIN proposal_sends s ON s.id = r.send_id WHERE s.client_id = ? AND r.id <> ? AND r.dropped_at IS NULL AND r.${HUMAN} ORDER BY r.at, r.id LIMIT 1`)
    .get(s.clientId, was.id) as { id: number } | undefined;
  // someone else at that client did answer: the card stays, and that answer has it now
  if (other) db.prepare("UPDATE work_replies SET moved_from = COALESCE(moved_from, ?) WHERE id = ?").run(was.moved_from, other.id);
  else if (getClient(s.clientId)?.stage === "replied" && isStage(was.moved_from)) setStage(s.clientId, was.moved_from as Stage, "that email wasn't their answer");
}

// ---------------------------------------------------------------- looking

export interface ReadReport {
  /** mailboxes that were read */
  read: number;
  /** from a person */
  answers: number;
  automatic: number;
  unsure: number;
  bounced: number;
  limited: number;
  problems: string[];
}

/** Looks now, wherever it's allowed. Null: another look is under way. */
export const readReplies = (log: RunLogger = () => {}): Promise<ReadReport | null> => oneAtATime("replies", 4 * MINUTE, () => readAll(log));

/** The background's look: only when it's time for one. */
export async function readDue(log: RunLogger = () => {}): Promise<ReadReport | null> {
  tidyReplies();
  const t = nextRead();
  return t === null || t > Date.now() + MINUTE ? null : readReplies(log);
}

async function readAll(log: RunLogger): Promise<ReadReport> {
  const r: ReadReport = { read: 0, answers: 0, automatic: 0, unsure: 0, bounced: 0, limited: 0, problems: [] };
  const consents = replyConsents();
  if (!consents.length) return r;
  const letters = watchedLetters();
  const fresh = new Set(letters.filter((l) => !l.watchedAt).map((l) => l.id));
  const mine = ownAddresses(letters);
  const seen = new Set<number>();
  const missed = new Set<number>();
  const found = new Set<number>();
  const nowhere = new Set<number>();
  const budget = { ai: getSettings().ai_classify_replies ? AI_PER_LOOK : 0 };
  for (const c of consents) {
    const list = letters.filter((l) => arrivesIn(l, c.address));
    const was = readState(c.address);
    const tried = now();
    const fail = (why: string) => {
      noteRead(c.address, { ...was, triedAt: tried, error: why.slice(0, 300) });
      r.problems.push(why.includes(c.address) ? why : `${c.address} couldn't be read: ${why}`);
      list.forEach((l) => missed.add(l.id));
      log("Answers: a mailbox couldn't be read");
    };
    const b = readableBox(c);
    if (typeof b === "string") {
      fail(b);
      continue;
    }
    if (!list.length) {
      noteRead(c.address, { ...was, triedAt: tried, error: null });
      continue;
    }
    let plan: { m: Match; key: string }[] = [];
    let yours = new Map<number, string>();
    let look: Look;
    try {
      look = await lookForAnswers(b, list, fresh, was.cursor, (known, messages, validity) => {
        yours = ownAnswers(known, messages, mine);
        plan = matchLetters(known, messages, mine, othersIn(b, known, messages)).map((m) => ({ m, key: keyOf(m.message, b.address, validity) }));
        const have = knownKeys(plan.map((x) => x.key));
        plan = plan.filter((x) => !have.has(x.key));
        // the words only of what certainly answers a letter; the rest stays in your mailbox until you say
        return plan.filter((x) => x.m.letter).map((x) => x.m.message.uid);
      });
    } catch (err) {
      fail(err instanceof GmailError ? err.message : explainGmailError(err));
      continue;
    }
    for (const [id, x] of look.located) {
      if (x.thread) noteThread(id, x.thread, x.messageId);
      (x.thread ? found : nowhere).add(id);
    }
    takeNotices(look, list, b, r);
    for (const { m, key } of plan) await take(m, key, b, look.texts.get(m.message.uid) || null, budget, r);
    for (const [id, at] of yours) freelanceDb().prepare("UPDATE work_replies SET answered_at = ?, seen_at = COALESCE(seen_at, ?), updated_at = ? WHERE send_id = ? AND at < ? AND answered_at IS NULL").run(at, now(), now(), id, at);
    noteRead(c.address, { cursor: look.cursor, triedAt: tried, okAt: now(), error: null });
    list.forEach((l) => seen.add(l.id));
    r.read++;
    if (look.cut) log("Answers: more messages than one look reads; the oldest were left out");
  }
  // in none of the mailboxes it could be in: it isn't looked up again
  for (const l of letters) if (nowhere.has(l.id) && !found.has(l.id) && !missed.has(l.id) && Date.now() - Date.parse(l.sentAt) > (l.messageId ? NOT_THERE_MS.ours : NOT_THERE_MS.yours)) noteThread(l.id, "");
  const watched = [...seen].filter((id) => fresh.has(id) && !missed.has(id));
  if (watched.length) freelanceDb().prepare("UPDATE proposal_sends SET watched_at = ? WHERE id IN (SELECT value FROM json_each(?))").run(now(), JSON.stringify(watched));
  return r;
}

/** Every address of yours that this workspace knows of: nothing from them is an answer. */
function ownAddresses(letters: Watched[]): (address: string) => boolean {
  const me = currentTenant()?.userId ?? 0;
  const all = [
    ...replyConsents().map((c) => c.address),
    ...letters.flatMap((l) => [l.from, l.replyTo]),
    identity().replyTo,
    boxOf("personal", me)?.address,
    boxOf("business", me)?.address,
  ];
  const keys = new Set(all.filter((a): a is string => Boolean(a)).map(mailboxKey));
  return (address) => keys.has(mailboxKey(address));
}

/** What else went out of this mailbox, asked once a look for each person and all the emails that were answered. */
function othersIn(b: Box, letters: Letter[], messages: Message[]): Others {
  const ours = new Set(letters.map((l) => l.messageId?.toLowerCase()));
  const theirs = sentElsewhere(b, [...new Set(messages.filter((m) => !m.mine).flatMap(refsOf))].filter((id) => !ours.has(id)));
  const people = new Map<string, boolean>();
  return {
    sent: (id) => theirs.has(id),
    wroteTo: (a) => {
      if (!people.has(a)) people.set(a, wroteElsewhere(b, a));
      return people.get(a)!;
    },
  };
}

function knownKeys(keys: string[]): Set<string> {
  if (!keys.length) return new Set();
  const rows = freelanceDb().prepare("SELECT message_key AS k FROM work_replies WHERE message_key IN (SELECT value FROM json_each(?))").all(JSON.stringify(keys)) as { k: string }[];
  return new Set(rows.map((x) => x.k));
}

/** Gmail's notices: an address that takes no email, or the mailbox's own limit. "Delayed, still trying" changes nothing. */
function takeNotices(look: Look, letters: Watched[], b: Box, r: ReadReport): void {
  for (const n of [...look.notices].sort((x, y) => x.at.localeCompare(y.at))) {
    if (n.kind === "delay") continue;
    if (n.kind === "limit" && Date.now() - Date.parse(n.at) < LIMIT_PAUSE_MS) noteLimit(b, n.at);
    const named = letters.filter((l) => l.messageId && n.refs.includes(l.messageId.toLowerCase()));
    const about = named.length ? named : letters.filter((l) => n.failed.includes(l.to.toLowerCase()) && l.sentAt <= n.at && Date.parse(n.at) - Date.parse(l.sentAt) < 5 * DAY);
    for (const l of about) {
      const s = getSend(l.id);
      if (s && cameBack(s, n.kind, n.at)) r[n.kind === "limit" ? "limited" : "bounced"]++;
    }
  }
}

/** Writes one down and does what follows from it. */
async function take(m: Match, key: string, b: Box, text: string | null, budget: { ai: number }, r: ReadReport): Promise<void> {
  const x = m.message;
  let kind: WorkReplyKind = m.letter ? classifyWorkReply(x.subject, text ?? "", m.automatic) : "other";
  let by: Row["kind_by"] = "rules";
  if (m.letter && kind === "other" && text && budget.ai > 0) {
    budget.ai--;
    try {
      kind = await classifyWorkReplyAi(x.subject, text);
      by = "ai";
    } catch {
      budget.ai = 0; // no key, or its limit was reached: the rest stay unsorted
    }
  }
  const t = now();
  const id = (
    freelanceDb()
      .prepare(
        `INSERT INTO work_replies (message_key, message_id, send_id, found_in, matched_by, maybe, from_email, from_name, subject, snippet, kind, kind_by, at, seen_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (message_key) DO NOTHING RETURNING id`,
      )
      .get(key, x.messageId, m.letter?.id ?? null, b.address, m.by, JSON.stringify(m.maybe.slice(0, 12)), x.from, x.name, x.subject, text, kind, by, x.at, isMachine(kind) ? t : null, t, t) as { id: number } | undefined
  )?.id;
  if (!id) return;
  if (!m.letter) r.unsure++;
  else if (isMachine(kind)) r.automatic++;
  else {
    r.answers++;
    personAnswered(id);
  }
}

// ---------------------------------------------------------------- what you do with them

export function markSeen(id: number, seen: boolean): void {
  freelanceDb().prepare("UPDATE work_replies SET seen_at = ?, updated_at = ? WHERE id = ? AND dropped_at IS NULL").run(seen ? now() : null, now(), id);
}
export const markAllSeen = (): number => freelanceDb().prepare("UPDATE work_replies SET seen_at = ?, updated_at = ? WHERE seen_at IS NULL AND dropped_at IS NULL").run(now(), now()).changes;

/** "Nothing to answer": it leaves the list of those that wait for you. */
export function setDone(id: number, done: boolean): void {
  const t = now();
  freelanceDb().prepare("UPDATE work_replies SET done_at = ?, seen_at = COALESCE(seen_at, ?), updated_at = ? WHERE id = ? AND dropped_at IS NULL").run(done ? t : null, t, t, id);
}

/** You say what kind of answer it is. Between a person's and a machine's, what it moved follows. */
export function setKind(id: number, kind: string): void {
  const was = rowOf(id);
  if (!was || !isWorkReplyKind(kind) || was.kind === kind) return;
  freelanceDb().prepare("UPDATE work_replies SET kind = ?, kind_by = 'you', updated_at = ? WHERE id = ?").run(kind, now(), id);
  if (isMachine(kind) && !isMachine(was.kind)) notAnAnswer(was);
  else if (!isMachine(kind) && isMachine(was.kind)) personAnswered(id);
}

/** You say which letter it answers. Its words are read only now, when they weren't before. */
export async function assignReply(id: number, sendId: number): Promise<void> {
  const was = rowOf(id);
  const s = getSend(sendId);
  if (!was || !s || !WENT.includes(s.state)) throw new ProposalError("That isn't here any more. Reload the page.");
  if (was.send_id === sendId) return;
  let text = was.snippet;
  if (text === null && !was.trimmed_at && was.message_id && was.found_in) {
    const c = replyConsents().find((x) => mailboxKey(x.address) === mailboxKey(was.found_in));
    const b = c ? readableBox(c) : null;
    if (b && typeof b !== "string") text = await readOne(b, was.message_id).catch(() => null);
  }
  const kind = was.kind_by === "you" ? was.kind : was.kind === "other" && text ? classifyWorkReply(was.subject, text) : was.kind;
  freelanceDb().prepare("UPDATE work_replies SET send_id = ?, matched_by = 'you', maybe = '[]', snippet = ?, kind = ?, updated_at = ? WHERE id = ?").run(sendId, text, kind, now(), id);
  // another letter to the same client: their card stays where this answer put it
  const before = was.send_id ? getSend(was.send_id) : null;
  if (before && before.clientId !== null && before.clientId === s.clientId) firstAnswer(before.id);
  else notAnAnswer(was);
  personAnswered(id);
}

/** It isn't an answer, or you don't want it here: only its fingerprint stays, so it isn't taken in again. */
export function dropReply(id: number): boolean {
  const was = rowOf(id);
  if (!was) return false;
  freelanceDb()
    .prepare("UPDATE work_replies SET dropped_at = ?, message_id = NULL, found_in = NULL, maybe = '[]', from_email = '', from_name = '', subject = '', snippet = NULL, updated_at = ? WHERE id = ?")
    .run(now(), now(), id);
  notAnAnswer(was);
  return true;
}

export interface OwnReply {
  sendId: number;
  kind: string;
  /** the day it came, "2026-12-23" */
  day: string;
  from: string;
  text: string;
}

/** An answer that came some other way (another mailbox, the project's page, a call): you write it down. */
export function addReply(o: OwnReply): void {
  const s = getSend(o.sendId);
  if (!s || !WENT.includes(s.state)) throw new ProposalError("Pick which of the ones you sent it answers.");
  if (!isWorkReplyKind(o.kind)) throw new ProposalError("Say what kind of answer it was.");
  if (!/^\d{4}-\d\d-\d\d$/.test(o.day) || !Number.isFinite(Date.parse(o.day))) throw new ProposalError("Pick the day it came.");
  const today = now().slice(0, 10);
  // a day ahead is still today somewhere
  if (Date.parse(o.day) > Date.parse(today) + DAY) throw new ProposalError("That day is still to come.");
  const sent = s.sentAt ?? s.createdAt;
  if (o.day < sent.slice(0, 10)) throw new ProposalError("That's before you wrote to them. Check the day.");
  const at = o.day >= today ? now() : o.day === sent.slice(0, 10) ? new Date(Date.parse(sent) + MINUTE).toISOString() : `${o.day}T12:00:00.000Z`;
  const t = now();
  const { id } = freelanceDb()
    .prepare(
      `INSERT INTO work_replies (message_key, send_id, matched_by, from_email, from_name, subject, snippet, kind, kind_by, at, seen_at, created_at, updated_at)
       VALUES (?, ?, 'you', '', ?, '', ?, ?, 'you', ?, ?, ?, ?) RETURNING id`,
    )
    .get(`by-hand:${crypto.randomUUID()}`, s.id, cleanControl(o.from).replace(/\s+/g, " ").trim().slice(0, 120), cleanSnippet(cleanControl(o.text)) || null, o.kind, at, t, t, t) as { id: number };
  personAnswered(id);
}

// ---------------------------------------------------------------- how long it's kept

/** Previews older than you chose are deleted, and so is what was never sorted. Who answered and what kind it was stays: your numbers are made of that. */
export function tidyReplies(at = Date.now()): number {
  const db = freelanceDb();
  const t = new Date(at).toISOString();
  const n = db.prepare("UPDATE work_replies SET snippet = NULL, trimmed_at = ?, updated_at = ? WHERE snippet IS NOT NULL AND at < ?").run(t, t, new Date(at - keepDays() * DAY).toISOString()).changes;
  const old = db.prepare("SELECT id FROM work_replies WHERE send_id IS NULL AND dropped_at IS NULL AND at < ? LIMIT 200").all(new Date(at - SORT_DAYS * DAY).toISOString()) as { id: number }[];
  for (const x of old) dropReply(x.id);
  return n + old.length;
}

export const hasPreviews = (): boolean => Boolean(freelanceDb().prepare("SELECT 1 AS ok FROM work_replies WHERE snippet IS NOT NULL LIMIT 1").get());

/** Every preview, now. */
export const forgetPreviews = (): number => freelanceDb().prepare("UPDATE work_replies SET snippet = NULL, trimmed_at = ?, updated_at = ? WHERE snippet IS NOT NULL").run(now(), now()).changes;

/** Nothing is read in that mailbox any more; `forget`: and what was found there is deleted. Your clients' cards stay as they are. */
export function endReading(address: string, forget: boolean): number {
  stopReading(address);
  if (!forget) return 0;
  const db = freelanceDb();
  const rows = db.prepare("SELECT DISTINCT send_id FROM work_replies WHERE found_in = ? AND send_id IS NOT NULL").all(address) as { send_id: number }[];
  const n = db.prepare("DELETE FROM work_replies WHERE found_in = ?").run(address).changes;
  for (const x of rows) firstAnswer(x.send_id);
  return n;
}

// ---------------------------------------------------------------- the page

const WENT: SendState[] = ["accepted", "confirmed", "manual", "submitted", "unknown"];
export const WENT_SQL = "('accepted', 'confirmed', 'manual', 'submitted')";

/** The last thing a person wrote about that letter. */
const NEWEST = `r.id = (SELECT x.id FROM work_replies x WHERE x.send_id = r.send_id AND x.dropped_at IS NULL AND x.${HUMAN} ORDER BY x.at DESC, x.id DESC LIMIT 1)`;

export const REPLY_VIEWS = {
  all: { label: "All", sql: "1 = 1" },
  unread: { label: "Unread", sql: "r.seen_at IS NULL" },
  answer: { label: "To answer", sql: `r.send_id IS NOT NULL AND r.answered_at IS NULL AND r.done_at IS NULL AND r.kind NOT IN ('auto', 'ooo', 'declined') AND ${NEWEST}` },
  sort: { label: "To sort", sql: "r.send_id IS NULL" },
  auto: { label: "Automatic", sql: "r.kind IN ('auto', 'ooo')" },
} as const;
export type ReplyView = keyof typeof REPLY_VIEWS;
export const isReplyView = (x: unknown): x is ReplyView => typeof x === "string" && Object.hasOwn(REPLY_VIEWS, x);

export interface ReplyFilter {
  view: ReplyView;
  /** in the client's name, the role or project, the sender, the subject or the preview */
  q: string;
  source: string;
  kind: WorkReplyKind | "";
  days: number;
  page: number;
  /** only the answers to this one */
  letter?: number;
}

export interface LetterLine {
  id: number;
  proposalId: number;
  title: string;
  client: string | null;
  clientId: number | null;
  stage: Stage | null;
  source: string | null;
  to: string | null;
  subject: string;
  sentAt: string;
}

export interface WorkReply {
  id: number;
  at: string;
  from: string;
  fromName: string;
  subject: string;
  snippet: string | null;
  /** its preview was deleted after the time you chose */
  trimmed: boolean;
  kind: WorkReplyKind;
  kindBy: "rules" | "ai" | "you";
  by: MatchedBy;
  seen: boolean;
  /** when you answered in that conversation */
  answeredAt: string | null;
  /** you said there's nothing to answer */
  done: boolean;
  /** nothing came from a person in that conversation after it */
  newest: boolean;
  foundIn: string | null;
  messageId: string | null;
  letter: (LetterLine & { body: string }) | null;
  maybe: LetterLine[];
}

export const REPLY_PAGE = 30;
const FROM = "FROM work_replies r LEFT JOIN proposal_sends s ON s.id = r.send_id LEFT JOIN opportunities o ON o.id = s.opportunity_id LEFT JOIN clients c ON c.id = s.client_id";
const LETTER = "s.id AS s_id, s.proposal_id AS s_proposal, s.client_id AS s_client, s.to_email AS s_to, s.subject AS s_subject, COALESCE(s.sent_at, s.created_at) AS s_sent, COALESCE(o.title, s.subject) AS o_title, o.source AS o_source, COALESCE(c.name, NULLIF(o.client, '')) AS c_name, c.stage AS c_stage";
interface LetterCols {
  s_id: number | null;
  s_proposal: number;
  s_client: number | null;
  s_to: string | null;
  s_subject: string;
  s_sent: string;
  o_title: string;
  o_source: string | null;
  c_name: string | null;
  c_stage: Stage | null;
}
const letterOf = (r: LetterCols): LetterLine => ({ id: r.s_id!, proposalId: r.s_proposal, title: r.o_title, client: r.c_name, clientId: r.s_client, stage: r.c_stage, source: r.o_source, to: r.s_to, subject: r.s_subject, sentAt: r.s_sent });

function where(f: Omit<ReplyFilter, "page" | "view">): { sql: string; args: (string | number)[] } {
  const parts = ["r.dropped_at IS NULL"];
  const args: (string | number)[] = [];
  const q = f.q.trim().toLowerCase().slice(0, 100);
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (x) => `\\${x}`)}%`;
    const inside = ["c.name", "o.client", "o.title", "r.from_email", "r.from_name", "r.subject", "r.snippet", "s.subject"];
    parts.push(`(${inside.map((x) => `lower(COALESCE(${x}, '')) LIKE ? ESCAPE '\\'`).join(" OR ")})`);
    args.push(...inside.map(() => like));
  }
  if (f.letter) (parts.push("r.send_id = ?"), args.push(f.letter));
  if (f.source) (parts.push("o.source = ?"), args.push(f.source));
  if (f.kind) (parts.push("r.kind = ?"), args.push(f.kind));
  if (f.days > 0) (parts.push("r.at >= ?"), args.push(new Date(Date.now() - f.days * DAY).toISOString()));
  return { sql: parts.join(" AND "), args };
}

export function listReplies(f: ReplyFilter): { rows: WorkReply[]; total: number; counts: Record<ReplyView, number>; sources: string[] } {
  const db = freelanceDb();
  const w = where(f);
  const views = Object.entries(REPLY_VIEWS) as [ReplyView, { sql: string }][];
  const n = db.prepare(`SELECT ${views.map(([k, v]) => `COALESCE(SUM(${v.sql}), 0) AS n_${k}`).join(", ")} ${FROM} WHERE ${w.sql}`).get(...w.args) as Record<string, number>;
  const counts = Object.fromEntries(views.map(([k]) => [k, Number(n[`n_${k}`])])) as Record<ReplyView, number>;
  const rows = db
    .prepare(`SELECT r.*, (r.send_id IS NOT NULL AND ${NEWEST}) AS is_newest, s.body AS s_body, ${LETTER} ${FROM} WHERE ${w.sql} AND ${REPLY_VIEWS[f.view].sql} ORDER BY r.at DESC, r.id DESC LIMIT ? OFFSET ?`)
    .all(...w.args, REPLY_PAGE, (Math.max(1, f.page) - 1) * REPLY_PAGE) as (Row & LetterCols & { s_body: string; is_newest: number })[];
  const ids = [...new Set(rows.flatMap((r) => parseJson<number[]>(r.maybe, [])))];
  const maybe = new Map(ids.length ? lettersBy(`s.id IN (SELECT value FROM json_each(?)) AND s.state IN ('unknown', ${WENT_SQL.slice(1)}`, JSON.stringify(ids)).map((l) => [l.id, l]) : []);
  const sources = (db.prepare("SELECT DISTINCT o.source AS source FROM work_replies r JOIN proposal_sends s ON s.id = r.send_id JOIN opportunities o ON o.id = s.opportunity_id WHERE r.dropped_at IS NULL ORDER BY o.source LIMIT 60").all() as { source: string }[]).map((x) => x.source);
  return {
    rows: rows.map((r) => ({
      id: r.id, at: r.at, from: r.from_email, fromName: r.from_name, subject: r.subject, snippet: r.snippet, trimmed: Boolean(r.trimmed_at), kind: r.kind, kindBy: r.kind_by, by: r.matched_by,
      seen: Boolean(r.seen_at), answeredAt: r.answered_at, done: Boolean(r.done_at), newest: Boolean(r.is_newest), foundIn: r.found_in, messageId: r.message_id,
      letter: r.s_id ? { ...letterOf(r), body: r.s_body } : null,
      maybe: parseJson<number[]>(r.maybe, []).map((id) => maybe.get(id)).filter((l): l is LetterLine => Boolean(l)),
    })),
    total: counts[f.view],
    counts,
    sources,
  };
}

function lettersBy(sql: string, ...args: (string | number)[]): LetterLine[] {
  const rows = freelanceDb()
    .prepare(`SELECT ${LETTER} FROM proposal_sends s LEFT JOIN opportunities o ON o.id = s.opportunity_id LEFT JOIN clients c ON c.id = s.client_id WHERE ${sql} ORDER BY COALESCE(s.sent_at, s.created_at) DESC LIMIT 200`)
    .all(...args) as LetterCols[];
  return rows.map(letterOf);
}
/** What went out, newest first: to pick the one an answer is about. */
export const sentLetters = (): LetterLine[] => lettersBy(`s.state IN ('unknown', ${WENT_SQL.slice(1)}`);

export interface AnswerOf {
  id: number;
  at: string;
  sendId: number;
  who: string;
  kind: WorkReplyKind;
  subject: string;
  snippet: string | null;
  answeredAt: string | null;
}
/** The answers to one client's letters, for its timeline. */
export function answersOf(clientId: number): AnswerOf[] {
  const rows = freelanceDb()
    .prepare("SELECT r.* FROM work_replies r JOIN proposal_sends s ON s.id = r.send_id WHERE s.client_id = ? AND r.dropped_at IS NULL ORDER BY r.at DESC, r.id DESC LIMIT 100")
    .all(clientId) as (Row & { send_id: number })[];
  return rows.map((r) => ({ id: r.id, at: r.at, sendId: r.send_id, who: r.from_name || r.from_email, kind: r.kind, subject: r.subject, snippet: r.snippet, answeredAt: r.answered_at }));
}

/** For the menu and the overview. A page never fails over it. */
export function replyBadge(): { unread: number; answer: number; sort: number } {
  try {
    const r = freelanceDb()
      .prepare(`SELECT COALESCE(SUM(r.seen_at IS NULL), 0) AS unread, COALESCE(SUM(${REPLY_VIEWS.answer.sql}), 0) AS answer, COALESCE(SUM(r.send_id IS NULL), 0) AS sort FROM work_replies r WHERE r.dropped_at IS NULL`)
      .get() as { unread: number; answer: number; sort: number };
    return { unread: Number(r.unread), answer: Number(r.answer), sort: Number(r.sort) };
  } catch {
    return { unread: 0, answer: 0, sort: 0 };
  }
}

// ---------------------------------------------------------------- the numbers

export interface ReplyNumbers {
  /** Gmail took it; its copy wasn't seen in Sent mail (yet) */
  accepted: number;
  /** its copy is in the mailbox's Sent mail */
  confirmed: number;
  /** you sent it yourself, or their page took it */
  yours: number;
  /** all of these: one conversation each */
  sent: number;
  /** conversations a person answered */
  replied: number;
  /** ... with an answer of these kinds */
  meeting: number;
  positive: number;
  declined: number;
  /** not among the sent: they came back, didn't go out, or nobody knows */
  bounced: number;
  failed: number;
  unsure: number;
  /** on their way now, whatever the period */
  planned: number;
}

/** They want to go on, in one way or another. */
const POSITIVE = "('meeting', 'accepted', 'interested', 'pricing', 'negotiation')";

/** What became of what went out in the last `days` days (0: ever). A trial run and one you took back count nowhere. */
export function replyNumbers(days: number): ReplyNumbers {
  const since = days > 0 ? new Date(Date.now() - days * DAY).toISOString() : "";
  const db = freelanceDb();
  const has = (kinds: string) => `COALESCE(SUM(s.state IN ${WENT_SQL} AND EXISTS (SELECT 1 FROM work_replies r WHERE r.send_id = s.id AND r.dropped_at IS NULL AND r.kind IN ${kinds})), 0)`;
  const r = db
    .prepare(
      `SELECT COALESCE(SUM(s.state = 'accepted'), 0) AS accepted, COALESCE(SUM(s.state = 'confirmed'), 0) AS confirmed, COALESCE(SUM(s.state IN ('manual', 'submitted')), 0) AS yours,
         COALESCE(SUM(s.state IN ${WENT_SQL} AND s.replied_at IS NOT NULL), 0) AS replied, ${has("('meeting')")} AS meeting, ${has(POSITIVE)} AS positive, ${has("('declined')")} AS declined,
         COALESCE(SUM(s.state = 'bounced'), 0) AS bounced, COALESCE(SUM(s.state = 'failed'), 0) AS failed, COALESCE(SUM(s.state = 'unknown'), 0) AS unsure,
         (SELECT COUNT(*) FROM proposal_sends WHERE state IN ('scheduled', 'sending')) AS planned
       FROM proposal_sends s WHERE s.state NOT IN ('dryrun', 'cancelled', 'scheduled', 'sending') AND COALESCE(s.sent_at, s.claimed_at, s.created_at) >= ?`,
    )
    .get(since) as Omit<ReplyNumbers, "sent">;
  const n = Object.fromEntries(Object.entries(r).filter(([k]) => k !== "_metadata").map(([k, v]) => [k, Number(v)])) as unknown as Omit<ReplyNumbers, "sent">;
  return { ...n, sent: n.accepted + n.confirmed + n.yours };
}

/** Everything that went out since `from`: when (minutes since 1970), whether a person answered, and which source it came from. */
export function sentLog(from: string): { at: number; answered: boolean; source: string }[] {
  const rows = freelanceDb()
    .prepare(
      `SELECT COALESCE(s.sent_at, s.claimed_at, s.created_at) AS at, s.replied_at IS NOT NULL AS answered, COALESCE(o.source, '') AS source
       FROM proposal_sends s LEFT JOIN opportunities o ON o.id = s.opportunity_id
       WHERE s.state IN ${WENT_SQL} AND COALESCE(s.sent_at, s.claimed_at, s.created_at) >= ? ORDER BY 1 DESC LIMIT 20000`,
    )
    .all(from) as { at: string; answered: number; source: string }[];
  return rows.map((r) => ({ at: Math.floor(Date.parse(r.at) / 60_000), answered: Boolean(r.answered), source: r.source }));
}

/** The same two numbers for each source that brought something you sent. */
export function numbersBySource(days: number): { source: string; sent: number; replied: number }[] {
  const since = days > 0 ? new Date(Date.now() - days * DAY).toISOString() : "";
  const rows = freelanceDb()
    .prepare(
      `SELECT COALESCE(o.source, '') AS source, COUNT(*) AS sent, SUM(s.replied_at IS NOT NULL) AS replied FROM proposal_sends s LEFT JOIN opportunities o ON o.id = s.opportunity_id
        WHERE s.state IN ${WENT_SQL} AND COALESCE(s.sent_at, s.claimed_at, s.created_at) >= ? GROUP BY COALESCE(o.source, '') ORDER BY sent DESC, source LIMIT 40`,
    )
    .all(since) as { source: string; sent: number; replied: number }[];
  return rows.map((r) => ({ source: r.source, sent: Number(r.sent), replied: Number(r.replied) }));
}
