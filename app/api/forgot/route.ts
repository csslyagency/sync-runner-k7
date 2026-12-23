import { after, NextResponse } from "next/server";
import { RESET_EMAIL_COOKIE, sendResetCode } from "@/lib/password-reset";
import { multiUser } from "@/lib/tenant";

export const maxDuration = 60; // the code is emailed after the answer

export async function POST(req: Request) {
  const url = new URL(req.url);
  if (!multiUser()) return NextResponse.redirect(new URL("/login", url), 303);
  const form = await req.formData();
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.redirect(new URL("/forgot?error=email", url), 303);

  // answered first: neither the words nor the time it takes say whether there's an account
  after(() => sendResetCode(email));
  const res = NextResponse.redirect(new URL("/reset?sent=1", url), 303);
  res.cookies.set(RESET_EMAIL_COOKIE, email, { httpOnly: true, secure: url.protocol === "https:", sameSite: "lax", path: "/", maxAge: 30 * 60 });
  return res;
}
