import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { AUTH_COOKIE, verifySession } from "@/lib/auth";
import { GOOGLE_COOKIE_PATH, GOOGLE_STATE_COOKIE, googleStart, safePath, type GoogleFrom } from "@/lib/google-auth";
import { multiUser } from "@/lib/tenant";

/** "Continue with Google": off to Google's account chooser (?from=login|signup|account, ?next=/page). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (!multiUser()) return NextResponse.redirect(new URL("/login", url), 303);
  const asked = url.searchParams.get("from");
  const from: GoogleFrom = asked === "signup" ? "signup" : asked === "account" ? "account" : "login";
  const fallback = from === "account" ? "/account" : "/dashboard";
  const nextAsked = url.searchParams.get("next");
  const next = !nextAsked || nextAsked === "/" ? fallback : safePath(nextAsked, fallback);

  // connecting Google from the Account page needs someone signed in
  if (from === "account" && !(await verifySession((await cookies()).get(AUTH_COOKIE)?.value))) {
    return NextResponse.redirect(new URL("/login?next=%2Faccount", url), 303);
  }
  const start = googleStart(url.origin, from, next);
  if (!start) {
    const back = from === "account" ? "/account?google=google_off" : `/${from}?error=google_off`;
    return NextResponse.redirect(new URL(back, url), 303);
  }
  const res = NextResponse.redirect(start.location, 303);
  res.cookies.set(GOOGLE_STATE_COOKIE, start.cookie, {
    httpOnly: true,
    secure: url.protocol === "https:",
    sameSite: "lax", // sent when Google sends the browser back
    path: GOOGLE_COOKIE_PATH,
    maxAge: 10 * 60,
  });
  return res;
}
