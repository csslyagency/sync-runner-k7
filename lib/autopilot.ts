import { gmailLimitUntil } from "./gmail-limit";
import { HOSTED_BUDGET_S, isHosted } from "./hosted";
import { aiReady } from "./ai";
import { autoApprove, createDraftsDetailed, createDueFollowups, dueFollowups, firstDraftsToday, nextCompanies } from "./drafts";
import { gmailReady, linkedInAlertEmails, syncReplies } from "./gmail";
import { parseLinkedInAlert, saveAlertJobs } from "./linkedin-alerts";
import { gasReady, syncGoogle } from "./gas";
import { syncDeliveries } from "./delivery";
import { lastLook, recallPlanned, scheduleApproved, sendBlockers, sendDueGmail, sendingProvider } from "./mailer";
import type { RunLogger } from "./runner";
import { noteDay } from "./send-days";
import { settleUnsure } from "./send-state";
import { getSettings, putSetting, setting } from "./settings";
import { stoppedForAll } from "./stop";

/**
 * The run after each refresh (on your Mac):
 * 0. Gmail is read for replies (also while paused): a thread with an answer is marked Replied
 *    and its follow-ups are called off, even ones already scheduled. Emails the last run handed over
 *    without getting an answer are looked for in Sent mail (lib/send-state.ts), never sent again.
 * 1. Gemini writes up to "new emails each morning" for your best new matches.
 * 2. Follow-ups: first emails with no reply after N days get one short follow-up, but only
 *    when Gmail was read just now, so nobody who answered gets one.
 * 3. Automatic mode: the safe ones are approved (addresses founders published; no gaps to fill)
 *    and everything approved is scheduled through Brevo into the founders' working hours.
 * In review mode it stops after writing, so drafts are waiting when you open the app.
 */
export async function runAutopilot(log: RunLogger): Promise<string> {
  // on Vercel a run has 5 minutes: leave the last one for planning and handing emails to Google
  const until = isHosted() ? Date.now() + (HOSTED_BUDGET_S - 60) * 1000 : undefined;
  const replies = await checkReplies(log);
  await settleUnsure(log);
  const alerts = await linkedInAlerts(log);
  if (stoppedForAll()) {
    // ColdDoor's owner pressed the emergency stop (Admin): what's planned comes back, and nothing new goes
    const r = await recallPlanned(log);
    if (gasReady()) await syncGoogle(log, { wait: true }); // what Google sent before it heard of it is written down
    noteDay({ runs: 1, paused: 1 });
    return `Paused (everything automatic is stopped by ColdDoor's owner): nothing written or scheduled${r.back ? `; ${r.back} planned ones taken back` : ""}${replies.note ? `; ${replies.note}` : ""}`;
  }
  let s = getSettings(); // read after the Gmail check: a run of bounces there pauses everything
  if (s.automation_paused) {
    await lastLook(log); // what was planned before still goes, unless its role has closed or stopped being yours
    noteDay({ runs: 1, paused: 1 });
    return `Paused (${s.automation_note || "by you"}): nothing written or scheduled${replies.note ? `; ${replies.note}` : ""}`;
  }
  if (!aiReady()) {
    await lastLook(log);
    noteDay({ runs: 1, ai_stopped: 1 });
    return "Gemini isn't connected, so no emails were written";
  }
  const auto = s.send_mode === "auto";
  const dry = s.send_mode === "dryrun"; // everything automatic mode would do, except approving and sending
  // what Brevo knows first: a run of bounces pauses everything before anything new goes out
  if (auto && sendingProvider() === "brevo") {
    try {
      const d = await syncDeliveries({ force: true });
      if (d.bounced.length) log(`Bounced since the last check: ${d.bounced.join(", ")} (back in To review)`);
    } catch (err) {
      log(`Couldn't check delivery with Brevo: ${err instanceof Error ? err.message : err}`);
    }
    s = getSettings();
    if (s.automation_paused) return `${s.automation_note}`;
  }
  // the daily number counts everything written today, so hourly runs don't add up
  const want = Math.max(0, Math.min(300, s.auto_drafts_per_day) - firstDraftsToday());
  let message = want > 0 ? "No new matches to write to" : "Today's emails are already written";
  let newIds: number[] = [];
  if (want > 0) {
    const next = nextCompanies(want, { sendableOnly: auto || dry });
    if (next.forYou) log(`${next.forYou} good match${next.forYou === 1 ? "" : "es"} left for you: the post asks applicants for something`);
    let made = { waiting: 0, stopped: false };
    if (next.ids.length) {
      log(`Writing ${next.ids.length} new email${next.ids.length === 1 ? "" : "s"} with Gemini…`);
      const r = await createDraftsDetailed(log, next.ids, { requireAi: auto || dry, auto: true });
      ({ message, ids: newIds } = r);
      made = r;
    }
    noteDay({ runs: 1, no_match: next.ids.length ? 0 : 1, ai_waiting: made.waiting, ai_stopped: made.stopped ? 1 : 0, for_you: next.forYou });
  } else noteDay({ runs: 1, full_runs: 1 });
  const follow = await followUps(log, replies.ok, auto, until);
  const parts = [message, follow, replies.note, alerts].filter(Boolean);
  if (dry) {
    const would = await autoApprove(newIds, log, { dryRun: true });
    return `${parts.join("; ")}; dry run: ${would.length} would be approved and sent, newest roles first (nothing was sent)`;
  }
  if (!auto) {
    // review mode: nothing new is approved, but emails you scheduled yourself still go out from Gmail
    // (draft-only mode: lib/gas.ts and lib/mailer.ts send nothing)
    const g = gasReady() ? await syncGoogle(log, { wait: true }) : await sendDueGmail(log);
    return `${[...parts, g.note].filter(Boolean).join("; ")} (new ones wait for your review)`;
  }
  if (stoppedForAll()) return `${parts.join("; ")}; stopped by ColdDoor's owner, so nothing was approved or planned`;
  const approved = await autoApprove(newIds, log);
  const provider = sendingProvider();
  if (provider !== "brevo" && provider !== "gmail")
    return `${parts.join("; ")}; ${approved.length} approved (connect ${s.send_via === "gmail" ? "Gmail" : "Brevo"} in Settings to send them)`;
  const blockers = sendBlockers();
  if (blockers.length) return `${parts.join("; ")}; ${approved.length} approved but not scheduled: ${blockers[0]}`;
  let scheduled = await scheduleApproved(log);
  if (provider === "gmail" && gasReady()) {
    // Google sends at the planned times (the Mac can be closed): upload the next days now
    const g = await syncGoogle(log, { wait: true });
    if (g.replanned) {
      scheduled = await scheduleApproved(log); // the ones that ran late get a new time…
      const again = await syncGoogle(log, { wait: true }); // …and go to Google too
      if (again.note) parts.push(again.note);
    }
    if (g.note) parts.push(g.note);
  } else if (provider === "gmail") {
    const g = await sendDueGmail(log);
    if (g.replanned) scheduled = await scheduleApproved(log); // the ones that missed their hours get a new time
    if (g.note) parts.push(g.note);
  }
  return `${parts.join("; ")}; ${approved.length} approved automatically; ${scheduled}`;
}

/** Step 0: Gmail, read-only. `ok` only when it was actually read in this run. */
async function checkReplies(log: RunLogger): Promise<{ ok: boolean; note: string }> {
  if (!gmailReady()) return { ok: false, note: "" };
  try {
    const r = await syncReplies({ force: true });
    if (r.replies.length) {
      const who = r.replies.map((x) => x.company).join(", ");
      log(`Replies in Gmail: ${who}${r.cancelled ? ` (${r.cancelled} follow-up${r.cancelled === 1 ? "" : "s"} called off)` : ""}`);
    } else if (!r.bounced.length) log(`Gmail checked: no new replies to ${r.checked} sent email${r.checked === 1 ? "" : "s"}${r.automatic ? ` (${r.automatic} automatic answer${r.automatic === 1 ? "" : "s"} noted)` : ""}`);
    if (r.bounced.length) log(`Bounced (Gmail's notices): ${r.bounced.join(", ")} (back in To review)`);
    if (r.limited?.length) {
      const until = gmailLimitUntil();
      log(`Gmail's sending limit: ${r.limited.length} email${r.limited.length === 1 ? " wasn't" : "s weren't"} sent (the addresses are fine)${until ? `; nothing goes out from your Gmail until ${new Date(until).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""}`);
    }
    return { ok: true, note: r.replies.length ? `${r.replies.length} new repl${r.replies.length === 1 ? "y" : "ies"} found in Gmail` : "" };
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    log(`Couldn't read Gmail for replies: ${why}`);
    return { ok: false, note: "Gmail couldn't be read, so no follow-ups this time" };
  }
}

/**
 * Jobs from your LinkedIn job-alert emails (when you switched it on): read at most every 30 minutes,
 * from a day before the last read, so nothing is missed between runs. Counts only in the log.
 */
async function linkedInAlerts(log: RunLogger): Promise<string> {
  if (!getSettings().linkedin_alert_emails || !gmailReady()) return "";
  const last = setting("linkedin_alerts_at");
  if (last && Date.now() - Date.parse(last) < 30 * 60_000) return "";
  try {
    const since = new Date(last ? Date.parse(last) - 86_400_000 : Date.now() - 3 * 86_400_000);
    const mails = await linkedInAlertEmails(since);
    let listed = 0;
    let added = 0;
    for (const m of mails) {
      const jobs = parseLinkedInAlert(m.body, { html: m.html });
      listed += jobs.length;
      added += saveAlertJobs(jobs, m.at);
    }
    putSetting("linkedin_alerts_at", new Date().toISOString());
    log(`LinkedIn alerts: ${mails.length} email${mails.length === 1 ? "" : "s"} read, ${listed} jobs listed, ${added} new`);
    return added ? `${added} new job${added === 1 ? "" : "s"} from LinkedIn alerts` : "";
  } catch (err) {
    log(`Couldn't read LinkedIn alerts: ${err instanceof Error ? err.message.slice(0, 120) : err}`);
    return "";
  }
}

/** Step 2: one follow-up per unanswered thread, only right after a successful Gmail check. */
async function followUps(log: RunLogger, repliesChecked: boolean, auto: boolean, until?: number): Promise<string> {
  const s = getSettings();
  if (!s.auto_followups) return "";
  if (!gmailReady()) return dueFollowups().length ? "follow-ups wait for Gmail to be connected (Settings)" : "";
  if (!repliesChecked) return "";
  const r = await createDueFollowups(log, { max: 20, approve: auto, until });
  if (!r.written) return "";
  return `${r.written} follow-up${r.written === 1 ? "" : "s"} written${auto ? `, ${r.approved} approved` : ""}`;
}
