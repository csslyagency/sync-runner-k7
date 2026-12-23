import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { HOUR, iso, madeUpPerson, request, standInForNext, throwawayAccounts, whereTo } from "./helpers";
import { SmtpStandIn } from "./mail-standins";

/**
 * Who gets into which account: signing in with Google, new passwords by email, forms sent from other
 * websites, and what a person can take with them. Google and the mail server are stand-ins in this process.
 */

throwawayAccounts();
// the gate with Next's real requests and answers, before the rest of Next is stood in for
const { NextRequest } = require("next/server") as typeof import("next/server");
const { proxy } = require("../proxy") as typeof import("../proxy");
standInForNext();

const CLIENT = "123-test.apps.googleusercontent.com";
/** What Google says about whoever signs in next. */
let says: { sub: string; email: string; hd?: string; email_verified?: boolean } = { sub: "", email: "" };
let nonce = "";
const google = http.createServer(async (req, res) => {
  for await (const _ of req);
  const claims = { iss: "https://accounts.google.com", aud: CLIENT, exp: Date.now() / 1000 + 600, email_verified: true, name: "Asha Iyer", ...says, nonce };
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ id_token: `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig` }));
});
const mail = new SmtpStandIn();

const load = async () => ({
  accounts: await import("../lib/accounts"),
  auth: await import("../lib/auth"),
  google: await import("../lib/google-auth"),
  reset: await import("../lib/password-reset"),
  session: await import("../lib/session"),
  settings: await import("../lib/settings"),
  secrets: await import("../lib/secrets"),
  tenant: await import("../lib/tenant"),
  workspaces: await import("../lib/workspaces"),
});
let m: Awaited<ReturnType<typeof load>>;

before(async () => {
  await new Promise<void>((r) => google.listen(0, "127.0.0.1", r));
  await mail.start();
  Object.assign(process.env, {
    GOOGLE_CLIENT_ID: CLIENT,
    GOOGLE_CLIENT_SECRET: "test-secret",
    GOOGLE_TOKEN_URL: `http://127.0.0.1:${(google.address() as AddressInfo).port}/token`,
    GMAIL_SMTP_HOST: "127.0.0.1",
    GMAIL_SMTP_PORT: String(mail.port),
  });
  m = await load();
});
after(async () => {
  google.close();
  await mail.stop();
});

/** Goes through "Continue with Google" as whoever `says` is. */
async function withGoogle(from: "login" | "account" = "login", session?: string, next = "/start") {
  const start = m.google.googleStart("http://localhost:3000", from, next)!;
  const q = new URL(start.location).searchParams;
  nonce = q.get("nonce")!;
  return m.google.googleFinish(new URLSearchParams({ code: "abc", state: q.get("state")! }), start.cookie, session);
}

async function withPassword(email: string, password = "a-long-password-1") {
  const u = await madeUpPerson(email);
  m.accounts.homeDb().prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(m.accounts.hashPassword(password), u.id);
  m.accounts.forgetUser(u.id);
  return m.accounts.getUser(u.id)!;
}
const again = (id: number) => m.accounts.getUser(id)!;

test("only pages of this app are gone to after signing in", () => {
  const to = (s: string | null) => m.auth.safePath(s, "/start");
  assert.equal(to("/jobs?view=saved#top"), "/jobs?view=saved#top");
  assert.equal(to("/c/proposals/12"), "/c/proposals/12");
  for (const s of [null, "", "jobs", "https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "/.//evil.example", "/x/..//evil.example", "javascript:alert(1)"]) {
    const out = to(s);
    assert.equal(new URL(out, "https://colddoor.example").origin, "https://colddoor.example", `${JSON.stringify(s)} → ${out}`);
    assert.equal(out, "/start", JSON.stringify(s));
  }
});

test("a sign-in form sent from another website does nothing", async () => {
  const post = (path: string, headers: Record<string, string>) => proxy(new NextRequest(`https://colddoor.example${path}`, { method: "POST", headers: { host: "colddoor.example", ...headers } }));
  for (const path of ["/api/login", "/api/signup", "/api/forgot", "/api/reset", "/api/logout"]) {
    for (const h of [{ origin: "https://evil.example" }, { origin: "null" }, { "sec-fetch-site": "cross-site" }, { origin: "https://colddoor.example.evil.example" }] as Record<string, string>[]) {
      assert.equal((await post(path, h)).status, 403, `${path} ${JSON.stringify(h)}`);
    }
    assert.notEqual((await post(path, { origin: "https://colddoor.example" })).status, 403, path);
  }
  // behind Vercel the browser's own name for the site comes along separately
  assert.notEqual((await post("/api/login", { host: "internal.example", "x-forwarded-host": "colddoor.example", origin: "https://colddoor.example" })).status, 403);
  // the scheduler and the extension aren't browsers' forms: their keys decide
  assert.notEqual((await post("/api/cron/freelance", { origin: "https://cron.example" })).status, 403);
});

test("Google joins an account only when its address was shown to be theirs", async () => {
  const u = await withPassword("asha@gmail.com");
  says = { sub: "g-asha", email: "asha@gmail.com" };
  // anyone could have signed up with this address and a password of their own
  assert.deepEqual(await withGoogle(), { ok: false, code: "google_link", from: "login" });
  assert.equal(again(u.id).google_sub, null);
  assert.match(m.google.GOOGLE_MESSAGES.google_link, /Forgot password/);

  m.accounts.proveEmail(u.id);
  const out = await withGoogle();
  assert.ok(out.ok && "user" in out && out.user.id === u.id && !out.created);
  assert.equal(again(u.id).google_sub, "g-asha");
  // and from then on by the Google account's own number
  assert.ok((await withGoogle()).ok);
});

test("an address Google can't speak for joins nothing, proved or not", async () => {
  const u = await withPassword("ravi@studio.example");
  m.accounts.proveEmail(u.id);
  says = { sub: "g-ravi", email: "ravi@studio.example" };
  assert.equal(((await withGoogle()) as { code: string }).code, "google_link");
  says = { ...says, hd: "studio.example" }; // a Workspace domain Google confirms
  assert.ok((await withGoogle()).ok);
  says = { sub: "g-x", email: "x@gmail.com", email_verified: false };
  assert.equal(((await withGoogle()) as { code: string }).code, "google_unverified");
});

test("connecting Google on the Account page proves the address only if it's the same one", async () => {
  const same = await withPassword("meera@gmail.com");
  const other = await withPassword("meera.k@gmail.com");
  says = { sub: "g-meera", email: "meera@gmail.com" };
  assert.ok((await withGoogle("account", await m.auth.signSession(same.id, same.session_version))).ok);
  assert.ok(again(same.id).email_proved_at);
  says = { sub: "g-someone", email: "someone@gmail.com" };
  assert.ok((await withGoogle("account", await m.auth.signSession(other.id, other.session_version))).ok);
  assert.equal(again(other.id).email_proved_at, null);
  // a Google account sits on one ColdDoor account only
  says = { sub: "g-meera", email: "meera@gmail.com" };
  assert.equal(((await withGoogle("account", await m.auth.signSession(other.id, other.session_version))) as { code: string }).code, "google_taken");
});

const codeIn = (text: string) => /(\d{3}) (\d{3})/.exec(text)!.slice(1).join("");
async function owner() {
  const u = await madeUpPerson("owner@example.test", "The Owner");
  m.accounts.homeDb().prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(u.id);
  m.accounts.forgetUser(u.id);
  m.tenant.runAs(m.accounts.tenantOf(again(u.id)), () => {
    m.settings.putSetting("gmail_address", "owner@example.test");
    m.secrets.setSecret("gmail_app_password", "abcd efgh ijkl mnop");
  });
  return again(u.id);
}

test("a new password by email: one code, one use, five tries, and nobody else stays in", async () => {
  await owner();
  const u = await withPassword("noor@gmail.com");
  // whoever had the account before connected a Google account of their own to it
  m.accounts.linkGoogle(u.id, "g-stranger", "stranger@gmail.com");
  const before = await m.auth.signSession(u.id, u.session_version);

  await m.reset.sendResetCode("noor@gmail.com");
  assert.equal(mail.got.length, 1);
  assert.match(mail.got[0].to, /noor@gmail\.com/);
  const code = codeIn(mail.got[0].raw);
  await m.reset.sendResetCode("noor@gmail.com"); // within the minute
  await m.reset.sendResetCode("nobody@gmail.com"); // no such account
  assert.equal(mail.got.length, 1, "nothing more is sent");

  const wrong = code === "000000" ? "000001" : "000000";
  assert.deepEqual(m.reset.completeReset("noor@gmail.com", wrong, "another-long-one-2"), { error: "code" });
  const done = m.reset.completeReset("noor@gmail.com", `${code.slice(0, 3)} ${code.slice(3)}`, "another-long-one-2");
  assert.ok("user" in done);
  assert.deepEqual(m.reset.completeReset("noor@gmail.com", code, "another-long-one-3"), { error: "expired" }, "used once");

  const now = again(u.id);
  assert.ok(now.email_proved_at);
  assert.equal(now.google_sub, null, "the stranger's Google no longer signs in");
  assert.notEqual((await m.auth.verifySession(before))!.v, now.session_version, "nor do earlier sign-ins");
  says = { sub: "g-noor", email: "noor@gmail.com" };
  assert.ok((await withGoogle()).ok, "and now their own Google does");
});

test("five wrong codes end the code, and so do fifteen minutes", async () => {
  const u = await withPassword("tara@gmail.com");
  const home = m.accounts.homeDb();
  mail.got.length = 0;
  await m.reset.sendResetCode("tara@gmail.com");
  const code = codeIn(mail.got[0].raw);
  const wrong = code === "123456" ? "654321" : "123456";
  for (let i = 0; i < 5; i++) assert.ok("error" in m.reset.completeReset("tara@gmail.com", wrong, "another-long-one-2"));
  assert.deepEqual(m.reset.completeReset("tara@gmail.com", code, "another-long-one-2"), { error: "expired" });

  home.prepare("UPDATE password_resets SET sent_at = ? WHERE user_id = ?").run(iso(Date.now() - HOUR), u.id);
  await m.reset.sendResetCode("tara@gmail.com");
  home.prepare("UPDATE password_resets SET expires_at = ? WHERE user_id = ?").run(iso(Date.now() - 1000), u.id);
  assert.deepEqual(m.reset.completeReset("tara@gmail.com", codeIn(mail.got[1].raw), "another-long-one-2"), { error: "expired" });
  assert.equal(again(u.id).email_proved_at, null);
});

test("a code that can't be emailed is the owner's to know, not the asker's", async () => {
  await withPassword("omar@gmail.com");
  assert.equal(m.reset.resetTrouble(), null);
  process.env.GMAIL_SMTP_PORT = "1"; // nothing answers there
  await m.reset.sendResetCode("omar@gmail.com");
  process.env.GMAIL_SMTP_PORT = String(mail.port);
  assert.ok(m.reset.resetTrouble());
  await m.reset.sendResetCode("nobody@gmail.com");
  assert.ok(m.reset.resetTrouble(), "an address without an account says nothing about the mail");
  await m.reset.sendResetCode("omar@gmail.com");
  assert.equal(m.reset.resetTrouble(), null);
});

test("signing out everywhere else ends the other sign-ins", async () => {
  const u = await withPassword("lena@gmail.com");
  const phone = await m.auth.signSession(u.id, u.session_version);
  assert.equal(m.accounts.endSessions(u.id), u.session_version + 1);
  request.cookies.set(m.auth.AUTH_COOKIE, phone);
  assert.equal(await whereTo(() => m.session.signedIn()), "/login");
  request.cookies.set(m.auth.AUTH_COOKIE, await m.auth.signSession(u.id, again(u.id).session_version));
  assert.equal((await m.session.signedIn())?.userId, u.id);
});

const lockKey = crypto.randomBytes(24).toString("hex");
test("a second secret for the keys: needed to open what was saved with it, and only that", async () => {
  const u = await withPassword("ines@gmail.com");
  const mine = <T>(fn: () => T) => m.tenant.runAs(m.accounts.tenantOf(u), fn);
  const kept = () => mine(() => m.settings.setting("secret:brevo_api_key"));
  mine(() => m.secrets.setSecret("gemini_api_key", "AIza-older-key-000000"));
  process.env.COLDDOOR_KEY_SECRET = lockKey;
  try {
    mine(() => m.secrets.setSecret("brevo_api_key", "xkeysib-newer-key-1111"));
    assert.match(kept()!, /^v2:/);
    assert.equal(mine(() => m.secrets.getSecret("brevo_api_key")), "xkeysib-newer-key-1111");
    assert.equal(mine(() => m.secrets.getSecret("gemini_api_key")), "AIza-older-key-000000", "saved before: opens as it did");
    process.env.COLDDOOR_KEY_SECRET = "0".repeat(40);
    assert.equal(mine(() => m.secrets.getSecret("brevo_api_key")), null);
    process.env.COLDDOOR_KEY_SECRET = "short";
    assert.throws(() => mine(() => m.secrets.setSecret("brevo_api_key", "x")), /too short/);
  } finally {
    delete process.env.COLDDOOR_KEY_SECRET;
  }
  assert.equal(mine(() => m.secrets.secretSource("brevo_api_key")), "unreadable");
  assert.equal(mine(() => m.secrets.getSecret("gemini_api_key")), "AIza-older-key-000000");
});

test("the copy of your data: yours only, no keys, and nothing a spreadsheet would run", async () => {
  const { GET } = await import("../app/api/export/route");
  const { db } = await import("../lib/db");
  const u = await withPassword("yusuf@gmail.com");
  const w = await m.workspaces.createFreelanceWorkspace(u.id, { name: "Yusuf Studio", mode: "freelance" });
  const theirs = await withPassword("zoe@gmail.com");
  const SECRET = "AIza-never-in-a-file-7";
  m.tenant.runAs(m.accounts.tenantOf(u), () => {
    m.secrets.setSecret("gemini_api_key", SECRET);
    m.settings.putSetting("gas_url", "https://script.google.com/macros/s/private/exec");
    db().prepare("INSERT INTO companies (id, \"key\", name, created_at, updated_at) VALUES (1, 'a', '=HYPERLINK(\"https://evil.example\")', '2026-01-01', '2026-01-01')").run();
    db().prepare("INSERT INTO drafts (company_id, to_email, subject, body, created_at, updated_at) VALUES (1, 'a@b.example', '+1 idea', 'Hello, \"you\"', '2026-01-01', '2026-01-01')").run();
  });
  const ask = async (q: string, who: typeof u) => {
    request.path = null;
    request.cookies.clear();
    request.cookies.set(m.auth.AUTH_COOKIE, await m.auth.signSession(who.id, again(who.id).session_version));
    return GET(new Request(`https://colddoor.example/api/export?${q}`));
  };
  const all = await ask("type=everything&w=0", u);
  assert.match(all.headers.get("content-disposition")!, /^attachment; filename="colddoor-my-data-/);
  assert.match(all.headers.get("cache-control")!, /no-store/);
  const text = await all.text();
  const data = JSON.parse(text);
  assert.equal(data.about.workspace, "Regular Jobs");
  assert.equal(data.emails.length, 1);
  assert.ok(!text.includes(SECRET) && !text.includes("secret:") && !text.includes("script.google.com"));

  const work = JSON.parse(await (await ask(`type=everything&w=${w.id}`, u)).text());
  assert.equal(work.about.workspace, "Yusuf Studio");
  assert.ok(Array.isArray(work.proposals) && !("emails" in work));
  for (const id of [String(w.id), "999", "-1", "abc"]) assert.equal((await ask(`type=everything&w=${id}`, theirs)).status, 404, `someone else asking for ${id}`);

  const csv = await (await ask("type=drafts", u)).text();
  assert.match(csv, /"'=HYPERLINK\(""https:\/\/evil\.example""\)"/);
  assert.match(csv, /,'\+1 idea,/);
});

test("every page says what a browser may do on it", async () => {
  const { default: config } = await import("../next.config");
  const rules = await config.headers!();
  const of = (source: string) => Object.fromEntries(rules.find((r) => r.source === source)!.headers.map((h) => [h.key, h.value]));
  assert.equal(of("/:path*")["X-Content-Type-Options"], "nosniff");
  assert.equal(of("/:path*")["X-Frame-Options"], "DENY");
  const csp = of("/((?!api/).*)")["Content-Security-Policy"];
  for (const part of ["default-src 'self'", "frame-ancestors 'none'", "form-action 'self'", "object-src 'none'", "base-uri 'self'"]) assert.ok(csp.includes(part), part);
  assert.ok(!/https?:|\*|unsafe-eval/.test(csp), "nothing from elsewhere");
});
