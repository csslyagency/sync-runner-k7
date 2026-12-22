import { NextResponse } from "next/server";
import { checkLogin, recordLogin } from "@/lib/accounts";
import { AUTH_COOKIE, safeEqual, SESSION_DAYS, sessionToken, signSession } from "@/lib/auth";
import { multiUser } from "@/lib/tenant";

const cookie = (url: URL) => ({ httpOnly: true, secure: url.protocol === "https:", sameSite: "lax" as const, path: "/", maxAge: 60 * 60 * 24 * SESSION_DAYS });
const slow = () => new Promise((r) => setTimeout(r, 1200)); // slows down password guessing

export async function POST(req: Request) {
  const form = await req.formData();
  const password = String(form.get("password") ?? "");
  const asked = String(form.get("next") ?? "");
  // accounts: the workspace chooser (Regular Jobs or Freelance & Contractor), unless a page was asked for
  const next = !asked || asked === "/" ? (multiUser() ? "/start" : "/") : asked;
  const url = new URL(req.url);
  // only a page of this site (not //other.site or /\\other.site)
  const safeNext = /^\/(?![\/\\])/.test(next) && new URL(next, url).origin === url.origin ? next : "/";
  const back = (error: string) => NextResponse.redirect(new URL(`/login?error=${error}${safeNext !== "/" ? `&next=${encodeURIComponent(safeNext)}` : ""}`, url), 303);

  if (multiUser()) {
    const check = checkLogin(String(form.get("email") ?? ""), password);
    if ("error" in check) {
      if (check.error !== "disabled") await slow();
      return back(check.error);
    }
    const { user } = check;
    recordLogin(user.id);
    const res = NextResponse.redirect(new URL(safeNext, url), 303);
    res.cookies.set(AUTH_COOKIE, await signSession(user.id, user.session_version), cookie(url));
    return res;
  }

  const expected = process.env.APP_PASSWORD ?? "";
  if (!expected || !safeEqual(password, expected)) {
    await slow();
    return back("1");
  }
  const res = NextResponse.redirect(new URL(safeNext, url), 303);
  res.cookies.set(AUTH_COOKIE, await sessionToken(expected), cookie(url));
  return res;
}
