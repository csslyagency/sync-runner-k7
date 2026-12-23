import { gmailLimitUntil } from "./gmail-limit";
import crypto from "node:crypto";
import MailComposer from "nodemailer/lib/mail-composer";
import { db, now, parseJson } from "./db";
import { gmailAddress } from "./gmail-account";
import type { RunLogger } from "./runner";
import { attachmentFile } from "./resume-versions";
import { getSecret, setSecret } from "./secrets";
import { deleteSetting, getSettings, putSetting, setting } from "./settings";
import { cleanControl } from "./text";
import { holdStaleEmails } from "./freshness";
import type { DraftRow, Settings } from "./types";
import { gmailSentFor, repeatProblem, sentIn } from "./repeat-guard";
import { GAS_SCRIPT_VERSION } from "./gas-script";
import { messageIdFor, neverLeft, oneAtATime } from "./send-state";
import { stoppedForAll } from "./stop";
import { Told } from "./told";

/**
 * Sending through Google (lib/gas-script.ts runs in your Google account): your emails go out
 * from your Gmail at their planned times on Google's servers, so the Mac can be closed.
 *
 * Whenever ColdDoor runs (the Mac's hourly job, or you opening the website, even on your
 * phone) it uploads every email planned for the next three days that Google doesn't have yet,
 * as a finished message (From your Gmail, Date = its planned time, résumé attached, follow-ups
 * answering the first email). Google's answer says what it sent, which follow-ups it skipped
 * because the person wrote to you, and which ran late (more than 90 minutes) and need a new
 * time. A cancelled email (a reply came, or you pressed Cancel) is removed at Google.
 *
 * drafts.provider_ref: 'gas' = waiting at Google; 'gas:<gmail id>' = sent by Google.
 *
 * One hand-over at a time (lib/send-state.ts oneAtATime), and an email is marked as Google's right
 * before it's uploaded: when the answer never comes it stays marked, and the next sync asks Google
 * what it has, instead of uploading it a second time.
 */

export class GasError extends Told {
  /** `untouched`: certain that Google's side did nothing with the request (never reached, or refused at the door). */
  constructor(
    message: string,
    readonly untouched = false,
  ) {
    super(message);
  }
}

const AHEAD_MS = 72 * 3_600_000;
const SOON_MS = 3 * 60_000; // later than this from now, or it's planned again instead of uploaded
const EVERY_MS = 10 * 60_000;
const BATCH = 8;
/** A hand-over that hasn't ended after this long has died with its process. */
const HAND_OVER_MS = 10 * 60_000;

export function gasReady(): boolean {
  return Boolean(setting("gas_url") && getSecret("gas_token"));
}

/** The token the script checks; made once and kept (encrypted) with your other keys. */
export function gasToken(): string {
  let t = getSecret("gas_token");
  if (!t) {
    t = crypto.randomBytes(24).toString("base64url");
    setSecret("gas_token", t);
  }
  return t;
}

interface GasResult {
  id: string;
  at: string;
  state: "sent" | "late" | "replied" | "failed" | "repeat";
  gmailId?: string;
  error?: string;
}
interface GasResponse {
  ok: boolean;
  error?: string;
  account?: string;
  now?: string;
  cancelled?: string[];
  queued?: string[];
  results?: GasResult[];
  /** the script's version (missing before version 2) */
  version?: number;
}

async function gasPost(body: Record<string, unknown>, url = setting("gas_url") ?? ""): Promise<GasResponse> {
  if (!url) throw new GasError("The Google sender isn't connected.");
  let r: Response;
  try {
    // Apps Script answers a POST with a redirect to the result, which fetch follows
    r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: gasToken(), ...body }), redirect: "follow", signal: AbortSignal.timeout(90_000) });
  } catch (err) {
    throw new GasError(`Couldn't reach your Google sender (${err instanceof Error ? err.message : err}).`, neverLeft((err as { cause?: unknown } | null)?.cause));
  }
  const text = await r.text();
  let j: GasResponse;
  try {
    j = JSON.parse(text) as GasResponse;
  } catch {
    throw new GasError(
      r.status === 200
        ? "Google answered with a web page, not the script's reply: check the deployment is a Web app, executed as you, with access for Anyone."
        : `Google answered HTTP ${r.status}. Check the web app address.`,
      [401, 403, 404, 410].includes(r.status),
    );
  }
  if (!j.ok) throw new GasError(j.error === "wrong token" ? "The script's token doesn't match: copy the setup script from Settings again and redeploy." : `The script said: ${j.error}`, j.error === "wrong token");
  return j;
}

/** Checks a web app address and that it runs as the Gmail you send from, then saves it. */
export async function connectGas(url: string): Promise<string> {
  const clean = url.trim();
  if (!/^https:\/\/script\.google\.com\/(a\/[^/]+\/)?macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(clean))
    throw new GasError("Paste the Web app URL from Deploy → Manage deployments (it starts https://script.google.com/macros/s/ and ends /exec).");
  const res = await gasPost({}, clean);
  const account = (res.account ?? "").toLowerCase();
  if (account && gmailAddress() && account !== gmailAddress())
    throw new GasError(`That script runs as ${account}, but ColdDoor sends from ${gmailAddress()}. Make the script while signed in to ${gmailAddress()}.`);
  putSetting("gas_url", clean);
  putSetting("gas_error", "");
  return account || gmailAddress();
}

export function disconnectGas(): void {
  for (const k of ["gas_url", "gas_synced_at", "gas_error", "gas_ack", "gas_cancel", "gas_queued"]) deleteSetting(k);
  // what was waiting at Google is planned again (and, with the script gone, sent from the Mac)
  db().prepare("UPDATE drafts SET status = 'approved', sent_at = NULL, provider_ref = NULL, message_id = NULL, updated_at = ? WHERE status = 'scheduled' AND provider_ref = 'gas'").run(now());
}

/** The finished message for one email, as Google will send it. */
export async function composeForGoogle(d: DraftRow, s: Settings = getSettings()): Promise<{ raw: string; messageId: string }> {
  const conn = db();
  const parent = d.parent_id ? (conn.prepare("SELECT message_id FROM drafts WHERE id = ?").get(d.parent_id) as { message_id: string | null } | undefined) : undefined;
  const file = d.kind === "first" && s.attach_resume ? attachmentFile(d) : null;
  const address = gmailAddress();
  const messageId = messageIdFor(address);
  const mail = new MailComposer({
    from: { name: d.sender_name || s.sender_name || address, address },
    to: d.to_name && !/inbox|\(HN\)/i.test(d.to_name) ? { name: d.to_name, address: d.to_email! } : d.to_email!,
    subject: cleanControl(d.subject),
    text: cleanControl(d.body),
    date: d.sent_at ? new Date(d.sent_at) : new Date(),
    messageId,
    ...(file ? { attachments: [{ filename: file.filename, content: file.content, contentType: file.contentType }] } : {}),
    ...(parent?.message_id ? { inReplyTo: parent.message_id, references: [parent.message_id] } : {}),
  });
  const buf = await mail.compile().build();
  return { raw: buf.toString("base64url"), messageId };
}

/** Removes emails from Google's queue now; if Google can't be reached, on the next sync. */
export async function gasCancel(ids: number[]): Promise<boolean> {
  if (!ids.length) return true;
  try {
    await gasPost({ cancel: ids.map(String) });
    return true;
  } catch {
    const pending = new Set(parseJson<string[]>(setting("gas_cancel"), []));
    for (const id of ids) pending.add(String(id));
    putSetting("gas_cancel", JSON.stringify([...pending]));
    return false;
  }
}

export function gasSyncDue(): boolean {
  return gasReady() && Date.now() - Date.parse(setting("gas_synced_at") ?? "1970-01-01") > EVERY_MS;
}

export interface GasSync {
  uploaded: number;
  sent: number;
  replanned: number;
  skipped: number;
  failed: number;
  /** not sent: the address already had an email from you */
  repeats: number;
  waiting: number;
  note: string;
  /** nothing done here: another run is at it right now */
  busy?: boolean;
}

const NOTHING: GasSync = { uploaded: 0, sent: 0, replanned: 0, skipped: 0, failed: 0, repeats: 0, waiting: 0, note: "" };

/**
 * Uploads what's planned, applies what Google did, and plans again what ran late. One run at a
 * time; with `wait`, it waits for the other one (up to half a minute) and then takes its turn.
 */
export async function syncGoogle(log: RunLogger = () => {}, { wait = false }: { wait?: boolean } = {}): Promise<GasSync> {
  if (!gasReady()) return { ...NOTHING };
  for (let tries = 0; ; tries++) {
    const done = await oneAtATime("google", HAND_OVER_MS, () => handOver(log));
    if (done) return done;
    if (!wait || tries >= 6) return { ...NOTHING, busy: true, note: wait ? "another run is handing emails to Google right now" : "" };
    await new Promise((r) => setTimeout(r, 5000));
  }
}

async function handOver(log: RunLogger): Promise<GasSync> {
  const conn = db();
  const s = getSettings();
  const soon = new Date(Date.now() + SOON_MS).toISOString();
  const out = { ...NOTHING };
  // emails about roles that went old or closed don't go out; ones already at Google are cancelled below
  const held = holdStaleEmails(log);
  // Gmail's own sending limit was reached (lib/gmail-limit.ts): nothing goes out before it lifts.
  // Planned and uploaded emails due before then are planned again after it; the uploaded ones are
  // no longer waiting here, so they're cancelled at Google below.
  const pause = gmailLimitUntil();
  if (pause) {
    const paused = conn
      .prepare("UPDATE drafts SET status = 'approved', sent_at = NULL, provider_ref = NULL, message_id = NULL, updated_at = ? WHERE status = 'scheduled' AND provider = 'gmail' AND sent_at < ?")
      .run(now(), new Date(pause).toISOString()).changes;
    out.replanned += paused;
    if (paused) log(`Gmail's sending limit: ${paused} email${paused === 1 ? "" : "s"} due before ${new Date(pause).toISOString().slice(0, 16).replace("T", " ")} UTC will be planned after that`);
  }
  // planned, never uploaded, and its time is (nearly) here: planned again instead of sent late
  out.replanned += conn
    .prepare("UPDATE drafts SET status = 'approved', sent_at = NULL, updated_at = ? WHERE status = 'scheduled' AND provider = 'gmail' AND provider_ref IS NULL AND sent_at <= ?")
    .run(now(), soon).changes;
  // draft-only mode, dry runs and the emergency stop hand nothing new to Google
  const sendingOff = s.send_mode === "draft" || s.send_mode === "dryrun" || Boolean(stoppedForAll());
  const toUpload = sendingOff
    ? []
    : (conn
        .prepare("SELECT * FROM drafts WHERE status = 'scheduled' AND provider = 'gmail' AND provider_ref IS NULL AND sent_at > ? AND sent_at <= ? ORDER BY sent_at")
        .all(soon, new Date(Date.now() + AHEAD_MS).toISOString()) as DraftRow[]);
  // last look before Google gets them: ColdDoor's own records, then your Gmail's Sent mail
  const inGmail = toUpload.length ? await gmailSentFor(toUpload, log) : null;
  const uploadable: DraftRow[] = [];
  const address = gmailAddress();
  for (const d of toUpload) {
    const bound = (d.sender_email ?? "").trim().toLowerCase();
    if (bound && bound !== address) {
      // it was approved for another Gmail: never quietly sent from this one
      conn
        .prepare("UPDATE drafts SET status = 'draft', sent_at = NULL, error = ?, updated_at = ? WHERE id = ? AND status = 'scheduled' AND provider_ref IS NULL")
        .run(`It was approved to go from ${bound}, and ${address} is connected now. Approve it again to send it from ${address}`, now(), d.id);
      log(`  Back to review #${d.id}: it was approved for another Gmail address`);
      continue;
    }
    const why = repeatProblem(d, sentIn(inGmail, d.to_email));
    if (!why) {
      uploadable.push(d);
      continue;
    }
    out.repeats += conn.prepare("UPDATE drafts SET status = 'skipped', error = ?, updated_at = ? WHERE id = ? AND status = 'scheduled' AND provider_ref IS NULL").run(why, now(), d.id).changes;
    log(`  Not sent #${d.id} (${d.to_email}): ${why}`);
  }
  const ack = parseJson<string[]>(setting("gas_ack"), []);
  const cancel = parseJson<string[]>(setting("gas_cancel"), []);
  const batches: DraftRow[][] = [];
  for (let i = 0; i < uploadable.length; i += BATCH) batches.push(uploadable.slice(i, i + BATCH));
  if (!batches.length) batches.push([]);
  let res: GasResponse | null = null;
  let inHand: number[] = []; // marked as Google's, not answered for yet
  try {
    for (const [i, batch] of batches.entries()) {
      const emails: Record<string, unknown>[] = [];
      inHand = [];
      for (const d of batch) {
        const { raw, messageId } = await composeForGoogle(d, s);
        const mine = conn
          .prepare("UPDATE drafts SET provider_ref = 'gas', message_id = ?, updated_at = ? WHERE id = ? AND status = 'scheduled' AND provider_ref IS NULL AND sent_at = ? AND updated_at = ?")
          .run(messageId, now(), d.id, d.sent_at, d.updated_at).changes;
        if (!mine) continue; // taken back, edited or planned again meanwhile
        inHand.push(d.id);
        const parent = d.parent_id
          ? (conn.prepare("SELECT sent_at, message_id FROM drafts WHERE id = ?").get(d.parent_id) as { sent_at: string | null; message_id: string | null } | undefined)
          : undefined;
        emails.push({
          id: String(d.id),
          at: d.sent_at,
          to: d.to_email,
          kind: d.kind,
          after: d.kind === "followup" ? (parent?.sent_at ?? d.created_at) : null, // a follow-up isn't sent if they wrote since
          inReplyTo: parent?.message_id ?? null, // so it sits under the first email in your Sent mail
          msgId: messageId, // the script (version 2) looks for it in your Sent mail first, so a retry never sends twice
          raw,
        });
      }
      res = await gasPost({ emails, ack: i === 0 ? ack : [], cancel: i === 0 ? cancel : [] });
      if (i === 0) {
        putSetting("gas_ack", "[]");
        putSetting("gas_cancel", "[]");
      }
      out.uploaded += inHand.length;
      inHand = [];
    }
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    // certain that Google has none of them: uploaded again next time. Otherwise they stay marked,
    // and the next sync settles it by what Google says it has.
    if (inHand.length && (!(err instanceof GasError) || err.untouched))
      conn
        .prepare(`UPDATE drafts SET provider_ref = NULL, message_id = NULL, updated_at = ? WHERE id IN (${inHand.map(() => "?").join(",")}) AND status = 'scheduled' AND provider_ref = 'gas'`)
        .run(now(), ...inHand);
    putSetting("gas_error", why);
    log(`Couldn't sync with your Google sender: ${why}`);
    out.note = "Google sender unreachable (see Settings)";
    return out;
  }
  // what Google did since the last sync
  const applied: string[] = [];
  for (const r of res?.results ?? []) {
    const id = Number(r.id);
    if (!Number.isFinite(id)) continue;
    if (r.state === "sent") {
      out.sent += conn
        .prepare(
          `UPDATE drafts SET status = 'sent', sent_at = ?, provider_ref = ?, error = NULL, updated_at = ?
           WHERE id = ? AND status NOT IN ('sent','replied','interview','closed')`,
        )
        .run(r.at, `gas:${r.gmailId ?? ""}`, now(), id).changes; // whatever happened here since (held back, cancelled, edited): it went out
    } else if (r.state === "late") {
      out.replanned += conn
        .prepare("UPDATE drafts SET status = 'approved', sent_at = NULL, provider_ref = NULL, message_id = NULL, updated_at = ? WHERE id = ? AND status = 'scheduled'")
        .run(now(), id).changes;
    } else if (r.state === "replied") {
      out.skipped += conn
        .prepare("UPDATE drafts SET status = 'skipped', provider_ref = NULL, error = ?, updated_at = ? WHERE id = ? AND status = 'scheduled'")
        .run("Not sent: they wrote to you after the first email", now(), id).changes;
    } else if (r.state === "repeat") {
      out.repeats += conn
        .prepare("UPDATE drafts SET status = 'skipped', provider_ref = NULL, error = ?, updated_at = ? WHERE id = ? AND status = 'scheduled'")
        .run("Not sent: your Gmail's Sent mail already had an email to this address when it was due", now(), id).changes;
    } else if (r.state === "failed") {
      out.failed += conn
        .prepare("UPDATE drafts SET status = 'failed', provider_ref = NULL, error = ?, updated_at = ? WHERE id = ? AND status = 'scheduled'")
        .run(`Google didn't send it: ${r.error ?? "unknown reason"}`, now(), id).changes;
    }
    applied.push(r.id);
  }
  putSetting("gas_ack", JSON.stringify(applied)); // Google forgets them on the next sync
  const queued = new Set(res?.queued ?? []);
  // Waiting at Google but not waiting there as far as this account knows: already sent, taken
  // back, or never made here (15 Dec: an old copy of the data on a Mac uploaded 71 emails that
  // had already gone out). Cancel them, so nobody gets the same email twice.
  const waitingHere = new Set(
    (conn.prepare("SELECT id FROM drafts WHERE status = 'scheduled' AND provider_ref = 'gas'").all() as { id: number }[]).map((d) => String(d.id)),
  );
  const stray = [...queued].filter((id) => !waitingHere.has(id));
  let strayCancelled = 0;
  if (stray.length) {
    try {
      const c = await gasPost({ emails: [], ack: [], cancel: stray });
      for (const id of c.cancelled ?? []) {
        queued.delete(String(id));
        strayCancelled++;
      }
      log(`Cancelled ${strayCancelled} email${strayCancelled === 1 ? "" : "s"} at Google that shouldn't go out (already sent, held back, or not made by this account)`);
    } catch (err) {
      log(`Couldn't cancel ${stray.length} unexpected email(s) at Google: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  // uploaded here but unknown to Google (script reset, or a cancel that went through): upload again, or plan again
  const lost = (conn.prepare("SELECT id, sent_at FROM drafts WHERE status = 'scheduled' AND provider_ref = 'gas'").all() as { id: number; sent_at: string }[]).filter(
    (d) => !queued.has(String(d.id)) && !applied.includes(String(d.id)),
  );
  for (const d of lost) {
    if (d.sent_at > soon) conn.prepare("UPDATE drafts SET provider_ref = NULL, message_id = NULL, updated_at = ? WHERE id = ?").run(now(), d.id);
    else {
      conn.prepare("UPDATE drafts SET status = 'approved', sent_at = NULL, provider_ref = NULL, message_id = NULL, updated_at = ? WHERE id = ?").run(now(), d.id);
      out.replanned++;
    }
  }
  out.waiting = queued.size;
  putSetting("gas_synced_at", now());
  putSetting("gas_version", String(res?.version ?? 1));
  putSetting("gas_error", "");
  putSetting("gas_queued", String(queued.size));
  out.note = [
    out.uploaded ? `${out.uploaded} uploaded to Google` : "",
    out.sent ? `${out.sent} sent by Google` : "",
    out.skipped ? `${out.skipped} follow-ups skipped (they wrote to you)` : "",
    out.replanned ? `${out.replanned} given a new time` : "",
    out.failed ? `${out.failed} failed at Google` : "",
    out.repeats ? `${out.repeats} not sent (you already emailed them)` : "",
    strayCancelled ? `${strayCancelled} cancelled at Google` : "",
    held ? `${held} about old or closed roles held back` : "",
  ]
    .filter(Boolean)
    .join(", ");
  if (out.note) log(`Google sender: ${out.note}; ${out.waiting} waiting there`);
  return out;
}

/** What Settings shows about the Google sender. */
export function gasStatus(): { connected: boolean; url: string; syncedAt: string | null; waiting: number; error: string | null; outdated: boolean } {
  return {
    // the script in your Google account is older than the one ColdDoor gives out now
    outdated: gasReady() && Boolean(setting("gas_synced_at")) && Number(setting("gas_version") || 1) < GAS_SCRIPT_VERSION,
    connected: gasReady(),
    url: setting("gas_url") ?? "",
    syncedAt: setting("gas_synced_at") || null,
    waiting: Number(setting("gas_queued") ?? 0),
    error: setting("gas_error") || null,
  };
}
