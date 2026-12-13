import fs from "node:fs";
import path from "node:path";
import { db, now } from "./db";
import { multiUser } from "./tenant";

/**
 * Files (resume PDFs, uploads, tailored resumes) live in the database, not on disk,
 * so the hosted app and your Mac see the same ones. References look like "db:<name>".
 */

export function putFile(name: string, bytes: Uint8Array, mime = "application/pdf"): string {
  if (!bytes || bytes.byteLength === 0) throw new Error(`Refusing to store an empty file (${name})`);
  db()
    .prepare(
      `INSERT INTO files (name, mime, bytes, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET mime = excluded.mime, bytes = excluded.bytes, updated_at = excluded.updated_at`,
    )
    .run(name, mime, Buffer.from(bytes), now());
  return `db:${name}`;
}

export function getFile(ref: string | null | undefined): { name: string; mime: string; bytes: Buffer } | null {
  if (!ref) return null;
  if (ref.startsWith("db:")) {
    const row = db().prepare("SELECT name, mime, bytes FROM files WHERE name = ?").get(ref.slice(3)) as
      | { name: string; mime: string; bytes: Uint8Array | ArrayBuffer }
      | undefined;
    if (!row) return null;
    const bytes = Buffer.from(row.bytes instanceof ArrayBuffer ? new Uint8Array(row.bytes) : row.bytes);
    return { name: row.name, mime: row.mime, bytes };
  }
  // older rows may still point at a file on this Mac (never with accounts: only the database counts)
  if (!multiUser() && fs.existsSync(ref)) return { name: path.basename(ref), mime: "application/pdf", bytes: fs.readFileSync(ref) };
  return null;
}

export function fileExists(ref: string | null | undefined): boolean {
  if (!ref) return false;
  if (ref.startsWith("db:")) return Boolean(db().prepare("SELECT 1 AS ok FROM files WHERE name = ?").get(ref.slice(3)));
  return !multiUser() && fs.existsSync(ref);
}

/** One-time move of files that earlier versions kept on disk into the database. */
export function importLocalFiles(): { moved: number } {
  if (multiUser()) return { moved: 0 };
  const conn = db();
  let moved = 0;
  const setting = conn.prepare("SELECT value FROM settings WHERE key = 'resume_path'").get() as { value: string } | undefined;
  if (setting?.value && !setting.value.startsWith("db:") && fs.existsSync(setting.value)) {
    const name = path.basename(setting.value);
    const ref = putFile(`resume/${name}`, fs.readFileSync(setting.value));
    conn.prepare("UPDATE settings SET value = ? WHERE key = 'resume_path'").run(ref);
    conn
      .prepare("INSERT INTO settings (key, value) VALUES ('resume_filename', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(name);
    moved++;
  }
  const drafts = conn.prepare("SELECT id, resume_path FROM drafts WHERE resume_path IS NOT NULL AND resume_path NOT LIKE 'db:%'").all() as {
    id: number;
    resume_path: string;
  }[];
  for (const d of drafts) {
    if (!fs.existsSync(d.resume_path)) continue;
    const ref = putFile(`resumes/draft-${d.id}.pdf`, fs.readFileSync(d.resume_path));
    conn.prepare("UPDATE drafts SET resume_path = ? WHERE id = ?").run(ref, d.id);
    moved++;
  }
  const json = path.join(process.cwd(), "data", "resume.json");
  const hasJson = conn.prepare("SELECT 1 AS ok FROM settings WHERE key = 'resume_json'").get();
  if (!hasJson && fs.existsSync(json)) {
    conn.prepare("INSERT INTO settings (key, value) VALUES ('resume_json', ?)").run(fs.readFileSync(json, "utf8"));
    moved++;
  }
  return { moved };
}
