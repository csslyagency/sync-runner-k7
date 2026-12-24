import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { addNote, advanceTo, clientForOpportunity, createClient, CrmError, isStage, setClientWork, setStage, updateClient, type ClientInput } from "./crm";
import { myResumeProfile } from "./from-resume";
import { isKind, tidyKinds } from "./kinds";
import { getBusinessProfile, profileFromForm, saveBusinessProfile, type BusinessProfile } from "./profile";
import { approveReady, saveAutomation, stopWork, workOn } from "./automation";
import { archiveProposal, getProposal, holdProposal, markProposalSent, ProposalError, saveProposal, writeProposal } from "./proposals";
import { saveIdentity, setMailboxChoice, type MailboxKind } from "./mailbox";
import { approve, lookInSent, sendNow, settleByHand, takeBack } from "./outbox";
import { addReply, assignReply, dropReply, endReading, forgetPreviews, markAllSeen, markSeen, readReplies, setDone, setKind } from "./replies";
import { allowReading, replyConsents, setKeepDays } from "./reply-settings";
import { touchWork } from "./work-next";
import { liveSend } from "./sends";
import { FILE_MAX_MB } from "./file-limit";
import { copyResume, FILE_MAX, removeWorkFile, saveWorkFile } from "./work-file";
import { prefsFromForm } from "../relevance/prefs";
import { addListing, collectedKinds, getOpportunity, getWorkPrefs, rescoreOpportunities, saveWorkPrefs, setCollectedKinds, setOpportunityKind, setOpportunityStatus, sortedWork, takeFound, type OpportunityStatus } from "./store";
import { httpUrl, plainText } from "./fetch";
import { getWorkSearch, saveWorkSearch, searchFromForm } from "./search";
import { JSearchError, jsearchUsage, readJSearch, saveJSearchSettings } from "./jsearch";
import { saidApplied } from "../apply-attempts";
import { getSecret, setSecret } from "../secrets";
import { saveSettings } from "../settings";
import { currentTenant } from "../tenant";
import { baseOf, isWork, MODES } from "../workspace-types";
import { offerEverythingAgain } from "../workspaces";
import { putWorkSetting } from "./schema";

/** What the buttons of client work do: app/actions.ts runs them only inside the workspace their page was drawn for. */

const mode = () => currentTenant()?.workspace?.mode ?? "combined";
/** Where this workspace's pages are: /c or /f. */
const base = () => baseOf(mode());
const refresh = () => revalidatePath(base(), "layout");
const id = (v: unknown) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0);
const explain = (e: unknown) => (e instanceof ProposalError || e instanceof CrmError ? e.message : null);

export async function saveBusinessProfileAction(_prev: string | null, form: FormData): Promise<string> {
  const r = profileFromForm(form, getBusinessProfile());
  if ("error" in r) return r.error;
  saveBusinessProfile(r.profile);
  rescoreOpportunities(); // ranked again by the new skills and services
  refresh();
  return `Saved. ${MODES[mode()].Pieces} are written from this, and only this.`;
}

/** Searches: what this workspace looks for. What's already here is compared again at once. */
export async function saveWorkSearchAction(_prev: string | null, form: FormData): Promise<string> {
  const r = searchFromForm(form, getWorkSearch());
  if ("error" in r) return r.error;
  const more = prefsFromForm(form, getWorkPrefs());
  if ("error" in more) return more.error;
  saveWorkSearch(r.search);
  saveWorkPrefs(more.prefs);
  const n = rescoreOpportunities();
  const s = sortedWork();
  refresh();
  return ["Saved.", n ? `The ${n.toLocaleString("en")} ${n === 1 ? "listing" : "listings"} here ${n === 1 ? "was" : "were"} compared again: ${s.fit.toLocaleString("en")} for you, ${s.review.toLocaleString("en")} to check first, ${s.out.toLocaleString("en")} not.` : "", ...r.notes, ...more.notes].filter(Boolean).join(" ");
}

/** A listing you found yourself: only what you pasted is kept, and its link is never opened. */
export async function addListingAction(_prev: string | null, form: FormData): Promise<string> {
  const field = (k: string, max: number) => plainText(String(form.get(k) ?? "").slice(0, 20_000), max);
  const title = field("title", 200);
  const text = field("text", 4000);
  const typed = String(form.get("url") ?? "").trim().slice(0, 1000);
  const url = typed ? httpUrl(/^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`) : null;
  if (!title) return "Give it a title.";
  if (typed && !url) return "That link doesn't look right. It starts with https://";
  if (url && new URL(url).username) return "Leave the user name and password out of the link.";
  if (!url && !text) return "Add its link, or paste what it says.";
  const posted = String(form.get("posted") ?? "").trim();
  if (posted && !/^\d{4}-\d\d-\d\d$/.test(posted)) return "Pick the day it was posted, or leave it empty.";
  const kind = String(form.get("kind") ?? "");
  addListing({ url: url ?? "", applyUrl: null, title, client: field("client", 120), text, postedAt: posted || null, expiresAt: null, employment: "", tags: [], location: "", budget: null }, isKind(kind) ? kind : null);
  refresh();
  redirect(`${base()}/opportunities?view=saved`);
}

/** "Fill in from my résumé": what the form could hold, for you to check and save. Nothing is stored here. */
export async function fillProfileFromResumeAction(): Promise<{ fields: Partial<BusinessProfile> } | { problem: string }> {
  const fields = myResumeProfile();
  return fields ? { fields } : { problem: "There's no résumé in your Regular Jobs workspace yet. Upload it there under Best fit, or fill this in by hand." };
}

/** Settings: the kinds of work this workspace looks for. What's open of a new kind arrives with the next update. */
export async function saveKindsAction(_prev: string | null, form: FormData): Promise<string> {
  const picked = tidyKinds(form.getAll("kind"));
  if (!picked.length) return "Pick at least one kind of work.";
  const before = collectedKinds().join();
  const now = setCollectedKinds(picked).join();
  const id = currentTenant()?.workspace?.id;
  if (id && now !== before) offerEverythingAgain(id);
  refresh();
  return now === before ? "Saved." : "Saved. What's open of these kinds arrives with the next update, within the hour.";
}

/** You say what kind of work a listing is ("" goes by the rules again). */
export async function setOpportunityKindAction(oppId: number, kind: string): Promise<void> {
  if (kind !== "" && !isKind(kind)) return;
  setOpportunityKind(id(oppId), kind || null);
  refresh();
}

/** You say whether a client card is contractor or freelance work ("" goes by its listing again). */
export async function setClientWorkAction(clientId: number, work: string): Promise<void> {
  if (work !== "" && !isWork(work)) return;
  setClientWork(id(clientId), work || null);
  refresh();
}

export const KEEP_BOTH = "keep_both_kinds";
/** The review page's "Keep both together": nothing changes, and the workspace stops asking. */
export async function keepBothAction(): Promise<void> {
  putWorkSetting(KEEP_BOTH, new Date().toISOString());
  refresh();
  redirect(base());
}

const STATUSES: OpportunityStatus[] = ["new", "saved", "dismissed", "applied"];

/** Save, Not for me, I applied (on the source's site: its client card moves to Submitted), or back. */
export async function setOpportunityStatusAction(oppId: number, status: string): Promise<void> {
  const o = getOpportunity(id(oppId));
  if (!o || !STATUSES.includes(status as OpportunityStatus)) return;
  setOpportunityStatus(o.id, status as OpportunityStatus);
  if (status === "applied") {
    saidApplied(o.id);
    advanceTo(clientForOpportunity(o).id, "submitted", "you applied on the project's page");
  }
  refresh();
}

/** The AI writes a proposal for this opportunity; then its editor opens. */
export async function writeProposalAction(oppId: number): Promise<string> {
  let pid: number;
  try {
    pid = (await writeProposal(id(oppId))).id;
  } catch (e) {
    const why = explain(e);
    if (why) return why;
    console.error("Proposal:", e instanceof Error ? e.message.slice(0, 200) : e);
    return `The AI couldn't write it just now: ${e instanceof Error ? e.message.slice(0, 160) : "try again in a minute"}. Check this workspace's AI key in Settings.`;
  }
  refresh();
  redirect(`${base()}/proposals/${pid}`);
}

/** Write it again (the old draft is put away). */
export async function rewriteProposalAction(proposalId: number): Promise<string> {
  const pr = getProposal(id(proposalId));
  if (!pr?.opportunityId) return "This one wasn't written from an opportunity: edit it instead.";
  let next: number;
  try {
    next = (await writeProposal(pr.opportunityId)).id;
  } catch (e) {
    return explain(e) ?? `The AI couldn't write it just now: ${e instanceof Error ? e.message.slice(0, 160) : "try again in a minute"}.`;
  }
  if (pr.status === "draft" && !liveSend(pr.id)) archiveProposal(pr.id);
  refresh();
  redirect(`${base()}/proposals/${next}`);
}

/** What the editor holds: the text, the address when it has that field, and whether your file goes along. */
const edited = (form: FormData) => ({
  subject: String(form.get("subject") ?? ""),
  body: String(form.get("body") ?? ""),
  ...(form.has("to") ? { to: String(form.get("to") ?? "").slice(0, 320) } : {}),
  ...(form.has("has_file") ? { attach: form.get("attach") === "on" } : {}),
});

export async function saveProposalAction(proposalId: number, _prev: string | null, form: FormData): Promise<string> {
  try {
    const pr = saveProposal(id(proposalId), edited(form));
    refresh();
    return pr.unchecked.length || pr.checks.length ? "Saved. There's something to check before you send it: see above." : "Saved.";
  } catch (e) {
    return explain(e) ?? "Couldn't save it. Try again.";
  }
}

/** You sent it yourself (email app or the project's page). `confirmed`: they confirmed that it arrived. */
export async function markProposalSentAction(proposalId: number, confirmed = false): Promise<string | null> {
  try {
    markProposalSent(id(proposalId), { confirmed: confirmed === true });
    touchWork(); // its answers are looked for from now on, where that's allowed
  } catch (e) {
    return explain(e) ?? "Couldn't mark it. Try again.";
  }
  refresh();
  return null;
}

export async function archiveProposalAction(proposalId: number): Promise<string | null> {
  try {
    archiveProposal(id(proposalId));
  } catch (e) {
    return explain(e) ?? "Couldn't put it away. Try again.";
  }
  refresh();
  redirect(`${base()}/proposals`);
}

const clientInput = (form: FormData): ClientInput => {
  const o: Record<string, unknown> = {};
  for (const k of ["name", "contactName", "contactEmail", "stage", "project", "url", "requirements", "tags", "proposedValue", "confirmedValue", "currency", "nextStep", "remindOn"])
    if (form.has(k)) o[k] = form.get(k);
  return o as ClientInput;
};

/** A client card you add yourself; its page opens. */
export async function createClientAction(_prev: string | null, form: FormData): Promise<string> {
  let cid: number;
  try {
    cid = createClient(clientInput(form)).id;
  } catch (e) {
    return explain(e) ?? "Couldn't add it. Try again.";
  }
  refresh();
  redirect(`${base()}/clients/${cid}`);
}

export async function updateClientAction(clientId: number, _prev: string | null, form: FormData): Promise<string> {
  try {
    updateClient(id(clientId), clientInput(form));
  } catch (e) {
    return explain(e) ?? "Couldn't save it. Try again.";
  }
  refresh();
  return "Saved.";
}

/** The board: a card dropped on another stage. */
export async function setClientStageAction(clientId: number, stage: string): Promise<void> {
  if (!isStage(stage)) return;
  setStage(id(clientId), stage);
  refresh();
}

export async function addClientNoteAction(clientId: number, _prev: string | null, form: FormData): Promise<string> {
  try {
    addNote(id(clientId), String(form.get("note") ?? ""));
  } catch (e) {
    return explain(e) ?? "Couldn't add it. Try again.";
  }
  refresh();
  return "Added.";
}

export interface SendAnswer {
  /** sent, planned, unsure: it's on its way or may be. back: nothing went, and it's a draft */
  did: "sent" | "planned" | "unsure" | "back";
  line: string;
}

/**
 * Sends exactly what's on screen: the text is saved first, then it goes from the chosen mailbox, now
 * or at the next good moment. Your press is what approves it.
 */
export async function sendProposalAction(proposalId: number, when: "now" | "later", form: FormData): Promise<SendAnswer> {
  const pid = id(proposalId);
  try {
    if (getProposal(pid)?.status === "draft" && !liveSend(pid)) saveProposal(pid, edited(form));
    if (when === "later") {
      const s = await approve(pid, { when: "later" });
      refresh();
      return { did: "planned", line: `Approved. It goes from ${s.from} at the time below, with the first run after it.` };
    }
    const w = await sendNow(pid);
    refresh();
    return { did: w.did === "waits" ? "planned" : w.did, line: w.line };
  } catch (e) {
    refresh();
    return { did: "back", line: explain(e) ?? `Couldn't send it: ${e instanceof Error ? e.message.slice(0, 160) : "try again"}.` };
  }
}

/** A planned one, taken back: it's a draft again. */
export async function takeBackProposalAction(proposalId: number): Promise<string | null> {
  const done = takeBack(id(proposalId));
  refresh();
  return done ? null : "Too late: it's on its way, or it went already.";
}

/** "Not sure it went out": you looked in Sent mail yourself. */
export async function settleProposalAction(sendId: number, went: boolean): Promise<string | null> {
  const done = settleByHand(id(sendId), went === true);
  refresh();
  return done ? null : "It isn't waiting for an answer any more. Reload the page.";
}

/** "Look now": asks Sent mail what became of the ones that aren't sure or confirmed. */
export async function lookInSentAction(): Promise<string> {
  let problem = "";
  const r = await lookInSent((line) => (problem ||= line), { force: true });
  refresh();
  const said = [r.went && `${r.went} did go out`, r.didnt && `${r.didnt} didn't, and ${r.didnt === 1 ? "is a draft" : "are drafts"} again`, r.confirmed && `${r.confirmed} confirmed`, r.unsure && `${r.unsure} still not sure`].filter(Boolean).join(", ");
  return said ? `${said[0].toUpperCase()}${said.slice(1)}.${problem ? ` ${problem}` : ""}` : problem || "Nothing new in Sent mail.";
}

/** Approves everything that passed its checks: each goes at its own good time. */
export async function approveReadyAction(): Promise<string> {
  try {
    const r = await approveReady();
    refresh();
    return r.planned ? `${r.planned} approved. Their times are under Planned.${r.problem ? ` One couldn't be: ${r.problem}` : ""}` : (r.problem ?? "None is ready just now.");
  } catch (e) {
    return explain(e) ?? "Couldn't approve them. Try again.";
  }
}

/** It isn't for sending by itself after all: it waits with your other drafts. */
export async function keepDraftAction(proposalId: number): Promise<void> {
  const pr = getProposal(id(proposalId));
  if (pr?.held === "") holdProposal(pr.id, "You kept this one back.");
  refresh();
}

/** The Automation page's form. */
export async function saveAutomationAction(_prev: string | null, form: FormData): Promise<string> {
  try {
    const said = saveAutomation({
      mode: form.get("mode"),
      drafts: form.get("drafts") ?? undefined,
      sends: form.get("sends") ?? undefined,
      minScore: form.get("minScore") ?? undefined,
      maxAgeHours: form.get("maxAgeHours") ?? undefined,
      start: form.get("start") ?? undefined,
      end: form.get("end") ?? undefined,
      weekdays: form.has("hours") ? form.get("weekdays") === "on" : undefined,
      allow: form.get("allow") ? String(form.get("allow")) : null,
    });
    refresh();
    return said;
  } catch (e) {
    return explain(e) ?? "Couldn't save it. Try again.";
  }
}

/** Stops everything automatic in this workspace, or lets it go on. */
export async function stopWorkAction(on: boolean): Promise<void> {
  stopWork(on === true);
  refresh();
}

/** "Do a turn now": the same turn the scheduled run takes, as far as a page's time allows. */
export async function workNowAction(): Promise<string> {
  try {
    const r = await workOn({ until: Date.now() + 60_000 });
    refresh();
    const did = [r.written && `${r.written} written`, r.ready && `${r.ready} ready for your OK`, r.trial && `${r.trial} would have been sent`, r.planned && `${r.planned} planned`, r.sent && `${r.sent} sent`, r.held && `${r.held} waiting for you`, r.back && `${r.back} back in Drafts`, r.unsure && `${r.unsure} not sure`, r.later && `${r.later} couldn't be checked just now, so ${r.later === 1 ? "it's" : "they're"} looked at again on the next turn`].filter(Boolean);
    return `${did.length ? `Done: ${did.join(", ")}.` : r.note ? "" : "Done: nothing new that fits."}${r.note ? ` ${r.note}` : ""}`.trim();
  } catch (e) {
    return explain(e) ?? `It stopped: ${e instanceof Error ? e.message.slice(0, 160) : "try again"}.`;
  }
}

/** Settings: send from the personal Gmail or the business address (or neither). */
export async function setMailboxAction(kind: string): Promise<string | null> {
  try {
    setMailboxChoice(kind === "personal" || kind === "business" ? (kind as MailboxKind) : null);
  } catch (e) {
    return explain(e) ?? "Couldn't change it. Try again.";
  }
  refresh();
  return null;
}

/** Settings: the name emails come from, and where answers go. */
export async function saveIdentityAction(_prev: string | null, form: FormData): Promise<string> {
  const problem = saveIdentity({ name: form.get("name"), replyTo: form.get("replyTo") });
  refresh();
  return problem ?? "Saved. Emails you approve from now on use it; ones already approved keep what they had.";
}

/** Settings: the PDF that goes along with emails. */
export async function saveWorkFileAction(_prev: string | null, form: FormData): Promise<string> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return "Choose a PDF first.";
  if (file.size > FILE_MAX) return `That PDF is over ${FILE_MAX_MB} MB. Use a smaller one.`;
  try {
    const f = saveWorkFile(file.name, new Uint8Array(await file.arrayBuffer()), "upload");
    refresh();
    return `Saved: ${f.name} goes along with every email, unless you leave it off that one.`;
  } catch (e) {
    return explain(e) ?? "Couldn't save it. Try again.";
  }
}

/** Settings: a copy of your Regular Jobs résumé, because you asked for it. */
export async function copyResumeAction(): Promise<string> {
  try {
    const f = copyResume();
    refresh();
    return `Copied: ${f.name}. Changing your résumé in Regular Jobs doesn't change this copy.`;
  } catch (e) {
    return explain(e) ?? "Couldn't copy it. Try again.";
  }
}

export async function removeWorkFileAction(): Promise<void> {
  removeWorkFile();
  refresh();
}

// ---------------------------------------------------------------- answers

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "Check now": looks for answers in the mailboxes this workspace may read. */
export async function checkAnswersAction(): Promise<string> {
  if (!replyConsents().length) return "No mailbox may be read yet: allow one first.";
  try {
    const r = await readReplies();
    touchWork();
    refresh();
    if (!r) return "It's being looked at right now. Give it a minute.";
    const found = [
      r.answers && count(r.answers, "new answer", "new answers"),
      r.automatic && count(r.automatic, "automatic one", "automatic ones"),
      r.unsure && `${r.unsure} to sort`,
      r.bounced && `${r.bounced} came back`,
      r.limited && `${r.limited} not sent: Gmail's own limit`,
    ].filter(Boolean);
    return [found.length ? `Found: ${found.join(", ")}.` : r.read ? "Nothing new." : "", ...r.problems].filter(Boolean).join(" ");
  } catch (e) {
    return explain(e) ?? "Gmail couldn't be read just now. Try again in a minute.";
  }
}

export async function markAnswerSeenAction(answerId: number, seen: boolean): Promise<void> {
  markSeen(id(answerId), seen === true);
  refresh();
}

export async function markAnswersSeenAction(): Promise<void> {
  markAllSeen();
  refresh();
}

export async function answerDoneAction(answerId: number, done: boolean): Promise<void> {
  setDone(id(answerId), done === true);
  refresh();
}

/** You say what kind of answer it is. */
export async function setAnswerKindAction(answerId: number, kind: string): Promise<void> {
  setKind(id(answerId), String(kind));
  refresh();
}

/** You say which one it answers. */
export async function assignAnswerAction(answerId: number, sendId: number): Promise<string | null> {
  try {
    await assignReply(id(answerId), id(sendId));
  } catch (e) {
    return explain(e) ?? "Couldn't save that. Try again.";
  }
  refresh();
  return null;
}

/** It isn't an answer: it's removed here, and never taken in again. The email itself stays in your mailbox. */
export async function dropAnswerAction(answerId: number): Promise<void> {
  dropReply(id(answerId));
  refresh();
}

/** An answer that came some other way, written down by you. */
export async function addAnswerAction(_prev: string | null, form: FormData): Promise<string> {
  const text = (k: string, max: number) => String(form.get(k) ?? "").slice(0, max);
  try {
    addReply({ sendId: id(form.get("letter")), kind: text("kind", 20), day: text("day", 10), from: text("from", 200), text: text("text", 6000) });
  } catch (e) {
    return explain(e) ?? "Couldn't add it. Try again.";
  }
  touchWork();
  refresh();
  return "Added.";
}

/** Lets this workspace look for answers in your Gmail or in the business mailbox. */
export async function allowReadingAction(kind: string): Promise<string | null> {
  try {
    allowReading(kind === "business" ? "business" : "personal");
  } catch (e) {
    return explain(e) ?? "Couldn't switch it on. Try again.";
  }
  touchWork(Date.now(), { soon: true });
  refresh();
  return null;
}

/** Stops looking in a mailbox; `forget`: and deletes what was found there. */
export async function stopReadingAction(address: string, forget: boolean): Promise<void> {
  endReading(String(address).slice(0, 320), forget === true);
  touchWork();
  refresh();
}

/** How long previews are kept, and whether the AI may sort what the rules can't. */
export async function saveAnswerSettingsAction(_prev: string | null, form: FormData): Promise<string> {
  try {
    setKeepDays(Number(form.get("keep")));
  } catch (e) {
    return explain(e) ?? "Couldn't save it. Try again.";
  }
  saveSettings({ ai_classify_replies: form.get("ai") === "on" });
  touchWork();
  refresh();
  return "Saved.";
}

export async function forgetPreviewsAction(): Promise<string> {
  const n = forgetPreviews();
  touchWork();
  refresh();
  return n ? `Deleted: ${count(n, "preview", "previews")}. Who answered, and what kind of answer it was, is still here.` : "There were none.";
}

// ---------------------------------------------------------------- Google for Jobs (JSearch), with this workspace's own key

const jsearchProblem = (e: unknown) => (e instanceof JSearchError ? e.message : "JSearch couldn't be reached just now. Try again in a minute.");
const usedLine = () => {
  const u = jsearchUsage();
  return `${u.month} of ${u.limit} requests used this month`;
};

/** Saves what to search for; with a new key, checks it by running the first search (2 requests). */
export async function connectJSearchAction(_prev: string | null, form: FormData): Promise<string> {
  const problem = saveJSearchSettings(String(form.get("words") ?? ""), String(form.get("country") ?? ""));
  if (problem) return problem;
  const key = String(form.get("api_key") ?? "").trim();
  if (!key) {
    refresh();
    return getSecret("jsearch_api_key") ? "Saved. The next search uses these." : "Saved. Paste your RapidAPI key to start searching.";
  }
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(key)) return "That doesn't look like a RapidAPI key. Copy the X-RapidAPI-Key value from JSearch's page on RapidAPI.";
  let found;
  try {
    found = await readJSearch(key); // only the search is RapidAPI's to fail: what follows reports its own errors
  } catch (e) {
    if (e instanceof JSearchError && e.kind === "limit") {
      setSecret("jsearch_api_key", key);
      refresh();
      return `Key saved, but nothing was searched: ${e.message}`;
    }
    return jsearchProblem(e);
  }
  setSecret("jsearch_api_key", key);
  const r = takeFound(found);
  refresh();
  return `Connected. ${found.length} roles found, ${r.added} new on Opportunities. It searches twice a day from now on (${usedLine()}).`;
}

/** "Search now": one read (2 requests) outside the twice-a-day schedule. */
export async function searchJSearchNowAction(): Promise<string> {
  if (!getSecret("jsearch_api_key")) return "Add your RapidAPI key first.";
  let found;
  try {
    found = await readJSearch();
  } catch (e) {
    return jsearchProblem(e);
  }
  const r = takeFound(found);
  refresh();
  return `${found.length} roles found, ${r.added} new (${usedLine()}).`;
}

/** Removes the key: nothing more is searched. Roles already found stay. */
export async function removeJSearchKeyAction(): Promise<string> {
  setSecret("jsearch_api_key", null);
  putWorkSetting("jsearch_error", "");
  refresh();
  return "Key removed. Roles already found stay on Opportunities.";
}
