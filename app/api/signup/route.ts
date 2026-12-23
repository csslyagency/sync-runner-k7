import { NextResponse } from "next/server";
import { AccountError, createAccount } from "@/lib/accounts";
import { AUTH_COOKIE, SESSION_DAYS, signSession } from "@/lib/auth";
import { multiUser } from "@/lib/tenant";

export const maxDuration = 120; // making a person's database can take a few seconds

export async function POST(req: Request) {
  const url = new URL(req.url);
  if (!multiUser()) return NextResponse.redirect(new URL("/login", url), 303);
  const form = await req.formData();
  try {
    const user = await createAccount({
      email: String(form.get("email") ?? ""),
      name: String(form.get("name") ?? ""),
      password: String(form.get("password") ?? ""),
      code: String(form.get("code") ?? ""),
    });
    const res = NextResponse.redirect(new URL("/welcome", url), 303);
    res.cookies.set(AUTH_COOKIE, await signSession(user.id, user.session_version), {
      httpOnly: true,
      secure: url.protocol === "https:",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * SESSION_DAYS,
    });
    return res;
  } catch (err) {
    const code = err instanceof AccountError && err.code ? err.code : "failed";
    if (code === "failed") console.error("signup failed:", err instanceof Error ? err.message.slice(0, 200) : err);
    return NextResponse.redirect(new URL(`/signup?error=${code}`, url), 303);
  }
}
