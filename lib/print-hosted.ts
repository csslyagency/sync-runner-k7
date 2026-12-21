import fs from "node:fs";
import path from "node:path";

/**
 * HTML → PDF with the serverless Chromium. Only /api/print may import this file: whatever imports it
 * ships 65 MB of Chromium (next.config.ts), and a page that does makes every first visit wait for it.
 * Vercel's servers have no Helvetica or Arial, so the page gets Arimo (same letter widths as Arial),
 * which keeps the one-page layout.
 */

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

export async function printHosted(html: string): Promise<Uint8Array> {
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
