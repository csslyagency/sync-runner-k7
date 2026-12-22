import type { WorkspaceMode } from "../workspace-types";
import type { Stage } from "./stages";

/** What kind of answer came back to a letter of client work. Browser-safe: pages and lib/freelance/replies.ts share it. */

export const WORK_REPLY_KINDS = [
  { id: "meeting", label: "Wants to meet", contractor: "Interview or call", chip: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  { id: "accepted", label: "Accepted", contractor: "Offer", chip: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  { id: "interested", label: "Interested", contractor: "Positive", chip: "border-sky-200 bg-sky-50 text-sky-700" },
  { id: "info", label: "Wants more info", contractor: "Wants more info", chip: "border-violet-200 bg-violet-50 text-violet-700" },
  { id: "pricing", label: "Asks about the price", contractor: "Asks about your rate", chip: "border-violet-200 bg-violet-50 text-violet-700" },
  { id: "negotiation", label: "Negotiating", contractor: "Negotiating", chip: "border-amber-200 bg-amber-50 text-amber-700" },
  { id: "declined", label: "Not interested", contractor: "Rejection", chip: "border-rose-200 bg-rose-50 text-rose-700" },
  { id: "auto", label: "Automatic answer", contractor: "Automatic answer", chip: "border-stone-200 bg-stone-100 text-stone-600" },
  { id: "ooo", label: "Out of office", contractor: "Out of office", chip: "border-stone-200 bg-stone-100 text-stone-600" },
  { id: "other", label: "Unsorted", contractor: "Unsorted", chip: "border-stone-200 bg-white text-stone-600" },
] as const;

export type WorkReplyKind = (typeof WORK_REPLY_KINDS)[number]["id"];
export const isWorkReplyKind = (x: unknown): x is WorkReplyKind => WORK_REPLY_KINDS.some((k) => k.id === x);
export const replyKindLabel = (k: WorkReplyKind, mode: WorkspaceMode): string => {
  const x = WORK_REPLY_KINDS.find((y) => y.id === k)!;
  return mode === "contractor" ? x.contractor : x.label;
};

/** A machine's answer: noted, never counted as one from a person, and it moves no client. */
export const isMachine = (k: WorkReplyKind): boolean => k === "auto" || k === "ooo";

/**
 * Where a client could go after an answer like this. Only ever offered: a sentence that reads like a
 * meeting isn't a meeting, and "yes" isn't a signed agreement.
 */
export const OFFERS: Partial<Record<WorkReplyKind, Stage>> = { meeting: "meeting", pricing: "negotiation", negotiation: "negotiation", accepted: "negotiation", declined: "lost" };

/** How an answer was told to belong to a letter. */
export type MatchedBy = "thread" | "address" | "subject" | "you" | "unsure";
export const MATCHED_BY: Record<MatchedBy, string> = {
  thread: "It answers your email",
  address: "From the address you wrote to",
  subject: "From the same company, about the same subject",
  you: "You said so",
  unsure: "Not sure what it answers",
};
