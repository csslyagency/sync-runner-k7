import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { recordLogin } from "@/lib/accounts";
import { AUTH_COOKIE, SESSION_DAYS, signSession } from "@/lib/auth";
import { GOOGLE_COOKIE_PATH, GOOGLE_STATE_COOKIE, googleFinish } from "@/lib/google-auth";
import { multiUser } from "@/lib/tenant";

export const maxDuration = 120; // a new account's database can take a few seconds

/** Google sends the browser back here with a code (or an error). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (!multiUser()) return NextResponse.redirect(new URL("/login", url), 303);
  const jar = await cookies();
  let out: Awaited<ReturnType<typeof googleFinish>>;
  try {
    out = await googleFinish(url.searchParams, jar.get(GOOGLE_STATE_COOKIE)?.value, jar.get(AUTH_COOKIE)?.value);
  } catch (err) {
    // a database or network hiccup: back to sign-in with a plain message, never a bare error page
    console.error("[google] sign-in failed:", err instanceof Error ? err.message.slice(0, 200) : err);
    const back = NextResponse.redirect(new URL("/login?error=google_failed", url), 303);
    back.cookies.set(GOOGLE_STATE_COOKIE, "", { path: GOOGLE_COOKIE_PATH, maxAge: 0 });
    return back;
  }
  const go = (path: string) => NextResponse.redirect(new URL(path, url), 303);

  let res: NextResponse;
  if (!out.ok) {
    // sign-up rules (closed, full…) are explained on the sign-up page; Google problems where they started
    const target = !out.code.startsWith("google_")
      ? `/signup?error=${out.code}`
      : out.from === "account"
        ? `/account?google=${out.code}`
        : `/${out.from}?error=${out.code}`;
    res = go(target);
  } else if ("linked" in out) {
    res = go("/account?google=connected");
  } else {
    recordLogin(out.user.id);
    res = go(out.created ? "/welcome" : out.from === "signup" ? "/start" : out.next);
    res.cookies.set(AUTH_COOKIE, await signSession(out.user.id, out.user.session_version), {
      httpOnly: true,
      secure: url.protocol === "https:",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * SESSION_DAYS,
    });
  }
  res.cookies.set(GOOGLE_STATE_COOKIE, "", { path: GOOGLE_COOKIE_PATH, maxAge: 0 });
  return res;
}
