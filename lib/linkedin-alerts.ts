import { judgeJob, readJob, whoLooks } from "./relevance/regular";
import { db, now } from "./db";

/**
 * Jobs from LinkedIn's own job-alert emails in your Gmail (off unless you switch it on): LinkedIn
 * can't be read directly (its terms forbid it), but the alerts you set up there arrive by email,
 * and ColdDoor already reads your Gmail read-only for replies. Each job the alert lists is kept
 * here with LinkedIn's link (Daily searches shows them, newest first); nothing else in the email
 * is stored, and nothing is sent to LinkedIn.
 */

export interface AlertJob {
  extId: string;
  title: string;
  company: string | null;
  location: string | null;
  url: string;
}

const JOB_LINK = /https?:\/\/(?:[a-z]+\.)?linkedin\.com\/(?:comm\/)?jobs\/view\/(\d{6,})[^\s"'<>)]*/i;
// lines in the alert that aren't the title, company or place
const NOISE =
  /^(view job|easy apply|promoted|actively recruiting|be an early applicant|apply with (your )?resume|top applicant|see all jobs|new jobs? match|your job alert|\d+\+? (new )?jobs?|\d+ (company )?alumni|\d+ connections?|\d+ applicants?|responses managed off linkedin|on-?site|remote|hybrid|·|-+|unsubscribe|manage (job )?alerts?|this email was intended|learn why we included this)/i;

const clean = (s: string) => s.replace(/\s+/g, " ").replace(/^[•·\-\s]+|[•·\-\s]+$/g, "").trim();

function fromLines(lines: string[]): { title: string; company: string | null; location: string | null } | null {
  const useful = lines.map(clean).filter((l) => l && l.length <= 140 && !NOISE.test(l) && !/^https?:\/\//i.test(l));
  if (!useful.length) return null;
  const [title, company = null, location = null] = useful;
  return { title, company, location };
}

/** The jobs an alert email lists: LinkedIn's id, title, company, place and link. Plain text or HTML. */
export function parseLinkedInAlert(body: string, { html = false } = {}): AlertJob[] {
  const out = new Map<string, AlertJob>();
  if (html) {
    // each job card: a link to the job (its text is the title), then the company and the place
    const cards = [...body.matchAll(new RegExp(`<a[^>]+href=["'](${JOB_LINK.source})["'][^>]*>([\\s\\S]*?)<\\/a>`, "gi"))];
    for (let i = 0; i < cards.length; i++) {
      const m = cards[i];
      const id = /jobs\/view\/(\d{6,})/i.exec(m[1])?.[1];
      if (!id || out.has(id)) continue;
      const title = clean(m[m.length - 1].replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&nbsp;/g, " "));
      const after = body.slice((m.index ?? 0) + m[0].length, cards[i + 1]?.index ?? undefined);
      const text = after
        .replace(/<(style|script)[\s\S]*?<\/\1>/gi, "")
        .replace(/<br\s*\/?>|<\/(p|div|td|tr|li|span|h\d)>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&")
        .replace(/&nbsp;/g, " ")
        .replace(/&#183;|&middot;/g, "·");
      const rest = fromLines(text.split("\n").filter((l) => clean(l)).slice(0, 6));
      if (!title || NOISE.test(title)) continue;
      out.set(id, { extId: id, title, company: rest?.title ?? null, location: rest?.company ?? null, url: `https://www.linkedin.com/jobs/view/${id}/` });
    }
    return [...out.values()];
  }
  // plain text: "Title / Company / Place / View job: https://www.linkedin.com/comm/jobs/view/123…"
  const lines = body.replace(/\r/g, "").split("\n");
  let start = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = JOB_LINK.exec(lines[i]);
    if (!m) continue;
    const id = m[1];
    const block = lines.slice(start, i).filter((l) => clean(l));
    start = i + 1;
    if (out.has(id)) continue;
    const parts = fromLines(block.slice(-6));
    if (!parts) continue;
    out.set(id, { extId: id, title: parts.title, company: parts.company, location: parts.location, url: `https://www.linkedin.com/jobs/view/${id}/` });
  }
  return [...out.values()];
}

/** Keeps the jobs (each LinkedIn job once); returns how many were new. */
export function saveAlertJobs(jobs: AlertJob[], seenAt: string): number {
  const conn = db();
  const insert = conn.prepare(
    `INSERT INTO inbox_jobs (source, ext_id, title, company, location, url, seen_at, created_at) VALUES ('linkedin-alert', ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(source, ext_id) DO NOTHING`,
  );
  let added = 0;
  for (const j of jobs) added += insert.run(j.extId, j.title.slice(0, 200), j.company?.slice(0, 120) ?? null, j.location?.slice(0, 120) ?? null, j.url, seenAt, now()).changes;
  return added;
}

export interface InboxJob {
  id: number;
  title: string;
  company: string | null;
  location: string | null;
  url: string;
  seen_at: string;
  status: string | null;
  /** why it isn't for you, or what to check first; from its title and place, which is all an alert says */
  out: string | null;
  check: string | null;
}

/** LinkedIn alert jobs from the last `days` days, newest first (hidden ones left out), each compared with what you look for. */
export function inboxJobs(days = 14): InboxJob[] {
  try {
    const rows = db()
      .prepare(
        `SELECT id, title, company, location, url, seen_at, status FROM inbox_jobs
         WHERE source = 'linkedin-alert' AND COALESCE(status, '') != 'hidden' AND julianday(seen_at) > julianday('now', ?)
         ORDER BY seen_at DESC, id DESC LIMIT 200`,
      )
      .all(`-${days} days`) as Omit<InboxJob, "out" | "check">[];
    if (!rows.length) return [];
    const me = whoLooks();
    return rows.map((r) => {
      const d = judgeJob({ title: r.title, location: r.location, source: "careers", salary: null, posted_at: null, contact_emails: null, apply_url: null, url: r.url }, readJob({ title: r.title, location: r.location, remote: null, text: "", experience: null, company_name: r.company }), me, { companyName: r.company ?? "" });
      return { ...r, out: r.status ? null : d.verdict === "out" ? d.why[0] : null, check: d.verdict === "review" ? d.why[0] : null };
    });
  } catch {
    return []; // before the table exists
  }
}

export function markInboxJob(id: number, status: "applied" | "hidden" | null): void {
  db().prepare("UPDATE inbox_jobs SET status = ? WHERE id = ?").run(status, id);
}
