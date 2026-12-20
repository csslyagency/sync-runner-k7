/**
 * The Google Apps Script that sends ColdDoor's emails from your Gmail at their planned times,
 * on Google's servers, so your computer can be off. You paste it into script.google.com once
 * (Settings → Gmail → "Send even when your Mac is off"); the app then uploads the next days'
 * emails to it whenever it runs, and reads back what was sent.
 *
 * What the script does, and nothing else:
 * - doPost (the web app address you give ColdDoor): with the right token, stores uploaded
 *   emails (ready-made messages) in a Drive folder of yours, removes cancelled ones, and answers
 *   with what is waiting and what happened to the ones it handled.
 * - sendDue (every 10 minutes): sends each email whose time has come, through the Gmail API
 *   as you; a follow-up is skipped if that person wrote to you since; one more than 90 minutes
 *   late is handed back to ColdDoor to be planned again instead of sent at an odd hour.
 * - Version 2 (21 Dec 2026): right before sending, it looks in your Sent mail. An email already
 *   there (a try Google reported as failed that went out after all) isn't sent again, and an
 *   address that already has an email from you (two for a follow-up) is skipped as a repeat.
 */
/** Bump when the script changes: Settings asks people with an older copy to paste the new one. */
export const GAS_SCRIPT_VERSION = 2;

export function appsScriptSource(token: string): string {
  return `/**
 * ColdDoor sender (runs in your Google account). It sends the emails ColdDoor schedules,
 * from this Gmail, at their planned times, even when your computer is off.
 * One-time setup (ColdDoor's Settings → Gmail shows these steps too):
 *   1. Left bar → Services (+) → Gmail API → Add.
 *   2. Choose setup in the toolbar → Run → allow access (Advanced → Go to … if Google warns:
 *      it's your own script).
 *   3. Deploy → New deployment → Web app; Execute as: Me; Who has access: Anyone → Deploy.
 *      Copy the Web app URL into ColdDoor.
 * The token below lets only ColdDoor use the web app address. Don't share this script.
 */
const TOKEN = '${token}';
const VERSION = ${GAS_SCRIPT_VERSION};
const LATE_MS = 90 * 60 * 1000; // more than 90 minutes late: back to ColdDoor to plan again
const PER_RUN = 4; // emails sent in one 10-minute run, at most

function setup() {
  const props = PropertiesService.getScriptProperties();
  props.setProperty('TOKEN', TOKEN);
  folder_();
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'sendDue'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('sendDue').timeBased().everyMinutes(10).create();
  const me = Gmail.Users.getProfile('me').emailAddress; // fails here if the Gmail API service isn't added
  Logger.log('Ready for ' + me + '. Now Deploy → New deployment → Web app, and copy the URL into ColdDoor.');
}

function folder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('FOLDER');
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) {}
  }
  const f = DriveApp.createFolder('ColdDoor outbox (used by the ColdDoor sender)');
  props.setProperty('FOLDER', f.getId());
  return f;
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function drop_(props, id) {
  const meta = props.getProperty('q:' + id);
  if (!meta) return false;
  try { DriveApp.getFileById(JSON.parse(meta).file).setTrashed(true); } catch (e) {}
  props.deleteProperty('q:' + id);
  return true;
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const props = PropertiesService.getScriptProperties();
    const token = props.getProperty('TOKEN') || TOKEN;
    if (!req || req.token !== token) return out_({ ok: false, error: 'wrong token' });
    (req.ack || []).forEach(function (id) { props.deleteProperty('r:' + id); });
    const cancelled = (req.cancel || []).filter(function (id) { return drop_(props, String(id)); });
    const folder = folder_();
    (req.emails || []).forEach(function (m) {
      const id = String(m.id);
      drop_(props, id);
      props.deleteProperty('r:' + id);
      const file = folder.createFile('founderline-' + id + '.eml.b64', m.raw, MimeType.PLAIN_TEXT);
      props.setProperty('q:' + id, JSON.stringify({ at: m.at, file: file.getId(), to: m.to, kind: m.kind, after: m.after || null, inReplyTo: m.inReplyTo || null, msgId: m.msgId || null, tries: 0 }));
    });
    const all = props.getProperties();
    const keys = Object.keys(all);
    return out_({
      ok: true,
      version: VERSION,
      account: Session.getEffectiveUser().getEmail(),
      now: new Date().toISOString(),
      cancelled: cancelled,
      queued: keys.filter(function (k) { return k.indexOf('q:') === 0; }).map(function (k) { return k.slice(2); }),
      results: keys.filter(function (k) { return k.indexOf('r:') === 0; }).map(function (k) { return JSON.parse(all[k]); }),
    });
  } catch (err) {
    return out_({ ok: false, error: String((err && err.message) || err) });
  } finally {
    lock.releaseLock();
  }
}

function sendDue() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const all = props.getProperties();
    const now = Date.now();
    const due = Object.keys(all)
      .filter(function (k) { return k.indexOf('q:') === 0; })
      .map(function (k) { return { id: k.slice(2), m: JSON.parse(all[k]) }; })
      .filter(function (x) { return Date.parse(x.m.at) <= now; })
      .sort(function (a, b) { return Date.parse(a.m.at) - Date.parse(b.m.at); });
    let sent = 0;
    for (let i = 0; i < due.length; i++) {
      const x = due[i];
      if (sent >= PER_RUN) break;
      const r = { id: x.id, at: new Date().toISOString(), state: '' };
      const already = x.m.msgId ? sentAlready_(x.m.msgId) : null;
      if (already) {
        r.state = 'sent'; // it went out on an earlier try after all: never twice
        r.gmailId = already;
      } else if (Date.now() - Date.parse(x.m.at) > LATE_MS) r.state = 'late';
      else if (x.m.kind === 'followup' && x.m.after && replied_(x.m.to, x.m.after)) r.state = 'replied';
      else {
        if (sent > 0) Utilities.sleep(10000 + Math.floor(Math.random() * 20000)); // a person's pace
        try {
          // one email per person: a first email only to an address your Sent mail doesn't have,
          // a follow-up only after exactly one
          if (x.m.to && sentTo_(x.m.to) >= (x.m.kind === 'followup' ? 2 : 1)) {
            r.state = 'repeat';
            props.setProperty('r:' + x.id, JSON.stringify(r));
            drop_(props, x.id);
            continue;
          }
          const raw = DriveApp.getFileById(x.m.file).getBlob().getDataAsString();
          const req = { raw: raw };
          const thread = x.m.inReplyTo ? threadOf_(x.m.inReplyTo) : null;
          if (thread) req.threadId = thread;
          const res = Gmail.Users.Messages.send(req, 'me');
          r.state = 'sent';
          r.gmailId = res.id;
          sent++;
        } catch (err) {
          const msg = String((err && err.message) || err);
          x.m.tries = (x.m.tries || 0) + 1;
          if (x.m.tries < 3 && /limit|quota|rate|backend|internal|timed? ?out|try again/i.test(msg)) {
            props.setProperty('q:' + x.id, JSON.stringify(x.m)); // try again on the next run
            continue;
          }
          r.state = 'failed';
          r.error = msg.slice(0, 300);
        }
      }
      props.setProperty('r:' + x.id, JSON.stringify(r));
      drop_(props, x.id);
    }
  } finally {
    lock.releaseLock();
  }
}

/** The message with this Message-ID in your Sent mail, if it already went out. */
function sentAlready_(msgId) {
  try {
    const r = Gmail.Users.Messages.list('me', { q: 'in:sent rfc822msgid:' + String(msgId).replace(/[<>]/g, ''), maxResults: 1 });
    return r.messages && r.messages.length ? r.messages[0].id : null;
  } catch (e) {
    return null;
  }
}

/** How many emails your Sent mail has to this address, any time (stops counting at 3). */
function sentTo_(to) {
  const r = Gmail.Users.Messages.list('me', { q: 'in:sent to:' + String(to).trim(), maxResults: 3 });
  return (r.messages || []).length;
}

/** Did this person write to you since the given time? (a follow-up isn't sent then) */
function replied_(to, afterIso) {
  const d = new Date(afterIso);
  const q = 'from:' + to + ' after:' + Utilities.formatDate(d, 'UTC', 'yyyy/MM/dd');
  return GmailApp.search(q, 0, 1).length > 0;
}

/** The Gmail thread of the first email, so the follow-up sits under it in your Sent mail. */
function threadOf_(messageId) {
  try {
    const r = Gmail.Users.Messages.list('me', { q: 'rfc822msgid:' + String(messageId).replace(/[<>]/g, ''), maxResults: 1 });
    return r.messages && r.messages.length ? r.messages[0].threadId : null;
  } catch (e) {
    return null;
  }
}
`;
}
