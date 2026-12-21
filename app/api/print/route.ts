import { NextResponse } from "next/server";
import { PRINT_HEADER, printKeyFits, printKeyTime } from "@/lib/print-key";

export const dynamic = "force-dynamic";
/**
 * Keep this number different from every other route's. Vercel packs routes with the same limit into one
 * function, and this one must stay alone: it carries Chromium (65 MB), and the pages must start without it.
 */
export const maxDuration = 90;

const MAX_HTML = 1_000_000;

/** Prints a résumé on Vercel. Only the app calls it (lib/pdf.ts), with a signature of the HTML it sends. */
export async function POST(req: Request) {
  const key = req.headers.get(PRINT_HEADER);
  if (!process.env.VERCEL || printKeyTime(key) === null) return new NextResponse("Unauthorized", { status: 401 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_HTML) return new NextResponse("Too large", { status: 413 });
  const html = await req.text();
  if (html.length > MAX_HTML) return new NextResponse("Too large", { status: 413 });
  if (!printKeyFits(key, html)) return new NextResponse("Unauthorized", { status: 401 });
  try {
    const { printHosted } = await import("@/lib/print-hosted");
    const pdf = await printHosted(html);
    return new NextResponse(Buffer.from(pdf), { headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store" } });
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    console.error(`PDF not printed: ${why}`);
    return new NextResponse(why.slice(0, 300), { status: 500 });
  }
}
