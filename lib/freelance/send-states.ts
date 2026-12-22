/** What becomes of a proposal once it's approved, in words. Browser-safe: pages and lib/freelance/outbox.ts share it. */

export type SendState = "scheduled" | "sending" | "unknown" | "accepted" | "confirmed" | "failed" | "bounced" | "cancelled" | "manual" | "submitted" | "dryrun";

export const SEND_STATE: Record<SendState, { label: string; says: string; tone: "wait" | "good" | "warn" | "bad" | "quiet" }> = {
  scheduled: { label: "Planned", says: "Approved, and waiting for its time.", tone: "wait" },
  sending: { label: "Being sent", says: "On its way to Gmail right now.", tone: "wait" },
  unknown: { label: "Not sure it went out", says: "The connection was lost before Gmail answered. It isn't sent again until that's settled.", tone: "warn" },
  accepted: { label: "Sent", says: "Gmail took it. Its copy in Sent mail is looked for next.", tone: "good" },
  confirmed: { label: "Sent, confirmed", says: "It's in the mailbox's Sent mail.", tone: "good" },
  failed: { label: "Didn't go out", says: "Nothing left. The reason is beside it.", tone: "bad" },
  bounced: { label: "Came back", says: "The address doesn't take email. It isn't written to again.", tone: "bad" },
  cancelled: { label: "Taken back", says: "You took it back before it went.", tone: "quiet" },
  manual: { label: "Sent by you", says: "You said you sent it yourself; ColdDoor didn't see it go.", tone: "good" },
  submitted: { label: "Submitted, confirmed", says: "Their page, or an email from them, confirmed it.", tone: "good" },
  dryrun: { label: "Trial run", says: "It would have gone out. Nothing was sent.", tone: "quiet" },
};

export const isSendState = (x: unknown): x is SendState => typeof x === "string" && x in SEND_STATE;

/** The proposal is on its way or has arrived: it isn't approved a second time. */
export const LIVE: SendState[] = ["scheduled", "sending", "unknown", "accepted", "confirmed", "manual", "submitted"];
/** It reached them, as far as anyone knows. */
export const WENT: SendState[] = ["accepted", "confirmed", "manual", "submitted"];

export const TONE: Record<(typeof SEND_STATE)[SendState]["tone"], string> = {
  wait: "border-sky-200 bg-sky-50 text-sky-800",
  good: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warn: "border-amber-200 bg-amber-50 text-amber-800",
  bad: "border-red-200 bg-red-50 text-red-700",
  quiet: "",
};
