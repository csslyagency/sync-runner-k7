import { NextResponse } from "next/server";
import { recordLogin } from "@/lib/accounts";
import { AUTH_COOKIE, SESSION_DAYS, signSession } from "@/lib/auth";
import { completeReset, RESET_EMAIL_COOKIE } from "@/lib/password-reset";
import { multiUser } from "@/lib/tenant";

const slow = () => new Promise((r) => setTimeout(r, 900)); // slows down code guessing

export async function POST(req: Request) {
  const url = new URL(req.url);
  if (!multiUser()) return NextResponse.redirect(new URL("/login", url), 303);
  const form = await req.formData();
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 200);
  const code = String(form.get("code") ?? "").slice(0, 20);
  const password = String(form.get("password") ?? "");

  const done = completeReset(email, code, password);
  if ("error" in done) {
    if (done.error === "code") await slow();
    return NextResponse.redirect(new URL(`/reset?error=${done.error}`, url), 303);
  }
  // signed in with the new password; every other session (and the extension's key) has ended
  recordLogin(done.user.id);
  const secure = url.protocol === "https:";
  const res = NextResponse.redirect(new URL("/dashboard", url), 303);
  res.cookies.set(AUTH_COOKIE, await signSession(done.user.id, done.user.session_version), {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * SESSION_DAYS,
  });
  res.cookies.set(RESET_EMAIL_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
