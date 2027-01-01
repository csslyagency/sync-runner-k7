/**
 * The server actions' code. app/actions.ts wraps every one so it runs as the signed-in person
 * (lib/session.ts withUser); this file is never called from the browser directly.
 */

import { PERSONAL_LABELS, savePersonal, type Personal } from "@/lib/personal";
import { wantedSql } from "./freshness";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { aiReady, analyzeProfile, applyKit, type ApplyKit, inPlainWords, interviewPrep, type InterviewPrep, type LinkedInRewrite, rewriteLinkedIn } from "@/lib/ai";
import { noteAiChange } from "@/lib/ai-usage";
import { ANSWER_LABELS, cachedAi, jobDetail, saveAi, saveAnswers, setJobMark, type ApplyAnswers, type JobMark } from "@/lib/jobs";
import { cachedSenders, checkKey, clearBrevoCache, createSender, refreshBrevo, validateSender } from "@/lib/brevo";
import { getSecret, setSecret } from "@/lib/secrets";
import { removeResumeVersion, saveResumeVersion, VERSION_LABELS, type ResumeChoice } from "@/lib/resume-versions";
import type { Variant } from "@/lib/resume";
import { testAdzuna, testGoogle, testJooble } from "@/lib/ingest/apis";
import { putFile } from "@/lib/files";
import { keywordDemand } from "@/lib/fit";
import { PDF_PAGES, pdfText } from "@/lib/pdftext";
import { uploadMaxMb } from "@/lib/freelance/file-limit";
import { buildTailoredPdf, loadResume, saveResume } from "@/lib/resume";
import { enrichCompanies } from "@/lib/contacts";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { db, now, syncNow, usingTurso } from "@/lib/db";
import { noteResumed, syncDeliveries } from "@/lib/delivery";
import { checkGmail, syncReplies } from "@/lib/gmail";
import { connectGas, disconnectGas, gasToken, syncGoogle } from "@/lib/gas";
import { appsScriptSource } from "@/lib/gas-script";
import { aiScoreTop, createDrafts, createFollowup, nextCompaniesToDraft, noteAfterEdit, tailorDrafts, tailorResumeForDraft, rewriteDraft, rewriteTemplateDrafts } from "@/lib/drafts";
import { refreshStartups } from "@/lib/ingest";
import type { Source } from "@/lib/ingest/names";
import { approveDrafts, cancelScheduled, recallPlanned, startSendQueue, stopSending } from "@/lib/mailer";
import { stopReads } from "@/lib/db-usage";
import { stopForAll } from "@/lib/stop";
import { settleByHand, settleUnsure } from "@/lib/send-state";
import { getProfile, NO_YEARS_LIMIT, saveProfile } from "@/lib/profile";
import { startRun, pool } from "@/lib/runner";
import { wishesFromForm } from "@/lib/wishes";
import { prefsFromForm } from "@/lib/relevance/prefs";
import { getPrefs, savePrefs } from "@/lib/relevance/regular";
import { askToCompare, compareWhatsDue, rescoreAll, sameAsCompared, type Rescored } from "@/lib/score";
import { runScheduledNow, setHourly, setSchedule } from "@/lib/schedule";
import { isHosted } from "@/lib/hosted";
import { DEFAULT_SETTINGS, deleteSetting, getSettings, isWorkAddress, putSetting, saveSettings } from "@/lib/settings";
import type { DraftStatus, EmailStatus, Preferences, Settings } from "@/lib/types";
import { cookies } from "next/headers";
import { AccountError, changePassword, deleteAccount, endSessions, getUser, hasPassword, resetPassword, setAppSetting, setUserRole, setUserStatus, unlinkGoogle, listUsers, tenantOf } from "@/lib/accounts";
import { googleClient, removeGoogleClient, saveGoogleClient } from "@/lib/google-auth";
import {
  addWatched,
  AlertError,
  alertPrefs,
  connectTelegram,
  disconnectTelegram,
  findTelegramChat,
  listWatched,
  readWatched,
  recordBoardChecks,
  removeWatched,
  runJobAlerts,
  saveAlertPrefs,
  sendTelegram,
  telegramStatus,
} from "@/lib/alerts";
import { requestOrigin } from "@/lib/origin";
import { pipelinePrefs, savePipelinePrefs, type PipelinePrefs } from "@/lib/pipeline";
import { resetLinkedInPrefs, saveLinkedInPrefs, textToGroups, type LinkedInPrefs } from "@/lib/linkedin-searches";
import { AUTH_COOKIE, SESSION_DAYS, signSession } from "@/lib/auth";
import { currentTenant, multiUser, runAs } from "@/lib/tenant";
import { saidApplied } from "@/lib/apply-attempts";
import { desk } from "@/lib/extension-desk";
import { disconnectBrowser, newConnectCode, setBrowserGrant, type Grant } from "@/lib/extension-keys";
import { addToApplyToday, setApplyPerDay } from "@/lib/apply-list";
import { confirmSavedAnswer, deleteSavedAnswer, updateSavedAnswer } from "@/lib/saved-answers";
import { forgetSkill, profileVersion, saySkill, sayTotal } from "@/lib/skill-facts";
import { sentenceOf, Told } from "./told";

const refreshAll = () => {
  revalidatePath("/", "layout");
};

/**
 * After a save: nothing at all when it changes none of what jobs are compared by; on the website the comparing
 * goes on after the answer (null), and until it's done nothing is shown or done by the old one; elsewhere at once.
 */
function compareSoon(again = false): Rescored | null {
  const same = again ? null : sameAsCompared();
  if (same) return same;
  if (!isHosted()) return rescoreAll();
  askToCompare();
  const me = currentTenant();
  after(async () => {
    await (me ? runAs(me, compareWhatsDue) : compareWhatsDue()).catch(() => null); // still due then: the next page goes on with it
  });
  return null;
}

// ---------------------------------------------------------------- background runs

/** What a run button gets back: the run to watch, or why it couldn't start. */
export type RunStart = number | { error: string };

/** A run button watches its run, or shows why there is none. (Other buttons throw their sentence: lib/told.ts.) */
async function asRun(start: () => number | Promise<number>): Promise<RunStart> {
  try {
    return await start();
  } catch (err) {
    const sentence = sentenceOf(err);
    if (!sentence) console.error("A run couldn't be started:", err);
    return { error: sentence ?? "It couldn't be started just now. Try again in a minute." };
  }
}

export async function refreshStartupsAction(sources: Source[] = ["hn", "yc", "boards", "ats", "apis"]): Promise<RunStart> {
  return asRun(async () => {
    if (multiUser())
      throw new Told("Jobs are refreshed for every account through the day, and new matches arrive on their own.");
    if (isHosted())
      throw new Told("The full refresh takes about 20 minutes, longer than Vercel allows. It runs on GitHub by itself and fills this same database.");
    if (usingTurso()) {
      // Shared database: run the batched refresh script in the background (same as the daily schedule).
      const conn = db();
      const busy = conn.prepare("SELECT id FROM runs WHERE kind = 'ingest' AND status = 'running' AND julianday(started_at) > julianday('now', '-3 hours')").get();
      if (busy) throw new Told("A refresh is already running.");
      const id = Number((conn.prepare("INSERT INTO runs (kind, status, message, started_at) VALUES ('ingest', 'running', 'Running on this Mac (about 20 min)', ?) RETURNING id").get(now()) as { id: number }).id);
      syncNow();
      const logDir = path.join(process.cwd(), "data", "logs");
      fs.mkdirSync(logDir, { recursive: true });
      const out = fs.openSync(path.join(logDir, "manual-refresh.log"), "a");
      const child = spawn(path.join(process.cwd(), "node_modules", ".bin", "tsx"), ["scripts/ingest.ts", ...sources], {
        cwd: process.cwd(),
        detached: true,
        stdio: ["ignore", out, out],
        env: { ...process.env, FOUNDERLINE_RUN_ID: String(id) },
      });
      child.unref();
      return id;
    }
    return startRun("ingest", (log) => refreshStartups(log, sources));
  });
}

export async function findEmailsAction(companyIds?: number[]): Promise<RunStart> {
  return asRun(async () => {
    return startRun("enrich", async (log) => {
      const n = await enrichCompanies(log, companyIds, isHosted() ? 40 : 400);
      rescoreAll();
      return `${n} founder emails found or guessed`;
    });
  });
}

export async function aiScoreAction(limit = 60): Promise<RunStart> {
  return asRun(async () => {
    return startRun("score", (log) => aiScoreTop(log, limit));
  });
}

function startDrafts(companyIds: number[], useAi = true, auto = false): number {
  if (!companyIds.length) throw new Told("Pick at least one company");
  // On Vercel one run must finish within 5 minutes: about 12 emails with their resumes.
  const ids = isHosted() ? companyIds.slice(0, 12) : companyIds;
  return startRun("draft", async (log) => {
    const msg = await createDrafts(log, ids, { useAi, auto });
    return ids.length < companyIds.length ? `${msg}. Did the first ${ids.length} of ${companyIds.length}; run it again for the rest.` : msg;
  });
}

export async function draftAction(companyIds: number[], useAi = true): Promise<RunStart> {
  return asRun(() => startDrafts(companyIds, useAi));
}

export async function draftTopAction(count = 20): Promise<RunStart> {
  return asRun(async () => {
    if (isHosted()) count = Math.min(count, 12);
    const ids = nextCompaniesToDraft(count);
    if (!ids.length) throw new Told("Every startup with a known email already has a draft. New ones arrive with the next update.");
    return startDrafts(ids, true, true);
  });
}

export async function analyzeProfileAction(): Promise<RunStart> {
  return asRun(async () => {
    if (!aiReady()) throw new Told("Connect Gemini in Settings first.");
    return startRun("analyze", async (log) => {
      const p = getProfile();
      log("Researching your public work…");
      const analysis = await analyzeProfile(p, log);
      saveProfile({ ...p, analysis });
      return "Profile read-out updated";
    });
  });
}

export async function startSendingAction(): Promise<RunStart> {
  return asRun(async () => {
    return startSendQueue();
  });
}

/**
 * The Pause switch. Paused: the autopilot writes, approves and schedules nothing new (your own clicks
 * still work). cancelQueued also takes back every email Brevo is holding for later.
 */
export async function setAutomationAction(paused: boolean, cancelQueued = false): Promise<string> {
  saveSettings({ automation_paused: paused, automation_note: paused ? "paused by you" : "" });
  if (!paused) noteResumed(); // bounces you looked at don't pause it again
  let cancelled = 0;
  let failed = 0;
  if (paused && cancelQueued) {
    const ids = (db().prepare("SELECT id FROM drafts WHERE status = 'scheduled' AND julianday(sent_at) > julianday('now')").all() as { id: number }[]).map((r) => r.id);
    for (const id of ids) {
      try {
        await cancelScheduled(id);
        cancelled++;
      } catch {
        failed++;
      }
    }
  }
  refreshAll();
  if (!paused) return "Autopilot is on";
  return `Autopilot paused${cancelled ? `; ${cancelled} scheduled email${cancelled === 1 ? "" : "s"} cancelled (back in Approved)` : ""}${failed ? `; ${failed} couldn't be cancelled` : ""}`;
}

/** Automatic mode on, not paused: new matches are written, approved and scheduled without you. */
export async function enableAutopilotAction(): Promise<string> {
  saveSettings({ send_mode: "auto", automation_paused: false, automation_note: "" });
  noteResumed();
  refreshAll();
  return "Autopilot is on";
}

/** Asks Brevo now what happened to the emails it sent (bounces go back to review). */
export async function checkDeliveryAction(): Promise<string> {
  try {
    const r = await syncDeliveries({ force: true });
    refreshAll();
    if (!r.checked) return "Nothing due through Brevo in the last 30 days to check.";
    return `Checked ${r.checked} email${r.checked === 1 ? "" : "s"} with Brevo: ${r.changed ? `${r.changed} updated` : "no changes"}${r.bounced.length ? `. Bounced: ${r.bounced.join(", ")} (back in To review)` : ""}.`;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Gmail replies: signs in once with the address and app password you pasted, then saves them (the password encrypted). */
export async function connectGmailAction(_prev: string | null, form: FormData): Promise<string> {
  const address = String(form.get("address") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "").replace(/\s+/g, "");
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(address)) return "Enter the Gmail address your replies go to.";
  if (!/^[a-z]{16}$/i.test(password))
    return "Paste the 16-letter app password Google showed you (spaces don't matter). Your normal Google password won't work here.";
  try {
    await checkGmail(address, password);
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  putSetting("gmail_address", address);
  setSecret("gmail_app_password", password);
  putSetting("reply_error", "");
  let first = "";
  try {
    const r = await syncReplies({ force: true });
    first = r.replies.length
      ? ` Found ${plural(r.replies.length, "reply", "replies")} already: ${r.replies.map((x) => x.company).join(", ")}.`
      : ` No replies yet to your ${plural(r.checked, "sent email", "sent emails")}.`;
  } catch (err) {
    first = ` (The first check didn't finish: ${err instanceof Error ? err.message : err})`;
  }
  refreshAll();
  return `Connected to ${address}.${first}`;
}

/** The Apps Script to paste into script.google.com, with your token in it (shown only to you, signed in). */
export async function gasScriptAction(): Promise<string> {
  return appsScriptSource(gasToken());
}

export async function connectGasAction(_prev: string | null, form: FormData): Promise<string> {
  try {
    const account = await connectGas(String(form.get("url") ?? ""));
    const g = await syncGoogle(undefined, { wait: true });
    refreshAll();
    return `Connected: Google sends as ${account} at each email's planned time.${g.uploaded ? ` ${g.uploaded} planned email${g.uploaded === 1 ? "" : "s"} uploaded.` : ""}`;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export async function disconnectGasAction(): Promise<void> {
  disconnectGas();
  refreshAll();
}

export async function syncGasAction(): Promise<string> {
  try {
    const g = await syncGoogle(undefined, { wait: true });
    refreshAll();
    if (g.busy) return "Another run is handing emails to Google right now. Try again in a minute.";
    return g.note ? `${g.note}. ${g.waiting} waiting at Google.` : `In step: ${g.waiting} waiting at Google.`;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export async function disconnectGmailAction(): Promise<void> {
  setSecret("gmail_app_password", null);
  for (const k of ["gmail_address", "reply_ok_at", "reply_error", "reply_synced_at"]) deleteSetting(k);
  refreshAll();
}

export async function checkRepliesAction(): Promise<string> {
  try {
    const r = await syncReplies({ force: true });
    refreshAll();
    if (!r.checked) return "No sent emails from the last 60 days to check.";
    const found = r.replies.length ? `${plural(r.replies.length, "new reply", "new replies")}: ${r.replies.map((x) => x.company).join(", ")}` : "no new replies";
    return `Checked ${plural(r.checked, "sent email", "sent emails")}: ${found}${r.cancelled ? `; ${plural(r.cancelled, "follow-up", "follow-ups")} called off` : ""}${r.automatic ? `; ${plural(r.automatic, "automatic answer", "automatic answers")} noted` : ""}.`;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export async function cancelScheduledAction(draftId: number): Promise<void> {
  await cancelScheduled(draftId);
  refreshAll();
}

export async function stopSendingAction(): Promise<void> {
  stopSending();
}

// ---------------------------------------------------------------- quick mutations

export async function rescoreAction(): Promise<void> {
  compareSoon(true);
  refreshAll();
}

export async function setCompanyStatusAction(id: number, status: "new" | "shortlisted" | "skipped"): Promise<void> {
  db().prepare("UPDATE companies SET status = ?, updated_at = ? WHERE id = ?").run(status, now(), id);
  // the button already shows it; the page refreshes once after the last tap (components/refresh-soon.ts)
}

export async function setPersonEmailAction(personId: number, email: string, status: EmailStatus = "verified"): Promise<void> {
  const clean = email.trim().toLowerCase();
  db()
    .prepare("UPDATE people SET email = ?, email_status = ?, email_source = ? WHERE id = ?")
    .run(clean || null, clean ? status : "none", clean ? "Entered by you" : null, personId);
  // keep unsent drafts for this person in step
  db().prepare("UPDATE drafts SET to_email = ?, updated_at = ? WHERE person_id = ? AND status IN ('draft','approved','failed')").run(clean || null, now(), personId);
  refreshAll();
}

export async function updateDraftAction(
  id: number,
  patch: { subject?: string; body?: string; to_email?: string; to_name?: string },
): Promise<void> {
  const conn = db();
  const cur = conn.prepare("SELECT status FROM drafts WHERE id = ?").get(id) as { status: DraftStatus } | undefined;
  if (!cur) throw new Told("Draft not found");
  if (!["draft", "approved", "failed", "skipped"].includes(cur.status)) throw new Told("Sent emails can't be edited");
  const changed = conn
    .prepare(
      `UPDATE drafts SET subject = COALESCE(?, subject), body = COALESCE(?, body), to_email = COALESCE(?, to_email),
       to_name = COALESCE(?, to_name), error = NULL, approved_by = CASE WHEN status = 'approved' THEN 'you' ELSE approved_by END, updated_at = ? WHERE id = ? AND status IN ('draft','approved','failed','skipped')`,
    )
    .run(patch.subject ?? null, patch.body ?? null, patch.to_email?.trim().toLowerCase() ?? null, patch.to_name ?? null, now(), id).changes;
  if (!changed) throw new Told("It's just being planned or sent, so it wasn't changed. Cancel it first to edit it.");
  // checked again with your changes, so a waiting one still says what nothing backs up
  const note = cur.status === "draft" ? noteAfterEdit(id) : null;
  if (note) conn.prepare("UPDATE drafts SET error = ? WHERE id = ? AND status = 'draft'").run(note, id);
  refreshAll();
}

const TRANSITIONS: Record<string, DraftStatus[]> = {
  approve: ["draft", "failed", "skipped"],
  unapprove: ["approved"],
  skip: ["draft", "approved", "failed"],
  restore: ["skipped"],
};

export async function bulkDraftAction(ids: number[], action: "approve" | "unapprove" | "skip" | "restore" | "delete"): Promise<number> {
  if (!ids.length) return 0;
  const conn = db();
  const marks = ids.map(() => "?").join(",");
  let changed = 0;
  if (action === "approve") {
    changed = approveDrafts(ids, TRANSITIONS.approve); // with the address each goes from (lib/mailer.ts)
  } else if (action === "delete") {
    changed = conn.prepare(`DELETE FROM drafts WHERE id IN (${marks}) AND status IN ('draft','skipped','failed')`).run(...ids).changes;
  } else {
    const to: DraftStatus = action === "skip" ? "skipped" : "draft";
    const from = TRANSITIONS[action];
    changed = conn
      .prepare(`UPDATE drafts SET status = ?, updated_at = ? WHERE id IN (${marks}) AND status IN (${from.map(() => "?").join(",")})`)
      .run(to, now(), ...ids, ...from).changes;
  }
  refreshAll();
  return changed;
}

/** An email whose hand-over got no answer: you looked, and it did or didn't go out. */
export async function settleSendAction(id: number, went: boolean): Promise<void> {
  settleByHand(id, went);
  refreshAll();
}

/** Looks for emails without an answer in your Gmail's Sent mail, or at Brevo, now. */
export async function lookForSentAction(): Promise<string> {
  const lines: string[] = [];
  const r = await settleUnsure((l) => lines.push(l));
  refreshAll();
  if (!r.went && !r.didnt && !r.unsure) return "Nothing left to look for.";
  const parts = [r.went ? `${r.went} did go out` : "", r.didnt ? `${r.didnt} didn't go out (approve again to send)` : "", r.unsure ? `${r.unsure} still not sure: look in your Sent mail yourself` : ""];
  return `${parts.filter(Boolean).join("; ")}.${lines.some((l) => /couldn't look/i.test(l)) ? ` ${lines.find((l) => /couldn't look/i.test(l))!.trim()}` : ""}`;
}

/** For emails you sent yourself from Gmail. */
export async function markSentAction(id: number): Promise<void> {
  db()
    .prepare("UPDATE drafts SET status = 'sent', sent_at = ?, provider = 'hand', error = NULL, updated_at = ? WHERE id = ? AND status IN ('draft','approved','failed')")
    .run(now(), now(), id);
  refreshAll();
}

export async function setOutcomeAction(id: number, status: "replied" | "interview" | "closed" | "sent"): Promise<void> {
  db().prepare("UPDATE drafts SET status = ?, updated_at = ? WHERE id = ? AND status IN ('sent','replied','interview','closed')").run(status, now(), id);
  refreshAll();
}

export async function tailorDraftAction(draftId: number): Promise<string> {
  const out = await tailorResumeForDraft(draftId);
  refreshAll();
  return `${out.variant} version, ${out.pages} page${out.pages === 1 ? "" : "s"}`;
}

/** One waiting draft, written again with Gemini; returns the new text for the card. */
export async function rewriteDraftAction(draftId: number): Promise<{ subject: string; body: string; generated_by: string }> {
  const { subject, body, generated_by } = await inPlainWords(rewriteDraft(draftId));
  refreshAll();
  return { subject, body, generated_by };
}

export async function rewriteTemplateDraftsAction(): Promise<RunStart> {
  return asRun(async () => {
    return startRun("rewrite", (log) => rewriteTemplateDrafts(log));
  });
}

export async function tailorAllAction(): Promise<RunStart> {
  return asRun(async () => {
    return startRun("tailor", (log) => tailorDrafts(log));
  });
}

export async function followupAction(parentId: number): Promise<number> {
  const id = await createFollowup(parentId);
  refreshAll();
  return id;
}

// ---------------------------------------------------------------- profile + settings

function lines(v: FormDataEntryValue | null): string[] {
  return String(v ?? "")
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

export async function saveProfileAction(form: FormData): Promise<void> {
  const p = getProfile();
  const prefs: Preferences = {
    ...p.preferences, // what this form doesn't hold (what you look for, where, on what terms: Opportunity preferences) stays as it is
    skills: lines(form.get("skills")),
  };
  saveProfile({
    ...p,
    name: String(form.get("name") ?? "").trim(),
    email: String(form.get("email") ?? "").trim(),
    location: String(form.get("location") ?? "").trim(),
    linkedin_url: String(form.get("linkedin_url") ?? "").trim(),
    github: String(form.get("github") ?? "").trim(),
    website: String(form.get("website") ?? "").trim(),
    headline: String(form.get("headline") ?? "").trim(),
    raw_text: String(form.get("raw_text") ?? ""),
    proof_points: String(form.get("proof_points") ?? ""),
    preferences: prefs,
  });
  compareSoon();
  refreshAll();
}

/** Opportunity preferences of Regular Jobs: saved apart from the rest of the profile, then every role is compared again. */
export async function saveWishesAction(_prev: string | null, form: FormData): Promise<string> {
  const r = wishesFromForm(form);
  if ("error" in r) return r.error;
  const more = prefsFromForm(form, getPrefs());
  if ("error" in more) return more.error;
  const p = getProfile();
  const { prefs } = more;
  saveProfile({
    ...p,
    preferences: {
      ...p.preferences,
      wishes: r.wishes,
      // where the rest of ColdDoor reads the same things (what emails say you're open to, the years you go for)
      ...(form.has("mode_match") ? { remote_ok: !r.wishes.modes.length || r.wishes.modes.includes("remote") } : {}),
      ...(form.has("relocate") ? { relocate_ok: prefs.relocate === "sponsored" || prefs.relocate === "ask" } : {}),
      ...(form.has("maxYears") ? { max_years_required: prefs.maxYears ?? NO_YEARS_LIMIT } : {}),
      // the words that used to count against a role are among the ones left out now
      ...(form.has("leaveWords") ? { avoid: [] } : {}),
    },
  });
  savePrefs({ ...prefs, maxYears: null });
  const n = compareSoon();
  refreshAll();
  const notes = [...r.notes, ...more.notes];
  if (!n) return ["Saved. Your jobs are being compared with it now: the lists are back in a few seconds, and you can go on meanwhile.", ...notes].filter(Boolean).join(" ");
  const counts = `${n.for.fit.toLocaleString("en")} for you, ${n.for.review.toLocaleString("en")} to check first, ${n.for.out.toLocaleString("en")} not.`;
  const said = n.companies ? `Saved. Every role was compared again: ${counts}` : `Saved. It doesn't change which roles fit you: ${counts}`;
  return [said, n.waiting ? `${n.waiting.toLocaleString("en")} more are compared with the next update.` : "", ...r.notes, ...more.notes].filter(Boolean).join(" ");
}

/**
 * Saves the settings a form lists in its hidden "_fields" input (unchecked checkboxes become false).
 * What the AI may cost isn't among them: that has its own forms, which ask first (lib/ai-settings.ts).
 */
export async function saveSettingsAction(form: FormData): Promise<void> {
  const fields = String(form.get("_fields") ?? "")
    .split(",")
    .map((f) => f.trim())
    .filter((f) => f in DEFAULT_SETTINGS && !/^(gemini|claude)_|^forms_by_claude$/.test(f)) as (keyof Settings)[];
  const patch: Record<string, unknown> = {};
  for (const key of fields) {
    const def = DEFAULT_SETTINGS[key];
    const raw = form.get(key);
    if (typeof def === "boolean") patch[key] = raw === "on" || raw === "true";
    else if (typeof def === "number") {
      if (raw === null || raw === "") continue;
      const n = Number(raw);
      if (Number.isFinite(n)) patch[key] = n;
    } else if (raw !== null) patch[key] = String(raw).trim();
  }
  if (typeof patch.daily_cap === "number") patch.daily_cap = Math.max(1, Math.min(300, Math.round(patch.daily_cap)));
  if (typeof patch.auto_drafts_per_day === "number") patch.auto_drafts_per_day = Math.max(0, Math.min(300, Math.round(patch.auto_drafts_per_day)));
  for (const k of ["send_window_start", "send_window_end"] as const) if (typeof patch[k] === "number") patch[k] = Math.max(0, Math.min(24, patch[k] as number));
  if (patch.send_mode !== undefined && !["auto", "draft", "dryrun"].includes(String(patch.send_mode))) patch.send_mode = "review";
  if (patch.send_via !== undefined && patch.send_via !== "gmail") patch.send_via = "brevo";
  if (patch.resume_mode !== undefined && !["versions", "tailored", "default"].includes(String(patch.resume_mode))) patch.resume_mode = "versions";
  if (typeof patch.fetch_minutes === "number") patch.fetch_minutes = [20, 30, 60].includes(patch.fetch_minutes) ? patch.fetch_minutes : 20;
  if (patch.send_timing !== undefined && patch.send_timing !== "immediate") patch.send_timing = "smart";
  if (typeof patch.sender_email === "string") {
    patch.sender_email = (patch.sender_email as string).toLowerCase();
    if (patch.sender_email && isWorkAddress(patch.sender_email as string)) throw new Told("That's a blocked (work) address. Use a personal one.");
  }
  saveSettings(patch as Partial<Settings>);
  refreshAll();
}

// ---------------------------------------------------------------- replies

export async function markReplySeenAction(draftId: number, seen: boolean): Promise<void> {
  const { markReplySeen } = await import("@/lib/replies");
  markReplySeen(draftId, seen);
  // the button already shows it; the page refreshes once after the last tap (components/refresh-soon.ts)
}

export async function markAllRepliesSeenAction(): Promise<string> {
  const { markAllRepliesSeen } = await import("@/lib/replies");
  const n = markAllRepliesSeen();
  refreshAll();
  return n ? `${n} marked read` : "Nothing unread";
}

export async function setReplyKindAction(draftId: number, kind: string): Promise<void> {
  const { setReplyKind } = await import("@/lib/replies");
  setReplyKind(draftId, kind as import("@/lib/replies").ReplyKind);
  refreshAll();
}

export async function markInboxJobAction(id: number, status: "applied" | "hidden" | null): Promise<void> {
  const { markInboxJob } = await import("@/lib/linkedin-alerts");
  markInboxJob(id, status === "applied" || status === "hidden" ? status : null);
  refreshAll();
}

export async function connectBrevoAction(_prev: string | null, form: FormData): Promise<string> {
  const key = String(form.get("key") ?? "").trim();
  if (/^xsmtpsib-/.test(key)) return "That's Brevo's SMTP key. Paste an API key instead: SMTP & API → API keys → Generate a new API key (it starts with xkeysib-).";
  if (!/^xkeysib-/.test(key) && key.length < 30) return "Paste the whole API key (it starts with xkeysib-).";
  try {
    const acct = await checkKey(key);
    setSecret("brevo_api_key", key);
    const { senders } = await refreshBrevo();
    const s = getSettings();
    const active = senders.filter((x) => x.active && !isWorkAddress(x.email));
    if (active.length && !active.some((x) => x.email === s.sender_email)) saveSettings({ sender_email: active[0].email, sender_name: s.sender_name || active[0].name });
    refreshAll();
    return `Connected to ${acct.email} (${acct.plan} plan). ${active.length ? `${active.length} verified sender${active.length === 1 ? "" : "s"}.` : "Add a sender below."}`;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export async function disconnectBrevoAction(): Promise<void> {
  setSecret("brevo_api_key", null);
  clearBrevoCache();
  refreshAll();
}

export async function refreshBrevoAction(): Promise<string> {
  try {
    const { account, senders } = await refreshBrevo();
    refreshAll();
    return `Updated: ${account.plan} plan, ${senders.filter((x) => x.active).length} verified senders.`;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export async function addSenderAction(_prev: string | null, form: FormData): Promise<string> {
  const name = String(form.get("name") ?? "").trim();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return "Enter a valid email address.";
  if (isWorkAddress(email)) return "That's a blocked (work) address. Use a personal one.";
  if (!getSecret("brevo_api_key")) return "Connect Brevo first.";
  try {
    if (!cachedSenders().some((x) => x.email === email)) await createSender(name || getSettings().sender_name || email, email);
    await refreshBrevo();
    refreshAll();
    return `Brevo sent a 6-digit code to ${email}. Enter it next to that address below.`;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export async function verifySenderAction(_prev: string | null, form: FormData): Promise<string> {
  const id = Number(form.get("id"));
  const otp = Number(String(form.get("otp") ?? "").replace(/\D/g, ""));
  if (!id || !otp) return "Enter the 6-digit code from the email Brevo sent.";
  try {
    await validateSender(id, otp);
    const { senders } = await refreshBrevo();
    const s = getSettings();
    const verified = senders.find((x) => x.id === id);
    if (verified?.active && !s.sender_email) saveSettings({ sender_email: verified.email });
    refreshAll();
    return verified?.active ? `${verified.email} is verified.` : "Code accepted. Brevo may take a minute to mark it verified.";
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return /400|invalid|expired/i.test(msg) ? "That code didn't work (wrong or expired). Add the sender again for a new code." : msg;
  }
}

export async function setDefaultSenderAction(email: string): Promise<void> {
  if (isWorkAddress(email)) throw new Told("That's a blocked (work) address.");
  const known = cachedSenders().find((x) => x.email === email.toLowerCase());
  saveSettings({ sender_email: email.toLowerCase(), ...(known?.name ? { sender_name: known.name } : {}) });
  refreshAll();
}

export async function setDraftSenderAction(draftId: number, email: string): Promise<void> {
  if (email && isWorkAddress(email)) throw new Told("That's a blocked (work) address.");
  const known = cachedSenders().find((x) => x.email === email.toLowerCase());
  db()
    .prepare("UPDATE drafts SET sender_email = ?, sender_name = ?, updated_at = ? WHERE id = ? AND status IN ('draft','approved','failed','skipped')")
    .run(email ? email.toLowerCase() : null, email ? known?.name ?? null : null, now(), draftId);
  refreshAll();
}

// ---------------------------------------------------------------- profile kit

/** The PDF someone chose and the words in it, or why it can't be used. */
async function chosenPdf(form: FormData): Promise<{ file: File; bytes: Uint8Array; text: string; pages: number } | string> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return "Choose a PDF first.";
  if (file.size > uploadMaxMb() * 1024 * 1024) return `That PDF is over ${uploadMaxMb()} MB. Choose a smaller one.`;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (String.fromCharCode(...bytes.slice(0, 4)) !== "%PDF") return "That file isn't a PDF.";
  let read: Awaited<ReturnType<typeof pdfText>>;
  try {
    read = await pdfText(bytes);
  } catch (e) {
    return /password/i.test(`${(e as Error)?.name} ${(e as Error)?.message}`)
      ? "That PDF is protected by a password. Save a copy without one and choose that."
      : "That PDF couldn't be read; it seems to be damaged. Save it as a PDF again and choose the new one.";
  }
  if (read.pages > PDF_PAGES) return `That PDF has ${read.pages} pages. Choose your own one (up to ${PDF_PAGES}).`;
  if (read.text.length < 200) return "Couldn't read text from that PDF (is it a scanned image?).";
  return { file, bytes, ...read };
}

export async function uploadPdfAction(_prev: string | null, form: FormData): Promise<string> {
  const rawKind = String(form.get("kind") ?? "");
  // A resume version: "version-fullstack", "version-frontend", "version-ai" or "version-backend"
  const version = /^version-(fullstack|frontend|ai|backend)$/.exec(rawKind)?.[1] as Variant | undefined;
  const chosen = await chosenPdf(form);
  if (typeof chosen === "string") return chosen;
  const { file, bytes, text, pages } = chosen;
  if (version) {
    saveResumeVersion(version, bytes, (file.name || `${version}.pdf`).replace(/[^A-Za-z0-9._-]+/g, "_"), pages);
    refreshAll();
    return `${VERSION_LABELS[version]} version saved (${pages} page${pages === 1 ? "" : "s"}). ${VERSION_LABELS[version]} roles now get this file.`;
  }
  const kind = rawKind === "linkedin" ? "linkedin" : "resume";
  // Keep the original filename: it's what a founder sees on the attachment.
  const original = (file.name || `${kind}.pdf`).replace(/[^A-Za-z0-9._-]+/g, "_").replace(/(\.pdf)?$/i, ".pdf");
  const ref = putFile(`${kind}/${original}`, bytes);
  const p = getProfile();
  if (kind === "linkedin") saveProfile({ ...p, linkedin_text: text });
  else {
    saveProfile({ ...p, resume_text: text });
    saveSettings({ resume_path: ref });
    putSetting("resume_filename", original);
  }
  refreshAll();
  return kind === "linkedin"
    ? `LinkedIn PDF read: ${pages} page${pages === 1 ? "" : "s"}, ${text.length.toLocaleString()} characters. The fit report now compares it with your resume.`
    : `Resume read: ${pages} page${pages === 1 ? "" : "s"}. It's now the default attachment. Tailored versions still use your resume data below; update that if your experience changed.`;
}

export async function saveResumeJsonAction(_prev: string | null, form: FormData): Promise<string> {
  try {
    saveResume(String(form.get("json") ?? ""));
    refreshAll();
    return "Saved. New tailored resumes use this.";
  } catch (err) {
    return `Not saved: ${err instanceof Error ? err.message : err}`;
  }
}

/** Builds a tailored resume for one live opening (default: your best match) so you can see what changes. */
export async function previewTailoredAction(jobId?: number): Promise<{ name: string; variant: string; company: string; title: string }> {
  const conn = db();
  const job = (
    jobId
      ? conn.prepare("SELECT j.*, c.name AS company, c.one_liner FROM jobs j JOIN companies c ON c.id = j.company_id WHERE j.id = ?").get(jobId)
      : conn
          .prepare(
            `SELECT j.*, c.name AS company, c.one_liner FROM jobs j JOIN companies c ON c.id = j.company_id WHERE j.closed_at IS NULL AND ${wantedSql("j")} AND c.status != 'skipped' ORDER BY COALESCE(c.ai_score, c.best_score) DESC, j.rule_score DESC LIMIT 1`,
          )
          .get()
  ) as { id: number; title: string; text: string; company: string; one_liner: string | null } | undefined;
  if (!job) throw new Told("No live openings yet");
  const name = `preview-job-${job.id}`;
  const out = await buildTailoredPdf({ title: job.title ?? "", text: job.text ?? "", about: job.one_liner ?? "" }, name);
  return { name, variant: out.variant, company: job.company, title: job.title ?? "" };
}

export async function rewriteLinkedInAction(): Promise<LinkedInRewrite> {
  if (!aiReady()) throw new Told("Connect Gemini in Settings first.");
  const demand = keywordDemand().rows.filter((r) => r.onResume).slice(0, 15).map((r) => r.keyword);
  return inPlainWords(rewriteLinkedIn(getProfile(), loadResume(), demand));
}

export async function setScheduleAction(form: FormData): Promise<void> {
  if (isHosted()) throw new Told("The daily schedule lives on your Mac (Settings there).");
  const on = form.get("on") === "1";
  await setSchedule(on, String(form.get("time") || "07:30"));
  refreshAll();
}

export async function setHourlyAction(form: FormData): Promise<void> {
  if (isHosted()) throw new Told("The hourly refresh lives on your Mac (Settings there).");
  await setHourly(form.get("on") === "1");
  refreshAll();
}

export async function runScheduledNowAction(): Promise<void> {
  if (isHosted()) throw new Told("Start the refresh from your Mac.");
  await runScheduledNow();
  refreshAll();
}

// ---------------------------------------------------------------- Jobs page

export async function setJobMarkAction(jobId: number, status: JobMark | null): Promise<void> {
  setJobMark(jobId, status);
  if (status && status !== "saved" && status !== "hidden") saidApplied(jobId);
  // the button already shows it; the page refreshes once after the last tap (components/refresh-soon.ts)
}

export async function applyKitAction(jobId: number, fresh = false): Promise<{ kit: ApplyKit; model: string | null }> {
  const cached = fresh ? null : cachedAi(jobId, "kit");
  if (cached) return { kit: JSON.parse(cached.content) as ApplyKit, model: cached.model };
  if (!aiReady()) throw new Told("Connect Gemini in Settings first (free key from Google AI Studio).");
  const j = jobDetail(jobId);
  if (!j) throw new Told("Job not found");
  const version = profileVersion();
  const { kit, model } = await inPlainWords(applyKit(getProfile(), getSettings(), j));
  saveAi(jobId, "kit", JSON.stringify(kit), model, version);
  return { kit, model };
}

export async function interviewPrepAction(jobId: number, fresh = false): Promise<{ prep: InterviewPrep; model: string | null }> {
  const cached = fresh ? null : cachedAi(jobId, "prep");
  if (cached) return { prep: JSON.parse(cached.content) as InterviewPrep, model: cached.model };
  if (!aiReady()) throw new Told("Connect Gemini in Settings first (free key from Google AI Studio).");
  const j = jobDetail(jobId);
  if (!j) throw new Told("Job not found");
  const version = profileVersion();
  const { prep, model } = await inPlainWords(interviewPrep(getProfile(), j));
  saveAi(jobId, "prep", JSON.stringify(prep), model, version);
  return { prep, model };
}

/** The Dashboard's switches for the extension: submit by itself, choose for me, Claude answers, apply every day. */
export async function setAutoApplyAction(submit: boolean, consent: boolean, more: { claude?: boolean; daily?: boolean; hour?: number } = {}): Promise<void> {
  if (more.claude !== undefined && more.claude !== getSettings().forms_by_claude)
    noteAiChange(more.claude ? "Claude: answers application forms first (paid by use, within its limits)" : "Claude: no longer first for application forms");
  saveSettings({
    auto_submit: submit === true,
    auto_consent: consent === true,
    ...(more.claude !== undefined ? { forms_by_claude: more.claude === true } : {}),
    ...(more.daily !== undefined ? { apply_daily: more.daily === true } : {}),
    ...(Number.isInteger(more.hour) && more.hour! >= 0 && more.hour! <= 23 ? { apply_daily_hour: more.hour } : {}),
  });
  refreshAll();
}

export async function updateSavedAnswerAction(id: number, value: string): Promise<void> {
  updateSavedAnswer(Number(id), String(value), profileVersion());
  refreshAll();
}

/** "Still right": the answer is filled in again. */
export async function confirmSavedAnswerAction(id: number): Promise<void> {
  confirmSavedAnswer(Number(id), profileVersion());
  refreshAll();
}

/** How long you've used a skill, in your own word: it goes before the résumé's dates. months null: you don't have it. Returns what's wrong, or null. */
export async function saySkillAction(skill: string, months: number | null, basis: "work" | "own" | null = null): Promise<string | null> {
  const n = months === null ? null : Number(months);
  if (n !== null && !(Number.isFinite(n) && n > 0 && n <= 720)) return "Type the time as years and months, for example 2 and 6.";
  if (!saySkill(String(skill), { months: n, basis: basis === "work" || basis === "own" ? basis : null, source: "profile" })) return "Type the name of a skill, for example Java.";
  refreshAll();
  return null;
}

/** Your experience in all, in months; null: back to what the dates say. Returns what's wrong, or null. */
export async function sayTotalAction(months: number | null): Promise<string | null> {
  const n = months === null ? null : Number(months);
  if (n !== null && !(Number.isFinite(n) && n > 0 && n <= 720)) return "Type the time as years and months, for example 2 and 6.";
  sayTotal(n);
  refreshAll();
  return null;
}

/** Back to what your résumé's dates say. */
export async function forgetSkillAction(skill: string): Promise<void> {
  forgetSkill(String(skill));
  refreshAll();
}

/** You looked whether an application arrived: it counts as applied, or it can be sent again. */
export async function settleAttemptAction(jobId: number, arrived: boolean): Promise<void> {
  const d = desk();
  if (!d.job(Number(jobId))) throw new Told("That job isn't here any more.");
  d.byHand(Number(jobId), arrived === true);
  refreshAll();
}

export async function deleteSavedAnswerAction(id: number): Promise<void> {
  deleteSavedAnswer(Number(id));
  refreshAll();
}

export async function saveAnswersAction(_prev: string | null, form: FormData): Promise<string> {
  const a = Object.fromEntries(Object.keys(ANSWER_LABELS).map((k) => [k, String(form.get(k) ?? "").trim().slice(0, 600)])) as unknown as ApplyAnswers;
  saveAnswers(a);
  refreshAll();
  return "Saved. Every job's apply kit now shows these, ready to copy.";
}

/** Your date of birth, gender and addresses, for forms that ask (lib/personal.ts). */
export async function savePersonalAction(_prev: string | null, form: FormData): Promise<string> {
  const wrong = savePersonal(Object.fromEntries((Object.keys(PERSONAL_LABELS) as (keyof Personal)[]).map((k) => [k, String(form.get(k) ?? "")])));
  if (wrong) return wrong;
  refreshAll();
  return "Saved. The extension fills these where a form asks for them.";
}

// ---------------------------------------------------------------- more job sources (optional free keys)

export async function saveSourceKeysAction(_prev: string | null, form: FormData): Promise<string> {
  const which = String(form.get("which") ?? "");
  if (which === "adzuna") {
    const id = String(form.get("app_id") ?? "").trim();
    const key = String(form.get("app_key") ?? "").trim();
    if (!id || !key) return "Paste both the Application ID and the Application Key.";
    if (!(await testAdzuna(id, key))) return "Adzuna didn't accept those. Copy them again from developer.adzuna.com.";
    setSecret("adzuna_app_id", id);
    setSecret("adzuna_app_key", key);
    refreshAll();
    return "Adzuna connected. New India roles arrive with the next update.";
  }
  if (which === "jooble") {
    const key = String(form.get("api_key") ?? "").trim();
    if (key.length < 10) return "Paste the whole key from Jooble's email.";
    if (!(await testJooble(key))) return "Jooble didn't accept that key.";
    setSecret("jooble_api_key", key);
    refreshAll();
    return "Jooble connected. New India roles arrive with the next update.";
  }
  if (which === "jsearch") {
    const key = String(form.get("api_key") ?? "").trim();
    if (key.length < 20) return "Paste the whole X-RapidAPI-Key from RapidAPI.";
    const wrong = await testGoogle(key);
    if (wrong) return wrong;
    setSecret("jsearch_api_key", key);
    refreshAll();
    return "Google for Jobs connected. New roles arrive with the next update, twice a day.";
  }
  return "Unknown source";
}

export async function removeSourceKeyAction(which: "adzuna" | "jooble" | "jsearch"): Promise<void> {
  const conn = db();
  if (which === "adzuna") {
    setSecret("adzuna_app_id", null);
    setSecret("adzuna_app_key", null);
    // Adzuna's terms: remove its data when access ends.
    conn.prepare("UPDATE drafts SET job_id = NULL WHERE job_id IN (SELECT id FROM jobs WHERE source = 'adzuna')").run();
    conn.prepare("DELETE FROM job_marks WHERE job_id IN (SELECT id FROM jobs WHERE source = 'adzuna')").run();
    conn.prepare("DELETE FROM job_ai WHERE job_id IN (SELECT id FROM jobs WHERE source = 'adzuna')").run();
    conn.prepare("DELETE FROM jobs WHERE source = 'adzuna'").run();
  } else {
    setSecret(which === "jsearch" ? "jsearch_api_key" : "jooble_api_key", null);
    conn.prepare("UPDATE jobs SET closed_at = ? WHERE source = ? AND closed_at IS NULL").run(now(), which === "jsearch" ? "jsearch" : "jooble");
  }
  refreshAll();
}

// ---------------------------------------------------------------- resume versions

export async function setDraftResumeAction(draftId: number, choice: ResumeChoice): Promise<void> {
  const ok = ["auto", "fullstack", "frontend", "ai", "backend", "tailored", "default", "none"];
  if (!ok.includes(choice)) throw new Told("Unknown resume choice");
  db()
    .prepare("UPDATE drafts SET resume_variant = ?, updated_at = ? WHERE id = ? AND status IN ('draft','approved','failed','skipped')")
    .run(choice === "auto" ? null : choice, now(), draftId);
  refreshAll();
}

export async function removeResumeVersionAction(v: Variant): Promise<void> {
  removeResumeVersion(v);
  refreshAll();
}


// ---------------------------------------------------------------- accounts (owner's tools, your password)

function assertAdmin() {
  const t = currentTenant();
  if (!t || t.role !== "admin") throw new Told("Only the owner can do that.");
  return t;
}

export async function setSeatLimitAction(_prev: string | null, form: FormData): Promise<string> {
  assertAdmin();
  const n = Math.round(Number(form.get("seats")));
  if (!(n >= 1 && n <= 100)) return "Pick a number from 1 to 100.";
  setAppSetting("seat_limit", String(n));
  refreshAll();
  return `Seat limit is now ${n}.`;
}

export async function setSignupsAction(open: boolean): Promise<string> {
  assertAdmin();
  setAppSetting("signups", open ? "open" : "closed");
  refreshAll();
  return open ? "Sign-ups are open." : "Sign-ups are closed.";
}

/** Nothing in the background reads the databases any more, or again (lib/db-usage.ts). Pages and planned emails go on. */
export async function stopReadsAction(on: boolean): Promise<string> {
  assertAdmin();
  stopReads(on === true);
  refreshAll();
  return on === true ? "Stopped. No new jobs are looked for until you switch it on again." : "On again: the next run looks for jobs.";
}

/**
 * The emergency stop (lib/stop.ts). On: no run writes, plans or sends anything for anyone, and
 * emails that wait at Google or Brevo are taken back at once, account by account.
 */
export async function stopForAllAction(on: boolean): Promise<string> {
  assertAdmin();
  stopForAll(on === true);
  if (on !== true) {
    refreshAll();
    return "Everything goes on. Waiting emails get new times with the next run.";
  }
  let back = 0;
  let trouble = 0;
  await pool(listUsers().filter((u) => u.status === "active"), 3, async (u) => {
    try {
      const r = await runAs(tenantOf(u), () => recallPlanned());
      back += r.back;
      trouble += r.failed ? 1 : 0;
    } catch {
      trouble++; // that account's next run takes its emails back
    }
  });
  refreshAll();
  return `Stopped.${back ? ` ${back} planned email${back === 1 ? "" : "s"} taken back.` : ""}${trouble ? ` ${trouble} account${trouble === 1 ? "" : "s"} couldn't be asked just now; the next run takes care of ${trouble === 1 ? "it" : "them"}.` : ""}`;
}

export async function resetPasswordAction(userId: number): Promise<string> {
  const me = assertAdmin();
  if (userId === me.userId) return "Change your own password on the Account page.";
  const temp = resetPassword(userId);
  refreshAll();
  return `Temporary password: ${temp} (pass it on privately; they can change it under Account after signing in).`;
}

export async function setUserStatusAction(userId: number, status: "active" | "disabled"): Promise<string> {
  const me = assertAdmin();
  if (userId === me.userId) return "You can't switch off your own account.";
  setUserStatus(userId, status);
  refreshAll();
  return status === "active" ? "Account switched on." : "Account switched off; they're signed out everywhere.";
}

export async function setUserRoleAction(userId: number, role: "admin" | "member"): Promise<string> {
  const me = assertAdmin();
  if (userId === me.userId) return "You can't change your own role.";
  setUserRole(userId, role);
  refreshAll();
  return role === "admin" ? "Now an owner too." : "Now a member.";
}

export async function deleteUserAction(userId: number): Promise<string> {
  const me = assertAdmin();
  if (userId === me.userId) return "You can't delete your own account here.";
  try {
    await deleteAccount(userId);
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  refreshAll();
  return "Account and its database deleted.";
}

export async function changeMyPasswordAction(_prev: string | null, form: FormData): Promise<string> {
  const me = currentTenant();
  if (!me) return "Sign in first.";
  try {
    changePassword(me.userId, String(form.get("current") ?? ""), String(form.get("next") ?? ""));
  } catch (err) {
    return err instanceof AccountError ? err.message : String(err);
  }
  await stayIn(me.userId);
  return "Password changed. Your other devices are signed out.";
}

/** Every other sign-in has just ended: this browser gets a fresh one. */
async function stayIn(userId: number): Promise<void> {
  const u = getUser(userId);
  if (!u) return;
  (await cookies()).set(AUTH_COOKIE, await signSession(u.id, u.session_version), {
    httpOnly: true,
    secure: Boolean(process.env.VERCEL),
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * SESSION_DAYS,
  });
}

/** "Sign out everywhere else": a lost phone, a shared computer. The password and the browser extension stay as they are. */
export async function signOutOthersAction(): Promise<string> {
  const me = currentTenant();
  if (!me) return "Sign in first.";
  endSessions(me.userId);
  await stayIn(me.userId);
  return "Signed out everywhere except here.";
}

// ---------------------------------------------------------------- Sign in with Google

const GOOGLE_IN_ENV = "Google sign-in is set in the server's environment (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET): change it there.";

export async function saveGoogleClientAction(_prev: string | null, form: FormData): Promise<string> {
  assertAdmin();
  if (googleClient()?.source === "environment") return GOOGLE_IN_ENV;
  try {
    const message = await saveGoogleClient(String(form.get("client_id") ?? ""), String(form.get("client_secret") ?? ""), await requestOrigin());
    refreshAll();
    return message;
  } catch (err) {
    return err instanceof AccountError ? err.message : String(err);
  }
}

export async function removeGoogleClientAction(): Promise<string> {
  assertAdmin();
  if (googleClient()?.source === "environment") return GOOGLE_IN_ENV;
  removeGoogleClient();
  refreshAll();
  return "Google sign-in is off. Anyone who only used Google can still get in with Forgot password.";
}

export async function unlinkMyGoogleAction(): Promise<string> {
  const me = currentTenant();
  if (!me) return "Sign in first.";
  const u = getUser(me.userId);
  if (!u?.google_sub) return "Google isn't connected.";
  if (!hasPassword(u)) return "Set a password first (above), so you can still sign in without Google.";
  unlinkGoogle(u.id);
  refreshAll();
  return "Google disconnected. Sign in with your email and password from now on.";
}

// ---------------------------------------------------------------- latest jobs first

export async function savePipelineAction(_prev: string | null, form: FormData): Promise<string> {
  const cur = pipelinePrefs();
  const num = (k: string, lo: number, hi: number, fallback: number) => {
    const raw = String(form.get(k) ?? "").trim();
    const n = Number(raw);
    return raw !== "" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
  };
  const tiers = [0, 1, 2, 3, 4].map((i) => num(`tier${i}`, 1, 720, cur.tiers[i]));
  if (tiers.some((t, i) => i > 0 && t <= tiers[i - 1])) return "Each band must end later than the one before it (for example 1, 6, 24, 48, 72).";
  const next: PipelinePrefs = {
    tiers: tiers as PipelinePrefs["tiers"],
    maxAgeHours: num("maxAgeHours", 0, 2160, cur.maxAgeHours),
    verifyEmails: form.get("verifyEmails") === "on",
    minConfidence: num("minConfidence", 0, 100, cur.minConfidence),
    listBy: form.get("listBy") === "match" ? "match" : form.has("listBy") ? "new" : cur.listBy,
  };
  savePipelinePrefs(next);
  const days = num("jobMaxAgeDays", 0, 365, getSettings().job_max_age_days);
  saveSettings({ job_max_age_days: days });
  refreshAll();
  const hidden = days ? ` Jobs posted more than ${days} day${days === 1 ? "" : "s"} ago are hidden.` : " Jobs of every age are shown.";
  return (next.maxAgeHours
    ? `Saved. Only roles posted in the last ${next.maxAgeHours} hours are written about and sent; newest first.`
    : "Saved. Newest roles go first; the standard age rule applies.") + hidden;
}

export async function saveLinkedInSearchesAction(_prev: string | null, form: FormData): Promise<string> {
  if (form.get("reset")) {
    resetLinkedInPrefs();
    refreshAll();
    return "Saved: back to the suggested lists.";
  }
  const groups = textToGroups(String(form.get("groups") ?? "").slice(0, 5000));
  if (!groups.length) return "Add at least one role (for example “Frontend: React Developer, UI Engineer”).";
  const list = (k: string, max: number) =>
    String(form.get(k) ?? "")
      .split(",")
      .map((w) => w.trim().replace(/"/g, "").slice(0, 60))
      .filter(Boolean)
      .slice(0, max);
  const posted = String(form.get("posted") ?? "past-24h");
  const next: LinkedInPrefs = {
    groups,
    phrases: list("phrases", 25),
    location: String(form.get("location") ?? "").trim().slice(0, 60),
    postPlaces: list("postPlaces", 15).join(", "),
    stack: list("stack", 15).join(", "),
    posted: (["past-24h", "past-week", "past-month"].includes(posted) ? posted : "past-24h") as LinkedInPrefs["posted"],
    workplace: form.getAll("workplace").map(String).filter((w): w is LinkedInPrefs["workplace"][number] => ["onsite", "remote", "hybrid"].includes(w)),
    experience: form.getAll("experience").map(String).filter((e): e is LinkedInPrefs["experience"][number] => ["internship", "entry", "associate", "mid"].includes(e)),
  };
  saveLinkedInPrefs(next);
  refreshAll();
  return `Saved: ${groups.reduce((n, g) => n + g.roles.length, 0)} roles in ${groups.length} groups.`;
}

// ---------------------------------------------------------------- job alerts (Telegram)

const alertMessage = (err: unknown) => (err instanceof AlertError ? err.message : err instanceof Error ? err.message : String(err));

export async function connectTelegramAction(_prev: string | null, form: FormData): Promise<string> {
  try {
    const message = await connectTelegram(String(form.get("token") ?? ""));
    refreshAll();
    return message;
  } catch (err) {
    return alertMessage(err);
  }
}

export async function findTelegramChatAction(): Promise<string> {
  try {
    const chat = await findTelegramChat();
    refreshAll();
    return chat ? "Found your chat: a test alert is on its way to Telegram." : `No message yet. Open @${telegramStatus().bot ?? "your bot"} in Telegram, send it "hi", then try again.`;
  } catch (err) {
    return alertMessage(err);
  }
}

export async function testTelegramAction(): Promise<string> {
  try {
    await sendTelegram("🔔 A test from ColdDoor: job alerts will arrive here.");
    return "Sent: check Telegram.";
  } catch (err) {
    return alertMessage(err);
  }
}

export async function disconnectTelegramAction(): Promise<string> {
  disconnectTelegram();
  refreshAll();
  return "Telegram disconnected. No alerts are sent until you connect it again.";
}

export async function saveAlertPrefsAction(_prev: string | null, form: FormData): Promise<string> {
  const num = (k: string, lo: number, hi: number, fallback: number) => {
    const n = Number(form.get(k));
    return Number.isFinite(n) && String(form.get(k) ?? "").trim() !== "" ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
  };
  const p = alertPrefs();
  const text = (k: string) => String(form.get(k) ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
  const next = {
    ...p,
    on: form.get("on") === "on",
    watched: form.get("watched") === "on",
    everywhere: form.get("everywhere") === "on",
    include: text("include"),
    exclude: text("exclude"),
    skipJunior: form.get("skipJunior") === "on",
    skipSenior: form.get("skipSenior") === "on",
    places: text("places"),
    minYears: num("minYears", 0, 30, p.minYears),
    maxYears: num("maxYears", 0, 40, p.maxYears),
    allowUnknown: form.get("allowUnknown") === "on",
    backfill: form.get("backfill") === "on",
    perRun: num("perRun", 1, 50, p.perRun),
  };
  if (next.maxYears < next.minYears) return "The most years can't be lower than the fewest.";
  saveAlertPrefs(next);
  refreshAll();
  return next.on ? "Saved. New matches are sent with the next check." : "Saved. Alerts are paused.";
}

export async function addWatchAction(_prev: string | null, form: FormData): Promise<string> {
  try {
    const message = await addWatched(String(form.get("company") ?? "").slice(0, 300));
    refreshAll();
    return message;
  } catch (err) {
    return alertMessage(err);
  }
}

export async function removeWatchAction(id: number): Promise<string> {
  removeWatched(id);
  refreshAll();
  return "Removed.";
}

/** Reads the companies you watch now and sends what matches (each scheduled run does the same). */
export async function checkAlertsNowAction(): Promise<string> {
  try {
    const boards = listWatched();
    const results = await readWatched(boards, () => {}, { budgetMs: 45_000 });
    recordBoardChecks(results);
    const r = await runJobAlerts();
    refreshAll();
    const read = boards.length ? `${results.size} of ${boards.length} watched boards read. ` : "";
    if (!telegramStatus().connected) return `${read}Connect Telegram to get alerts.`;
    return `${read}${r.note || "Nothing new that matches your filters."}`;
  } catch (err) {
    return alertMessage(err);
  }
}

// ---------------------------------------------------------------- browser extension and today's apply list

/** A code the extension in this browser swaps for its own key: for what you ticked, once, within ten minutes. */
export async function connectExtensionAction(grant: Grant): Promise<{ code: string } | { error: string }> {
  try {
    return { code: newConnectCode({ permissions: grant.permissions, workspaces: grant.workspaces.map(Number) }) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** What a connected browser may do from now on. Returns what's wrong, or null. */
export async function setBrowserGrantAction(id: string, grant: Grant): Promise<string | null> {
  try {
    if (!setBrowserGrant(String(id), { permissions: grant.permissions, workspaces: grant.workspaces.map(Number) })) return "That browser isn't connected any more.";
  } catch (e) {
    return (e as Error).message;
  }
  refreshAll();
  return null;
}

/** Disconnects one browser, or all of them: their keys stop working at once. */
export async function disconnectBrowserAction(id?: string): Promise<void> {
  disconnectBrowser(id === undefined ? undefined : String(id));
  refreshAll();
}

export async function setApplyPerDayAction(_prev: string | null, form: FormData): Promise<string> {
  const n = Number(form.get("apply_per_day"));
  if (!Number.isFinite(n) || n < 0 || n > 40) return "Pick a number from 0 to 40.";
  setApplyPerDay(n);
  refreshAll();
  return n === 0 ? "Saved. The Dashboard won't suggest roles to apply to." : `Saved. Tomorrow's list has ${Math.round(n)} roles.`;
}

export async function addToApplyTodayAction(n = 5): Promise<number> {
  const added = addToApplyToday(n);
  refreshAll();
  return added;
}
