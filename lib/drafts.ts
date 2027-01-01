import { dayStart } from "./day";
import { pickFor, tailorQueued } from "./tailored";
import { aiReady, draftEmail, draftFollowup, geminiReady, keptScores, QuotaError, scoreBatch, writerModel, writerTag } from "./ai";
import { addressUsed, mailboxKey, usedMailboxes } from "./repeat-guard";
import { claudeModel, claudeReady } from "./claude";
import { db, now, parseJson } from "./db";
import { concerns, myFacts } from "./evidence";
import { CHECK_FIRST, checkNote, needsCheck } from "./text-checks";
import { getProfile } from "./profile";
import { pool, type RunLogger } from "./runner";
import { getSettings } from "./settings";
import { HOSTED_BUDGET_S, isHosted } from "./hosted";
import { buildTailoredPdf, loadResume, resumeAvailable } from "./resume";
import { firstName } from "./text";
import { bouncedAddress } from "./delivery";
import { postAsks } from "./post-asks";
import { askedYearsCols, freshJobSql, hiresYouSql, isFreshJob, ITS_JOBS, mayAct, mayActSql, wantedSql, whyNotUnread, yearsMaySql, yearsMe, yearsStop } from "./freshness";
import { getPrefs } from "./relevance/regular";
import { pipelinePrefs, priorityLabel, priorityRank, priorityRankSql } from "./pipeline";
import { checkEmail, NO_ANSWER, NO_ANSWER_COSTS } from "./email-check";
import { approveDrafts } from "./mailer";
import { noteDay } from "./send-days";
import type { CompanyRow, DraftRow, JobRow, PersonRow, Profile, Settings } from "./types";
import { Told } from "./told";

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
type Dated = Pick<JobRow, "source" | "posted_at" | "created_at" | "closed_at" | "rule_score"> & Partial<Pick<JobRow, "verdict" | "reading">> & { mark?: string | null };
const yearsFrom = (j: Dated) => {
  const r = parseJson<{ years?: number; yearsTo?: number }>(j.reading ?? null, {});
  return { mark: j.mark, asks_years: r.years ?? null, asks_to: r.yearsTo ?? null };
};

export function bestJob<J extends Dated>(jobs: J[], minScore = getSettings().min_score, { auto = false, me }: { auto?: boolean; me?: ReturnType<typeof yearsMe> } = {}): J | null {
  const mine = auto ? (me ?? yearsMe()) : undefined;
  const fresh = jobs.filter((j) => isFreshJob(j) && (!auto || (mayAct(j) && !yearsStop(yearsFrom(j), mine))));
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
  const jobs = conn
    .prepare("SELECT j.*, m.status AS mark FROM jobs j LEFT JOIN job_marks m ON m.job_id = j.id WHERE j.company_id = ? ORDER BY (j.closed_at IS NOT NULL), j.rule_score DESC, j.id")
    .all(companyId) as (JobRow & { mark: string | null })[];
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
  // Proof points are written as first-person sentences on the profile page; tidy fragments anyway.
  const lines = closestProofs(proofs, `${company.one_liner ?? ""} ${job?.title ?? ""} ${job?.text ?? ""}`).map((x) => {
    const t = x.replace(/\.$/, "") + ".";
    return /^(built|led|raised|cleared|integrated|deployed|shipped|created|designed|took|moved|reduced|improved|grew|solved|wrote|set up)\b/i.test(t) ? `I ${t[0].toLowerCase()}${t.slice(1)}` : t;
  });
  const roleShort = role.length > 60 ? role.slice(0, 60).replace(/\s+\S*$/, "") : role;
  const subject = `${roleShort} — ${p.name || "application"}`;
  const hasRole = Boolean(job?.title && !/see post/i.test(job.title));
  const seen =
    job?.source === "hn"
      ? `I saw ${company.name}'s post in the Hacker News "Who is hiring?" thread${hasRole ? ` for the ${roleShort} role` : ""}.`
      : job
        ? `I saw the ${hasRole ? roleShort : "engineering"} opening at ${company.name}${job.source === "yc" ? " on YC's job board" : ""}.`
        : `I'm writing about engineering work at ${company.name}.`;
  const open = [p.preferences.remote_ok && "remote work", p.preferences.relocate_ok && "relocating"].filter(Boolean).join(" or ");
  const where = [p.location && `based in ${p.location}`, open && `open to ${open}`].filter(Boolean).join(" and ");
  const body = [`Hi ${greet},`, `${seen}${lines.length ? ` ${lines.length > 1 ? "A few things" : "Something"} I've done that may be useful there:` : ""}`, ...lines, `${where ? `I'm ${where}. ` : ""}Would you be open to a short call?`, s.signature || p.name].join("\n\n");
  return { subject, body };
}

const COMMON = new Set("about after also and any app apps are been before both build building built but can could each for from had has have into its just like made make many more most much new not one only our out over own per product products role roles same shipped some system systems team teams than that the their them then there these they this those through time tool tools use used users using very was were what when where which while who will with work worked working would year years you your".split(" "));
const telling = (text: string): Set<string> => new Set((text.toLowerCase().match(/[a-z][a-z0-9+#.]{2,}/g) ?? []).map((w) => w.replace(/[.]+$/, "").replace(/(?<=[a-z]{3})s$/, "")).filter((w) => w.length > 2 && !COMMON.has(w)));

/** The proof points closest to a post, by the words they share; otherwise in your own order. */
export function closestProofs(proofs: string[], text: string, n = 3): string[] {
  const theirs = telling(text);
  return proofs
    .map((line, i) => ({ line, i, shared: [...telling(line)].filter((w) => theirs.has(w)).length }))
    .sort((a, b) => b.shared - a.shared || a.i - b.i)
    .slice(0, n)
    .map((x) => x.line);
}

type NewDraft = { error?: string | null } & Omit<DraftRow, "id" | "created_at" | "updated_at" | "message_id" | "error" | "sent_at" | "resume_path" | "sender_email" | "sender_name" | "provider" | "provider_ref" | "resume_variant" | "delivery" | "delivery_at" | "delivery_note" | "reply_at" | "reply_from" | "reply_subject" | "reply_note">;

function insertDraft(d: NewDraft): number {
  const t = now();
  return Number(
    (db()
      .prepare(
        `INSERT INTO drafts (company_id, job_id, person_id, to_email, to_name, subject, body, kind, parent_id, status, generated_by, error, created_at, updated_at)
         VALUES (@company_id, @job_id, @person_id, @to_email, @to_name, @subject, @body, @kind, @parent_id, @status, @generated_by, @error, @t, @t) RETURNING id`,
      )
      .get({ ...d, error: d.error ?? null, t }) as { id: number }).id,
  );
}

/** Builds the tailored one-page resume for one draft and remembers its path. */
export async function tailorResumeForDraft(draftId: number): Promise<{ ref: string; variant: string; pages: number }> {
  const conn = db();
  const d = conn.prepare("SELECT * FROM drafts WHERE id = ?").get(draftId) as DraftRow | undefined;
  if (!d) throw new Told("Draft not found");
  const company = conn.prepare("SELECT name, one_liner FROM companies WHERE id = ?").get(d.company_id) as { name: string; one_liner: string | null };
  const job = (d.job_id ? conn.prepare("SELECT * FROM jobs WHERE id = ?").get(d.job_id) : conn.prepare("SELECT * FROM jobs WHERE company_id = ? ORDER BY rule_score DESC LIMIT 1").get(d.company_id)) as JobRow | undefined;
  const slug = company.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  const out = await buildTailoredPdf({ title: job?.title ?? "", text: job?.text ?? "", about: company.one_liner ?? "" }, `draft-${d.id}-${slug}`);
  conn.prepare("UPDATE drafts SET resume_path = ?, updated_at = ? WHERE id = ?").run(out.ref, now(), d.id);
  return out;
}

export async function tailorDrafts(log: RunLogger, ids?: number[]): Promise<string> {
  if (!resumeAvailable()) throw new Told(loadResume() ? "Google Chrome is needed to print the PDFs" : "No resume data yet (add it on Best fit)");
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
 * auto: ColdDoor picked the companies, so only about roles it may act on by itself (lib/freshness.ts).
 */
export async function createDraftsDetailed(
  log: RunLogger,
  companyIds: number[],
  { useAi, requireAi = false, auto = false }: { useAi?: boolean; requireAi?: boolean; auto?: boolean } = {},
): Promise<{ message: string; ids: number[]; waiting: number; stopped: boolean }> {
  const p = getProfile();
  const s = getSettings();
  let ai = useAi !== false && aiReady();
  if (requireAi && !ai) return { message: "No AI is connected (Gemini or Claude), so nothing was written", ids: [], waiting: 0, stopped: true };
  let quotaGone = false;
  let quotaSpent = false; // the AI ran out halfway: the rest are templates, and wait for you
  let waiting = 0;
  log(
    ai
      ? geminiReady()
        ? `Writing with Gemini (${s.gemini_model}, then ${s.gemini_fallback_model} if its free daily quota runs out${claudeReady() ? `; ${claudeModel().id} if Gemini can't` : ""})`
        : `Writing with ${claudeModel().id} (Gemini isn't connected)`
      : "Writing from templates (connect Gemini in Settings for personal emails)",
  );
  const me = ai ? myFacts(p, s) : undefined; // what the emails are checked against, read once
  let toCheck = 0;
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
    const job = bestJob(b.jobs, s.min_score, { auto });
    let draft: { subject: string; body: string };
    let by = "template";
    let note: string | null = null; // what to look at before it goes
    if (ai) {
      let out: Awaited<ReturnType<typeof draftEmail>> | null = null;
      for (let attempt = 1; attempt <= (requireAi ? 2 : 1) && !out; attempt++) {
        try {
          // one you skipped before: another version is wanted, not that one again
          out = await draftEmail(p, s, { company: b.company, job, person }, { me, fresh: b.drafts.some((d) => d.kind === "first") });
        } catch (err) {
          if (!requireAi) note = `${CHECK_FIRST} the AI couldn't write this one, so it's the plain template. (${String(err instanceof Error ? err.message : err).slice(0, 200)})`;
          if (err instanceof QuotaError) {
            if (requireAi) {
              quotaGone = true;
              log(`  ${err.message} The rest wait for tomorrow's quota.`);
              return;
            }
            ai = false;
            quotaSpent = true;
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
        note = checkNote(out.concerns);
        if (note) toCheck++;
      } else draft = templateDraft(p, s, b.company, job, person);
    } else {
      draft = templateDraft(p, s, b.company, job, person);
      if (quotaSpent) note = `${CHECK_FIRST} the AI's allowance is used up, so it's the plain template.`;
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
      error: note,
    });
    ids.push(draftId);
    const untailored = await tailorQueued("job", job?.id ?? null);
    if (untailored) log(`  ${b.company.name}: no tailored resume (${untailored})`);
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
    message: `${made} drafts written${byClaude ? ` (${byClaude} by Claude)` : ""}${toCheck ? `, ${toCheck} with something in it to check` : ""}${skipped ? `, ${skipped} companies already had one` : ""}${repeats ? `, ${repeats} skipped (you already emailed them)` : ""}${waiting ? `, ${waiting} waiting for the AI` : ""}${quotaGone ? " (the AI's allowance is used up for now)" : ""}${left > 0 && isHosted() ? `; ${left} left for the next run (Vercel's time limit)` : ""}`,
    ids,
    waiting,
    stopped: quotaGone,
  };
}

export async function createDrafts(log: RunLogger, companyIds: number[], opts: { useAi?: boolean; auto?: boolean } = {}): Promise<string> {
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
  // by itself only where its years allow it too; the rest can be written for you to look at
  const may = sendableOnly ? `${mayActSql("j")} AND ${yearsMaySql("j")}` : mayActSql("j");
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
           (c.best_score IS NOT NULL AND EXISTS (SELECT 1 FROM ${ITS_JOBS} WHERE j.company_id = c.id AND ${freshJobSql("j")}
              AND ${may} AND (j.rule_score >= ? OR c.ai_score >= ?)))
           -- just raised money: also with nothing recent for you, but not when every role it lists isn't for you
           OR (c.funded_at IS NOT NULL AND julianday(c.funded_at) > julianday('now', '-60 days') AND ${hiresYouSql("c.id")} <> 'no')
         )
       -- latest jobs first: the freshest eligible role's band, then the better match (lib/pipeline.ts)
       ORDER BY COALESCE((SELECT MIN(${priorityRankSql("j")}) FROM ${ITS_JOBS} WHERE j.company_id = c.id AND ${freshJobSql("j")}
                            AND ${may} AND (j.rule_score >= ? OR c.ai_score >= ?)), ${UNKNOWN_FUNDED}),
                COALESCE(c.ai_score, (SELECT MAX(j.rule_score) FROM ${ITS_JOBS} WHERE j.company_id = c.id AND ${freshJobSql("j")} AND ${may}), c.best_score, 55) DESC, c.id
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
      `SELECT j.id, j.company_id, j.source, j.posted_at, j.created_at, j.closed_at, j.rule_score, j.verdict, j.reading, m.status AS mark FROM jobs j LEFT JOIN job_marks m ON m.job_id = j.id
       WHERE j.company_id IN (${companyIds.map(() => "?").join(",")}) AND j.closed_at IS NULL ORDER BY j.rule_score DESC, j.id`,
    )
    .all(...companyIds) as (Dated & { id: number; company_id: number })[];
  const me = yearsMe();
  const best = [...groupBy(jobs, (j) => j.company_id).values()].map((list) => bestJob(list, minScore, { auto: true, me })).filter((j) => j !== null);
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
  return (db().prepare("SELECT COUNT(*) AS n FROM drafts WHERE kind = 'first' AND created_at >= ?").get(new Date(dayStart()).toISOString()) as { n: number }).n;
}

/** How long a mail server may stay silent before the email is left for you. */
const ASK_AGAIN_MS = 2 * 86_400_000;

/**
 * Automatic sending mode: new drafts that are safe to send without a read-through
 * (address published by the founder, on their site or confirmed by you; no [ADD: …] gaps; nothing in
 * it that your profile doesn't back up, lib/evidence.ts; not the template standing in for the AI) are
 * approved. Guessed addresses only if you allow them.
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
      `SELECT d.id, d.body, d.error, d.to_email, d.created_at, d.job_id, p.email_status, c.name AS company, j.posted_at, j.verdict, j.verdict_why, ${askedYearsCols()}, m.status AS mark, ${hiresYouSql("d.company_id")} AS hires_you
       FROM drafts d LEFT JOIN people p ON p.id = d.person_id JOIN companies c ON c.id = d.company_id LEFT JOIN jobs j ON j.id = d.job_id LEFT JOIN job_marks m ON m.job_id = d.job_id
       WHERE d.status = 'draft' AND d.id IN (${ids.map(() => "?").join(",")})
       ORDER BY ${priorityRankSql("j")}, d.id`,
    )
    .all(...ids) as { id: number; body: string; error: string | null; to_email: string | null; created_at: string; job_id: number | null; email_status: string | null; company: string; posted_at: string | null; verdict: JobRow["verdict"]; verdict_why: string | null; mark: string | null; hires_you: "yes" | "no" | "unsaid" }[];
  // nothing goes out unread about a role ColdDoor isn't sure is for you, or to a company that says nothing of whom it hires
  const { unsure } = getPrefs();
  for (const r of rows) if (needsCheck(r.error)) log(`  ${r.company}: waits for you. ${r.error}`);
  const basic = rows.filter(
    (r) => r.to_email && !needsCheck(r.error) && !/\[ADD:/.test(r.body) && (["public", "site", "verified"].includes(r.email_status ?? "") || (r.email_status === "guess" && s.allow_guessed)),
  );
  // only confident, deliverable addresses go out unread (the rest wait in To review with the reason)
  const p = pipelinePrefs();
  const ok: typeof basic = [];
  let held = rows.filter((r) => needsCheck(r.error)).length;
  let later = 0;
  const me = yearsMe();
  for (const r of basic) {
    let not = whyNotUnread(r, unsure, me);
    if (!not && r.job_id !== null) {
      // queued to go by itself: its own résumé first, where you want one
      if (!dryRun) await tailorQueued("job", r.job_id);
      const file = pickFor("job", r.job_id);
      if (file.use === "wait") not = file.why;
    }
    if (not) {
      held++;
      const why = `Held for your review: ${not}`;
      if (!dryRun) db().prepare("UPDATE drafts SET error = ?, updated_at = ? WHERE id = ? AND status = 'draft'").run(why, now(), r.id);
      log(`  ${r.company}: ${why}`);
      continue;
    }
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
  approveDrafts(ok.map((r) => r.id), ["draft"], "auto");
  if (held) noteDay({ held });
  if (later) log(`  ${later} wait for their mail server to answer; the next run asks again`);
  const leftOver = ok.filter((r) => !newIds.includes(r.id)).length;
  if (leftOver) log(`  ${leftOver} written earlier and still waiting were approved too`);
  if (rows.length - ok.length - later > 0) log(`  ${rows.length - ok.length - later} left for you to review (a guessed address, a gap to fill, or something to check)`);
  return ok.map((r) => r.id);
}

/** Gemini re-scores the top companies by rule score and records why they fit. */
export async function aiScoreTop(log: RunLogger, limit = 60): Promise<string> {
  if (!aiReady()) throw new Told("Connect Gemini in Settings first.");
  const p = getProfile();
  const conn = db();
  const jobsOf = conn.prepare(`SELECT * FROM jobs j WHERE company_id = ? AND ${wantedSql("j")} ORDER BY rule_score DESC LIMIT 3`);
  const companies = (conn.prepare("SELECT * FROM companies WHERE status != 'skipped' AND best_score IS NOT NULL ORDER BY best_score DESC LIMIT ?").all(limit) as CompanyRow[]).map((company) => ({
    company,
    jobs: jobsOf.all(company.id) as JobRow[],
  }));
  const upd = conn.prepare("UPDATE companies SET ai_score = ?, ai_reason = ?, ai_angle = ?, updated_at = ? WHERE id = ?");
  const write = (r: { company_id: number; score: number; reason: string; angle: string }) => upd.run(Math.max(0, Math.min(100, Math.round(r.score))), r.reason, r.angle, now(), r.company_id);
  // one whose posts are the same as last time, for the same profile, isn't asked about again
  const kept = keptScores(p, companies);
  for (const { company } of companies) {
    const k = kept.get(company.id);
    if (k && (company.ai_score !== Math.round(k.score) || company.ai_reason !== k.reason)) write(k);
  }
  if (kept.size) log(`  ${kept.size} haven't changed since they were last ranked`);
  const todo = companies.filter((c) => !kept.has(c.company.id));
  const batches: (typeof companies)[] = [];
  for (let i = 0; i < todo.length; i += 8) batches.push(todo.slice(i, i + 8));
  let done = kept.size;
  const started = Date.now();
  await pool(batches, 1, async (batch) => {
    if (isHosted() && (Date.now() - started) / 1000 > HOSTED_BUDGET_S - 20) return;
    const results = await scoreBatch(p, batch);
    for (const r of results) if (batch.some((c) => c.company.id === r.company_id)) write(r);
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
    const f = db().prepare("SELECT body, to_email, error FROM drafts WHERE id = ?").get(id) as { body: string; to_email: string | null; error: string | null };
    if (needsCheck(f.error)) log(`  ${d.company_name}: the follow-up waits for you. ${f.error}`);
    else if (approve && f.to_email && !/\[ADD:/.test(f.body) && !bouncedAddress(f.to_email)) {
      approved += approveDrafts([id], ["draft"], "auto");
    }
  }
  return { written, approved };
}

export async function createFollowup(parentId: number, { requireAi = false }: { requireAi?: boolean } = {}): Promise<number> {
  const conn = db();
  const parent = conn.prepare("SELECT * FROM drafts WHERE id = ?").get(parentId) as DraftRow | undefined;
  if (!parent) throw new Told("Original email not found");
  if (requireAi && !aiReady()) throw new Told("Gemini isn't connected");
  const company = conn.prepare("SELECT * FROM companies WHERE id = ?").get(parent.company_id) as CompanyRow;
  const p = getProfile();
  const s = getSettings();
  const greet = parent.to_name && !/inbox|\(HN\)/i.test(parent.to_name) ? firstName(parent.to_name) : `${company.name} team`;
  let body: string;
  let by = "template";
  let note: string | null = null;
  if (aiReady()) {
    const out = await draftFollowup(p, s, { subject: parent.subject, body: parent.body, company: company.name, firstName: greet, sentAt: parent.sent_at });
    body = out.body;
    by = writerTag(out.model);
    note = checkNote(out.concerns);
  } else {
    const link = p.github || p.website;
    body = `Hi ${greet},

Following up on my earlier note about engineering roles at ${company.name}.${link ? ` If it helps, you can see my work at ${link}.` : ""}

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
    error: note,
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
  if (!d) throw new Told("Draft not found");
  if (!["draft", "failed"].includes(d.status)) throw new Told("Only drafts waiting for review can be rewritten");
  if (!aiReady()) throw new Told("Connect Gemini in Settings first");
  const p = getProfile();
  const s = getSettings();
  const company = conn.prepare("SELECT * FROM companies WHERE id = ?").get(d.company_id) as CompanyRow;
  let subject = d.subject;
  let body: string;
  let model: string;
  let note: string | null;
  let jobId = d.job_id;
  if (d.kind === "followup") {
    const parent = d.parent_id ? (conn.prepare("SELECT * FROM drafts WHERE id = ?").get(d.parent_id) as DraftRow | undefined) : undefined;
    const greet = d.to_name && !/inbox|\(HN\)/i.test(d.to_name) ? firstName(d.to_name) : `${company.name} team`;
    const out = await draftFollowup(p, s, { subject: parent?.subject ?? d.subject, body: parent?.body ?? "", company: company.name, firstName: greet, sentAt: parent?.sent_at }, { fresh: true });
    body = out.body;
    model = out.model;
    note = checkNote(out.concerns);
  } else {
    let job = d.job_id ? ((conn.prepare("SELECT * FROM jobs WHERE id = ?").get(d.job_id) as JobRow | undefined) ?? null) : null;
    if (!job || !isFreshJob(job)) {
      // the role went old or closed: another recent one at the company, or none (never the stale one)
      job = bestJob(conn.prepare("SELECT * FROM jobs WHERE company_id = ?").all(d.company_id) as JobRow[]);
      jobId = job?.id ?? null;
    }
    const person = d.person_id ? ((conn.prepare("SELECT * FROM people WHERE id = ?").get(d.person_id) as PersonRow | undefined) ?? null) : null;
    const out = await draftEmail(p, s, { company, job, person }, { fresh: true });
    subject = out.subject.trim();
    body = out.body;
    model = out.model;
    note = checkNote(out.concerns);
  }
  const by = writerTag(model);
  // a note about something else (its address, a refusal) stays
  conn
    .prepare(`UPDATE drafts SET subject = ?, body = ?, job_id = ?, generated_by = ?, error = CASE WHEN error IS NULL OR error LIKE '${CHECK_FIRST}%' THEN ? ELSE error END, updated_at = ? WHERE id = ? AND status IN ('draft', 'failed')`)
    .run(subject, body.trim(), jobId, by, note, now(), draftId);
  return { subject, body: body.trim(), generated_by: by, company: company.name };
}

/** What's still to check in a waiting email after you changed it; null when nothing is. */
export function noteAfterEdit(draftId: number): string | null {
  const conn = db();
  const d = conn.prepare("SELECT * FROM drafts WHERE id = ?").get(draftId) as DraftRow | undefined;
  const company = d && (conn.prepare("SELECT * FROM companies WHERE id = ?").get(d.company_id) as CompanyRow | undefined);
  if (!d || !company) return null;
  const parent = d.parent_id ? (conn.prepare("SELECT subject, body FROM drafts WHERE id = ?").get(d.parent_id) as { subject: string; body: string } | undefined) : undefined;
  const job = d.job_id ? (conn.prepare("SELECT * FROM jobs WHERE id = ?").get(d.job_id) as JobRow | undefined) : undefined;
  const person = d.person_id ? (conn.prepare("SELECT * FROM people WHERE id = ?").get(d.person_id) as PersonRow | undefined) : undefined;
  return checkNote(concerns(d, myFacts(getProfile(), getSettings()), { company, job, person, before: parent && `${parent.subject}\n${parent.body}` }));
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
