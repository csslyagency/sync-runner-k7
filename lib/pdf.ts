import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * HTML → PDF. On your Mac: the installed Google Chrome, headless. On Vercel: a
 * serverless Chromium build. Vercel's servers have no Helvetica or Arial, so the
 * page gets Arimo (same letter widths as Arial), which keeps the one-page layout.
 */

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const hosted = () => Boolean(process.env.VERCEL);

export function canPrintPdf(): boolean {
  return hosted() || fs.existsSync(CHROME);
}

export async function printPdf(html: string): Promise<Uint8Array> {
  return hosted() ? printServerless(html) : printWithChrome(html);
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

let fontCss: string | null = null;
function arimoCss(): string {
  if (fontCss !== null) return fontCss;
  const dir = path.join(process.cwd(), "node_modules", "@fontsource", "arimo", "files");
  const face = (weight: number, style: string) => {
    const file = path.join(dir, `arimo-latin-${weight}-${style}.woff2`);
    if (!fs.existsSync(file)) return "";
    return `@font-face{font-family:"Arimo";font-style:${style};font-weight:${weight};src:url(data:font/woff2;base64,${fs.readFileSync(file).toString("base64")}) format("woff2");}`;
  };
  fontCss = [face(400, "normal"), face(400, "italic"), face(600, "normal"), face(700, "normal")].join("");
  return fontCss;
}

async function printServerless(html: string): Promise<Uint8Array> {
  const chromium = (await import("@sparticuz/chromium")).default;
  const puppeteer = (await import("puppeteer-core")).default;
  const withFont = html
    .replace("<style>", `<style>${arimoCss()}`)
    .replace(/font-family:\s*"Helvetica Neue", Helvetica, Arial, sans-serif/, 'font-family: "Helvetica Neue", Helvetica, Arial, Arimo, sans-serif');
  const browser = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(withFont, { waitUntil: "load" });
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    return new Uint8Array(pdf);
  } finally {
    await browser.close();
  }
}
