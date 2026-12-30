import { tallyIn } from "./sent-tally";
import type { ImapFlow } from "imapflow";
import { classifyReply, cleanSnippet, type ReplyKind } from "./replies";
import { cancelScheduled } from "./mailer";
import { db, now } from "./db";
import { gmailAddress, gmailPassword, gmailReady } from "./gmail-account";
import { allMail, explainGmailError, GmailError, withGmail } from "./gmail-imap";
import { bounceGuard, forgetBounce, rememberBounce } from "./delivery";
import { LIMIT_NOTE, noteGmailLimit, noticeKind } from "./gmail-limit";
import { mailboxLetters } from "./mailbox-ledger";
import { bareSubject, FREEMAIL, isAutomatic, parseHeaders } from "./reply-headers";
import { getSettings, putSetting, saveSettings, setting } from "./settings";
import type { DraftRow } from "./types";

/**
 * Replies, read from your Gmail so follow-ups stop by themselves.
 *
 * Brevo sends from its own address with Reply-To set to your Gmail, so answers land there.
 * With a Google app password (Settings → Gmail replies), ColdDoor signs in to Gmail over
 * IMAP, opens All Mail READ-ONLY (nothing is marked read, moved or deleted) and looks only at
 * messages from the people you emailed: sender, subject, date and the reply headers. The text is
 * read only of what turned out to be a reply, and a short preview of it is kept.
 *
 * A message counts as their reply when it comes after your email and either answers it
 * (In-Reply-To/References name your email's Message-ID), comes from the exact address you
 * wrote to, or comes from someone else at that company (not Gmail/Outlook-type domains) with
 * your subject. Out-of-office and other automatic answers are noted but don't count.
 */

const EVERY_MS = 10 * 60_000;
const WINDOW_DAYS = 60;

export { bareSubject, explainGmailError, gmailAddress, gmailReady, GmailError, isAutomatic, parseHeaders };

/** Google's answers, in words that say who Settings can say straight away whether it works. */
export async function checkGmail(address: string, password: string): Promise<string> {
  return withGmail(async (c) => allMail(c), { address, password });
}

// ---------------------------------------------------------------- reading replies

const ids = (s: string | undefined) => (s ?? "").match(/<[^<>\s]+>/g)?.map((x) => x.toLowerCase()) ?? [];

export interface Sent {
  id: number;
  provider?: string | null;
  kind: string;
  parent_id: number | null;
  company_id: number;
  to_email: string;
  subject: string;
  message_id: string | null;
  sent_at: string;
  reply_note: string | null;
}

export interface MailMsg {
  from: string;
  at: string;
  subject: string;
  headers: Record<string, string>;
  /** Gmail has it under Sent: yours, whatever address it shows (an alias) */
  mine?: boolean;
  /** where it is in All Mail, to read its text */
  uid?: number;
  messageId?: string;
}

/**
 * Which of our sent emails each message answers. The earliest answer per thread wins; an
 * automatic answer (out of office) is only noted. Pure, so it can be tested without Gmail.
 */
export function matchReplies(
  rows: Sent[],
  messages: MailMsg[],
  self: string[] = [],
  /** is this Message-ID an email of client work from the same Gmail? */
  clientWork: (messageId: string) => boolean = () => false,
): { replies: { target: Sent; msg: MailMsg }[]; automatic: { target: Sent; note: string; msg: MailMsg }[] } {
  const mine = new Set(self.map((x) => x.trim().toLowerCase()).filter(Boolean));
  const byAddress = new Map<string, Sent[]>();
  const byDomain = new Map<string, Sent[]>();
  const byMessageId = new Map<string, Sent>();
  for (const r of rows) {
    byAddress.set(r.to_email, [...(byAddress.get(r.to_email) ?? []), r]);
    const domain = r.to_email.split("@")[1] ?? "";
    if (domain && !FREEMAIL.test(domain)) byDomain.set(domain, [...(byDomain.get(domain) ?? []), r]);
    if (r.message_id) byMessageId.set(r.message_id.trim().toLowerCase(), r);
  }
  const replies: { target: Sent; msg: MailMsg }[] = [];
  const automatic: { target: Sent; note: string; msg: MailMsg }[] = [];
  const seen = new Set<number>();
  for (const m of [...messages].sort((a, b) => a.at.localeCompare(b.at))) {
    if (m.mine || mine.has(m.from)) continue; // your own messages in the thread (a nudge you sent by hand) aren't their reply
    if (/^(mailer-daemon|postmaster)@/i.test(m.from)) continue; // bounce notices are handled apart
    const refs = [...ids(m.headers["in-reply-to"]), ...ids(m.headers["references"])];
    const domain = m.from.split("@")[1] ?? "";
    const candidates = new Map<number, Sent>();
    for (const ref of refs) {
      const r = byMessageId.get(ref);
      if (r) candidates.set(r.id, r);
    }
    // it answers a proposal or application you sent as client work: it's shown there
    if (!candidates.size && refs.some(clientWork)) continue;
    for (const r of byAddress.get(m.from) ?? []) candidates.set(r.id, r);
    for (const r of byDomain.get(domain) ?? []) {
      const ours = bareSubject(r.subject);
      const theirs = bareSubject(m.subject);
      if (ours.length >= 6 && theirs.length >= 6 && (theirs.includes(ours) || ours.includes(theirs))) candidates.set(r.id, r);
    }
    // the latest of our emails that came before this message
    const target = [...candidates.values()].filter((r) => r.sent_at < m.at).sort((a, b) => b.sent_at.localeCompare(a.sent_at))[0];
    if (!target) continue;
    const root = target.kind === "followup" && target.parent_id ? target.parent_id : target.id;
    if (seen.has(root)) continue;
    if (isAutomatic(m.headers, m.subject)) {
      automatic.push({ target, note: `Automatic answer ${m.at.slice(0, 10)}: “${m.subject.slice(0, 120)}”`, msg: m });
      continue;
    }
    seen.add(root);
    replies.push({ target, msg: m });
  }
  return { replies, automatic };
}

export interface ReplyFound {
  draftId: number;
  company: string;
  from: string;
  at: string;
  subject: string;
}

export interface ReplySync {
  checked: number;
  replies: ReplyFound[];
  automatic: number;
  cancelled: number;
  bounced: string[];
  /** not sent: Gmail's own sending limit (the addresses are fine) */
  limited?: string[];
}

/** A mailer-daemon notice about an email sent from your Gmail. */
export interface Notice {
  at: string;
  /** the addresses it names (X-Failed-Recipients) */
  failed: string[];
  /** the Message-IDs it refers to (the email it's about) */
  refs: string[];
  /** a bad address, the account's sending limit, or only "not yet: Gmail keeps trying" */
  kind: "bounce" | "limit" | "delay";
}

/** What these notices from mailer-daemon (All Mail, by uid) say, the newest 200: about which email, and whether it's the address, the account's limit, or only a delay. */
export async function noticesOf(c: ImapFlow, uids: number[]): Promise<Notice[]> {
  const out: Notice[] = [];
  const list = [...uids].sort((a, b) => b - a).slice(0, 200);
  if (!list.length) return out;
  // the start of each notice says what it's about
  for await (const m of c.fetch(list, { uid: true, envelope: true, internalDate: true, headers: ["x-failed-recipients", "in-reply-to", "references"], source: { maxLength: 16_000 } }, { uid: true })) {
    const h = parseHeaders(m.headers);
    const failed = (h["x-failed-recipients"] ?? "")
      .split(",")
      .map((x) => x.trim().toLowerCase())
      .filter((x) => x.includes("@"));
    const refs = ids(`${h["in-reply-to"] ?? ""} ${h["references"] ?? ""}`);
    const when = m.internalDate ?? m.envelope?.date;
    const kind = noticeKind(`${m.envelope?.subject ?? ""}\n${m.source ? m.source.toString("utf8") : ""}`);
    if ((failed.length || refs.length) && when) out.push({ at: new Date(when).toISOString(), failed, refs, kind });
  }
  return out;
}

/** The email a thread began with: a follow-up belongs to the first one. */
const rootOf = (r: Sent): number => (r.kind === "followup" && r.parent_id ? r.parent_id : r.id);

/** Reads replies once (at most every 10 minutes unless forced) and records them. */
export async function syncReplies({ force = false }: { force?: boolean } = {}): Promise<ReplySync> {
  const none: ReplySync = { checked: 0, replies: [], automatic: 0, cancelled: 0, bounced: [] };
  if (!gmailReady()) return none;
  if (!force && Date.now() - Number(setting("reply_synced_at") ?? 0) < EVERY_MS) return none;
  const conn = db();
  const rows = conn
    .prepare(
      `SELECT id, kind, parent_id, company_id, lower(trim(to_email)) AS to_email, subject, message_id, sent_at, reply_note, provider FROM drafts
        WHERE status = 'sent' AND to_email IS NOT NULL AND sent_at IS NOT NULL
          AND julianday(sent_at) <= julianday('now') AND julianday(sent_at) > julianday('now', ?)`,
    )
    .all(`-${WINDOW_DAYS} days`) as Sent[];
  // emails you sent yourself (tests) can't be told apart from your own messages
  const self = new Set([gmailAddress(), getSettings().sender_email.toLowerCase()].filter(Boolean));
  for (let i = rows.length - 1; i >= 0; i--) if (self.has(rows[i].to_email)) rows.splice(i, 1);
  putSetting("reply_synced_at", String(Date.now()));
  if (!rows.length) {
    putSetting("reply_ok_at", now());
    putSetting("reply_error", "");
    return none;
  }

  const addresses = [...new Set(rows.map((r) => r.to_email))];
  const domains = [...new Set(rows.map((r) => r.to_email.split("@")[1] ?? "").filter((d) => d && !FREEMAIL.test(d)))];
  const oldest = new Date(Math.min(...rows.map((r) => Date.parse(r.sent_at))) - 86_400_000);
  const after = `${oldest.getUTCFullYear()}/${oldest.getUTCMonth() + 1}/${oldest.getUTCDate()}`;
  const terms = [...addresses, ...domains];

  let messages: MailMsg[];
  const bounces: Notice[] = [];
  try {
    messages = await withGmail(async (c) => {
      const lock = await c.getMailboxLock(await allMail(c), { readOnly: true });
      try {
        await tallyIn(c).catch(() => undefined); // today's count, as Gmail has it: a nice-to-have beside the replies
        const uids = new Set<number>();
        for (let i = 0; i < terms.length; i += 25) {
          const found = await c.search({ gmraw: `from:(${terms.slice(i, i + 25).join(" OR ")}) after:${after}` }, { uid: true });
          for (const u of found || []) uids.add(u);
        }
        // emails sent from your Gmail bounce back as notices from mailer-daemon
        if (rows.some((r) => r.provider === "gmail")) {
          const dsn = await c.search({ gmraw: `from:(mailer-daemon OR postmaster) after:${after}` }, { uid: true });
          bounces.push(...(await noticesOf(c, dsn || [])));
        }
        if (!uids.size) return [];
        const list = [...uids].sort((a, b) => b - a).slice(0, 800); // newest first; plenty for a few hundred threads
        const out: MailMsg[] = [];
        const want = ["in-reply-to", "references", "auto-submitted", "x-autoreply", "x-autorespond", "x-autoresponse", "precedence"];
        for await (const m of c.fetch(list, { uid: true, envelope: true, internalDate: true, labels: true, headers: want }, { uid: true })) {
          const from = m.envelope?.from?.[0]?.address?.toLowerCase();
          const when = m.internalDate ?? m.envelope?.date;
          if (!from || !when) continue;
          out.push({ from, at: new Date(when).toISOString(), subject: m.envelope?.subject ?? "", headers: parseHeaders(m.headers), mine: m.labels?.has("\\Sent") ?? false, uid: m.uid, messageId: m.envelope?.messageId ?? undefined });
        }
        return out;
      } finally {
        lock.release();
      }
    });
  } catch (err) {
    const why = err instanceof GmailError ? err.message : explainGmailError(err);
    putSetting("reply_error", why);
    throw new GmailError(why);
  }

  const result: ReplySync = { checked: rows.length, replies: [], automatic: 0, cancelled: 0, bounced: [] };
  result.limited = applyLimitNotices(rows, bounces.filter((b) => b.kind === "limit"));
  result.bounced = applyBounces(rows, bounces.filter((b) => b.kind === "bounce" && b.failed.length));
  if (result.bounced.length) {
    const why = bounceGuard();
    if (why && !getSettings().automation_paused) saveSettings({ automation_paused: true, automation_note: why });
  }
  const known = new Set(rows.map((r) => r.message_id?.trim().toLowerCase()));
  const answered = [...new Set(messages.flatMap((m) => (m.mine ? [] : [...ids(m.headers["in-reply-to"]), ...ids(m.headers["references"]).slice(-30)])))].filter((id) => !known.has(id));
  const clientWork = mailboxLetters(gmailAddress(), answered);
  const found = matchReplies(rows, messages, [gmailAddress(), getSettings().sender_email], (id) => clientWork.has(id));
  // each new reply's own words, for the Replies page (a second short read of just those messages)
  const newAutomatic = found.automatic.filter((a) => a.target.reply_note !== a.note);
  const toRead = [...found.replies, ...newAutomatic].map((x) => x.msg.uid).filter((u): u is number => typeof u === "number");
  const texts = toRead.length ? await replyTexts(toRead).catch(() => new Map<number, string>()) : new Map<number, string>();
  for (const a of newAutomatic) {
    // a form letter that says no: the thread is over, and nothing follows up on it
    const text = (a.msg.uid !== undefined ? texts.get(a.msg.uid) : undefined) ?? "";
    if (classifyReply(a.msg.subject, text, true) === "rejection" && !found.replies.some((r) => rootOf(r.target) === rootOf(a.target))) {
      found.replies.push({ target: a.target, msg: a.msg });
      continue;
    }
    conn.prepare("UPDATE drafts SET reply_note = ?, updated_at = ? WHERE id = ?").run(a.note, now(), a.target.id);
    result.automatic++;
  }
  for (const { target, msg } of found.replies) {
    const snippet = (msg.uid !== undefined ? texts.get(msg.uid) : undefined) ?? null;
    const kind = await sortReply(msg.subject, snippet ?? "");
    result.cancelled += await recordReply(target, msg.from, msg.at, msg.subject, { snippet, kind, messageId: msg.messageId ?? null });
    const company = (conn.prepare("SELECT name FROM companies WHERE id = ?").get(target.company_id) as { name: string } | undefined)?.name ?? "?";
    result.replies.push({ draftId: target.id, company, from: msg.from, at: msg.at, subject: msg.subject });
  }
  putSetting("reply_ok_at", now());
  putSetting("reply_error", "");
  // replies found before previews were kept get theirs, a few each time
  try {
    await backfillReplyPreviews();
  } catch {
    // a preview is a nice-to-have: the reply itself is already recorded
  }
  return result;
}

/** A reply's kind: rules first; the ones they can't sort go to Gemini if you switched that on. */
async function sortReply(subject: string, text: string): Promise<ReplyKind> {
  const kind = classifyReply(subject, text);
  if (kind !== "other" || !text || !getSettings().ai_classify_replies) return kind;
  try {
    const { classifyReplyAi } = await import("./ai");
    return (await classifyReplyAi(subject, text)) as ReplyKind;
  } catch {
    return kind;
  }
}

/** The text of these messages (All Mail, by uid), as a short preview each: plain text if there is some, else the HTML's words. */
export async function replyTexts(uids: number[], creds?: { address: string; password: string }): Promise<Map<number, string>> {
  if (!uids.length) return new Map();
  return withGmail(async (c) => {
    const lock = await c.getMailboxLock(await allMail(c), { readOnly: true });
    try {
      return await textsOf(c, uids);
    } finally {
      lock.release();
    }
  }, creds);
}

/** The same, for someone who has the mailbox open already. */
export async function textsOf(c: ImapFlow, uids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (!uids.length) return out;
  const parts = new Map<number, { part: string; html: boolean }>();
  for await (const m of c.fetch(uids.slice(0, 40), { uid: true, bodyStructure: true }, { uid: true })) {
    const pick = textPart(m.bodyStructure);
    if (pick && m.uid) parts.set(m.uid, pick);
  }
  for (const [uid, p] of parts) {
    const dl = await c.download(String(uid), p.part, { uid: true, maxBytes: 40_000 });
    if (!("content" in dl) || !dl.content) continue;
    const chunks: Buffer[] = [];
    for await (const chunk of dl.content) chunks.push(Buffer.from(chunk as Uint8Array));
    out.set(uid, cleanSnippet(Buffer.concat(chunks).toString("utf8"), { html: p.html }));
  }
  return out;
}

type Structure = { part?: string; type: string; childNodes?: Structure[]; disposition?: string };

/** The part of a message to preview: its first text/plain part, else its first text/html part (never an attachment). */
export function textPart(s: Structure | undefined): { part: string; html: boolean } | null {
  if (!s) return null;
  const all: Structure[] = [];
  const walk = (n: Structure) => {
    all.push(n);
    for (const k of n.childNodes ?? []) walk(k);
  };
  walk(s);
  const ok = (n: Structure) => !/attachment/i.test(n.disposition ?? "");
  const plain = all.find((n) => n.type?.toLowerCase() === "text/plain" && ok(n));
  if (plain) return { part: plain.part ?? "1", html: false };
  const html = all.find((n) => n.type?.toLowerCase() === "text/html" && ok(n));
  return html ? { part: html.part ?? "1", html: true } : null;
}

/** LinkedIn's job-alert emails since a date, newest first: each one's date and its text (plain, else HTML). Read-only. */
export async function linkedInAlertEmails(since: Date, max = 15): Promise<{ at: string; body: string; html: boolean }[]> {
  const out: { at: string; body: string; html: boolean }[] = [];
  await withGmail(async (c) => {
    const lock = await c.getMailboxLock(await allMail(c), { readOnly: true });
    try {
      const after = `${since.getUTCFullYear()}/${since.getUTCMonth() + 1}/${since.getUTCDate()}`;
      const found = await c.search({ gmraw: `from:(jobalerts-noreply@linkedin.com OR jobs-noreply@linkedin.com OR jobs-listings@linkedin.com) after:${after}` }, { uid: true });
      const uids = [...(found || [])].sort((a, b) => b - a).slice(0, max);
      if (!uids.length) return;
      const parts = new Map<number, { part: string; html: boolean; at: string }>();
      for await (const m of c.fetch(uids, { uid: true, bodyStructure: true, internalDate: true }, { uid: true })) {
        const pick = textPart(m.bodyStructure);
        if (pick && m.uid) parts.set(m.uid, { ...pick, at: m.internalDate ? new Date(m.internalDate).toISOString() : now() });
      }
      for (const [uid, p] of parts) {
        const dl = await c.download(String(uid), p.part, { uid: true, maxBytes: 400_000 });
        if (!("content" in dl) || !dl.content) continue;
        const chunks: Buffer[] = [];
        for await (const chunk of dl.content) chunks.push(Buffer.from(chunk as Uint8Array));
        out.push({ at: p.at, body: Buffer.concat(chunks).toString("utf8"), html: p.html });
      }
    } finally {
      lock.release();
    }
  });
  return out;
}

/** Replies recorded without a preview (before previews were kept): find each in Gmail and keep its preview and kind. */
async function backfillReplyPreviews(limit = 15): Promise<number> {
  const conn = db();
  const rows = conn
    .prepare(
      `SELECT id, reply_from, reply_at, reply_subject FROM drafts
        WHERE reply_at IS NOT NULL AND reply_kind IS NULL AND reply_from IS NOT NULL AND julianday(reply_at) > julianday('now', '-90 days')
        ORDER BY reply_at DESC LIMIT ?`,
    )
    .all(limit) as { id: number; reply_from: string; reply_at: string; reply_subject: string | null }[];
  if (!rows.length) return 0;
  const found = new Map<number, number>(); // draft id → uid
  await withGmail(async (c) => {
    const lock = await c.getMailboxLock(await allMail(c), { readOnly: true });
    try {
      for (const r of rows) {
        const day = new Date(Date.parse(r.reply_at) - 86_400_000);
        const uids = await c.search({ from: r.reply_from, since: day }, { uid: true });
        if (!uids || !uids.length) continue;
        // the message closest to when the reply was recorded
        let best: { uid: number; gap: number } | null = null;
        for await (const m of c.fetch(uids.slice(-20), { uid: true, internalDate: true }, { uid: true })) {
          const t = m.internalDate ? new Date(m.internalDate).getTime() : NaN;
          const gap = Math.abs(t - Date.parse(r.reply_at));
          if (Number.isFinite(gap) && (!best || gap < best.gap)) best = { uid: m.uid, gap };
        }
        if (best && best.gap < 6 * 3_600_000) found.set(r.id, best.uid);
      }
    } finally {
      lock.release();
    }
  });
  const texts = await replyTexts([...found.values()]);
  for (const r of rows) {
    const uid = found.get(r.id);
    const snippet = uid !== undefined ? (texts.get(uid) ?? null) : null;
    const kind = await sortReply(r.reply_subject ?? "", snippet ?? "");
    conn.prepare("UPDATE drafts SET reply_snippet = COALESCE(reply_snippet, ?), reply_kind = ? WHERE id = ?").run(snippet, kind, r.id);
  }
  return rows.length;
}

/**
 * Gmail's "limit for sending mail" notices: the email it's about wasn't sent, its address is fine,
 * and nothing goes out from this Gmail for 24 hours (lib/gmail-limit.ts). An earlier ColdDoor read
 * such a notice as a bad address; those are put right here too. Returns the addresses concerned.
 */
export function applyLimitNotices(rows: Sent[], notices: Pick<Notice, "at" | "failed" | "refs">[]): string[] {
  const conn = db();
  const out = new Set<string>();
  const DAY = 86_400_000;
  for (const n of notices) {
    noteGmailLimit(n.at);
    const about = rows.filter(
      (r) =>
        r.provider === "gmail" &&
        r.sent_at <= n.at &&
        ((r.message_id && n.refs.includes(r.message_id.toLowerCase())) || (n.failed.includes(r.to_email) && Date.parse(n.at) - Date.parse(r.sent_at) < 2 * DAY)),
    );
    for (const r of about) {
      const changed = conn.prepare("UPDATE drafts SET status = 'failed', error = ?, updated_at = ? WHERE id = ? AND status = 'sent'").run(LIMIT_NOTE, now(), r.id).changes;
      if (!changed) continue;
      out.add(r.to_email);
      // its follow-up would follow up on an email that never arrived
      if (r.kind === "first")
        conn
          .prepare("UPDATE drafts SET status = 'skipped', error = ?, updated_at = ? WHERE parent_id = ? AND status IN ('draft', 'approved', 'scheduled')")
          .run("Not sent: the first email never went out (Gmail's sending limit)", now(), r.id);
    }
    // put right: an earlier reading marked the address bad and remembered it
    for (const addr of n.failed) {
      const fixed = conn
        .prepare(
          "UPDATE drafts SET delivery = NULL, delivery_at = NULL, delivery_note = NULL, error = ?, updated_at = ? WHERE lower(trim(to_email)) = ? AND status = 'failed' AND delivery = 'bounced' AND delivery_at = ? AND delivery_note LIKE 'Gmail:%'",
        )
        .run(LIMIT_NOTE, now(), addr, n.at).changes;
      if (forgetBounce(addr, n.at) || fixed) out.add(addr);
    }
  }
  return [...out];
}

/** Gmail's bounce notices for emails sent from your Gmail: each one marks that email Bounced, like Brevo's reports do. */
export function applyBounces(rows: Sent[], bounces: Pick<Notice, "at" | "failed">[]): string[] {
  const conn = db();
  const out: string[] = [];
  for (const b of bounces) {
    for (const addr of b.failed) {
      for (const r of rows.filter((x) => x.provider === "gmail" && x.to_email === addr && x.sent_at < b.at)) {
        const changed = conn
          .prepare("UPDATE drafts SET status = 'failed', delivery = 'bounced', delivery_at = ?, delivery_note = ?, error = ?, updated_at = ? WHERE id = ? AND status = 'sent'")
          .run(b.at, "Gmail: the address doesn't exist or won't accept mail", "Bounced (Gmail's notice): change the address before sending again.", now(), r.id).changes;
        if (!changed) continue;
        rememberBounce(addr, b.at, "Gmail bounce notice", "gmail");
        out.push(addr);
      }
    }
  }
  return out;
}

/** Marks the whole thread replied and calls off its follow-ups (and any other pending follow-up to that company). */
export async function recordReply(
  r: Sent,
  from: string,
  at: string,
  subject: string,
  extra: { snippet?: string | null; kind?: string | null; messageId?: string | null } = {},
): Promise<number> {
  const conn = db();
  const root = r.kind === "followup" && r.parent_id ? r.parent_id : r.id;
  conn
    .prepare(
      `UPDATE drafts SET status = 'replied', reply_at = ?, reply_from = ?, reply_subject = ?, reply_snippet = ?, reply_kind = ?, reply_message_id = ?, updated_at = ?
        WHERE (id = ? OR parent_id = ?) AND status = 'sent'`,
    )
    .run(at, from, subject.slice(0, 300), extra.snippet ?? null, extra.kind ?? null, extra.messageId ?? null, now(), root, root);
  // follow-ups not sent yet, in this thread or to anyone else at the company
  const pending = conn
    .prepare(
      `SELECT * FROM drafts WHERE kind = 'followup' AND status IN ('draft','approved','scheduled','failed')
        AND (parent_id = ? OR company_id = ?)`,
    )
    .all(root, r.company_id) as DraftRow[];
  let cancelled = 0;
  for (const f of pending) {
    if (f.status === "scheduled") {
      try {
        await cancelScheduled(f.id);
      } catch {
        continue; // already on its way out (or Brevo refused): leave it as it is
      }
    }
    conn
      .prepare("UPDATE drafts SET status = 'skipped', error = ?, updated_at = ? WHERE id = ?")
      .run(`Not sent: ${from} replied on ${at.slice(0, 10)}`, now(), f.id);
    cancelled++;
  }
  return cancelled;
}

/** What Settings and the Outbox show about the reply check. */
export function replyStatus(): { connected: boolean; address: string; okAt: string | null; error: string | null; replied: number } {
  const replied = (db().prepare("SELECT COUNT(*) AS n FROM drafts WHERE reply_at IS NOT NULL").get() as { n: number }).n;
  return {
    connected: gmailReady(),
    address: gmailAddress(),
    okAt: setting("reply_ok_at") || null,
    error: setting("reply_error") || null,
    replied,
  };
}

/** True when Gmail was read successfully within the last `hours` (follow-ups need a fresh look). */
export function repliesFresh(hours = 2): boolean {
  const ok = setting("reply_ok_at");
  return gmailReady() && !!ok && Date.now() - Date.parse(ok) < hours * 3_600_000;
}
