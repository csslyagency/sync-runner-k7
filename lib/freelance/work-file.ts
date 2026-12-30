import crypto from "node:crypto";
import { getUser, tenantOf } from "../accounts";
import { db, parseJson } from "../db";
import { getFile, putFile } from "../files";
import { mainResume } from "../resumes-here";
import { setting } from "../settings";
import { currentTenant, runAs } from "../tenant";
import { FILE_MAX_MB } from "./file-limit";
import { ProposalError } from "./proposal-error";
import { freelanceDb, putWorkSetting } from "./schema";

/**
 * The one PDF this workspace may send along: a contractor's CV, a studio's one-page introduction.
 * It's this workspace's own copy, uploaded here or copied from Regular Jobs when its owner presses
 * the button; the job search's résumé is never attached by itself. An approval keeps the file's
 * fingerprint, and what's sent has to match it, so a file changed since never goes out unseen.
 */

export interface WorkFile {
  ref: string;
  name: string;
  hash: string;
  size: number;
  at: string;
  from: "upload" | "resume";
}

const KEY = "work_file";
export const FILE_MAX = FILE_MAX_MB * 1024 * 1024;

export function workFile(): WorkFile | null {
  const f = parseJson<WorkFile | null>(setting(KEY), null);
  return f?.ref && f.hash ? f : null;
}

const hashOf = (bytes: Uint8Array): string => crypto.createHash("sha256").update(bytes).digest("hex");

/** Nothing that may still go out has it: the old copy isn't needed any more. */
function dropUnused(ref: string): void {
  const used = freelanceDb().prepare("SELECT 1 AS ok FROM proposal_sends WHERE file_ref = ? AND state IN ('scheduled', 'sending', 'unknown') LIMIT 1").get(ref);
  if (!used) db().prepare("DELETE FROM files WHERE name = ?").run(ref.replace(/^db:/, ""));
}

export function saveWorkFile(fileName: string, bytes: Uint8Array, from: WorkFile["from"]): WorkFile {
  if (bytes.byteLength > FILE_MAX) throw new ProposalError(`That PDF is over ${FILE_MAX_MB} MB. Use a smaller one: large files are what mail filters stop first.`);
  if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") throw new ProposalError("That file isn't a PDF.");
  const name = `${(fileName || "file").replace(/\.pdf$/i, "").replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(0, 80) || "file"}.pdf`;
  const hash = hashOf(bytes);
  const was = workFile();
  const f: WorkFile = { ref: putFile(`work/${hash.slice(0, 32)}.pdf`, bytes), name, hash, size: bytes.byteLength, at: new Date().toISOString(), from };
  putWorkSetting(KEY, JSON.stringify(f));
  if (was && was.ref !== f.ref) dropUnused(was.ref);
  return f;
}

/** Is there a résumé in this person's own Regular Jobs that could be copied here? Only whether. */
export function hasResume(): boolean {
  const u = getUser(currentTenant()?.userId ?? 0);
  return Boolean(u && runAs(tenantOf(u), () => mainResume()));
}

/** The person's own résumé, copied here because they pressed the button. */
export function copyResume(): WorkFile {
  const u = getUser(currentTenant()?.userId ?? 0);
  const found = u
    ? runAs(tenantOf(u), () => {
        const f = getFile(mainResume()?.ref);
        return f && { bytes: f.bytes, name: setting("resume_filename") || mainResume()?.filename || f.name.split("/").pop() || "resume.pdf" };
      })
    : null;
  if (!found) throw new ProposalError("There's no résumé in your Regular Jobs workspace yet. Upload a PDF here instead.");
  return saveWorkFile(found.name, found.bytes, "resume");
}

export function removeWorkFile(): void {
  const was = workFile();
  putWorkSetting(KEY, "");
  if (was) dropUnused(was.ref);
}

/** What goes along with an approved email: exactly the file that was approved, or nothing goes at all. */
export function approvedFile(f: { ref: string; name: string; hash: string }): { filename: string; content: Buffer; contentType: string } {
  const got = getFile(f.ref);
  if (!got || hashOf(got.bytes) !== f.hash) throw new ProposalError("The file that was approved with it isn't there any more. Approve it again.");
  return { filename: f.name, content: got.bytes, contentType: "application/pdf" };
}
