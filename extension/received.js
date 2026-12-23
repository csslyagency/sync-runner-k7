/**
 * The words that count as "your application arrived": the site's own, in the languages the career sites
 * come in. One list for the extension, which looks for them after Submit, and for ColdDoor's server,
 * which checks them again before a job counts as applied.
 *
 * "Thanks for your interest" isn't one: a closed job says that too. Nor is "your application is complete"
 * (a last step says that before Submit), an address like /thanks, or a form that went away.
 */
export const RECEIVED =
  /\b(?:thank(?:s| you)(?: (?:so|very) much)? for (?:applying|your application|submitting)|application (?:has been |have been |was |is )?(?:successfully )?(?:received|submitted|sent|registered)|(?:we|we have|we['’]ve) (?:successfully )?(?:received|got) your (?:application|details|cv|resume|résumé|submission)|successfully (?:submitted|applied|sent)|you(?: have|['’]ve)? (?:successfully |already )?applied (?:to|for)|(?:submission|application) (?:received|successful|confirmed))|bewerbung (?:ist |wurde )?(?:erfolgreich )?(?:eingegangen|erhalten|übermittelt|gesendet|abgeschickt)|(?:danke|dank) für (?:deine|ihre|eure|die) bewerbung|merci (?:pour|d['’]avoir envoyé) (?:votre |ta )?candidature|candidature (?:a (?:bien )?été )?(?:envoyée|reçue|transmise)|gracias por (?:tu |su )?(?:solicitud|candidatura|postulaci[oó]n|postularte|aplicar)|(?:solicitud|candidatura) (?:ha sido )?(?:recibida|enviada)|grazie per (?:la tua |la sua )?candidatura|candidatura (?:è stata )?(?:inviata|ricevuta)|obrigad[oa] (?:pela|por) (?:sua )?(?:candidatura|inscrição|se candidatar)|candidatura (?:foi )?(?:enviada|recebida)|bedankt voor (?:je|uw|jouw) sollicitatie|sollicitatie (?:is )?(?:ontvangen|verzonden|verstuurd)|tack för din ansökan|ansökan (?:har )?(?:mottagits|skickats)/iu;

/** The same words about something that hasn't happened: "once your application is submitted…", "if you've already applied to…". */
export const NOT_YET = /\b(?:not|cannot|failed|error|unable|until|unless|before|after|once|when|if|whether|by submitting|to (?:finish|complete))\b|n['’]t\b/i;

/** The sentences of a text that say an application arrived. */
export function receivedIn(text) {
  return String(text ?? "")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => {
      const m = RECEIVED.exec(s);
      return m && !NOT_YET.test(s.slice(0, m.index));
    });
}
export const readsAsReceived = (text) => receivedIn(text).length > 0;
