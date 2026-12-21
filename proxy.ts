import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, safeEqual, sessionToken, verifySession } from "@/lib/auth";

/**
 * Every request passes through here.
 * - Accounts (FOUNDERLINE_MULTI_USER=1): a signed session cookie names the person; without one,
 *   only the sign-in and sign-up pages and the scheduler's route (which checks its own secret)
 *   are reachable. The app then checks the account itself (disabled, password changed).
 * - One password (APP_PASSWORD): the original single-user lock.
 * - On your Mac with neither, the app is open (only you can reach localhost).
 */
const PUBLIC = new Set(["/login", "/signup", "/forgot", "/reset", "/api/login", "/api/signup", "/api/forgot", "/api/reset", "/api/auth/google", "/api/auth/google/callback", "/privacy"]);

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const accounts = process.env.FOUNDERLINE_MULTI_USER === "1";
  const password = process.env.APP_PASSWORD;
  const hosted = Boolean(process.env.VERCEL);
  if (!accounts && !password && !hosted) return NextResponse.next();
  if (PUBLIC.has(pathname)) return NextResponse.next();
  // Vercel's scheduler can't sign in; the cron route refuses anything without its secret
  if (pathname.startsWith("/api/cron/")) return NextResponse.next();
  // the app calls its own PDF route; that route refuses anything without a signature of what it sends
  if (pathname === "/api/print") return NextResponse.next();
  // the browser extension has no session cookie; its routes refuse anything without a valid extension key
  if (pathname.startsWith("/api/ext/")) return NextResponse.next();

  const token = req.cookies.get(AUTH_COOKIE)?.value ?? "";
  if (accounts) {
    if (await verifySession(token)) return NextResponse.next();
  } else {
    if (!password) {
      return new NextResponse("Founderline is locked. Add APP_PASSWORD in this Vercel project's Environment Variables, then redeploy.", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    if (token && safeEqual(token, await sessionToken(password))) return NextResponse.next();
  }
  if (pathname.startsWith("/api/")) return new NextResponse("Sign in first", { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
