import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { after, before, mock, test } from "node:test";
import { HOUR, iso, throwawayAccounts } from "./helpers";
import { SmtpStandIn } from "./mail-standins";

/** What's limited stays limited when several people, or one program, ask in the same moment: seats, workspaces, passwords, codes. */

throwawayAccounts();
const mail = new SmtpStandIn();
const load = async () => ({
  accounts: await import("../lib/accounts"),
  reset: await import("../lib/password-reset"),
  settings: await import("../lib/settings"),
  secrets: await import("../lib/secrets"),
  tenant: await import("../lib/tenant"),
  workspaces: await import("../lib/workspaces"),
});
let m: Awaited<ReturnType<typeof load>>;
const PASSWORD = "a-long-password-1";

before(async () => {
  await mail.start();
  Object.assign(process.env, { GMAIL_SMTP_HOST: "127.0.0.1", GMAIL_SMTP_PORT: String(mail.port) });
  m = await load();
});
after(() => mail.stop());

const signUp = (email: string) =>
  m.accounts.createAccount({ email, name: "Someone", password: PASSWORD }).then(
    (u) => u.role,
    (e: { code?: string; message: string }) => e.code ?? e.message,
  );
/** The databases that were taken away again while `fn` ran. */
async function removedDuring(fn: () => Promise<unknown>): Promise<string[]> {
  const gone: string[] = [];
  const spy = mock.method(fs, "rmSync", ((p: string) => void (p.endsWith(".db") && gone.push(path.basename(p, ".db")))) as typeof fs.rmSync);
  try {
    await fn();
  } finally {
    spy.mock.restore();
  }
  return gone;
}
/** Asks `n` times, each while the ones before are still busy with `busyWith`; the last answer comes first. How often that was reached is `looked`. */
function piledUp<T>(n: number, busyWith: "scryptSync" | "createHmac", ask: (i: number) => T): { answers: T[]; looked: number } {
  const answers: T[] = [];
  let asked = 0;
  let looked = 0;
  const real = crypto[busyWith] as (...a: unknown[]) => unknown;
  const next = () => void (asked < n && answers.push(ask(asked++)));
  const spy = mock.method(crypto, busyWith, ((...a: unknown[]) => {
    looked++;
    next();
    return real.apply(crypto, a);
  }) as never);
  try {
    while (asked < n) next();
  } finally {
    spy.mock.restore();
  }
  return { answers, looked };
}

test("on a new site only one person becomes the owner", async () => {
  const removed = await removedDuring(async () => {
    const got = await Promise.all(["one@example.test", "two@example.test"].map(signUp));
    assert.equal(got.filter((r) => r === "admin").length, 1, String(got));
    assert.match(got.find((r) => r !== "admin")!, /became the owner in the same moment/);
  });
  assert.equal(removed.length, 1);
  assert.equal(await signUp("two@example.test"), "member", "the other joins by signing up again");
});

test("the last seat is given once, and nothing is left behind by those who were too late", async () => {
  const a = m.accounts;
  a.setAppSetting("seat_limit", String(a.userCount() + 1));
  const removed = await removedDuring(async () => assert.deepEqual((await Promise.all(["a@example.test", "b@example.test", "c@example.test"].map(signUp))).sort(), ["full", "full", "member"]));
  assert.equal(removed.length, 2);
  assert.ok(removed.every((name) => !a.listUsers().some((u) => u.db_name === name)), "only databases nobody has");
  assert.equal(await signUp("late@example.test"), "full");

  a.setAppSetting("seat_limit", "50");
  a.setAppSetting("signups", "closed");
  assert.equal(await signUp("late@example.test"), "closed");
  assert.ok("user" in a.checkLogin("two@example.test", PASSWORD), "who's in can still sign in");
  a.setAppSetting("signups", "open");
  assert.equal(await signUp("late@example.test"), "member");
  assert.deepEqual((await Promise.all(["same@example.test", "Same@example.test"].map(signUp))).sort(), ["member", "taken"]);
});

test("an account whose answer got lost on the way isn't taken away", async () => {
  const conn = m.accounts.homeDb() as unknown as { prepare: (sql: string) => { get: (...v: unknown[]) => unknown } };
  const real = conn.prepare;
  let lost = 0;
  conn.prepare = function (sql: string) {
    const s = real.call(this, sql);
    if (!/^INSERT INTO users/.test(sql)) return s;
    return { get: (...v) => (s.get(...v), lost++, assert.fail("stream closed")) };
  };
  try {
    assert.deepEqual(await removedDuring(async () => assert.equal(await signUp("lost@example.test"), "member")), []);
  } finally {
    delete (conn as { prepare?: unknown }).prepare;
    if (conn.prepare !== real) conn.prepare = real;
  }
  assert.equal(lost, 1);
  assert.ok("user" in m.accounts.checkLogin("lost@example.test", PASSWORD));
});

test("a button pressed five times makes no more workspaces than one person can have", async () => {
  const u = m.accounts.findUserByEmail("two@example.test")!;
  const w = m.workspaces;
  let made = 0;
  const removed = await removedDuring(async () => {
    const got = await Promise.allSettled([1, 2, 3, 4, 5].map((i) => w.createFreelanceWorkspace(u.id, { name: `Studio ${i}`, mode: "freelance" })));
    made = got.filter((r) => r.status === "fulfilled").length;
    for (const r of got) if (r.status === "rejected") assert.match(String(r.reason), /the most one account can have/);
  });
  assert.equal(made, w.MAX_FREELANCE_WORKSPACES);
  assert.equal(removed.length, 5 - made);
  assert.equal(w.workspacesOf(u.id).filter((x) => x.kind === "freelance").length, made);
});

test("eight wrong passwords lock the account, also when twenty arrive together", async () => {
  const a = m.accounts;
  const email = "late@example.test";
  const id = a.findUserByEmail(email)!.id;
  const locked = () => a.findUserByEmail(email)!.locked_until;
  // the twentieth is the right one
  const { answers, looked } = piledUp(20, "scryptSync", (i) => a.checkLogin(email, i === 19 ? PASSWORD : `wrong-${i}`));
  assert.equal(looked, 8, "no more than eight passwords are looked at");
  assert.ok(answers.every((r) => "error" in r));
  assert.equal(answers.filter((r) => "error" in r && r.error === "locked").length, 13);
  assert.ok(Date.parse(locked()!) > Date.now() + 14 * 60_000);
  assert.deepEqual(a.checkLogin(email, PASSWORD), { error: "locked" });

  a.homeDb().prepare("UPDATE users SET locked_until = ? WHERE id = ?").run(iso(Date.now() - 1000), id);
  for (let i = 0; i < 7; i++) assert.deepEqual(a.checkLogin(email, "wrong"), { error: "invalid" });
  assert.ok("user" in a.checkLogin(email, PASSWORD), "the eighth, when it's right, opens it");
  assert.equal(locked(), null);
  for (let i = 0; i < 7; i++) assert.deepEqual(a.checkLogin(email, "wrong"), { error: "invalid" });
  assert.deepEqual(a.checkLogin(email, "wrong"), { error: "locked" });
});

test("one code by email when it's asked for six times at once, and five tries at it in all", async () => {
  const a = m.accounts;
  const r = m.reset;
  const admin = a.listUsers().find((u) => u.role === "admin")!;
  m.tenant.runAs(a.tenantOf(admin), () => {
    m.settings.putSetting("gmail_address", "owner@example.test");
    m.secrets.setSecret("gmail_app_password", "abcd efgh ijkl mnop");
  });
  const email = "lost@example.test";
  const id = a.findUserByEmail(email)!.id;
  const back = (ms: number) => a.homeDb().prepare("UPDATE password_resets SET sent_at = ?, window_start = ? WHERE user_id = ?").run(iso(Date.now() - 61_000), iso(Date.now() - ms), id);
  const code = () => /(\d{3}) (\d{3}) is your ColdDoor code/.exec(mail.got.at(-1)!.raw)!.slice(1).join("");

  assert.deepEqual((await Promise.all([1, 2, 3, 4, 5, 6].map(() => r.requestReset(email)))).sort(), ["sent", "wait", "wait", "wait", "wait", "wait"]);
  assert.equal(mail.got.length, 1);

  // twelve guesses together, the right one among those after the fifth
  const right = code();
  const wrong = (i: number) => String((Number(right) + 1 + i) % 1_000_000).padStart(6, "0");
  const { answers, looked } = piledUp(12, "createHmac", (i) => r.completeReset(email, i >= 5 ? right : wrong(i), "another-long-one-2"));
  assert.ok(answers.every((x) => "error" in x), JSON.stringify(answers));
  assert.equal(looked, 5);
  assert.ok("user" in a.checkLogin(email, PASSWORD), "the password is still the old one");

  // five an hour, then not before the hour is over; one that didn't go doesn't count, and the code from before stays good
  for (let i = 2; i <= 4; i++) {
    back(HOUR / 2);
    assert.equal(await r.requestReset(email), "sent");
  }
  const fourth = code();
  back(HOUR / 2);
  process.env.GMAIL_SMTP_PORT = "1"; // nothing answers there
  await assert.rejects(r.requestReset(email), /couldn't be sent/);
  process.env.GMAIL_SMTP_PORT = String(mail.port);
  assert.equal(r.completeReset(email, wrong(1), "another-long-one-2").constructor, Object);
  assert.equal(await r.requestReset(email), "sent", "asked again at once: the fifth");
  assert.notEqual(code(), fourth);
  back(HOUR / 2);
  assert.equal(await r.requestReset(email), "wait");
  back(HOUR + 1000);
  assert.equal(await r.requestReset(email), "sent");
  assert.ok("user" in r.completeReset(email, code(), "another-long-one-2"));
});
