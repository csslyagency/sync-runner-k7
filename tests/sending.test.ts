import assert from "node:assert/strict";
import dns from "node:dns/promises";
import { after, before, beforeEach, mock, test } from "node:test";
import nodemailer from "nodemailer";
import type { Tenant } from "../lib/tenant";
import type { DraftRow, Settings } from "../lib/types";
import { DAY, HOUR, iso, madeUpPerson, standInForNext, throwawayAccounts } from "./helpers";
import { MailboxStandIn, SmtpStandIn, type SmtpMode } from "./mail-standins";

throwawayAccounts();
standInForNext();

const ME = "me.sender@example.test";
const box = new MailboxStandIn();
const smtp = new SmtpStandIn(box);
let me: Tenant;
let runAs: typeof import("../lib/tenant").runAs;
let db: typeof import("../lib/db").db;
let state: typeof import("../lib/send-state");
let mailer: typeof import("../lib/mailer");
let settings: typeof import("../lib/settings");
let queries: typeof import("../lib/queries");
let delivery: typeof import("../lib/delivery");
let drafts: typeof import("../lib/drafts");
let gas: typeof import("../lib/gas");
let actions: typeof import("../lib/actions-impl");
let capacity: typeof import("../lib/capacity");
let secrets: typeof import("../lib/secrets");
let homeDb: typeof import("../lib/accounts").homeDb;

before(async () => {
  await Promise.all([box.start(), smtp.start()]);
  Object.assign(process.env, { GMAIL_IMAP_HOST: "127.0.0.1", GMAIL_IMAP_PORT: String(box.port) });
  const accounts = await import("../lib/accounts");
  homeDb = accounts.homeDb;
  me = accounts.tenantOf(await madeUpPerson("sending@example.test"));
  ({ runAs } = await import("../lib/tenant"));
  ({ db } = await import("../lib/db"));
  state = await import("../lib/send-state");
  mailer = await import("../lib/mailer");
  settings = await import("../lib/settings");
  queries = await import("../lib/queries");
  delivery = await import("../lib/delivery");
  drafts = await import("../lib/drafts");
  gas = await import("../lib/gas");
  actions = await import("../lib/actions-impl");
  capacity = await import("../lib/capacity");
  secrets = await import("../lib/secrets");
});
after(() => Promise.all([box.stop(), smtp.stop()]));

const realFetch = globalThis.fetch;
beforeEach(async () => {
  globalThis.fetch = realFetch;
  mock.restoreAll();
  smtp.mode = "ok";
  smtp.got = [];
  box.mails = [];
  box.refuseLogin = box.findsEverything = false;
  // what the mailbox did in the test before, wherever it's written down
  for (const t of ["mailbox_sends", "mailbox_pauses"]) homeDb().exec(`DELETE FROM ${t}`);
  (globalThis as { __flMailPause?: Map<string, unknown> }).__flMailPause?.clear();
  runAs(me, () => {
    for (const t of ["drafts", "people", "job_marks", "jobs", "companies", "runs", "sending_days"]) db().exec(`DELETE FROM ${t}`);
    for (const k of ["bounced_emails", "automation_resumed_at", "gas_url", "gas_synced_at", "gas_ack", "gas_cancel", "gmail_limit_until", "mx_cache"]) settings.deleteSetting(k);
    settings.putSetting("pipeline", JSON.stringify({ verifyEmails: false }));
    settings.putSetting("gmail_address", ME);
    secrets.setSecret("gmail_app_password", "abcd efgh ijkl mnop");
    secrets.setSecret("brevo_api_key", null);
    secrets.setSecret("gas_token", null);
    use({ send_via: "gmail", daily_cap: 100, warmup: false, send_mode: "auto", send_timing: "immediate", attach_resume: false, automation_paused: false, auto_drafts_per_day: 30, min_score: 35 });
  });
});

const use = (o: Partial<Settings>) => settings.saveSettings(o);
const BODY = "Hi, I saw your opening and would love to talk. I have built production apps in React and Node for two years, with payments and dashboards. Thanks, Test Person";
let n = 0;
/** `verdict`: what came of comparing its role with this person's preferences (lib/relevance/judge.ts); one that's for them, unless said otherwise. */
function company(o: { score?: number; verdict?: "fit" | "review" | "out" | null; text?: string; email?: string | null; status?: string; postedHoursAgo?: number } = {}): { id: number; person: number | null; email: string | null } {
  const c = db();
  const at = iso(Date.now());
  const id = Number(c.prepare(`INSERT INTO companies ("key", name, best_score, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`).run(`co-${++n}`, `Company ${n}`, o.score ?? 80, at, at).lastInsertRowid);
  c.prepare("INSERT INTO jobs (company_id, source, source_id, title, remote, text, rule_score, verdict, created_at, posted_at, reading) VALUES (?, 'hn', ?, 'React developer', 'Remote', ?, ?, ?, ?, ?, '{\"years\":0}')").run(id, `job-${n}`, o.text ?? "Build our app.", o.score ?? 80, o.verdict === undefined ? "fit" : o.verdict, at, iso(Date.now() - (o.postedHoursAgo ?? 5) * HOUR));
  const email = o.email === undefined ? `founder${n}@co-${n}.example` : o.email;
  const person = email ? Number(c.prepare("INSERT INTO people (company_id, full_name, email, email_status, is_founder) VALUES (?, 'Jo Founder', ?, ?, 1)").run(id, email, o.status ?? "public").lastInsertRowid) : null;
  return { id, person, email };
}
function draft(o: Partial<DraftRow> = {}): number {
  const co = o.company_id ? { id: o.company_id, person: o.person_id ?? null, email: o.to_email ?? null } : company();
  const job = db().prepare("SELECT id FROM jobs WHERE company_id = ? ORDER BY id LIMIT 1").get(co.id) as { id: number } | undefined;
  const row = { company_id: co.id, job_id: job?.id ?? null, person_id: co.person, to_email: co.email, subject: "About the role", body: BODY, kind: "first", status: "scheduled", provider: "gmail", sent_at: iso(Date.now() - 60_000), created_at: iso(Date.now()), updated_at: iso(Date.now()), ...o };
  const keys = Object.keys(row);
  return Number(db().prepare(`INSERT INTO drafts (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`).run(...Object.values(row)).lastInsertRowid);
}
const row = (id: number) => db().prepare("SELECT * FROM drafts WHERE id = ?").get(id) as DraftRow;
const transport = (o: object = {}) => nodemailer.createTransport({ host: "127.0.0.1", port: smtp.port, secure: false, ignoreTLS: true, auth: { user: ME, pass: "x" }, connectionTimeout: 2000, greetingTimeout: 2000, socketTimeout: 400, ...o });
const sendDue = (lines: string[] = []) => mailer.sendDueGmail((l) => lines.push(l), { transport: transport() as never, gapMs: () => 0 });
const inHand = (id: number, minutesAgo: number) => db().prepare("UPDATE drafts SET claimed_at = ? WHERE id = ?").run(iso(Date.now() - minutesAgo * 60_000), id);

test("two runs can't take the same email", () =>
  runAs(me, () => {
    const id = draft({ status: "approved" });
    const by = { provider: "smtp" as const, sender: { email: ME, name: "Me" } };
    const one = state.claimDraft({ id }, "approved", by);
    assert.ok(one);
    assert.equal(state.claimDraft({ id }, "approved", by), null);
    assert.equal(row(id).message_id, one.messageId, "its Message-ID is written down before anything leaves");
    assert.equal(state.settleClaim({ ...one, token: "someone else" }, "failed"), false);
    assert.equal(row(id).status, "sending");
    assert.equal(state.settleClaim(one, "sent", { sentAt: iso(Date.now()) }), true);
    assert.equal(row(id).status, "sent");
  }));

test("which failures prove that nothing went out", async () => {
  const fails = async (mode: SmtpMode, o: object = {}) => {
    smtp.mode = mode;
    const err = await transport(o).sendMail({ from: ME, to: "x@y.example", subject: "s", text: "t" }).then(() => null, (e: Error) => e);
    assert.ok(err, `${mode} should fail`);
    return state.neverLeft(err);
  };
  assert.equal(await fails("refuse"), true, "the server said no");
  assert.equal(await fails("limit"), true, "Gmail's daily limit");
  assert.equal(await fails("ok", { port: 1 }), true, "never reached");
  assert.equal(await fails("ok", { connectionTimeout: 1, host: "127.0.0.2" }).catch(() => true), true, "timed out while connecting");
  assert.equal(await fails("drop-kept"), false, "the line dropped after it had the message");
  assert.equal(await fails("drop-lost"), false);
  assert.equal(await fails("silent"), false, "no answer in time");
});

test("the line drops after Gmail has the email: it's never sent again, and Sent mail settles it", () =>
  runAs(me, async () => {
    const id = draft();
    smtp.mode = "drop-kept";
    const first = await sendDue();
    assert.equal(first.sent, 0);
    assert.match(first.note, /1 not sure/);
    assert.deepEqual([row(id).status, row(id).outcome], ["sending", "unknown"]);
    assert.match(row(id).error ?? "", /Not sure it went out/);
    smtp.mode = "ok";
    await sendDue();
    await mailer.scheduleApproved(() => {});
    assert.equal(smtp.got.length, 1, "no second try");
    assert.deepEqual(queries.outboxCounts(0).unsure, 1);
    assert.equal(queries.outboxCounts(0).drafts, 1, "it's in To review");
    assert.deepEqual(await state.settleUnsure(), { went: 1, didnt: 0, unsure: 0 });
    assert.deepEqual([row(id).status, row(id).outcome, row(id).error], ["sent", null, null]);
    assert.equal(box.searches.some((q) => q.includes("rfc822msgid:")), true);
    // it counts as emailed from now on
    const again = draft({ to_email: row(id).to_email, status: "scheduled" });
    await sendDue();
    assert.equal(row(again).status, "skipped");
    assert.equal(smtp.got.length, 1);
  }));

test("it never arrived: only you can send it again, and not before Sent mail had time to show it", () =>
  runAs(me, async () => {
    const id = draft();
    smtp.mode = "drop-lost";
    await sendDue();
    assert.deepEqual(await state.settleUnsure(), { went: 0, didnt: 0, unsure: 1 }, "too soon to say it isn't there");
    inHand(id, 11);
    assert.deepEqual(await state.settleUnsure(), { went: 0, didnt: 1, unsure: 0 });
    assert.equal(row(id).status, "failed");
    assert.match(row(id).error ?? "", /didn't go out/);
    smtp.mode = "ok";
    await sendDue();
    assert.equal(smtp.got.length, 1, "nothing goes by itself");
    assert.equal(await actions.bulkDraftAction([id], "approve"), 1);
    assert.equal(row(id).status, "approved");
  }));

test("Gmail can't be asked, or its search can't be trusted: it stays open", () =>
  runAs(me, async () => {
    const id = draft();
    smtp.mode = "drop-lost";
    await sendDue();
    inHand(id, 60);
    box.refuseLogin = true;
    assert.equal((await state.settleUnsure()).unsure, 1);
    box.refuseLogin = false;
    box.findsEverything = true;
    box.add({ from: ME, to: "someone@else.example", sent: true });
    assert.equal((await state.settleUnsure()).unsure, 1);
    assert.equal(row(id).status, "sending");
    // you looked yourself
    await actions.settleSendAction(id, false);
    assert.deepEqual([row(id).status, row(id).sent_at, row(id).outcome], ["draft", null, null]);
    const other = draft({ status: "sending", outcome: "unknown", claimed_at: iso(Date.now() - HOUR) });
    await actions.settleSendAction(other, true);
    assert.equal(row(other).status, "sent");
  }));

test("a run that died with an email in hand: looked for after 15 minutes, not before", () =>
  runAs(me, async () => {
    const id = draft({ status: "scheduled", provider_ref: null });
    const c = state.claimDraft({ id }, "scheduled", { provider: "gmail", sender: { email: ME, name: "Me" } })!;
    assert.deepEqual(await state.settleUnsure(), { went: 0, didnt: 0, unsure: 0 });
    assert.equal(row(id).status, "sending");
    // Gmail gave it another Message-ID, so it's found by its address since the hand-over
    box.add({ from: ME, to: row(id).to_email!, sent: true, messageId: "<other@mail.example>" });
    inHand(id, 16);
    assert.equal((await state.settleUnsure()).went, 1);
    assert.equal(row(id).status, "sent");
    assert.equal(state.settleClaim(c, "failed"), false, "the dead run has no say any more");
  }));

test("refusals and Gmail's limit stay what they were", () =>
  runAs(me, async () => {
    const id = draft();
    smtp.mode = "refuse";
    await sendDue();
    assert.equal(row(id).status, "failed");
    assert.match(row(id).error ?? "", /Gmail refused it/);
    const next = draft();
    smtp.mode = "limit";
    const r = await sendDue();
    assert.match(r.note, /Gmail paused sending/);
    assert.equal(row(next).status, "scheduled", "it keeps its place");
    const { gmailLimitUntil } = await import("../lib/gmail-limit");
    assert.ok(gmailLimitUntil(), "and nothing more is tried for a day");
  }));

test("an email planned through Gmail isn't called sent because its time has passed", () =>
  runAs(me, () => {
    const mine = draft({ sent_at: iso(Date.now() - 3 * HOUR), provider_ref: "gas" });
    const theirs = draft({ sent_at: iso(Date.now() - 3 * HOUR), provider: "brevo", provider_ref: "batch" });
    const c = queries.outboxCounts(0);
    assert.deepEqual([c.overdueScheduled, c.late], [1, 1]);
    assert.equal(queries.settleScheduled(), 1);
    assert.equal(row(theirs).status, "sent");
    assert.equal(row(mine).status, "scheduled");
  }));

test("bounces from your own Gmail pause the autopilot too, and not again for ones you looked at", () =>
  runAs(me, () => {
    const sent = (count: number, o: Partial<DraftRow> = {}) => Array.from({ length: count }, () => draft({ status: "sent", sent_at: iso(Date.now() - DAY), ...o }));
    const bounced = { status: "failed" as const, delivery: "bounced", delivery_at: iso(Date.now() - HOUR) };
    sent(97);
    sent(3, bounced);
    assert.equal(delivery.bounceGuard(), null, "3 of 100 is ordinary");
    sent(4, bounced);
    assert.match(delivery.bounceGuard() ?? "", /7 of 104 emails this week bounced \(from your Gmail\)/);
    // the address corrected and approved again: the bounce still happened
    const id = sent(1, bounced)[0];
    delivery.rememberBounce(row(id).to_email!, iso(Date.now() - HOUR), "no such user", "gmail");
    mailer.approveDrafts([id], ["failed"]);
    assert.equal(row(id).delivery, null);
    assert.ok(delivery.bounceGuard());
    delivery.noteResumed();
    assert.equal(delivery.bounceGuard(), null, "you looked, and switched it back on");
    db().exec("DELETE FROM drafts");
    settings.deleteSetting("automation_resumed_at");
    settings.deleteSetting("bounced_emails");
    sent(9, { provider: "brevo" });
    sent(3, { provider: "brevo", ...bounced });
    assert.match(delivery.bounceGuard() ?? "", /^Paused automatically: 3 of 12 emails this week bounced\. /, "Brevo's rule is what it was");
  }));

test("an email approved for one address isn't sent from another", () =>
  runAs(me, async () => {
    const id = draft({ status: "draft", sent_at: null, provider: null });
    mailer.approveDrafts([id]);
    assert.equal(row(id).sender_email, ME);
    settings.putSetting("gmail_address", "another@example.test");
    await mailer.scheduleApproved(() => {});
    assert.equal(row(id).status, "draft");
    assert.match(row(id).error ?? "", /approved to go from me\.sender@example\.test/);
    mailer.approveDrafts([id]);
    await mailer.scheduleApproved(() => {});
    assert.deepEqual([row(id).status, row(id).sender_email], ["scheduled", "another@example.test"]);
    // planned from one, another connected before it's handed over
    settings.putSetting("gmail_address", ME);
    db().prepare("UPDATE drafts SET sent_at = ? WHERE id = ?").run(iso(Date.now() - 1000), id);
    await sendDue();
    assert.equal(smtp.got.length, 0);
    assert.equal(row(id).status, "draft");
  }));

test("companies that can't be written to don't hide the ones behind them", () =>
  runAs(me, () => {
    // 30 of the best matches ask applicants for something, and 10 more only have addresses that bounced
    for (let i = 0; i < 30; i++) company({ score: 95, text: "To show you read this, include the word “pineapple” in your email." });
    for (let i = 0; i < 10; i++) delivery.rememberBounce(company({ score: 94 }).email!, iso(Date.now()), "no such user");
    const good = Array.from({ length: 5 }, () => company({ score: 60 }).id);
    const next = drafts.nextCompanies(5, { sendableOnly: true });
    assert.deepEqual(next.ids.sort(), good.sort());
    assert.equal(next.forYou, 30);
    assert.equal(next.used, 10);
    // two companies with one founder: one email
    const shared = `shared@founder.example`;
    company({ score: 99, email: shared });
    company({ score: 98, email: shared.toUpperCase() });
    assert.equal(drafts.nextCompanies(50, { sendableOnly: true }).ids.length, 6);
    assert.deepEqual(drafts.nextCompanies(0), { ids: [], used: 0, forYou: 0 });
  }));

// ---------------------------------------------------------------- only about roles that are for you

const mark = (company: number, status: string | null) => {
  const job = (db().prepare("SELECT id FROM jobs WHERE company_id = ?").get(company) as { id: number }).id;
  if (status) db().prepare("INSERT OR REPLACE INTO job_marks (job_id, status, updated_at) VALUES (?, ?, ?)").run(job, status, iso(Date.now()));
  return job;
};
const why = (company: number, reasons: string[]) => db().prepare("UPDATE jobs SET verdict_why = ? WHERE company_id = ?").run(JSON.stringify(reasons), company);

test("nothing is written by itself about a role that isn't for you, that's to be checked first, or that was never compared", () =>
  runAs(me, () => {
    const fit = company({ score: 40 });
    const review = company({ verdict: "review", score: 99 });
    const out = company({ verdict: "out", score: 99 });
    const unknown = company({ verdict: null, score: 99 });
    const saved = company({ verdict: "review", score: 70 });
    const savedOut = company({ verdict: "out", score: 99 });
    mark(saved.id, "saved");
    mark(savedOut.id, "saved");
    // a high score from the AI for the company doesn't open the door either
    db().prepare("UPDATE companies SET ai_score = 100 WHERE id IN (?, ?, ?)").run(review.id, out.id, unknown.id);
    for (const sendableOnly of [true, false]) assert.deepEqual(drafts.nextCompanies(10, { sendableOnly }).ids.sort(), [fit.id, saved.id].sort(), "saving one you checked is your word; one that isn't for you stays away even then");
  }));

test("a company that just raised money and lists no role is written about, and waits for you; one whose roles aren't for you isn't", () =>
  runAs(me, async () => {
    const funded = (co: number) => db().prepare("UPDATE companies SET funded_at = ? WHERE id = ?").run(iso(Date.now() - DAY), co);
    const bare = company();
    db().prepare("DELETE FROM jobs WHERE company_id = ?").run(bare.id);
    const closed = company({ verdict: "out" });
    funded(bare.id);
    funded(closed.id);
    assert.deepEqual(drafts.nextCompanies(10, { sendableOnly: true }).ids, [bare.id]);
    const id = draft({ company_id: bare.id, person_id: bare.person, to_email: bare.email, status: "draft", sent_at: null, provider: null, generated_by: "gemini:test" });
    assert.deepEqual(await drafts.autoApprove([id], () => {}), []);
    assert.match(row(id).error ?? "", /it lists no role/);
    // …unless you said you want those too
    settings.putSetting("opportunity_prefs", JSON.stringify({ unsure: true }));
    db().prepare("UPDATE drafts SET error = NULL WHERE id = ?").run(id);
    assert.deepEqual(await drafts.autoApprove([id], () => {}), [id]);
    settings.deleteSetting("opportunity_prefs");
  }));

test("a draft you asked for about a role to check first waits for your yes, with what to check", () =>
  runAs(me, async () => {
    const co = company({ verdict: "review" });
    why(co.id, ["Remote, and the post doesn't say where you may be."]);
    const id = draft({ company_id: co.id, person_id: co.person, to_email: co.email, status: "draft", sent_at: null, provider: null, generated_by: "gemini:test" });
    assert.deepEqual(await drafts.autoApprove([id], () => {}), []);
    assert.equal(row(id).error, "Held for your review: check first: Remote, and the post doesn't say where you may be");
    assert.equal(mailer.approveDrafts([id]), 1, "your own yes is enough");
  }));

const about = (verdict: "fit" | "review" | "out" | null, o: Partial<DraftRow> = {}): number => {
  const co = company({ verdict, ...(verdict === "out" ? { score: -1 } : {}) });
  why(co.id, verdict === "out" ? ["Only open to people in US."] : verdict === "review" ? ["It's an internship."] : []);
  return draft({ company_id: co.id, person_id: co.person, to_email: co.email, status: "approved", sent_at: null, provider: null, ...o });
};
const hold = async () => (await import("../lib/freshness")).holdStaleEmails();
/** What became of comparing its role again: the listing changed, or what they look for did. */
const becomes = (id: number, verdict: "fit" | "review" | "out" | null) => db().prepare("UPDATE jobs SET verdict = ?, rule_score = ?, verdict_why = ? WHERE id = ?").run(verdict, verdict === "out" ? -1 : 80, JSON.stringify(verdict === "review" ? ["It doesn't say who may apply."] : []), row(id).job_id);

test("emails approved before roles were checked: ones that aren't for you come back, ones to check too, and nothing is deleted", () =>
  runAs(me, async () => {
    const [fit, review, out] = [about("fit"), about("review"), about("out")];
    assert.equal(await hold(), 2);
    assert.deepEqual([fit, review, out].map((id) => row(id).status), ["approved", "draft", "draft"]);
    assert.match(row(out).error ?? "", /isn't for you by your preferences \(Only open to people in US\)/);
    assert.match(row(review).error ?? "", /check first: It's an internship/);
    assert.equal(row(review).body, BODY);
    // you looked, and approve it: it isn't taken back again
    mailer.approveDrafts([review]);
    assert.equal(await hold(), 0);
    // one to check that you approve yourself goes at once
    const mine = about("review", { status: "draft" });
    mailer.approveDrafts([mine]);
    assert.equal(await hold(), 0);
    assert.deepEqual([row(mine).status, row(mine).approved_by], ["approved", "you"]);
  }));

test("what ColdDoor approved itself has to pass again before it goes; what you approved again stays approved, however often it's planned", () =>
  runAs(me, async () => {
    const id = about("fit", { status: "draft", generated_by: "gemini:test" });
    assert.deepEqual(await drafts.autoApprove([id], () => {}), [id]);
    assert.equal(row(id).approved_by, "auto");
    assert.equal(await hold(), 0);
    becomes(id, "review");
    assert.equal(await hold(), 1);
    assert.match(row(id).error ?? "", /^Held back before sending: check first: It doesn't say who may apply/);
    assert.ok(row(id).held_at);
    assert.deepEqual(await drafts.autoApprove([id], () => {}), [], "it doesn't approve that one again");
    // your yes, and planning wipes the note: it's still your yes
    mailer.approveDrafts([id]);
    await mailer.scheduleApproved(() => {});
    assert.deepEqual([row(id).status, row(id).error], ["scheduled", null]);
    assert.equal(await hold(), 0);
    await mailer.scheduleApproved(() => {});
    assert.equal(row(id).status, "scheduled");
    // an old role you approved again after it was held back
    const old = about("fit");
    db().prepare("UPDATE jobs SET posted_at = ? WHERE id = ?").run(iso(Date.now() - 90 * DAY), row(old).job_id);
    assert.equal(await hold(), 1);
    mailer.approveDrafts([old]);
    await mailer.scheduleApproved(() => {});
    assert.equal(await hold(), 0);
    assert.equal(row(old).status, "scheduled");
  }));

test("a role that isn't compared yet: ColdDoor's own approval waits for it, yours doesn't", () =>
  runAs(me, async () => {
    const [auto, mine] = [about(null, { approved_by: "auto" }), about(null, { approved_by: "you" })];
    const planned = about(null, { approved_by: "auto", status: "scheduled", provider: "gmail", sent_at: soon() });
    assert.equal(await hold(), 0, "nothing is given back for it");
    assert.deepEqual([row(planned).status, row(planned).sent_at, row(planned).error], ["approved", null, null]);
    await mailer.scheduleApproved(() => {});
    assert.deepEqual([auto, mine, planned].map((id) => row(id).status), ["approved", "scheduled", "approved"]);
    becomes(auto, "fit");
    becomes(planned, "review");
    await mailer.scheduleApproved(() => {});
    assert.deepEqual([auto, mine, planned].map((id) => row(id).status), ["scheduled", "scheduled", "draft"]);
  }));

test("an email about no role goes by what the company lists, on the day it goes", () =>
  runAs(me, async () => {
    const co = company();
    const id = draft({ company_id: co.id, person_id: co.person, to_email: co.email, status: "approved", sent_at: null, provider: null, approved_by: "auto" });
    db().prepare("UPDATE drafts SET job_id = NULL WHERE id = ?").run(id);
    assert.equal(await hold(), 0, "a role there is for you");
    db().prepare("UPDATE jobs SET verdict = 'out', rule_score = -1 WHERE company_id = ?").run(co.id);
    assert.equal(await hold(), 1);
    assert.match(row(id).error ?? "", /none of the roles it lists is for you/);
    mailer.approveDrafts([id]);
    assert.equal(await hold(), 0, "your yes");
  }));

test("paused, or without a key for the AI: what was planned before is still looked at, and taken back from Google", () =>
  runAs(me, async () => {
    const { runAutopilot } = await import("../lib/autopilot");
    const g = googleStandIn();
    const planned = () => about("fit", { approved_by: "auto", status: "scheduled", provider: "gmail", provider_ref: "gas", sent_at: soon() });
    for (const paused of [true, false]) {
      use({ automation_paused: paused });
      const [stays, goes] = [planned(), planned()];
      for (const id of [stays, goes]) g.queue.set(String(id), { to: "x" });
      becomes(goes, "out");
      assert.match(await runAutopilot(() => {}), paused ? /^Paused/ : /Gemini isn't connected/);
      assert.deepEqual([row(stays).status, row(goes).status], ["scheduled", "draft"]);
      assert.deepEqual([g.queue.has(String(stays)), g.queue.has(String(goes))], [true, false]);
      g.queue.clear();
      db().exec("DELETE FROM drafts");
    }
  }));

test("an email that waits at Brevo is asked back there first; one Brevo doesn't give back is left as it is", () =>
  runAs(me, async () => {
    secrets.setSecret("brevo_api_key", "xkeysib-test");
    settings.putSetting("brevo_senders", JSON.stringify([{ id: 1, name: "Me", email: ME, active: true }]));
    use({ send_via: "brevo", sender_email: ME });
    const asked: string[] = [];
    let gives = true;
    globalThis.fetch = (async (url: string, init?: { method?: string }) => {
      if (init?.method === "DELETE") {
        asked.push(decodeURIComponent(String(url).split("/smtp/email/")[1]));
        return gives ? new Response(null, { status: 204 }) : new Response(JSON.stringify({ message: "already sent", code: "bad_request" }), { status: 400 });
      }
      return new Response(JSON.stringify({ events: [] }));
    }) as typeof fetch;
    const planned = (ref: string) => about("fit", { approved_by: "auto", status: "scheduled", provider: "brevo", provider_ref: ref, sent_at: soon() });
    const [stays, goes] = [planned("batch-stays"), planned("batch-goes")];
    becomes(goes, "review");
    assert.equal(await mailer.lastLook(), 1);
    assert.deepEqual([asked, row(stays).status, row(goes).status], [["batch-goes"], "scheduled", "draft"]);
    gives = false;
    becomes(stays, "out");
    const lines: string[] = [];
    assert.equal(await mailer.lastLook((l) => lines.push(l)), 0);
    assert.deepEqual([row(stays).status, row(stays).provider_ref], ["scheduled", "batch-stays"], "what really happens to it is what's written here");
    assert.match(lines.join(), /couldn't be taken back/);
    // one that has just gone out isn't asked back
    asked.length = 0;
    db().prepare("UPDATE drafts SET sent_at = ? WHERE id = ?").run(iso(Date.now() - 60_000), stays);
    assert.equal(await mailer.lastLook(), 0);
    assert.deepEqual([asked, row(stays).status], [[], "scheduled"]);
  }));

test("a mail server that doesn't answer holds an email for the next run, not for good", () =>
  runAs(me, async () => {
    settings.putSetting("pipeline", JSON.stringify({ verifyEmails: true }));
    const mx = mock.method(dns, "resolveMx", async () => {
      throw Object.assign(new Error("queryMx ETIMEOUT"), { code: "ETIMEOUT" });
    });
    const co = company({ status: "site" });
    const id = draft({ company_id: co.id, person_id: co.person, to_email: co.email, status: "draft", sent_at: null, provider: null, generated_by: "gemini:test" });
    assert.deepEqual(await drafts.autoApprove([id], () => {}), []);
    assert.deepEqual([row(id).status, row(id).error], ["draft", null]);
    mx.mock.mockImplementation(async () => [{ exchange: "mail.example", priority: 1 }]);
    assert.deepEqual(await drafts.autoApprove([], () => {}), [id], "the next run asks again");
    // one held for this before the change is picked up too; silent for two days, and it's yours to decide
    const old = draft({ company_id: co.id, person_id: co.person, to_email: co.email, status: "draft", sent_at: null, provider: null, generated_by: "gemini:test", error: "Held for your review: found on the company's site, the mail server couldn't be checked just now (confidence 75/100, automatic sending needs 80)" });
    assert.deepEqual(await drafts.autoApprove([], () => {}), [old]);
    settings.deleteSetting("mx_cache");
    mx.mock.mockImplementation(async () => {
      throw Object.assign(new Error("queryMx ESERVFAIL"), { code: "ESERVFAIL" });
    });
    const silent = draft({ company_id: co.id, person_id: co.person, to_email: co.email, status: "draft", sent_at: null, provider: null, generated_by: "gemini:test", created_at: iso(Date.now() - 2.5 * DAY) });
    assert.deepEqual(await drafts.autoApprove([], () => {}), []);
    assert.match(row(silent).error ?? "", /Held for your review: .*couldn't be checked/);
  }));

test("planned first goes first, whatever the clock says when the plan is made", () =>
  runAs(me, () => {
    use({ send_timing: "smart", send_window_start: 9, send_window_end: 17, weekdays_only: true });
    const s = settings.getSettings();
    const base = Date.parse("2026-12-15T20:00:00Z");
    for (let sec = 0; sec < 600; sec += 7) {
      const slots = { taken: [] as number[], perDay: new Map<number, number>(), first: null };
      const times: number[] = [];
      for (let i = 0; i < 4; i++) {
        const t = mailer.findSlot(slots, "Asia/Kolkata", s, base + sec * 1000)!;
        slots.taken = [...slots.taken, t].sort((a, b) => a - b);
        times.push(t);
      }
      assert.deepEqual(times, [...times].sort((a, b) => a - b), `planned at ${iso(base + sec * 1000)}`);
      assert.ok(times.every((t, i) => i === 0 || t - times[i - 1] >= 90_000));
      assert.ok(times[0] >= Date.parse("2026-12-16T03:30:00Z") && times[0] < Date.parse("2026-12-16T03:32:00Z"), "from the first minute of their working day");
    }
  }));

test("one at a time, and a run that died doesn't hold the door", () =>
  runAs(me, async () => {
    let inside = 0;
    let most = 0;
    const work = async () => {
      most = Math.max(most, ++inside);
      await new Promise((r) => setTimeout(r, 30));
      inside--;
      return "done";
    };
    const r = await Promise.all([1, 2, 3].map(() => state.oneAtATime("test", 60_000, work)));
    assert.deepEqual([r.filter((x) => x === "done").length, r.filter((x) => x === null).length, most], [1, 2, 1]);
    assert.equal(await state.oneAtATime("test", 60_000, work), "done", "free again");
    await assert.rejects(state.oneAtATime("test", 60_000, async () => Promise.reject(new Error("broke"))));
    assert.equal(await state.oneAtATime("test", 60_000, work), "done", "also after a failure");
    db().prepare(`INSERT INTO settings ("key", value) VALUES ('lock:test', ?)`).run(`${iso(Date.now() - 1000)}|dead`);
    assert.equal(await state.oneAtATime("test", 60_000, work), "done", "a lock that ran out");
    db().prepare(`INSERT INTO settings ("key", value) VALUES ('lock:test', ?)`).run(`${iso(Date.now() + 60_000)}|alive`);
    assert.equal(await state.oneAtATime("test", 60_000, work), null);
    settings.deleteSetting("lock:test");
  }));

/** Google's script, as far as one upload goes. `lose`: it does the work, and the answer never comes. */
function googleStandIn() {
  const g = { queue: new Map<string, { to: string }>(), uploads: 0, lose: false, refuse: false, results: [] as object[], slowMs: 0 };
  globalThis.fetch = (async (_url: string, init: { body: string }) => {
    if (g.slowMs) await new Promise((r) => setTimeout(r, g.slowMs));
    if (g.refuse) return new Response(JSON.stringify({ ok: false, error: "wrong token" }));
    const q = JSON.parse(init.body) as { emails?: { id: string; to: string }[]; cancel?: string[] };
    const cancelled = (q.cancel ?? []).filter((id) => g.queue.delete(String(id)));
    for (const m of q.emails ?? []) {
      g.uploads++;
      g.queue.set(m.id, { to: m.to });
    }
    if (g.lose) throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    return new Response(JSON.stringify({ ok: true, version: 2, cancelled, queued: [...g.queue.keys()], results: g.results }));
  }) as typeof fetch;
  settings.putSetting("gas_url", "https://script.google.com/macros/s/test/exec");
  secrets.setSecret("gas_token", "a-made-up-token");
  return g;
}
const soon = () => iso(Date.now() + 3 * HOUR);

test("Google's answer never came: the next look asks what it has instead of uploading twice", () =>
  runAs(me, async () => {
    const g = googleStandIn();
    const id = draft({ sent_at: soon(), provider_ref: null });
    g.lose = true;
    assert.match((await gas.syncGoogle()).note, /unreachable/);
    assert.deepEqual([row(id).provider_ref, g.uploads], ["gas", 1], "marked as Google's before the upload");
    g.lose = false;
    await gas.syncGoogle();
    assert.deepEqual([row(id).provider_ref, g.uploads, g.queue.size], ["gas", 1, 1]);
    // it turns out Google never had one: marked for uploading again, then uploaded once
    g.queue.clear();
    await gas.syncGoogle();
    assert.equal(row(id).provider_ref, null);
    await gas.syncGoogle();
    assert.deepEqual([row(id).provider_ref, g.uploads, g.queue.size], ["gas", 2, 1]);
  }));

test("refused at the door: nothing is marked as Google's", () =>
  runAs(me, async () => {
    const g = googleStandIn();
    const id = draft({ sent_at: soon(), provider_ref: null });
    g.refuse = true;
    await gas.syncGoogle();
    assert.deepEqual([row(id).status, row(id).provider_ref, row(id).message_id], ["scheduled", null, null]);
  }));

test("two runs handing over at once: one does, the other waits its turn or leaves it", () =>
  runAs(me, async () => {
    const g = googleStandIn();
    g.slowMs = 40;
    for (let i = 0; i < 10; i++) draft({ sent_at: soon(), provider_ref: null });
    const [a, b] = await Promise.all([gas.syncGoogle(), gas.syncGoogle()]);
    assert.equal(g.uploads, 10);
    assert.deepEqual([a.busy, b.busy].filter(Boolean).length, 1);
    assert.equal(a.uploaded + b.uploaded, 10);
  }));

test("an email approved for another Gmail isn't handed to Google", () =>
  runAs(me, async () => {
    const g = googleStandIn();
    const id = draft({ sent_at: soon(), provider_ref: null, sender_email: "old.address@example.test" });
    await gas.syncGoogle();
    assert.equal(g.uploads, 0);
    assert.equal(row(id).status, "draft");
    assert.match(row(id).error ?? "", /old\.address@example\.test/);
  }));

test("Brevo doesn't answer: its own records settle whether it has the email", () =>
  runAs(me, async () => {
    secrets.setSecret("brevo_api_key", "xkeysib-test");
    settings.putSetting("brevo_senders", JSON.stringify([{ id: 1, name: "Me", email: ME, active: true }]));
    use({ send_via: "brevo", sender_email: ME });
    const brevo = { has: new Set<string>(), mode: "lost" as "lost" | "kept" | "ok" | "down" | "bad" | "spent" | "away", posts: 0 };
    globalThis.fetch = (async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST" && String(url).endsWith("/smtp/email")) {
        brevo.posts++;
        const { batchId } = JSON.parse(init.body!) as { batchId: string };
        if (brevo.mode === "spent") return new Response(JSON.stringify({ message: "not enough credits", code: "not_enough_credits" }), { status: 402 });
        if (brevo.mode === "away") throw new TypeError("fetch failed", { cause: Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" }) });
        if (brevo.mode === "bad") return new Response(JSON.stringify({ message: "email is not valid", code: "invalid_parameter" }), { status: 400 });
        if (brevo.mode === "kept" || brevo.mode === "ok") brevo.has.add(batchId);
        if (brevo.mode === "down") return new Response("bad gateway", { status: 502 });
        if (brevo.mode !== "ok") throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
        return new Response(JSON.stringify({ messageId: `<${batchId}@brevo.example>` }), { status: 201 });
      }
      const id = decodeURIComponent(String(url).split("/emailStatus/")[1] ?? "");
      if (id) return brevo.has.has(id) ? new Response(JSON.stringify({ count: 1, batches: [{ status: "queued" }] })) : new Response(JSON.stringify({ code: "document_not_found", message: "Record(s) for identifier not found" }), { status: 404 });
      return new Response(JSON.stringify({ events: [] }));
    }) as typeof fetch;
    const approved = () => draft({ status: "approved", sent_at: null, provider: null });
    const lost = approved();
    await mailer.scheduleApproved(() => {});
    assert.deepEqual([row(lost).status, row(lost).outcome], ["sending", "unknown"]);
    await mailer.scheduleApproved(() => {});
    assert.equal(brevo.posts, 1, "not handed over a second time");
    inHand(lost, 11);
    assert.equal((await state.settleUnsure()).didnt, 1);
    assert.equal(row(lost).status, "failed");

    brevo.mode = "kept";
    const kept = approved();
    await mailer.scheduleApproved(() => {});
    assert.equal(row(kept).outcome, "unknown");
    assert.equal((await state.settleUnsure()).went, 1);
    assert.equal(row(kept).status, "scheduled", "it still goes out at its time");

    brevo.mode = "bad";
    const bad = approved();
    await mailer.scheduleApproved(() => {});
    assert.equal(row(bad).status, "failed", "refused is refused");

    // an outage: two unanswered in a row are enough, the rest stay approved
    brevo.mode = "down";
    brevo.posts = 0;
    const many = Array.from({ length: 6 }, approved);
    await mailer.scheduleApproved(() => {});
    assert.equal(brevo.posts, 2);
    assert.equal(many.filter((id) => row(id).status === "approved").length, 4);

    // the day's credits are used up, or Brevo can't be reached: one try, and every email keeps its approval
    for (const mode of ["spent", "away"] as const) {
      brevo.mode = mode;
      brevo.posts = 0;
      const note = await mailer.scheduleApproved(() => {});
      assert.equal(brevo.posts, 1);
      assert.equal(many.filter((id) => row(id).status === "approved").length, 4);
      assert.match(note, /stopped .* the rest stay approved/);
      assert.equal(many.filter((id) => /^Waiting: /.test(row(id).error ?? "")).length, 1, "and says why");
    }
    brevo.mode = "ok";
    await mailer.scheduleApproved(() => {});
    assert.equal(many.filter((id) => row(id).status === "scheduled" && !row(id).error).length, 4);
  }));

test("Gmail can't be reached: nothing is marked as refused, and an outage stops the run", () =>
  runAs(me, async () => {
    const ids = [draft(), draft(), draft(), draft()];
    const away = await mailer.sendDueGmail(() => {}, { transport: transport({ port: 1 }) as never, gapMs: () => 0 });
    assert.match(away.note, /couldn't be reached/);
    assert.deepEqual(ids.map((id) => row(id).status), ["scheduled", "scheduled", "scheduled", "scheduled"]);
    smtp.mode = "drop-lost";
    await sendDue();
    assert.equal(smtp.got.length, 2, "two without an answer are enough");
    assert.deepEqual(ids.map((id) => row(id).status), ["sending", "sending", "scheduled", "scheduled"]);
  }));

test("the numbers behind “why about 50 a day”", () =>
  runAs(me, async () => {
    assert.equal(capacity.newEmailsToFill(100, 30, 24), 55);
    assert.equal(capacity.newEmailsToFill(100, 0, 0), 55);
    assert.equal(capacity.newEmailsToFill(100, 10, 40), 50, "one follow-up each at most");
    const { today } = await import("../lib/send-days");
    // ten days of 30 new emails and 22 follow-ups, all written by the first run of the day
    const co = company().id;
    for (let i = 1; i <= 10; i++) {
      const at = `${today(Date.now() - i * DAY)}T09:00:00.000Z`;
      for (let k = 0; k < 52; k++) draft({ company_id: co, person_id: null, to_email: `p${i}-${k}@x.example`, kind: k < 30 ? "first" : "followup", status: "sent", sent_at: at, created_at: at });
    }
    db().prepare("INSERT INTO runs (kind, status, message, log, started_at) VALUES ('autopilot', 'done', 'Today''s emails are already written; 2 follow-ups written', '', ?)").run(`${today(Date.now() - 2 * DAY)}T11:00:00.000Z`);
    for (let i = 0; i < 40; i++) company();
    const c = capacity.sendingCapacity({ fresh: true });
    assert.deepEqual([c.typical?.first, c.typical?.followups, c.typical?.total], [30, 22, 52]);
    assert.equal(c.ready, 40);
    assert.equal(c.suggested, 57);
    assert.match(c.advice.join(" "), /30 new emails a day, is what usually ends the day, not a sending limit/);
    assert.equal(c.days.length, 7);
    assert.match(c.days[2].held ?? "", /All 30 new emails for the day were written/);
    assert.equal(c.warming, false, "at 100 a sender isn't warming up any more, whatever the daily setting says");
  }));

test("a week the AI refused, a weekend and a pause are told apart", () =>
  runAs(me, async () => {
    const { noteDay, today } = await import("../lib/send-days");
    noteDay({ runs: 1, ai_waiting: 40 });
    noteDay({ runs: 1, ai_waiting: 40, no_slot: 3 });
    noteDay({ no_slot: 2 });
    const d = db().prepare("SELECT * FROM sending_days WHERE day = ?").get(today()) as Record<string, number>;
    assert.deepEqual([d.runs, d.ai_waiting, d.no_slot], [2, 80, 3]);
    db().prepare("INSERT INTO sending_days (day, runs, paused) VALUES (?, 5, 5)").run(today(Date.now() - DAY));
    const c = capacity.sendingCapacity({ fresh: true });
    assert.equal(c.days[1].held, "Automation was paused");
    assert.equal(c.days[0].aiRefused, 80);
    assert.match(c.advice.join(" "), /neither changes how many may be sent/);
  }));

test("Matches, the Dashboard, the menu, the Outbox, Replies and the Health page count the same emails", () =>
  runAs(me, async () => {
    const past = iso(Date.now() - HOUR);
    const soon = iso(Date.now() + HOUR);
    const twice = company();
    const made: Partial<DraftRow>[] = [
      // four wait for the person: one that came back is among them, since its address can be corrected
      { status: "draft", sent_at: null },
      { status: "failed" },
      { status: "failed", delivery: "bounced", sent_at: past },
      { status: "sending", outcome: "unknown" },
      // two are approved: one of them is being handed over right now
      { status: "approved", sent_at: null },
      { status: "sending" },
      // two are planned: one of them is past its time, and nobody has said it went out
      { status: "scheduled", sent_at: soon },
      { status: "scheduled", sent_at: past, provider_ref: "gas" },
      // ten went out; five companies answered (one of them twice, one by a word from the person here), machines answered for two
      { status: "sent", sent_at: past },
      { status: "closed", sent_at: past },
      { status: "replied", sent_at: past, reply_at: past, company_id: twice.id, person_id: twice.person, to_email: twice.email },
      { status: "replied", sent_at: past, reply_at: past, company_id: twice.id, person_id: twice.person, to_email: twice.email, kind: "followup" },
      { status: "interview", sent_at: past, reply_at: past },
      { status: "replied", sent_at: past },
      { status: "sent", sent_at: past, reply_at: past, reply_kind: "interview" },
      { status: "sent", sent_at: past, reply_at: past, reply_kind: "rejection" },
      { status: "sent", sent_at: past, reply_at: past, reply_note: "Out of office" },
      { status: "sent", sent_at: past, reply_at: past, reply_kind: "ooo" },
      { status: "sent", sent_at: past },
      { status: "skipped", sent_at: null },
    ];
    for (const o of made) draft(o);
    // three interviews in all: two through an email, one through a job applied to (and marking a job at a company that's counted already adds nothing)
    const mark = (at: number, status: string) => db().prepare("INSERT INTO job_marks (job_id, status, updated_at) SELECT id, ?, ? FROM jobs WHERE company_id = ? LIMIT 1").run(status, past, at);
    mark(company().id, "offer");
    mark(company().id, "applied");
    mark((db().prepare("SELECT company_id AS id FROM drafts WHERE status = 'interview'").get() as { id: number }).id, "interview");
    const { dashboardData } = await import("../lib/dashboard");
    const { healthReport } = await import("../lib/health");
    const matches = queries.stats().emails;
    assert.deepEqual(matches, { sent: 11, replied: 5, interviews: 3, toReview: 4, approved: 2, scheduled: 2 });
    const t = dashboardData().totals;
    assert.deepEqual({ sent: t.sent, replied: t.replied, interviews: t.interviews, toReview: t.toReview, approved: t.approved, scheduled: t.scheduled }, matches);
    const { outcomes } = await import("../lib/replies");
    const back = outcomes();
    assert.deepEqual([back.sentAll, back.replied, back.interviews, back.pending, back.bounced, back.failed], [11, 5, 3, 4, 1, 1]);
    const tabs = queries.outboxCounts(0);
    assert.deepEqual([tabs.sent, tabs.drafts, tabs.approved, tabs.scheduled], [11, 4, 2, 2]);
    const menu = secrets.chromeStatus();
    assert.deepEqual([menu.toReview, menu.autopilot.scheduled], [4, 2]);
    const panel = capacity.sendingCapacity({ fresh: true });
    assert.deepEqual([panel.toReview, panel.approved], [4, 2]);
    const line = Object.fromEntries((await healthReport(me)).queues.map((q) => [q.label, q.count]));
    assert.equal(line["Emails to review"] + line["Failed, to look at again"] + line["Not sure they went out"], 4);
    assert.deepEqual([line["Approved, waiting for a time"], line.Planned], [2, 2]);
  }));
