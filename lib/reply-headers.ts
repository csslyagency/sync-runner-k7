/** Reading the headers of an email that may be an answer. No database, no mail server: shared by the job search (lib/gmail.ts) and client work (lib/freelance/replies.ts). */

/** Domains anyone can have an address at: two people there aren't at one company. */
export const FREEMAIL =
  /^(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|icloud|me|mac|aol|proton|protonmail|pm|zoho|zohomail|yandex|gmx|mail|rediffmail|qq|163|126|fastmail|hey|tutanota)\.[a-z.]+$/;

/** "Re: Fwd:  Quick question " → "quick question" */
export function bareSubject(s: string): string {
  return s
    .replace(/^(\s*(re|fwd?|aw|sv|antw|wg|tr|rif)\s*(\[\d+\])?\s*:\s*)+/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function parseHeaders(buf: Buffer | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!buf) return out;
  const unfolded = buf.toString("utf8").replace(/\r?\n[ \t]+/g, " ");
  for (const line of unfolded.split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0) out[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return out;
}

/** The headers that say whether an email is an answer, and whether a person wrote it. */
export const REPLY_HEADERS = ["in-reply-to", "references", "auto-submitted", "x-autoreply", "x-autorespond", "x-autoresponse", "precedence", "list-id", "list-unsubscribe"];

/** Out-of-office notes, ATS acknowledgements and other machine answers. */
export function isAutomatic(h: Record<string, string>, subject: string): boolean {
  const auto = (h["auto-submitted"] ?? "").toLowerCase();
  if (auto && auto !== "no") return true;
  if (h["x-autoreply"] || h["x-autorespond"] || h["x-autoresponse"]) return true;
  if (/^(auto_reply|bulk|junk|list)$/i.test(h["precedence"] ?? "")) return true;
  return /^(auto(matic)?[\s-]*(reply|response|antwort)|out of (the )?office|ooo\b|away from|on (annual )?leave|on vacation|réponse automatique|automatische antwort|abwesend|abwesenheit|risposta automatica|respuesta automática)/i.test(
    subject.trim(),
  );
}
