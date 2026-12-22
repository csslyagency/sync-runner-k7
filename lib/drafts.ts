import { aiReady, draftEmail, draftFollowup, geminiReady, QuotaError, scoreBatch, writerModel, writerTag } from "./ai";
import { addressUsed, mailboxKey, usedMailboxes } from "./repeat-guard";
import { claudeModel, claudeReady } from "./claude";
import { db, now, parseJson } from "./db";
import { getProfile } from "./profile";
import { pool, type RunLogger } from "./runner";
import { getSettings } from "./settings";
import { HOSTED_BUDGET_S, isHosted } from "./hosted";
import { buildTailoredPdf, resumeAvailable } from "./resume";
import { firstName, truncate } from "./text";
import { bouncedAddress } from "./delivery";
import { postAsks } from "./post-asks";
import { freshJobSql, isFreshJob, wantedSql } from "./freshness";
import { pipelinePrefs, priorityLabel, priorityRank, priorityRankSql } from "./pipeline";
import { checkEmail, NO_ANSWER, NO_ANSWER_COSTS } from "./email-check";
import { approveDrafts } from "./mailer";
import { noteDay } from "./send-days";
import type { CompanyRow, DraftRow, JobRow, PersonRow, Profile, Settings } from "./types";

const STATUS_RANK: Record<string, number> = { public: 4, verified: 3, site: 2, guess: 1, none: 0 };

/** Who to write to: a founder with the most trustworthy email, else a hiring inbox. */
export function pickRecipient(people: PersonRow[]): PersonRow | null {
  const withEmail = people.filter((p) => p.email);
  if (!withEmail.length) return null;
  return [...withEmail].sort((a, b) => {
    const r = STATUS_RANK[b.email_status] - STATUS_RANK[a.email_status];
    if (r) return r;
    return b.is_founder - a.is_founder;
  })[0];
}

/**
 * The role to write about, among roles still listed and recent (lib/freshness.ts): the most
 * recently posted one that matches well enough (your minimum match score), the better match
 * within the same freshness band (lib/pipeline.ts); if none matches that well, the best match.
 * None when every role is old or closed: the email is then about the company itself (recent
 * funding), never about a stale role.
 */
type Dated = Pick<JobRow, "source" | "posted_at" | "created_at" | "closed_at" | "rule_score">;

export function bestJob<J extends Dated>(jobs: J[], minScore = getSettings().min_score): J | null {
  const fresh = jobs.filter((j) => isFreshJob(j));
  const good = fresh.filter((j) => (j.rule_score ?? 0) >= minScore);
  const pool = good.length ? good : fresh;
  const key = (j: J) => [priorityRank(good.length ? j.posted_at : null), -(j.rule_score ?? 0)];
  return [...pool].sort((a, b) => {
    const [ra, sa] = key(a);
    const [rb, sb] = key(b);
    return ra - rb || sa - sb;
  })[0] ?? null;
}

export function companyBundle(companyId: number) {
  const conn = db();
  const company = conn.prepare("SELECT * FROM companies WHERE id = ?").get(companyId) as CompanyRow | undefined;
  if (!company) return null;
  // live openings first, so a draft is never written about a role that has closed
  const jobs = conn.prepare("SELECT * FROM jobs WHERE company_id = ? ORDER BY (closed_at IS NOT NULL), rule_score DESC, id").all(companyId) as JobRow[];
  const people = conn.prepare("SELECT * FROM people WHERE company_id = ? ORDER BY is_founder DESC, id").all(companyId) as PersonRow[];
  const drafts = conn.prepare("SELECT * FROM drafts WHERE company_id = ? ORDER BY id DESC").all(companyId) as DraftRow[];
  return { company, jobs, people, drafts };
}

/** No-AI fallback: a decent, honest email built from your proof points and the post. */
export function templateDraft(p: Profile, s: Settings, company: CompanyRow, job: JobRow | null, person: PersonRow | null) {
  const greet = person && !/inbox|\(HN\)/i.test(person.full_name) ? firstName(person.full_name) : `${company.name} team`;
  const role = job?.title && !/see post/i.test(job.title) ? job.title.split(" / ")[0] : "software engineer";
  const proofs = p.proof_points
    .split("\n")
    .map((l) => l.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);
  const text = `${company.one_liner ?? ""} ${job?.text ?? ""}`.toLowerCase();
  const pick = (re: RegExp) => proofs.find((x) => re.test(x.toLowerCase()));
  const chosen = [
    /(\bai\b|llm|agent|gpt|claude|model)/.test(text) ? pick(/claude|ai interview/) : undefined,
    /(commerce|checkout|payment|stripe|shop|store|fintech|billing)/.test(text) ? pick(/stripe|medusa|razorpay/) : undefined,
    /(crm|sales|lead|pipeline|internal tool|dashboard|admin)/.test(text) ? pick(/crm|dashboard/) : undefined,
    /(performance|speed|frontend|ui|react)/.test(text) ? pick(/pagespeed|frontend/) : undefined,
    proofs[0],
    proofs[1],
  ].filter((x, i, arr): x is string => Boolean(x) && arr.indexOf(x) === i);
  // Proof points are written as first-person sentences on the profile page; tidy fragments anyway.
  const lines = chosen.slice(0, 3).map((x) => {
    const t = x.replace(/\.$/, "") + ".";
    return /^(built|led|raised|cleared|integrated|deployed|shipped|created|designed|took|moved|reduced|improved|grew|solved|wrote|set up)\b/i.test(t) ? `I ${t[0].toLowerCase()}${t.slice(1)}` : t;
  });
  const roleShort = role.length > 60 ? role.slice(0, 60).replace(/\s+\S*$/, "") : role;
  const subject = `${roleShort} — ${p.name || "application"}`;
  const hasRole = Boolean(job?.title && !/see post/i.test(job.title));
  const seen =
    job?.source === "hn"
      ? `I saw ${company.name}'s post in the Hacker News "Who is hiring?" thread${hasRole ? ` for the ${roleShort} role` : ""}.`
      : `I saw the ${hasRole ? roleShort : "engineering"} opening at ${company.name} on YC's job board.`;
  const hook = company.one_liner ? ` What you're building (${truncate(company.one_liner.replace(/\.$/, ""), 90)}) is close to what I've been shipping.` : "";
  const body = `Hi ${greet},

${seen}${hook}

${lines.join("\n\n")}

I'm based in ${p.location || "India"} and open to remote work or relocating. Would you be open to a short call?

${s.signature || p.name}`;
  return { subject, body };
}

type NewDraft = Omit<DraftRow, "id" | "created_at" | "updated_at" | "message_id" | "error" | "sent_at" | "resume_path" | "sender_email" | "sender_name" | "provider" | "provider_ref" | "resume_variant" | "delivery" | "delivery_at" | "delivery_note" | "reply_at" | "reply_from" | "reply_subject" | "reply_note">;

function insertDraft(d: NewDraft): number {
  const t = now();
  return Number(
    (db()
      .prepare(
        `INSERT INTO drafts (company_id, job_id, person_id, to_email, to_name, subject, body, kind, parent_id, status, generated_by, created_at, updated_at)
         VALUES (@company_id, @job_id, @person_id, @to_email, @to_name, @subject, @body, @kind, @parent_id, @status, @generated_by, @t, @t) RETURNING id`,
      )
      .get({ ...d, t }) as { id: number }).id,
  );
}

/** Builds the tailored one-page resume for one draft and remembers its path. */
export async function tailorResumeForDraft(draftId: number): Promise<{ ref: string; variant: string; pages: number }> {
  const conn = db();
  const d = conn.prepare("SELECT * FROM drafts WHERE id = ?").get(draftId) as DraftRow | undefined;
  if (!d) throw new Error("Draft not found");
  const company = conn.prepare("SELECT name, one_liner FROM companies WHERE id = ?").get(d.company_id) as { name: string; one_liner: string | null };
  const job = (d.job_id ? conn.prepare("SELECT * FROM jobs WHERE id = ?").get(d.job_id) : conn.prepare("SELECT * FROM jobs WHERE company_id = ? ORDER BY rule_score DESC LIMIT 1").get(d.company_id)) as JobRow | undefined;
  const slug = company.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  const out = await buildTailoredPdf({ title: job?.title ?? "", text: job?.text ?? "", about: company.one_liner ?? "" }, `draft-${d.id}-${slug}`);
  conn.prepare("UPDATE drafts SET resume_path = ?, updated_at = ? WHERE id = ?").run(out.ref, now(), d.id);
  return out;
}

export async function tailorDrafts(log: RunLogger, ids?: number[]): Promise<string> {
  if (!resumeAvailable()) throw new Error("Resume data (data/resume.json) or Google Chrome is missing");
  const conn = db();
  const rows = (
    ids?.length
      ? conn.prepare(`SELECT id FROM drafts WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids)
      : conn.prepare("SELECT id FROM drafts WHERE kind = 'first' AND status IN ('draft','approved','failed')").all()
  ) as { id: number }[];
  let done = 0;
  const started = Date.now();
  for (const r of rows) {
    if (isHosted() && (Date.now() - started) / 1000 > HOSTED_BUDGET_S) {
      log(`  Stopped near Vercel's time limit; run it again for the remaining ${rows.length - done}.`);
      break;
    }
    try {
      const out = await tailorResumeForDraft(r.id);
      done++;
      log(`  #${r.id}: ${out.variant} version, ${out.pages} page${out.pages === 1 ? "" : "s"}`);
    } catch (err) {
      log(`  #${r.id} failed: ${err instanceof Error ? err.message : err}`);
    }
  }
  return `${done} tailored resumes`;
}

/**
 * Creates one first-touch draft per company (skips companies that already have one). Returns the new
 * draft ids, and how many wait because the AI refused.
 * requireAi (the autopilot in automatic mode, where nothing is read before it goes out): never the
 * template. Gemini gets a second try after a short wait ("high demand" 503s pass), else that company
 * waits for the next run; once both models' free quota is used up, writing stops for the day.
 */
export async function createDraftsDetailed(
  log: RunLogger,
  companyIds: number[],
  { useAi, requireAi = false }: { useAi?: boolean; requireAi?: boolean } = {},
): Promise<{ message: string; ids: number[]; waiting: number; stopped: boolean }> {
  const p = getProfile();
  const s = getSettings();
  let ai = useAi !== false && aiReady();
  if (requireAi && !ai) return { message: "No AI is connected (Gemini or Claude), so nothing was written", ids: [], waiting: 0, stopped: true };
  let quotaGone = false;
  let waiting = 0;
  log(
    ai
      ? geminiReady()
        ? `Writing with Gemini (${s.gemini_model}, then ${s.gemini_fallback_model} if its free daily quota runs out${claudeReady() ? `; ${claudeModel().id} if Gemini can't` : ""})`
        : `Writing with ${claudeModel().id} (Gemini isn't connected)`
      : "Writing from templates (connect Gemini in Settings for personal emails)",
  );
  let made = 0;
  let byClaude = 0;
  let skipped = 0;
  let repeats = 0;
  const claimed = new Set<string>(); // addresses taken by this run (two companies can share a founder)
  const ids: number[] = [];
  const started = Date.now();
  await pool(companyIds, 2, async (id) => {
    if (isHosted() && (Date.now() - started) / 1000 > HOSTED_BUDGET_S - 30) return;
    if (quotaGone) return;
    const b = companyBundle(id);
    if (!b) return;
    if (b.drafts.some((d) => d.kind === "first" && d.status !== "skipped")) {
      skipped++;
      return;
    }
    // one email per person: nobody you emailed before (for any company), nor twice in this run
    const usable = b.people.filter((pp) => !pp.email || (!claimed.has(mailboxKey(pp.email)) && !addressUsed(pp.email)));
    if (b.people.some((pp) => pp.email) && !usable.some((pp) => pp.email)) {
      repeats++;
      log(`  ${b.company.name}: skipped, you already emailed ${b.people.filter((pp) => pp.email).length === 1 ? "the person" : "everyone"} with an address there`);
      return;
    }
    const person = pickRecipient(usable);
    if (person?.email) claimed.add(mailboxKey(person.email));
    const job = bestJob(b.jobs);
    let draft: { subject: string; body: string };
    let by = "template";
    if (ai) {
      let out: Awaited<ReturnType<typeof draftEmail>> | null = null;
      for (let attempt = 1; attempt <= (requireAi ? 2 : 1) && !out; attempt++) {
        try {
          out = await draftEmail(p, s, { company: b.company, job, person });
        } catch (err) {
          if (err instanceof QuotaError) {
            if (requireAi) {
              quotaGone = true;
              log(`  ${err.message} The rest wait for tomorrow's quota.`);
              return;
            }
            ai = false;
            log(`  ${err.message} The rest use the template.`);
            break;
          }
          if (attempt < (requireAi ? 2 : 1)) await new Promise((r) => setTimeout(r, 20_000));
          else if (requireAi) {
            waiting++;
            log(`  ${b.company.name}: the AI failed twice (${String(err instanceof Error ? err.message : err).slice(0, 160)}); it waits for the next run`);
            return;
          } else log(`  ${b.company.name}: the AI failed (${err instanceof Error ? err.message : err}); used the template`);
        }
      }
      if (out) {
        draft = out;
        by = writerTag(out.model);
      } else draft = templateDraft(p, s, b.company, job, person);
    } else {
      draft = templateDraft(p, s, b.company, job, person);
    }
    const draftId = insertDraft({
      company_id: id,
      job_id: job?.id ?? null,
      person_id: person?.id ?? null,
      to_email: person?.email ?? null,
      to_name: person?.full_name ?? null,
      subject: draft.subject.trim(),
      body: draft.body.trim(),
      kind: "first",
      parent_id: null,
      status: "draft",
      generated_by: by,
    });
    ids.push(draftId);
    if (s.resume_mode === "tailored" && resumeAvailable()) {
      try {
        await tailorResumeForDraft(draftId);
      } catch (err) {
        log(`  ${b.company.name}: tailored resume failed (${err instanceof Error ? err.message : err})`);
      }
    }
    db().prepare("UPDATE companies SET status = 'shortlisted', updated_at = ? WHERE id = ? AND status = 'new'").run(now(), id);
    made++;
    if (by.startsWith("claude:")) byClaude++;
    log(`  Drafted ${b.company.name}${person?.email ? ` → ${person.email}` : " (no email yet)"}`);
  });
  const left = quotaGone ? 0 : companyIds.length - made - skipped - repeats - waiting; // not reached in time
  return {
    message: `${made} drafts written${byClaude ? ` (${byClaude} by Claude)` : ""}${skipped ? `, ${skipped} companies already had one` : ""}${repeats ? `, ${repeats} skipped (you already emailed them)` : ""}${waiting ? `, ${waiting} waiting for the AI` : ""}${quotaGone ? " (the AI's allowance is used up for now)" : ""}${left > 0 && isHosted() ? `; ${left} left for the next run (Vercel's time limit)` : ""}`,
    ids,
    waiting,
    stopped: quotaGone,
  };
}

export async function createDrafts(log: RunLogger, companyIds: number[], opts: { useAi?: boolean } = {}): Promise<string> {
  const { message, ids } = await createDraftsDetailed(log, companyIds, opts);
  const approved = await autoApprove(ids, log);
  return approved.length ? `${message}; ${approved.length} approved automatically` : message;
}

/** Recently funded companies without an eligible role: after every company with a dated role. */
const UNKNOWN_FUNDED = 200_000;
/** How many good matches a run looks through for ones it can write to, and how many at a time. */
const LOOK_THROUGH = 1000;
const LOOK_AT_ONCE = 60;

export interface NextCompanies {
  ids: number[];
  /** passed over: everyone there with a usable address was emailed before (or is being written to), or it bounced */
  used: number;
  /** passed over: the post asks applicants for something a person has to answer, so it's left for you */
  forYou: number;
}

/**
 * Companies to write to next: latest jobs first, an open role, no first email yet, someone there
 * you haven't emailed.
 * sendableOnly (automatic mode): only where the address can go out without you (published by the
 * founder, on their site, or confirmed; guessed only if allowed; never one that bounced), and never a
 * post with instructions for applicants or a request that AI-written applications say so: those are
 * left for you to apply to personally.
 *
 * Companies that are passed over stay at the top of the list on every run, so the ones behind them
 * are looked at too, page by page, until there are enough (until 23 Dec 2026 a run looked at four
 * times what it needed, and a day's worth of passed-over ones could leave it with nothing to write).
 */
export function nextCompanies(count: number, { sendableOnly = false }: { sendableOnly?: boolean } = {}): NextCompanies {
  const out: NextCompanies = { ids: [], used: 0, forYou: 0 };
  if (count <= 0) return out;
  const conn = db();
  const s = getSettings();
  const trusted = ["public", "site", "verified", ...(s.allow_guessed ? ["guess"] : [])];
  const rows = conn
    .prepare(
      `SELECT c.id FROM companies c
       WHERE c.status != 'skipped'
         AND NOT EXISTS (SELECT 1 FROM drafts d WHERE d.company_id = c.id AND d.kind = 'first')
         AND EXISTS (SELECT 1 FROM people p WHERE p.company_id = c.id AND p.email IS NOT NULL
                     ${sendableOnly ? `AND p.email_status IN (${trusted.map(() => "?").join(",")})` : ""}
                     -- one email per person: not someone you emailed (or are writing to) for another company
                     AND lower(trim(p.email)) NOT IN (SELECT lower(trim(u.to_email)) FROM drafts u WHERE u.to_email IS NOT NULL
                       AND (u.status IN ('draft','approved','scheduled','sending','sent','replied','interview','closed') OR u.provider_ref LIKE 'gas:%')))
         AND (
           (c.best_score IS NOT NULL AND EXISTS (SELECT 1 FROM jobs j WHERE j.company_id = c.id AND ${freshJobSql("j")}
              AND (j.rule_score >= ? OR c.ai_score >= ?)))
           OR (c.funded_at IS NOT NULL AND julianday(c.funded_at) > julianday('now', '-60 days'))
         )
       -- latest jobs first: the freshest eligible role's band, then the better match (lib/pipeline.ts)
       ORDER BY COALESCE((SELECT MIN(${priorityRankSql("j")}) FROM jobs j WHERE j.company_id = c.id AND ${freshJobSql("j")}
                            AND (j.rule_score >= ? OR c.ai_score >= ?)), ${UNKNOWN_FUNDED}),
                COALESCE(c.ai_score, (SELECT MAX(j.rule_score) FROM jobs j WHERE j.company_id = c.id AND ${freshJobSql("j")}), c.best_score, 55) DESC, c.id
       LIMIT ${LOOK_THROUGH}`,
    )
    .all(...(sendableOnly ? trusted : []), s.min_score, s.min_score, s.min_score, s.min_score) as { id: number }[];
  if (!rows.length) return out;
  const taken = usedMailboxes();
  for (let i = 0; i < rows.length && out.ids.length < count; i += LOOK_AT_ONCE) {
    const page = rows.slice(i, i + LOOK_AT_ONCE).map((r) => r.id);
    const marks = page.map(() => "?").join(",");
    const people = groupBy(conn.prepare(`SELECT * FROM people WHERE company_id IN (${marks}) AND email IS NOT NULL ORDER BY is_founder DESC, id`).all(...page) as PersonRow[], (p) => p.company_id);
    // who the email would go to, when there's still someone nobody wrote to
    const recipient = (id: number): PersonRow | null => {
      const person = pickRecipient((people.get(id) ?? []).filter((p) => p.email && !taken.has(mailboxKey(p.email))));
      if (!person?.email || (sendableOnly && (!trusted.includes(person.email_status ?? "") || bouncedAddress(person.email)))) return null;
      return person;
    };
    const reachable = page.filter((id) => recipient(id));
    out.used += page.length - reachable.length;
    // what a post asks of applicants, for the role each email would be about
    const asks = sendableOnly ? postsAsking(reachable, s.min_score) : new Set<number>();
    for (const id of reachable) {
      if (asks.has(id)) {
        out.forYou++;
        continue;
      }
      if (out.ids.length >= count) continue;
      const person = recipient(id); // again: two companies can share a founder, and one of them was just picked
      if (!person) {
        out.used++;
        continue;
      }
      out.ids.push(id);
      taken.add(mailboxKey(person.email));
    }
  }
  return out;
}

export const nextCompaniesToDraft = (count: number, opts: { sendableOnly?: boolean } = {}): number[] => nextCompanies(count, opts).ids;

function groupBy<T>(rows: T[], key: (row: T) => number): Map<number, T[]> {
  const out = new Map<number, T[]>();
  for (const r of rows) out.set(key(r), [...(out.get(key(r)) ?? []), r]);
  return out;
}

/** Which of these companies' best role carries instructions for whoever applies. */
function postsAsking(companyIds: number[], minScore: number): Set<number> {
  if (!companyIds.length) return new Set();
  const conn = db();
  const jobs = conn
    .prepare(
      `SELECT id, company_id, source, posted_at, created_at, closed_at, rule_score FROM jobs
       WHERE company_id IN (${companyIds.map(() => "?").join(",")}) AND closed_at IS NULL ORDER BY rule_score DESC, id`,
    )
    .all(...companyIds) as (Dated & { id: number; company_id: number })[];
  const best = [...groupBy(jobs, (j) => j.company_id).values()].map((list) => bestJob(list, minScore)).filter((j) => j !== null);
  if (!best.length) return new Set();
  const texts = conn.prepare(`SELECT company_id, text FROM jobs WHERE id IN (${best.map(() => "?").join(",")})`).all(...best.map((j) => j.id)) as { company_id: number; text: string | null }[];
  return new Set(
    texts
      .filter((t) => {
        const asks = postAsks(t.text);
        return asks.traps.length > 0 || asks.checks.length > 0;
      })
      .map((t) => t.company_id),
  );
}

/** First emails written today (the autopilot's daily budget counts these, so hourly runs don't add up). */
export function firstDraftsToday(): number {
  return (db().prepare("SELECT COUNT(*) AS n FROM drafts WHERE kind = 'first' AND julianday(created_at) >= julianday('now', 'start of day')").get() as { n: number }).n;
}

/** How long a mail server may stay silent before the email is left for you. */
const ASK_AGAIN_MS = 2 * 86_400_000;

/**
 * Automatic sending mode: new drafts that are safe to send without a read-through
 * (address published by the founder, on their site or confirmed by you; no [ADD: …] gaps)
 * are approved. Guessed addresses only if you allow them.
 */
export async function autoApprove(newIds: number[], log: RunLogger, { dryRun = false }: { dryRun?: boolean } = {}): Promise<number[]> {
  const s = getSettings();
  if (s.send_mode !== "auto" && !dryRun) return [];
  // AI drafts (Gemini's or Claude's) from the last 3 days that a crashed run never got to approve (13 Dec: two
  // runs failed after writing, and 19 good emails sat in To review), and ones whose mail server
  // didn't answer last time; ones sent back to review for any other reason (error set) stay there
  const stranded = (
    db()
      .prepare(
        `SELECT id FROM drafts WHERE status = 'draft' AND (error IS NULL OR error LIKE ?) AND (generated_by LIKE 'gemini:%' OR generated_by LIKE 'claude:%')
           AND julianday(created_at) > julianday('now', '-3 days')`,
      )
      .all(`Held for your review:%${NO_ANSWER.replace(/'/g, "_")}%`) as { id: number }[]
  ).map((r) => r.id);
  const ids = [...new Set([...newIds, ...stranded])];
  if (!ids.length) return [];
  const rows = db()
    .prepare(
      `SELECT d.id, d.body, d.to_email, d.created_at, p.email_status, c.name AS company, j.posted_at
       FROM drafts d LEFT JOIN people p ON p.id = d.person_id JOIN companies c ON c.id = d.company_id LEFT JOIN jobs j ON j.id = d.job_id
       WHERE d.status = 'draft' AND d.id IN (${ids.map(() => "?").join(",")})
       ORDER BY ${priorityRankSql("j")}, d.id`,
    )
    .all(...ids) as { id: number; body: string; to_email: string | null; created_at: string; email_status: string | null; company: string; posted_at: string | null }[];
  const basic = rows.filter(
    (r) => r.to_email && !/\[ADD:/.test(r.body) && (["public", "site", "verified"].includes(r.email_status ?? "") || (r.email_status === "guess" && s.allow_guessed)),
  );
  // only confident, deliverable addresses go out unread (the rest wait in To review with the reason)
  const p = pipelinePrefs();
  const ok: typeof basic = [];
  let held = 0;
  let later = 0;
  for (const r of basic) {
    if (p.verifyEmails) {
      const v = await checkEmail(r.to_email, r.email_status);
      if (v.sendable && v.unanswered && v.confidence < p.minConfidence && v.confidence + NO_ANSWER_COSTS >= p.minConfidence && Date.now() - Date.parse(r.created_at) < ASK_AGAIN_MS) {
        later++; // only the mail server's silence is missing: the next run asks again
        continue;
      }
      if (!v.sendable || v.confidence < p.minConfidence) {
        held++;
        const why = `Held for your review: ${v.reasons.join(", ")} (confidence ${v.confidence}/100, automatic sending needs ${p.minConfidence})`;
        if (!dryRun) db().prepare("UPDATE drafts SET error = ?, updated_at = ? WHERE id = ? AND status = 'draft'").run(why, now(), r.id);
        log(`  ${r.company}: ${why}`);
        continue;
      }
    }
    ok.push(r);
  }
  if (dryRun) {
    for (const r of ok) log(`  Dry run, would send: ${r.company} → ${r.to_email} (${priorityLabel(priorityRank(r.posted_at, p), p)})`);
    return ok.map((r) => r.id);
  }
  approveDrafts(ok.map((r) => r.id));
  if (held) noteDay({ held });
  if (later) log(`  ${later} wait for their mail server to answer; the next run asks again`);
  const leftOver = ok.filter((r) => !newIds.includes(r.id)).length;
  if (leftOver) log(`  ${leftOver} written earlier and still waiting were approved too`);
  if (rows.length - ok.length - later > 0) log(`  ${rows.length - ok.length - later} left for you to review (guessed address or a gap to fill)`);
  return ok.map((r) => r.id);
}

/** Gemini re-scores the top companies by rule score and records why they fit. */
export async function aiScoreTop(log: RunLogger, limit = 60): Promise<string> {
  if (!aiReady()) throw new Error("Connect Gemini in Settings first.");
  const p = getProfile();
  const conn = db();
  const companies = conn
    .prepare("SELECT * FROM companies WHERE status != 'skipped' AND best_score IS NOT NULL ORDER BY best_score DESC LIMIT ?")
    .all(limit) as CompanyRow[];
  const jobsOf = conn.prepare(`SELECT * FROM jobs j WHERE company_id = ? AND ${wantedSql("j")} ORDER BY rule_score DESC LIMIT 3`);
  const batches: CompanyRow[][] = [];
  for (let i = 0; i < companies.length; i += 8) batches.push(companies.slice(i, i + 8));
  const upd = conn.prepare("UPDATE companies SET ai_score = ?, ai_reason = ?, ai_angle = ?, updated_at = ? WHERE id = ?");
  let done = 0;
  const started = Date.now();
  await pool(batches, 1, async (batch) => {
    if (isHosted() && (Date.now() - started) / 1000 > HOSTED_BUDGET_S - 20) return;
    const results = await scoreBatch(
      p,
      batch.map((company) => ({ company, jobs: jobsOf.all(company.id) as JobRow[] })),
    );
    for (const r of results) {
      if (!batch.some((c) => c.id === r.company_id)) continue;
      upd.run(Math.max(0, Math.min(100, Math.round(r.score))), r.reason, r.angle, now(), r.company_id);
    }
    done += batch.length;
    log(`  Scored ${done}/${companies.length}`);
  });
  return `Gemini ranked ${done} companies`;
}

/**
 * Follow-ups: sent first emails with no reply after N days (one follow-up each). Not to an
 * address that bounced or was blocked, and not to a company someone there already answered.
 */
export function dueFollowups(): (DraftRow & { company_name: string })[] {
  const days = getSettings().followup_days;
  return db()
    .prepare(
      `SELECT d.*, c.name AS company_name FROM drafts d JOIN companies c ON c.id = d.company_id
       WHERE d.kind = 'first' AND d.status = 'sent' AND julianday(d.sent_at) <= julianday('now', ?)
         AND COALESCE(d.delivery, '') NOT IN ('bounced', 'blocked', 'spam')
         AND NOT EXISTS (SELECT 1 FROM drafts f WHERE f.parent_id = d.id)
         AND NOT EXISTS (SELECT 1 FROM drafts o WHERE o.id != d.id AND o.to_email IS NOT NULL AND lower(trim(o.to_email)) = lower(trim(d.to_email))
                         AND (o.status IN ('draft','approved','scheduled','sending','sent','replied','interview','closed') OR o.provider_ref LIKE 'gas:%'))
         AND NOT EXISTS (SELECT 1 FROM drafts r WHERE r.company_id = d.company_id AND r.status IN ('replied', 'interview', 'closed'))
       ORDER BY d.sent_at`,
    )
    .all(`-${days} days`) as (DraftRow & { company_name: string })[];
}

/**
 * The autopilot's follow-ups: Gemini writes them (never the template), and in automatic mode
 * they're approved straight away. Only called right after Gmail was read for replies.
 */
export async function createDueFollowups(
  log: RunLogger,
  { max = 20, approve = false, until }: { max?: number; approve?: boolean; until?: number } = {},
): Promise<{ written: number; approved: number }> {
  const due = dueFollowups().slice(0, max);
  if (!due.length) return { written: 0, approved: 0 };
  log(`Writing ${due.length} follow-up${due.length === 1 ? "" : "s"} (no reply after ${getSettings().followup_days} days)…`);
  let written = 0;
  let approved = 0;
  let failures = 0;
  for (const d of due) {
    if (until && Date.now() > until) {
      log("  The rest wait for the next run (time limit)");
      break;
    }
    let id: number;
    try {
      id = await createFollowup(d.id, { requireAi: true });
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      // the AI's quota or budget: the rest wait for the next run. One it just can't write mustn't
      // hold up the others behind it (the oldest comes first on every run)
      if (err instanceof QuotaError || /spending limit|monthly budget|daily budget|isn't connected/i.test(why) || ++failures >= 3) {
        log(`  Stopped: ${why}`);
        break;
      }
      log(`  ${d.company_name}: ${why.slice(0, 160)}; tried again on the next run`);
      continue;
    }
    written++;
    const f = db().prepare("SELECT body, to_email FROM drafts WHERE id = ?").get(id) as { body: string; to_email: string | null };
    if (approve && f.to_email && !/\[ADD:/.test(f.body) && !bouncedAddress(f.to_email)) {
      approved += approveDrafts([id]);
    }
  }
  return { written, approved };
}

export async function createFollowup(parentId: number, { requireAi = false }: { requireAi?: boolean } = {}): Promise<number> {
  const conn = db();
  const parent = conn.prepare("SELECT * FROM drafts WHERE id = ?").get(parentId) as DraftRow | undefined;
  if (!parent) throw new Error("Original email not found");
  if (requireAi && !aiReady()) throw new Error("Gemini isn't connected");
  const company = conn.prepare("SELECT * FROM companies WHERE id = ?").get(parent.company_id) as CompanyRow;
  const p = getProfile();
  const s = getSettings();
  const greet = parent.to_name && !/inbox|\(HN\)/i.test(parent.to_name) ? firstName(parent.to_name) : `${company.name} team`;
  let body: string;
  let by = "template";
  if (aiReady()) {
    const out = await draftFollowup(p, s, { subject: parent.subject, body: parent.body, company: company.name, firstName: greet });
    body = out.body;
    by = writerTag(out.model);
  } else {
    body = `Hi ${greet},

Following up on my note from last week about engineering roles at ${company.name}. If it helps, my GitHub is at ${p.github || "my profile"} and I'm happy to do a short paid trial task.

Would a 15-minute call this week or next work?

${s.signature || p.name}`;
  }
  return insertDraft({
    company_id: parent.company_id,
    job_id: parent.job_id,
    person_id: parent.person_id,
    to_email: parent.to_email,
    to_name: parent.to_name,
    subject: parent.subject.startsWith("Re:") ? parent.subject : `Re: ${parent.subject}`,
    body,
    kind: "followup",
    parent_id: parent.id,
    status: "draft",
    generated_by: by,
  });
}

/** Waiting drafts (not yet approved or sent) that the template wrote, oldest first. */
export function templateDraftIds(): number[] {
  return (
    db()
      .prepare("SELECT id FROM drafts WHERE status IN ('draft', 'failed') AND (generated_by IS NULL OR generated_by = 'template') ORDER BY id")
      .all() as { id: number }[]
  ).map((r) => r.id);
}

/**
 * Writes a waiting draft again with Gemini, for the same company and person. Who it goes to,
 * the sender and the resume choice stay; the subject and text are replaced. A first email whose
 * role has closed is written about the company's best open role instead.
 */
export async function rewriteDraft(draftId: number): Promise<{ subject: string; body: string; generated_by: string; company: string }> {
  const conn = db();
  const d = conn.prepare("SELECT * FROM drafts WHERE id = ?").get(draftId) as DraftRow | undefined;
  if (!d) throw new Error("Draft not found");
  if (!["draft", "failed"].includes(d.status)) throw new Error("Only drafts waiting for review can be rewritten");
  if (!aiReady()) throw new Error("Connect Gemini in Settings first");
  const p = getProfile();
  const s = getSettings();
  const company = conn.prepare("SELECT * FROM companies WHERE id = ?").get(d.company_id) as CompanyRow;
  let subject = d.subject;
  let body: string;
  let model: string;
  let jobId = d.job_id;
  if (d.kind === "followup") {
    const parent = d.parent_id ? (conn.prepare("SELECT * FROM drafts WHERE id = ?").get(d.parent_id) as DraftRow | undefined) : undefined;
    const greet = d.to_name && !/inbox|\(HN\)/i.test(d.to_name) ? firstName(d.to_name) : `${company.name} team`;
    const out = await draftFollowup(p, s, { subject: parent?.subject ?? d.subject, body: parent?.body ?? "", company: company.name, firstName: greet });
    body = out.body;
    model = out.model;
  } else {
    let job = d.job_id ? ((conn.prepare("SELECT * FROM jobs WHERE id = ?").get(d.job_id) as JobRow | undefined) ?? null) : null;
    if (!job || !isFreshJob(job)) {
      // the role went old or closed: another recent one at the company, or none (never the stale one)
      job = bestJob(conn.prepare("SELECT * FROM jobs WHERE company_id = ?").all(d.company_id) as JobRow[]);
      jobId = job?.id ?? null;
    }
    const person = d.person_id ? ((conn.prepare("SELECT * FROM people WHERE id = ?").get(d.person_id) as PersonRow | undefined) ?? null) : null;
    const out = await draftEmail(p, s, { company, job, person });
    subject = out.subject.trim();
    body = out.body;
    model = out.model;
  }
  const by = writerTag(model);
  conn
    .prepare("UPDATE drafts SET subject = ?, body = ?, job_id = ?, generated_by = ?, updated_at = ? WHERE id = ? AND status IN ('draft', 'failed')")
    .run(subject, body.trim(), jobId, by, now(), draftId);
  return { subject, body: body.trim(), generated_by: by, company: company.name };
}

/** Rewrites waiting template drafts with Gemini, two at a time, stopping when the free daily quota runs out. */
export async function rewriteTemplateDrafts(log: RunLogger, ids?: number[]): Promise<string> {
  const todo = ids ?? templateDraftIds();
  if (!todo.length) return "No template drafts to rewrite";
  if (!aiReady()) return "Connect Gemini in Settings first";
  const s = getSettings();
  log(`Rewriting ${todo.length} draft${todo.length === 1 ? "" : "s"} with Gemini (${s.gemini_model}, then ${s.gemini_fallback_model} if its free daily quota runs out)`);
  let done = 0;
  let failed = 0;
  let quota = false;
  const started = Date.now();
  await pool(todo, 2, async (id) => {
    if (quota || (isHosted() && (Date.now() - started) / 1000 > HOSTED_BUDGET_S - 30)) return;
    try {
      const out = await rewriteDraft(id);
      done++;
      log(`  Rewrote ${out.company} (${writerModel(out.generated_by)})`);
    } catch (err) {
      if (err instanceof QuotaError) {
        quota = true;
        log(`  ${err.message} The rest stay as they are.`);
      } else {
        failed++;
        log(`  Draft ${id}: ${err instanceof Error ? err.message : err}`);
      }
    }
  });
  const left = todo.length - done - failed;
  return `${done} draft${done === 1 ? "" : "s"} rewritten with Gemini${failed ? `, ${failed} failed` : ""}${left > 0 ? `; ${left} left, run it again later` : ""}`;
}

export function contactEmailsOf(job: JobRow | null): string[] {
  return parseJson<string[]>(job?.contact_emails, []);
}
