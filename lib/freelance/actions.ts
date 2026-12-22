import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { addNote, advanceTo, clientForOpportunity, createClient, CrmError, isStage, setClientWork, setStage, updateClient, type ClientInput } from "./crm";
import { myResumeProfile } from "./from-resume";
import { isKind, tidyKinds } from "./kinds";
import { getBusinessProfile, profileFromForm, saveBusinessProfile, type BusinessProfile } from "./profile";
import { archiveProposal, getProposal, markProposalSent, ProposalError, saveProposal, writeProposal } from "./proposals";
import { sendProposal, setMailboxChoice, type MailboxKind } from "./mailbox";
import { addListing, collectedKinds, getOpportunity, rescoreOpportunities, setCollectedKinds, setOpportunityKind, setOpportunityStatus, takeFound, type OpportunityStatus } from "./store";
import { httpUrl, plainText } from "./fetch";
import { getWorkSearch, saveWorkSearch, searchFromForm } from "./search";
import { JSearchError, jsearchUsage, readJSearch, saveJSearchSettings } from "./jsearch";
import { getSecret, setSecret } from "../secrets";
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
  saveWorkSearch(r.search);
  const n = rescoreOpportunities();
  refresh();
  return ["Saved.", n ? `The ${n.toLocaleString("en")} ${n === 1 ? "listing" : "listings"} here ${n === 1 ? "was" : "were"} compared again.` : "", ...r.notes].filter(Boolean).join(" ");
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
  if (status === "applied") advanceTo(clientForOpportunity(o).id, "submitted", "you applied on the project's page");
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
  if (pr.status === "draft") archiveProposal(pr.id);
  refresh();
  redirect(`${base()}/proposals/${next}`);
}

export async function saveProposalAction(proposalId: number, _prev: string | null, form: FormData): Promise<string> {
  try {
    const pr = saveProposal(id(proposalId), { subject: String(form.get("subject") ?? ""), body: String(form.get("body") ?? "") });
    refresh();
    return pr.unchecked.length ? `Saved. Check these figures before you send it: ${pr.unchecked.join(", ")}.` : "Saved.";
  } catch (e) {
    return explain(e) ?? "Couldn't save it. Try again.";
  }
}

/** You sent it yourself (email app or the project's page). */
export async function markProposalSentAction(proposalId: number): Promise<string | null> {
  try {
    markProposalSent(id(proposalId));
  } catch (e) {
    return explain(e) ?? "Couldn't mark it. Try again.";
  }
  refresh();
  return null;
}

export async function archiveProposalAction(proposalId: number): Promise<void> {
  archiveProposal(id(proposalId));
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

/** Send it now from the chosen mailbox (your press is the only thing that sends). */
export async function sendProposalAction(proposalId: number): Promise<string> {
  try {
    const from = await sendProposal(id(proposalId));
    refresh();
    return `Sent from ${from}.`;
  } catch (e) {
    return explain(e) ?? `Couldn't send it: ${e instanceof Error ? e.message.slice(0, 160) : "try again"}.`;
  }
}

/** Settings: send from the personal Gmail or the business address (or neither). */
export async function setMailboxAction(kind: string): Promise<void> {
  setMailboxChoice(kind === "personal" || kind === "business" ? (kind as MailboxKind) : null);
  refresh();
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
