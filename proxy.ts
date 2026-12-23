import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, fromElsewhere, safeEqual, sessionToken, verifySession } from "@/lib/auth";

/** lib/session.ts, PATH_HEADER (not imported from there: that file is the server's, not this gate's). */
const PATH_HEADER = "x-cd-path";

/**
 * Every request passes through here.
 * - Accounts (FOUNDERLINE_MULTI_USER=1): a signed session cookie names the person; without one,
 *   only the sign-in and sign-up pages and the scheduler's route (which checks its own secret)
 *   are reachable. The app then checks the account itself (disabled, password changed).
 * - One password (APP_PASSWORD): the original single-user lock.
 * - On your Mac with neither, the app is open (only you can reach localhost).
 *
 * It also tells the app which page was asked for: the address decides which workspace a page and its
 * buttons belong to (lib/session.ts). Whatever a browser sends under that name is overwritten.
 */
const PUBLIC = new Set(["/login", "/signup", "/forgot", "/reset", "/api/login", "/api/signup", "/api/forgot", "/api/reset", "/api/auth/google", "/api/auth/google/callback", "/privacy"]);

/** Plain forms that change who is signed in. (Buttons are server actions, whose origin Next checks itself; the other addresses only read, or ask for a key.) */
const FORMS = new Set(["/api/login", "/api/signup", "/api/forgot", "/api/reset", "/api/logout"]);

function pass(req: NextRequest) {
  const headers = new Headers(req.headers);
  const query = new URLSearchParams(req.nextUrl.searchParams);
  query.delete("_rsc");
  headers.set(PATH_HEADER, `${req.nextUrl.pathname}${query.size ? `?${query}` : ""}`);
  return NextResponse.next({ request: { headers } });
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const accounts = process.env.FOUNDERLINE_MULTI_USER === "1";
  const password = process.env.APP_PASSWORD;
  const hosted = Boolean(process.env.VERCEL);
  if (req.method === "POST" && FORMS.has(pathname) && fromElsewhere(req.headers)) {
    return new NextResponse("That form was sent from another website, so nothing was done. Open ColdDoor and try again there.", {
      status: 403,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  if (!accounts && !password && !hosted) return pass(req);
  if (PUBLIC.has(pathname)) return pass(req);
  // Vercel's scheduler can't sign in; the cron route refuses anything without its secret
  if (pathname.startsWith("/api/cron/")) return pass(req);
  // the app calls its own PDF route; that route refuses anything without a signature of what it sends
  if (pathname === "/api/print") return pass(req);
  // the browser extension has no session cookie; its routes refuse anything without a valid extension key
  if (pathname.startsWith("/api/ext/")) return pass(req);

  const token = req.cookies.get(AUTH_COOKIE)?.value ?? "";
  if (accounts) {
    if (await verifySession(token)) return pass(req);
  } else {
    if (!password) {
      return new NextResponse("Founderline is locked. Add APP_PASSWORD in this Vercel project's Environment Variables, then redeploy.", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    if (token && safeEqual(token, await sessionToken(password))) return pass(req);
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
