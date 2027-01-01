import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

/**
 * The job catalogue's working copy, kept between two scheduled runs (1 January 2027). Each run used to copy the
 * whole catalogue again, 60,800 rows, to find a dozen new jobs: at every 20 minutes that's 4.4 million rows a day
 * of a plan that has 16. What a run leaves behind is the catalogue exactly, so the next one can go on from it.
 *
 * Whether it still is, a token says: the run that sends its changes takes the catalogue's token away first, and
 * writes a new one, here and there, only once everything has arrived. Another run, a crash in the middle or a copy
 * from long ago then doesn't match, and everything is copied as before (lib/refresh.ts).
 *
 * On GitHub the file waits in the Actions cache of a public repository, so it's sealed (AES-256-GCM) with a key made
 * from ColdDoor's own secret; a copy that can't be opened is thrown away. Nobody's account is in it.
 */
const MAGIC = Buffer.from("CDK1");

const keyFrom = (secret: string): Buffer => Buffer.from(crypto.hkdfSync("sha256", secret, "colddoor", "catalogue working copy", 32));
const secretHere = (): string | null => process.env.COLDDOOR_KEY_SECRET?.trim() || process.env.FOUNDERLINE_GROUP_TOKEN?.trim() || null;

export const workFile = (): string => process.env.FOUNDERLINE_CATALOG_WORK?.trim() || path.join(process.cwd(), "data", "catalog-work.db");
/** Where the sealed one waits; only where the schedule asks for it. */
export const keptFile = (): string | null => process.env.FOUNDERLINE_KEEP_COPY?.trim() || null;

export function seal(plain: Buffer, secret: string): Buffer {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", keyFrom(secret), iv);
  const body = Buffer.concat([c.update(zlib.gzipSync(plain, { level: 3 })), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), body]);
}
/** What was sealed; null when it's cut short, changed, or from another secret. */
export function unseal(sealed: Buffer, secret: string): Buffer | null {
  try {
    if (!sealed.subarray(0, 4).equals(MAGIC)) return null;
    const d = crypto.createDecipheriv("aes-256-gcm", keyFrom(secret), sealed.subarray(4, 16));
    d.setAuthTag(sealed.subarray(16, 32));
    return zlib.gunzipSync(Buffer.concat([d.update(sealed.subarray(32)), d.final()]));
  } catch {
    return null;
  }
}

/** Before a run: the kept copy where the run looks for its working file. Never a reason for the run to fail. */
export function openKept(log: (s: string) => void = () => {}): boolean {
  const from = keptFile();
  const secret = secretHere();
  const to = workFile();
  if (!from || !secret || !fs.existsSync(from) || fs.existsSync(to)) return false;
  try {
    const plain = unseal(fs.readFileSync(from), secret);
    if (!plain) {
      log("The kept copy of the catalogue can't be opened: everything is copied again.");
      return false;
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, plain);
    return true;
  } catch {
    return false;
  }
}

/** After a run that went well. */
export function keepForNext(log: (s: string) => void = () => {}): boolean {
  const to = keptFile();
  const secret = secretHere();
  const from = workFile();
  if (!to || !secret || !fs.existsSync(from)) return false;
  try {
    if (fs.existsSync(`${from}-wal`) && fs.statSync(`${from}-wal`).size > 0) return false; // not all of it is in the file
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(`${to}.new`, seal(fs.readFileSync(from), secret));
    fs.renameSync(`${to}.new`, to);
    log(`Kept the catalogue's working copy for the next run (${Math.round(fs.statSync(to).size / 1e6)} MB, sealed)`);
    return true;
  } catch {
    return false; // the next run copies everything, as before
  }
}
