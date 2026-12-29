import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { siteUrl } from "./hosted";
import { PRINT_HEADER, PRINT_PATH, printKey } from "./print-key";
import { Told } from "./told";

/**
 * HTML → PDF. On your Mac: the installed Google Chrome, headless. On Vercel: /api/print, the only
 * function that carries a serverless Chromium (lib/print-hosted.ts).
 */

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const hosted = () => Boolean(process.env.VERCEL);

/** A local stand-in that prints, for tests; normally unset. */
const standIn = () => process.env.COLDDOOR_PRINT_URL?.trim() || "";

export function canPrintPdf(): boolean {
  return Boolean(standIn()) || hosted() || fs.existsSync(CHROME);
}

export async function printPdf(html: string): Promise<Uint8Array> {
  if (standIn()) return new Uint8Array(await (await fetch(standIn(), { method: "POST", body: html })).arrayBuffer());
  return hosted() ? printOnVercel(html) : printWithChrome(html);
}

function printWithChrome(html: string): Promise<Uint8Array> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "founderline-pdf-"));
  const htmlPath = path.join(dir, "page.html");
  const pdfPath = path.join(dir, "page.pdf");
  fs.writeFileSync(htmlPath, html);
  return new Promise((resolve, reject) =>
    execFile(
      CHROME,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-pdf-header-footer",
        "--no-first-run",
        `--user-data-dir=${path.join(dir, "profile")}`,
        "--run-all-compositor-stages-before-draw",
        "--virtual-time-budget=10000",
        `--print-to-pdf=${pdfPath}`,
        `file://${htmlPath}`,
      ],
      { timeout: 60_000 },
      (err) => {
        try {
          if (!fs.existsSync(pdfPath)) return reject(err ?? new Error("Chrome printed nothing"));
          resolve(new Uint8Array(fs.readFileSync(pdfPath)));
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      },
    ),
  );
}

/** Vercel: Chromium lives in a function of its own, so the pages don't have to carry it. */
async function printOnVercel(html: string): Promise<Uint8Array> {
  const res = await fetch(`${siteUrl()}${PRINT_PATH}`, {
    method: "POST",
    headers: { "Content-Type": "text/html; charset=utf-8", [PRINT_HEADER]: printKey(html) },
    body: html,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    console.error("[pdf] printing failed:", res.status, (await res.text().catch(() => "")).slice(0, 200));
    throw new Told(`The PDF couldn't be made (${res.status}). Try again in a minute.`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (Buffer.from(bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") throw new Told("The PDF couldn't be made. Try again in a minute.");
  return bytes;
}
