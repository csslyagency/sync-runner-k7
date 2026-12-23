import { db, now } from "./db";
import { Told } from "./told";

/**
 * Replies to your emails, for the Replies page: what kind each one is, a short preview, whether
 * you've read it, and the outcome numbers. Replies are found in your Gmail by the scheduled run (lib/
 * gmail.ts, read-only, through the app password you connected for it: Google sign-in never gives
 * ColdDoor your mailbox). Only a short preview of each reply is kept, never the whole mailbox.
 */

export type ReplyKind = "interview" | "positive" | "info" | "rejection" | "auto" | "ooo" | "other";

export const REPLY_KINDS: { key: ReplyKind; label: string; chip: string }[] = [
  { key: "interview", label: "Interview", chip: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  { key: "positive", label: "Positive", chip: "border-sky-200 bg-sky-50 text-sky-700" },
  { key: "info", label: "Wants more info", chip: "border-violet-200 bg-violet-50 text-violet-700" },
  { key: "rejection", label: "Rejection", chip: "border-rose-200 bg-rose-50 text-rose-700" },
  { key: "auto", label: "Automatic reply", chip: "border-stone-200 bg-stone-100 text-stone-600" },
  { key: "ooo", label: "Out of office", chip: "border-stone-200 bg-stone-100 text-stone-600" },
  { key: "other", label: "Unsorted", chip: "border-stone-200 bg-white text-stone-600" },
];
export const kindLabel = (k: string | null) => REPLY_KINDS.find((x) => x.key === k)?.label ?? "Unsorted";

export const OOO = /\b(out of (the )?office|on (annual |parental |maternity |paternity )?leave|on vacation|on holiday|away (until|from)|limited access to (my )?e-?mail|back (in the office )?on)\b/i;
export const AUTO =
  /\b(thank(s| you) for (applying|your application|your interest|reaching out to us)|we('ve| have) received your (application|email|message|resume|cv)|this is an automated|automatic(ally)? generated|do not reply|no-?reply|will review your (application|profile) and)\b/i;
export const REJECTION =
  /\b(unfortunately|regret to|not (be )?moving forward|(decided|chosen) (not )?to (move forward|proceed|pursue|go) with|other candidates|(position|role) (has been|was|is now) filled|no longer (hiring|available|open|considering)|not a (good |strong )?(fit|match)|won'?t be (moving|proceeding|able to offer)|not hiring (right now|at the moment)|keep your (details|profile|resume) on file)\b/i;
const INTERVIEW =
  /\b(interview|schedule (a|some|the) (call|time|chat|meeting)|book (a|some) (time|slot|call)|calendly\.com|cal\.com\/|zcal\.co|availability (for|this|next)|when (are|would) you (be )?(free|available)|let'?s (set up|schedule|hop on|find a time)|(quick|short|intro) (call|chat)|time to (chat|talk|connect|meet)|next round|technical (round|assessment|test)|take-?home)\b/i;
export const INFO =
  /\b(could you (please )?(share|send|tell)|can you (please )?(share|send|tell)|please (share|send|provide)|send (us|me) your|your (portfolio|resume|cv|github)|salary expectations?|expected (ctc|salary|compensation)|notice period|more (info|information|details) (about|on)|a few (more )?questions|fill (out|in) (this|the)|what is your (current|expected))\b/i;
export const POSITIVE =
  /\b(thanks for reaching out|thank you for reaching out|great to hear|(would )?love to (chat|talk|connect|learn more)|interested in (talking|chatting|your profile|learning more)|impressive|keen to|happy to (chat|talk|connect)|let'?s talk|sounds (great|good)|forwarded (your|this) (email|note|profile) to|looping in|cc'?ing)\b/i;

/** Someone asks for a time, whatever polite words come before it. "Are you available for a three-month contract?" isn't that. */
const ASKS_TIME =
  /\b(calendly\.com|cal\.com\/|zcal\.co|are you (free|available) (on|at|this|next|tomorrow|today|(for|to) (a |an )?(quick |short |brief |first |video |phone )?(call|chat|meeting|meet|interview|talk|speak|connect|catch up|zoom))|when (are|would) you (be )?(free|available)|what (time|day)s? (work|suit)|(share|send|let me know) (me |us )?your availability)\b/i;
/** An interview, a call, a meeting: they want to talk. */
export const asksToMeet = (t: string): boolean => INTERVIEW.test(t) || ASKS_TIME.test(t);

/** "Thank you for applying, we'll be in touch": a machine's receipt, unless it also asks for a time. */
export const isReceipt = (t: string): boolean => AUTO.test(t) && !ASKS_TIME.test(t);

/** What a reply is, from its subject and text (rules; the AI can sort the unsorted ones if you switch it on). */
export function classifyReply(subject: string, text: string, automatic = false): ReplyKind {
  const t = `${subject}\n${text}`;
  if (OOO.test(t) && (automatic || OOO.test(subject) || text.length < 600)) return "ooo";
  // a form letter that says no is a "no": it used to pass for a receipt, and the follow-up still went out
  if (REJECTION.test(t)) return "rejection";
  if (automatic || isReceipt(t)) return "auto";
  if (asksToMeet(t)) return "interview";
  if (INFO.test(t)) return "info";
  if (POSITIVE.test(t)) return "positive";
  return "other";
}

/** A reply's own words: the quoted email below it, signatures and extra spacing cut, at most 1,200 characters. */
export function cleanSnippet(raw: string, { html = false } = {}): string {
  let t = raw.replace(/\r/g, "");
  if (html)
    t = t
      .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
      .replace(/<blockquote[\s\S]*$/i, "") // the quoted original
      .replace(/<div class="gmail_quote[\s\S]*$/i, "")
      .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  const cut = t.search(/^(>|On .{4,240}wrote:\s*$|On .{4,240}\n.{0,120}wrote:\s*$|-{2,}\s*Original Message|_{8,}|From: .+\n(Sent|Date): )/im);
  if (cut > 0) t = t.slice(0, cut);
  t = t.replace(/\n-- ?\n[\s\S]*$/, ""); // the signature
  return t
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 1200);
}

// ---------------------------------------------------------------- the Replies page

export interface ReplyRow {
  id: number;
  company: string;
  company_id: number;
  job_id: number | null;
  job_title: string | null;
  to_name: string | null;
  to_email: string | null;
  subject: string;
  body: string;
  sent_at: string | null;
  reply_at: string;
  reply_from: string | null;
  reply_subject: string | null;
  reply_snippet: string | null;
  reply_kind: string | null;
  reply_seen_at: string | null;
  job_mark: string | null;
  automatic: boolean;
}

export type ReplyFilter = ReplyKind | "all" | "unread";

const BASE = `SELECT d.id, c.name AS company, d.company_id, d.job_id, j.title AS job_title, d.to_name, d.to_email, d.subject, d.body, d.sent_at,
         d.reply_at, d.reply_from, d.reply_subject, d.reply_snippet, d.reply_kind, d.reply_seen_at, m.status AS job_mark, 0 AS automatic
  FROM drafts d JOIN companies c ON c.id = d.company_id LEFT JOIN jobs j ON j.id = d.job_id LEFT JOIN job_marks m ON m.job_id = d.job_id
  WHERE d.reply_at IS NOT NULL`;

export interface ReplySearch {
  q?: string;
  /** where the job you wrote about was listed */
  source?: string;
  /** came in the last so many days; 0: any time */
  days?: number;
}

function matching({ q = "", source = "", days = 0 }: ReplySearch): { where: string[]; args: unknown[] } {
  const where: string[] = [];
  const args: unknown[] = [];
  const words = q.trim().toLowerCase().slice(0, 80);
  if (words) {
    where.push("(lower(c.name) LIKE ? OR lower(COALESCE(d.to_name, '')) LIKE ? OR lower(COALESCE(d.reply_from, '')) LIKE ? OR lower(COALESCE(d.reply_subject, '')) LIKE ? OR lower(COALESCE(d.reply_snippet, '')) LIKE ?)");
    for (let i = 0; i < 5; i++) args.push(`%${words.replace(/[%_]/g, "")}%`);
  }
  if (source) (where.push("j.source = ?"), args.push(source));
  if (days > 0) (where.push("d.reply_at >= ?"), args.push(new Date(Date.now() - days * 86_400_000).toISOString()));
  return { where, args };
}

/** Replies newest first, filtered by kind, unread, words in the company, person, subject or preview, where the job was found, or when it came. */
export function listReplies({ filter = "all", ...search }: { filter?: ReplyFilter } & ReplySearch = {}): ReplyRow[] {
  const { where, args } = matching(search);
  if (filter === "unread") where.push("d.reply_seen_at IS NULL");
  else if (filter === "other") where.push("(d.reply_kind IS NULL OR d.reply_kind = 'other')");
  else if (filter !== "all") (where.push("d.reply_kind = ?"), args.push(filter));
  const rows = db()
    .prepare(`${BASE}${where.length ? ` AND ${where.join(" AND ")}` : ""} ORDER BY d.reply_at DESC LIMIT 300`)
    .all(...args) as (Omit<ReplyRow, "automatic"> & { automatic: number })[];
  return rows.map((r) => ({ ...r, automatic: Boolean(r.automatic) }));
}

/** Automatic answers (out of office, "we got your email"): noted on the email, not counted as replies. */
export function automaticAnswers(limit = 50): { id: number; company: string; note: string; sent_at: string | null }[] {
  return db()
    .prepare(
      `SELECT d.id, c.name AS company, d.reply_note AS note, d.sent_at FROM drafts d JOIN companies c ON c.id = d.company_id
       WHERE d.reply_note IS NOT NULL AND d.reply_at IS NULL ORDER BY d.sent_at DESC LIMIT ?`,
    )
    .all(limit) as { id: number; company: string; note: string; sent_at: string | null }[];
}

/** The sources of the jobs somebody answered about. */
export function replySources(): string[] {
  return (db().prepare("SELECT DISTINCT j.source AS source FROM drafts d JOIN jobs j ON j.id = d.job_id WHERE d.reply_at IS NOT NULL ORDER BY j.source LIMIT 60").all() as { source: string }[]).map((r) => r.source);
}

export function replyCounts(search: ReplySearch = {}): Record<ReplyFilter, number> {
  const { where, args } = matching(search);
  const rows = db()
    .prepare(
      `SELECT COALESCE(d.reply_kind, 'other') AS k, COUNT(*) AS n, SUM(d.reply_seen_at IS NULL) AS unread FROM drafts d JOIN companies c ON c.id = d.company_id LEFT JOIN jobs j ON j.id = d.job_id
       WHERE ${["d.reply_at IS NOT NULL", ...where].join(" AND ")} GROUP BY COALESCE(d.reply_kind, 'other')`,
    )
    .all(...args) as { k: string; n: number; unread: number }[];
  const out = Object.fromEntries([...REPLY_KINDS.map((k) => [k.key, 0]), ["all", 0], ["unread", 0]]) as Record<ReplyFilter, number>;
  for (const r of rows) {
    const k = (REPLY_KINDS.some((x) => x.key === r.k) ? r.k : "other") as ReplyKind;
    out[k] += Number(r.n);
    out.all += Number(r.n);
    out.unread += Number(r.unread);
  }
  return out;
}

export function unreadReplies(): number {
  try {
    return (db().prepare("SELECT COUNT(*) AS n FROM drafts WHERE reply_at IS NOT NULL AND reply_seen_at IS NULL").get() as { n: number }).n;
  } catch {
    return 0;
  }
}

export function markReplySeen(draftId: number, seen: boolean): void {
  db().prepare("UPDATE drafts SET reply_seen_at = ? WHERE id = ? AND reply_at IS NOT NULL").run(seen ? now() : null, draftId);
}

export function markAllRepliesSeen(): number {
  return db().prepare("UPDATE drafts SET reply_seen_at = ? WHERE reply_at IS NOT NULL AND reply_seen_at IS NULL").run(now()).changes;
}

export function setReplyKind(draftId: number, kind: ReplyKind): void {
  if (!REPLY_KINDS.some((k) => k.key === kind)) throw new Told("Unknown reply kind");
  db().prepare("UPDATE drafts SET reply_kind = ? WHERE id = ? AND reply_at IS NOT NULL").run(kind, draftId);
}

// ---------------------------------------------------------------- outcome numbers

// gone out (a scheduled email isn't sent until Google or Brevo sends it)
const SENT_DONE = "('sent','replied','interview','closed')";

export interface Outcomes {
  sentToday: number;
  sentWeek: number;
  sentMonth: number;
  sentAll: number;
  companies: number;
  replied: number;
  replyRate: number; // replies per company emailed, 0–1
  interviews: number;
  rejections: number;
  positive: number;
  bounced: number;
  failed: number;
  pending: number;
  unread: number;
}

/** What went out and what came back. "Sent" means Gmail or Brevo took the email, not that it reached the inbox. */
export function outcomes(): Outcomes {
  const sent = `status IN ${SENT_DONE} AND sent_at IS NOT NULL`;
  const since = (modifier: string) => `COALESCE(SUM(${sent} AND julianday(sent_at) >= julianday('now', '${modifier}') AND julianday(sent_at) <= julianday('now')), 0)`;
  const companies = (cond: string) => `COUNT(DISTINCT CASE WHEN ${cond} THEN company_id END)`;
  // one question for all of them: each number used to be its own trip to the database
  const r = db()
    .prepare(
      `SELECT ${since("start of day")} AS day, ${since("-7 days")} AS week, ${since("-30 days")} AS month, COALESCE(SUM(${sent}), 0) AS sentAll,
         ${companies(sent)} AS companies, ${companies("reply_at IS NOT NULL AND COALESCE(reply_kind, 'other') NOT IN ('auto', 'ooo')")} AS replied,
         ${companies("reply_kind = 'interview'")} AS interview, ${companies("reply_kind = 'rejection'")} AS rejection,
         ${companies("reply_kind = 'positive'")} AS positive, ${companies("reply_kind = 'info'")} AS info,
         COALESCE(SUM(delivery = 'bounced'), 0) AS bounced, COALESCE(SUM(status = 'failed'), 0) AS failed,
         COALESCE(SUM(status IN ('approved', 'scheduled')), 0) AS pending, COALESCE(SUM(reply_at IS NOT NULL AND reply_seen_at IS NULL), 0) AS unread,
         (SELECT COUNT(*) FROM job_marks WHERE status = 'interview') AS marked
       FROM drafts`,
    )
    .get() as Record<string, number>;
  const n = (k: string) => Number(r[k] ?? 0);
  return {
    sentToday: n("day"),
    sentWeek: n("week"),
    sentMonth: n("month"),
    sentAll: n("sentAll"),
    companies: n("companies"),
    replied: n("replied"),
    replyRate: n("companies") ? n("replied") / n("companies") : 0,
    interviews: Math.max(n("interview"), n("marked")),
    rejections: n("rejection"),
    positive: n("positive") + n("info"),
    bounced: n("bounced"),
    failed: n("failed"),
    pending: n("pending"),
    unread: n("unread"),
  };
}
