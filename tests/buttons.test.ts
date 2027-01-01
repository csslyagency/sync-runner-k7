import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Tenant } from "../lib/tenant";
import { HOUR, iso, listing, madeUpPerson, standInForNext, throwawayAccounts, whereTo } from "./helpers";

/**
 * The buttons no other test presses (the audit of 1 January 2027 counted 91): each through the very function the
 * button calls, with what it has to change, what it says, and what it has to refuse. Brevo, Telegram, Adzuna and
 * Jooble are answered from here; nothing leaves this Mac.
 */
throwawayAccounts();
standInForNext();

type Impl = typeof import("../lib/actions-impl");
type Work = typeof import("../lib/freelance/actions");
let a: Impl;
let w: Work;
let runAs: typeof import("../lib/tenant").runAs;
let db: typeof import("../lib/db").db;
let accounts: typeof import("../lib/accounts");
let settings: typeof import("../lib/settings");
let secrets: typeof import("../lib/secrets");
let owner: Tenant;
let member: Tenant;
let other: Tenant;
let space: Tenant;

const form = (o: Record<string, string | string[]> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x);
  return f;
};
const asked: { url: string; method: string; body: string; key: string | null }[] = [];
/** What the services outside answer, by a part of the address. */
let answers: [RegExp, (body: string) => { status?: number; json: unknown }][] = [];

before(async () => {
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const body = String(init.body ?? "");
    asked.push({ url, method: init.method ?? "GET", body, key: new Headers(init.headers).get("api-key") });
    const hit = answers.find(([re]) => re.test(url));
    if (!hit) throw new Error(`nobody answers ${url.split("?")[0]} here`);
    const r = hit[1](body);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  accounts = await import("../lib/accounts");
  ({ runAs } = await import("../lib/tenant"));
  ({ db } = await import("../lib/db"));
  settings = await import("../lib/settings");
  secrets = await import("../lib/secrets");
  a = await import("../lib/actions-impl");
  w = await import("../lib/freelance/actions");
  const boss = await madeUpPerson("owner@example.test");
  accounts.homeDb().prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(boss.id);
  owner = accounts.tenantOf(accounts.getUser(boss.id)!);
  member = accounts.tenantOf(await madeUpPerson("member@example.test"));
  other = accounts.tenantOf(await madeUpPerson("other@example.test"));
  const ws = await import("../lib/workspaces");
  space = ws.tenantIn(accounts.getUser(member.userId)!, await ws.createFreelanceWorkspace(member.userId, { name: "Buttons", mode: "combined" })) as Tenant;
  const { getProfile, saveProfile } = await import("../lib/profile");
  for (const t of [member, other]) runAs(t, () => saveProfile({ ...getProfile(), name: "Asha Test", email: "asha@example.test", location: "Pune, India", headline: "Full Stack Developer" }));
});

let n = 0;
/** A company with a person, a job and an email to them, in somebody's account. */
function mail(status = "draft", more: Record<string, unknown> = {}): { company: number; person: number; job: number; id: number } {
  const c = db();
  const at = iso(Date.now() - 2 * HOUR);
  const company = Number(c.prepare(`INSERT INTO companies ("key", name, domain, status, created_at, updated_at) VALUES (?, ?, ?, 'new', ?, ?)`).run(`b-${++n}`, `Company ${n}`, `b${n}.example.test`, at, at).lastInsertRowid);
  const person = Number(c.prepare("INSERT INTO people (company_id, full_name, title, email, email_status, email_source, is_founder) VALUES (?, 'Ben Example', 'Founder', ?, 'public', 'Their site', 1)").run(company, `ben@b${n}.example.test`).lastInsertRowid);
  const job = Number(c.prepare("INSERT INTO jobs (company_id, source, source_id, title, text, location, verdict, rule_score, url, posted_at, created_at) VALUES (?, 'greenhouse', ?, 'Full Stack Engineer', 'React and Node.js.', 'India', 'fit', 80, 'https://boards.greenhouse.io/x/jobs/1', ?, ?)").run(company, `b-${n}`, at, at).lastInsertRowid);
  const row: Record<string, unknown> = { company_id: company, person_id: person, job_id: job, kind: "first", status, to_name: "Ben Example", to_email: `ben@b${n}.example.test`, subject: "Hello", body: "Hi Ben,\n\nA note.", created_at: at, updated_at: at, ...more };
  const id = Number(c.prepare(`INSERT INTO drafts (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map(() => "?").join(", ")})`).run(...(Object.values(row) as never[])).lastInsertRowid);
  return { company, person, job, id };
}
const draft = (id: number) => db().prepare("SELECT * FROM drafts WHERE id = ?").get(id) as Record<string, string | number | null>;
const finished = async (run: unknown) => {
  assert.equal(typeof run, "number", JSON.stringify(run));
  for (let i = 0; i < 100; i++) {
    const r = db().prepare("SELECT status, message FROM runs WHERE id = ?").get(run as number) as { status: string; message: string };
    if (r.status !== "running") return r;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  throw new Error("the run didn't end");
};
const mine = (fn: () => Promise<unknown> | unknown) => () => runAs(member, async () => void (await fn()));

test("the owner's buttons: what they do, and that nobody else may press them", async () => {
  const theirs: [string, () => Promise<unknown>][] = [
    ["seats", () => a.setSeatLimitAction(null, form({ seats: "7" }))],
    ["sign-ups", () => a.setSignupsAction(true)],
    ["reset", () => a.resetPasswordAction(other.userId)],
    ["status", () => a.setUserStatusAction(other.userId, "disabled" as never)],
    ["role", () => a.setUserRoleAction(other.userId, "admin")],
    ["delete", () => a.deleteUserAction(other.userId)],
    ["stop all", () => a.stopForAllAction(true)],
    ["stop reads", () => a.stopReadsAction(true)],
    ["google", () => a.saveGoogleClientAction(null, form({ client_id: "x", client_secret: "y" }))],
    ["google off", () => a.removeGoogleClientAction()],
  ];
  const before = JSON.stringify(accounts.homeDb().prepare("SELECT id, role, status, password_hash, session_version FROM users ORDER BY id").all());
  for (const [name, press] of theirs) await assert.rejects(runAs(member, press), /Only the owner can do that/, name);
  assert.equal(JSON.stringify(accounts.homeDb().prepare("SELECT id, role, status, password_hash, session_version FROM users ORDER BY id").all()), before, "a member's press changed nothing");

  await runAs(owner, async () => {
    assert.match(await a.setSeatLimitAction(null, form({ seats: "0" })), /from 1 to 100/);
    assert.match(await a.setSeatLimitAction(null, form({ seats: "7" })), /now 7/);
    assert.equal(accounts.seatLimit(), 7);
    assert.match(await a.setSignupsAction(true), /open/);
    assert.equal(accounts.signupsOpen(), true);
    assert.match(await a.setSignupsAction(false), /closed/);
    assert.equal(accounts.signupsOpen(), false);

    assert.match(await a.resetPasswordAction(owner.userId), /your own password/);
    const was = accounts.getUser(other.userId)!;
    const temp = /Temporary password: (\S+)/.exec(await a.resetPasswordAction(other.userId))?.[1];
    assert.ok(temp && temp.length >= 10);
    const now = accounts.getUser(other.userId)!;
    assert.ok(now.password_hash !== was.password_hash && !now.password_hash.includes(temp!), "kept as a hash only");

    assert.match(await a.setUserRoleAction(owner.userId, "member"), /your own role/);
    assert.match(await a.setUserRoleAction(other.userId, "admin"), /owner too/);
    assert.equal(accounts.getUser(other.userId)!.role, "admin");
    assert.match(await a.setUserRoleAction(other.userId, "member"), /a member/);
    await a.setUserStatusAction(other.userId, "disabled" as never);
    assert.notEqual(accounts.getUser(other.userId)!.status, "active");
    await a.setUserStatusAction(other.userId, "active" as never);
    assert.equal(accounts.getUser(other.userId)!.status, "active");

    assert.match(await a.saveGoogleClientAction(null, form({ client_id: "not one", client_secret: "" })), /\w/);
    assert.match(await a.removeGoogleClientAction(), /Google sign-in is off/);
    assert.match(await a.stopReadsAction(true), /Stopped/);
    assert.match(await a.stopReadsAction(false), /On again/);
    assert.ok(/your own|yourself/i.test(String(await a.deleteUserAction(owner.userId))), "never themselves");
  });
});

test("your own account: another password needs the present one; other devices go", async () => {
  const pw = "made-up-and-long-enough-1";
  const id = member.userId;
  await runAs(member, async () => {
    // signed in with Google only: there's no password yet, so the first one is set without it
    assert.match(String(await a.changeMyPasswordAction(null, form({ current: "", password: pw, next: pw, confirm: pw }))), /^Password changed/);
    const kept = accounts.getUser(id)!.password_hash;
    assert.ok(!kept.includes(pw));
    const again = "another-made-up-one-2";
    assert.doesNotMatch(String(await a.changeMyPasswordAction(null, form({ current: "nope", password: again, next: again, confirm: again }))), /^Password changed/, "not without the present one");
    assert.equal(accounts.getUser(id)!.password_hash, kept);
    const v = accounts.getUser(id)!.session_version;
    assert.match(await a.signOutOthersAction(), /everywhere except here/);
    assert.ok(accounts.getUser(id)!.session_version > v);
    assert.match(await a.unlinkMyGoogleAction(), /isn't connected|password first/);
  });
});

test("an email in the Outbox: its words, its address, its sender, and what you say became of it", mine(async () => {
  const m = mail();
  await a.updateDraftAction(m.id, { subject: "Another", body: "Hi Ben,\n\nOther words.", to_email: " BEN@New.example.test " });
  assert.deepEqual([draft(m.id).subject, draft(m.id).to_email], ["Another", "ben@new.example.test"]);
  await assert.rejects(a.updateDraftAction(999_999, { subject: "x" }), /not found/);
  await a.setPersonEmailAction(m.person, "Right@b.example.test");
  assert.equal(draft(m.id).to_email, "right@b.example.test", "its unsent email follows");
  assert.equal((db().prepare("SELECT email_source FROM people WHERE id = ?").get(m.person) as { email_source: string }).email_source, "Entered by you");

  process.env.FOUNDERLINE_BLOCKED_SENDER_DOMAINS = "work.example.test";
  await assert.rejects(a.setDraftSenderAction(m.id, "me@work.example.test"), /blocked \(work\)/);
  await assert.rejects(a.setDefaultSenderAction("me@mail.work.example.test"), /blocked \(work\)/);
  await a.setDraftSenderAction(m.id, "Me@Home.example.test");
  assert.equal(draft(m.id).sender_email, "me@home.example.test");
  await a.setDraftSenderAction(m.id, "");
  assert.equal(draft(m.id).sender_email, null);

  await a.markSentAction(m.id);
  assert.deepEqual([draft(m.id).status, draft(m.id).provider], ["sent", "hand"]);
  await assert.rejects(a.updateDraftAction(m.id, { subject: "late" }), /can't be edited/);
  await a.setOutcomeAction(m.id, "interview");
  assert.equal(draft(m.id).status, "interview");
  const waiting = mail();
  await a.setOutcomeAction(waiting.id, "replied");
  assert.equal(draft(waiting.id).status, "draft", "one that never went has no outcome");

  // no AI is connected: a follow-up is written from the template, anything else says what's missing
  const f = await a.followupAction(mail("sent", { sent_at: iso(Date.now() - 6 * 24 * HOUR) }).id);
  assert.match(String(draft(f).body), /^Hi Ben,\n\nFollowing up/);
  assert.deepEqual([draft(f).kind, draft(f).status], ["followup", "draft"]);
  await assert.rejects(a.rewriteDraftAction(waiting.id), /Gemini|Claude|AI/);
}));

test("pause, and take the planned ones back; on again", mine(async () => {
  const m = mail("scheduled", { sent_at: iso(Date.now() + 5 * HOUR), provider: "gmail", approved_by: "you" });
  assert.match(await a.setAutomationAction(true, true), /paused; 1 scheduled email cancelled/);
  assert.equal(draft(m.id).status, "approved");
  assert.equal(settings.getSettings().automation_paused, true);
  assert.equal(await a.setAutomationAction(false), "Autopilot is on");
  await a.enableAutopilotAction();
  assert.deepEqual([settings.getSettings().send_mode, settings.getSettings().automation_paused], ["auto", false]);
  const one = mail("scheduled", { sent_at: iso(Date.now() + 5 * HOUR), provider: "gmail" });
  await a.cancelScheduledAction(one.id);
  assert.equal(draft(one.id).status, "approved");
  await a.setAutomationAction(true);
  await a.stopSendingAction();
}));

test("the runs: each ends, says what it did, and never goes out by itself", mine(async () => {
  assert.match(JSON.stringify(await a.refreshStartupsAction()), /refreshed for every account/);
  const r = mail("skipped");
  db().prepare("DELETE FROM drafts WHERE id = ?").run(r.id);
  const wrote = await finished(await a.draftAction([r.company], false));
  assert.equal(wrote.status, "done", wrote.message);
  const d = db().prepare("SELECT status, body FROM drafts WHERE company_id = ?").get(r.company) as { status: string; body: string };
  assert.ok(d && d.status === "draft" && /^Hi Ben,/.test(d.body), "waits for your yes");
  assert.match(JSON.stringify(await a.draftAction([])), /at least one/);
  for (const [name, press] of [["AI scores", () => a.aiScoreAction(5)], ["template rewrite", () => a.rewriteTemplateDraftsAction()], ["top drafts", () => a.draftTopAction(1)], ["profile read-out", () => a.analyzeProfileAction()]] as const) {
    const got = await press();
    const said = typeof got === "number" ? (await finished(got)).message : got.error;
    assert.ok(said && said.length > 8 && !/undefined|TypeError|SQLITE/i.test(said), `${name}: ${said}`);
  }
  await a.rescoreAction();
}));

test("replies and LinkedIn's alerts: read, unread, put away", mine(async () => {
  const m = mail("replied", { sent_at: iso(Date.now() - 30 * HOUR), reply_at: iso(Date.now() - HOUR), reply_snippet: "Let's talk." });
  await a.markReplySeenAction(m.id, true);
  const seen = () => draft(m.id).reply_seen_at;
  assert.ok(seen());
  await a.markReplySeenAction(m.id, false);
  assert.ok(!seen());
  assert.match(await a.markAllRepliesSeenAction(), /1 marked read/);
  assert.match(await a.markAllRepliesSeenAction(), /Nothing unread/);
  const li = Number(db().prepare("INSERT INTO inbox_jobs (source, ext_id, title, url, seen_at, created_at) VALUES ('linkedin', '4000000001', 'React Developer', 'https://www.linkedin.com/jobs/view/4000000001', ?, ?)").run(iso(Date.now()), iso(Date.now())).lastInsertRowid);
  const marked = () => (db().prepare("SELECT status FROM inbox_jobs WHERE id = ?").get(li) as { status: string | null }).status;
  await a.markInboxJobAction(li, "hidden");
  assert.equal(marked(), "hidden");
  await a.markInboxJobAction(li, "anything" as never);
  assert.equal(marked(), null);
}));

test("Brevo: a wrong key isn't kept, a right one is and never shown; senders are added, confirmed and chosen", mine(async () => {
  assert.match(await a.connectBrevoAction(null, form({ key: "xsmtpsib-made-up" })), /SMTP key/);
  assert.match(await a.connectBrevoAction(null, form({ key: "short" })), /whole API key/);
  answers = [[/brevo\.com/, () => ({ status: 401, json: { message: "Key not found", code: "unauthorized" } })]];
  const key = `xkeysib-${"a1b2".repeat(16)}`;
  assert.match(await a.connectBrevoAction(null, form({ key })), /doesn't know this key/);
  assert.equal(secrets.getSecret("brevo_api_key"), null);
  let senders = [{ id: 4, name: "Asha", email: "asha@example.test", active: true }];
  answers = [
    [/brevo\.com\/v3\/account/, () => ({ json: { email: "asha@example.test", firstName: "Asha", lastName: "T", companyName: "", plan: [{ type: "free", credits: 300, creditsType: "sendLimit" }] } })],
    [/brevo\.com\/v3\/senders\/9\/validate/, (b) => (/123456/.test(b) ? ((senders = senders.map((s) => ({ ...s, active: true }))), { json: {} }) : { status: 400, json: { message: "invalid otp" } })],
    [/brevo\.com\/v3\/senders/, (b) => (b ? ((senders = [...senders, { id: 9, name: "Two", email: "two@example.test", active: false }]), { json: { id: 9 } }) : { json: { senders } })],
    [/brevo\.com/, () => ({ json: {} })],
  ];
  const said = await a.connectBrevoAction(null, form({ key }));
  assert.match(said, /Connected to asha@example\.test/);
  assert.ok(!said.includes(key));
  assert.equal(secrets.getSecret("brevo_api_key"), key);
  const stored = JSON.stringify(db().prepare("SELECT * FROM settings").all());
  assert.ok(!stored.includes(key), "kept encrypted");
  assert.match(await a.refreshBrevoAction(), /1 verified sender/);
  assert.match(await a.addSenderAction(null, form({ name: "Two", email: "not an address" })), /valid email/);
  assert.match(await a.addSenderAction(null, form({ name: "Two", email: "two@example.test" })), /6-digit code to two@example\.test/);
  assert.match(await a.verifySenderAction(null, form({ id: "9", otp: "000000" })), /6-digit code|didn't work/);
  assert.match(await a.verifySenderAction(null, form({ id: "9", otp: "111111" })), /didn't work/);
  assert.match(await a.verifySenderAction(null, form({ id: "9", otp: "123456" })), /two@example\.test is verified/);
  await a.setDefaultSenderAction("Two@example.test");
  assert.deepEqual([settings.getSettings().sender_email, settings.getSettings().sender_name], ["two@example.test", "Two"]);
  assert.match(await a.checkDeliveryAction(), /Nothing due|Checked/);
  assert.ok(!asked.some((x) => /smtp\/email/.test(x.url) && x.method === "POST"), "no email was sent by any of it");
  await a.disconnectBrevoAction();
  assert.equal(secrets.getSecret("brevo_api_key"), null);
  answers = [];
}));

test("Gmail and the Google script: what isn't right is said before anything is tried; off means off", mine(async () => {
  assert.match(await a.connectGmailAction(null, form({ address: "nothing", password: "x" })), /Gmail address/);
  assert.match(await a.connectGmailAction(null, form({ address: "asha@example.test", password: "my normal one" })), /16-letter app password/);
  assert.equal(secrets.getSecret("gmail_app_password"), null);
  const script = await a.gasScriptAction();
  assert.match(script, /function doPost/);
  const again = await a.gasScriptAction();
  assert.equal(script, again, "the same token each time, or the one in your Google would stop working");
  assert.ok((await runAs(other, () => a.gasScriptAction())) !== script, "and another one for everybody");
  assert.match(await a.connectGasAction(null, form({ url: "https://example.test/evil" })), /script\.google\.com|Google/);
  await a.disconnectGasAction();
  assert.match(await a.syncGasAction(), /\w/);
  secrets.setSecret("gmail_app_password", "abcdefghijklmnop");
  settings.putSetting("gmail_address", "asha@example.test");
  await a.disconnectGmailAction();
  assert.deepEqual([secrets.getSecret("gmail_app_password"), settings.setting("gmail_address")], [null, null]);
}));

test("what forms ask of you: answers, skills, your time in all, and what only you may say", mine(async () => {
  let list = db().prepare("SELECT * FROM saved_answers").all() as { id: number }[];
  if (!list.length) {
    const cols = (db().prepare("PRAGMA table_info(saved_answers)").all() as { name: string; notnull: number; dflt_value: unknown; pk: number; type: string }[]).filter((c) => c.notnull && c.dflt_value === null && !c.pk);
    db().prepare(`INSERT INTO saved_answers (${cols.map((c) => c.name).join(",")}) VALUES (${cols.map(() => "?").join(",")})`).run(...(cols.map((c) => (/_at$/.test(c.name) ? iso(Date.now()) : /INT/i.test(c.type) ? 0 : "Yes")) as never[]));
    list = db().prepare("SELECT * FROM saved_answers").all() as { id: number }[];
  }
  await a.updateSavedAnswerAction(list[0].id, "No, from home");
  assert.match(JSON.stringify(db().prepare("SELECT * FROM saved_answers WHERE id = ?").get(list[0].id)), /No, from home/);
  await a.confirmSavedAnswerAction(list[0].id);
  await runAs(other, () => a.deleteSavedAnswerAction(list[0].id));
  assert.equal((db().prepare("SELECT COUNT(*) AS n FROM saved_answers").get() as { n: number }).n, list.length, "another person's press reaches nothing of yours");
  await a.deleteSavedAnswerAction(list[0].id);
  assert.equal((db().prepare("SELECT COUNT(*) AS n FROM saved_answers").get() as { n: number }).n, list.length - 1);

  assert.match(String(await a.saySkillAction("React", -4)), /years and months/);
  assert.match(String(await a.saySkillAction("", 12)), /name of a skill/);
  assert.equal(await a.saySkillAction("React", 30, "work"), null);
  assert.match(JSON.stringify(db().prepare("SELECT * FROM skill_facts").all()), /react/i);
  await a.forgetSkillAction("React");
  assert.doesNotMatch(JSON.stringify(db().prepare("SELECT * FROM skill_facts").all()), /"months":30/);
  assert.match(String(await a.sayTotalAction(0)), /years and months/);
  assert.equal(await a.sayTotalAction(30), null);

  assert.match(await a.savePersonalAction(null, form({ date_of_birth: "the year of the dragon" })), /date|birth|day/i);
  assert.match(await a.savePersonalAction(null, form({ date_of_birth: "1999-04-03", gender: "Woman" })), /Saved/);
}));

test("Telegram: the token is tried first and kept encrypted; your chat is found; off means off", mine(async () => {
  assert.match(await a.connectTelegramAction(null, form({ token: "hello" })), /doesn't look like a bot token/);
  assert.match(await a.testTelegramAction(), /isn't connected/);
  const token = `123456789:${"Ab1".repeat(12).slice(0, 35)}`;
  let chats: unknown[] = [];
  answers = [[/getMe/, () => ({ json: { ok: true, result: { username: "made_up_bot" } } })], [/getUpdates/, () => ({ json: { ok: true, result: chats } })], [/sendMessage/, () => ({ json: { ok: true, result: {} } })]];
  assert.match(await a.connectTelegramAction(null, form({ token })), /send it any message/);
  assert.match(await a.findTelegramChatAction(), /No message yet/);
  chats = [{ message: { chat: { id: 77, type: "private" } } }];
  assert.match(await a.findTelegramChatAction(), /Found your chat/);
  assert.match(await a.testTelegramAction(), /Sent/);
  assert.equal(JSON.parse(asked.at(-1)!.body).chat_id, "77");
  assert.ok(!JSON.stringify(db().prepare("SELECT * FROM settings").all()).includes(token));
  assert.match(await a.disconnectTelegramAction(), /disconnected/);
  assert.match(await a.testTelegramAction(), /isn't connected/);
  answers = [];
}));

test("alerts, watched companies and LinkedIn's lists", mine(async () => {
  assert.match(await a.saveAlertPrefsAction(null, form({ on: "on", minYears: "5", maxYears: "2" })), /can't be lower/);
  assert.match(await a.saveAlertPrefsAction(null, form({ on: "on", include: "React", minYears: "0", maxYears: "4" })), /New matches are sent/);
  assert.match(await a.saveAlertPrefsAction(null, form({ minYears: "0", maxYears: "4" })), /paused/);
  assert.match(await a.addWatchAction(null, form({ company: "" })), /\w/);
  const id = Number(db().prepare("INSERT INTO watched_boards (provider, slug, name, added_at) VALUES ('greenhouse', 'madeup', 'Made Up', ?)").run(iso(Date.now())).lastInsertRowid);
  assert.equal(await a.removeWatchAction(id), "Removed.");
  assert.equal((db().prepare("SELECT COUNT(*) AS n FROM watched_boards").get() as { n: number }).n, 0);
  assert.match(await a.checkAlertsNowAction(), /Connect Telegram/);
  assert.match(await a.saveLinkedInSearchesAction(null, form({ groups: "" })), /at least one role/);
  assert.match(await a.saveLinkedInSearchesAction(null, form({ groups: "Frontend: React Developer, UI Engineer", posted: "past-week" })), /2 roles in 1 groups/);
  assert.match(await a.saveLinkedInSearchesAction(null, form({ reset: "1" })), /suggested lists/);
}));

test("job sources with a key of their own: tried first, kept encrypted, gone with its jobs", mine(async () => {
  assert.match(await a.saveSourceKeysAction(null, form({ which: "nothing" })), /Unknown/);
  assert.match(await a.saveSourceKeysAction(null, form({ which: "adzuna", app_id: "1" })), /both/);
  answers = [[/adzuna/, () => ({ status: 401, json: {} })], [/jooble/, () => ({ json: { totalCount: 1, jobs: [] } })]];
  assert.match(await a.saveSourceKeysAction(null, form({ which: "adzuna", app_id: "12345678", app_key: "wrong" })), /didn't accept/);
  assert.equal(secrets.getSecret("adzuna_app_key"), null);
  assert.match(await a.saveSourceKeysAction(null, form({ which: "jooble", api_key: "made-up-key-0123456789" })), /connected/);
  const m = mail();
  db().prepare("UPDATE jobs SET source = 'jooble' WHERE id = ?").run(m.job);
  await a.removeSourceKeyAction("jooble");
  assert.equal(secrets.getSecret("jooble_api_key"), null);
  assert.ok((db().prepare("SELECT closed_at FROM jobs WHERE id = ?").get(m.job) as { closed_at: string | null }).closed_at);
  const z = mail();
  db().prepare("UPDATE jobs SET source = 'adzuna' WHERE id = ?").run(z.job);
  await a.removeSourceKeyAction("adzuna");
  assert.equal(db().prepare("SELECT 1 FROM jobs WHERE id = ?").get(z.job), undefined);
  assert.equal(draft(z.id).job_id, null, "the email to them stays");
  answers = [];
}));

test("the day's list, browsers, a version of your résumé, and what needs an AI or a Mac", mine(async () => {
  assert.match(await a.setApplyPerDayAction(null, form({ apply_per_day: "41" })), /0 to 40/);
  assert.match(await a.setApplyPerDayAction(null, form({ apply_per_day: "3" })), /3 roles/);
  assert.equal(typeof (await a.addToApplyTodayAction(2)), "number");
  assert.match(String(await a.setBrowserGrantAction("nobody", { permissions: ["fill"], workspaces: [0] } as never)), /isn't connected/);
  await a.removeResumeVersionAction("frontend");
  const m = mail();
  for (const press of [() => a.applyKitAction(m.job), () => a.interviewPrepAction(m.job), () => a.rewriteLinkedInAction()]) await assert.rejects(press(), /Connect Gemini/);
  const ai = await import("../lib/jobs");
  void ai;
}));

test("client work: kinds, proposals, the copy of your résumé, and what's kept back", () => runAs(space, async () => {
  assert.match(await w.saveKindsAction(null, form()), /at least one kind/);
  assert.match(await w.saveKindsAction(null, form({ kind: "nonsense" })), /at least one kind/);
  const { freelanceDb } = await import("../lib/freelance/schema");
  const store = await import("../lib/freelance/store");
  const { prepareFound } = await import("../lib/freelance/prepare");
  store.takePrepared(prepareFound([listing({ source: "remoteok", externalId: "b1", title: "React Developer", text: "Contract. React and Node.", client: "Cedar", location: "Worldwide", remote: true } as never)]), { at: Date.now() });
  const pr = Number(freelanceDb().prepare("INSERT INTO proposals (opportunity_id, channel, to_email, to_by, subject, body, created_at, updated_at) VALUES (NULL, 'email', 'c@example.test', 'post', 'Hello', 'A note.', ?, ?)").run(iso(Date.now()), iso(Date.now())).lastInsertRowid);
  const row = () => freelanceDb().prepare("SELECT * FROM proposals WHERE id = ?").get(pr) as Record<string, string | null>;
  assert.match(await w.saveProposalAction(pr, null, form({ subject: "Better", body: "A better note about your booking site." })), /^Saved/);
  assert.equal(row().subject, "Better");
  assert.match(await w.rewriteProposalAction(pr), /wasn't written from an opportunity/);
  await w.keepDraftAction(pr);
  assert.match(await w.lookInSentAction(), /\w/);
  assert.match(await whereTo(() => w.archiveProposalAction(pr)), /\/proposals$/);
  assert.equal(row().status, "archived");
  assert.match(await w.copyResumeAction(), /\w/);
  await w.removeWorkFileAction();
  assert.match(await w.removeJSearchKeyAction(), /Key removed/);
}));

test("the old schedule on a Mac: its three buttons refuse on the website", mine(async () => {
  const was = process.env.VERCEL;
  process.env.VERCEL = "1";
  try {
    const { isHosted } = await import("../lib/hosted");
    assert.ok(isHosted(), "never pressed for real here: they would switch on programs of this Mac");
    await assert.rejects(a.setScheduleAction(form({ on: "1" })), /on your Mac/);
    await assert.rejects(a.setHourlyAction(form({ on: "1" })), /on your Mac/);
    await assert.rejects(a.runScheduledNowAction(), /from your Mac/);
  } finally {
    if (was === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = was;
  }
}));

test("finding addresses, sending and tailoring as runs; a company and a workspace put away", async () => {
  await runAs(member, async () => {
    for (const [name, press] of [["addresses", () => a.findEmailsAction([])], ["sending", () => a.startSendingAction()], ["résumés", () => a.tailorAllAction()]] as const) {
      const got = await press();
      const said = typeof got === "number" ? (await finished(got)).message : got.error;
      assert.ok(said && !/undefined|TypeError|SQLITE/i.test(said), `${name}: ${said}`);
    }
    const c = await import("../lib/companies/actions");
    assert.match(String(await c.unwatchCompanyAction("nobody")), /\w/);
  });
  const ws = await import("../lib/workspace-actions");
  const spaces = () => accounts.homeDb().prepare("SELECT name, archived_at FROM workspaces WHERE id = ?").get(space.workspace!.id) as { name: string; archived_at: string | null };
  await runAs(other, async () => void (await Promise.resolve(ws.renameWorkspace(space.workspace!.id, null, form({ name: "Taken over" }))).catch(() => null)));
  assert.equal(spaces().name, "Buttons", "somebody else's can't be renamed");
  await runAs(other, async () => void (await whereTo(() => ws.archive(space.workspace!.id)).catch(() => null)));
  assert.equal(spaces().archived_at, null, "nor put away");
  await runAs(member, async () => void (await ws.renameWorkspace(space.workspace!.id, null, form({ name: "Mine again" }))));
  assert.equal(spaces().name, "Mine again");
  await runAs(member, async () => void (await whereTo(() => ws.archive(space.workspace!.id))));
  assert.ok(spaces().archived_at, "put away, not deleted");
});
