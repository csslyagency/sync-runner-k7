/** How far the automation of client work goes, in words. Browser-safe: the page and lib/freelance/automation.ts share it. */

export const AUTO_MODES = {
  off: { label: "Off", on: "Nothing happens by itself", says: "Nothing is written or sent by itself. You write and send each one." },
  draft: { label: "Write drafts", on: "It writes drafts for you", says: "Writes for your best new matches and leaves them in Drafts. You edit, approve and send each one." },
  review: { label: "Write, check, and wait for my OK", on: "It writes, checks, and waits for your OK", says: "Also runs every check, and shows which ones are ready. One press approves them; each then goes at a good time." },
  dryrun: { label: "Trial run", on: "A trial run: nothing is sent", says: "Does everything automatic sending would do, except send. You see what would have gone, to whom and when." },
  auto: { label: "Send by itself", on: "Sending by itself is on", says: "Sends the ones that pass every check, from the mailbox you allow. Anything unsure waits for you." },
} as const;

export type AutoMode = keyof typeof AUTO_MODES;
export const isAutoMode = (x: unknown): x is AutoMode => typeof x === "string" && Object.hasOwn(AUTO_MODES, x);

/** The most a day it may be set to: far below any mailbox's limit, since each one is read by a person. */
export const MOST_DRAFTS = 20;
export const MOST_SENDS = 20;
