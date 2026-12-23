import { clientEvents } from "./crm";
import { answersOf } from "./replies";
import type { WorkReplyKind } from "./reply-kinds";

/** One client's story in one list, newest first: what you noted and sent, where the card moved, what they answered and when you did. */

export interface TimelineLine {
  key: string;
  at: string;
  what: "note" | "stage" | "value" | "proposal" | "answer" | "you";
  body: string;
  /** an answer: what kind, and to which one you sent */
  kind?: WorkReplyKind;
  sendId?: number;
}

export function clientTimeline(clientId: number): TimelineLine[] {
  const lines: TimelineLine[] = clientEvents(clientId).map((e) => ({ key: `e${e.id}`, at: e.at, what: e.kind === "note" || e.kind === "stage" || e.kind === "value" ? e.kind : "proposal", body: e.body }));
  const mine = new Map<string, number>();
  for (const a of answersOf(clientId)) {
    lines.push({ key: `a${a.id}`, at: a.at, what: "answer", kind: a.kind, sendId: a.sendId, body: [a.who && `${a.who}:`, a.snippet || a.subject].filter(Boolean).join(" ") });
    if (a.answeredAt) mine.set(a.answeredAt, a.sendId);
  }
  // one answer of yours can be to several messages of theirs
  for (const [at, sendId] of mine) lines.push({ key: `y${sendId}:${at}`, at, what: "you", sendId, body: "You answered them." });
  return lines.sort((a, b) => b.at.localeCompare(a.at) || b.key.localeCompare(a.key));
}
