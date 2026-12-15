import { NextResponse } from "next/server";
import { RESET_EMAIL_COOKIE, requestReset, ResetMailError } from "@/lib/password-reset";
import { multiUser } from "@/lib/tenant";


const slow = () => new Promise((r) => setTimeout(r, 700)); // same pace for known and unknown emails

export async function POST(req: Request) {
  const url = new URL(req.url);
  if (!multiUser()) return NextResponse.redirect(new URL("/login", url), 303);
  const form = await req.formData();
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.redirect(new URL("/forgot?error=email", url), 303);

  let result: "sent" | "wait";
  try {
    [result] = await Promise.all([requestReset(email), slow()]);
  } catch (e) {
    if (e instanceof ResetMailError) return NextResponse.redirect(new URL("/forgot?error=mail", url), 303);
    console.error("[reset] request failed:", (e as Error).message);
    return NextResponse.redirect(new URL("/forgot?error=other", url), 303);
  }
  const res = NextResponse.redirect(new URL(`/reset?${result === "wait" ? "wait=1" : "sent=1"}`, url), 303);
  res.cookies.set(RESET_EMAIL_COOKIE, email, { httpOnly: true, secure: url.protocol === "https:", sameSite: "lax", path: "/", maxAge: 30 * 60 });
  return res;
}
