import assert from "node:assert/strict";
import dns from "node:dns/promises";
import { after, before, beforeEach, mock, test } from "node:test";
import type { Letter, Message, Others } from "../lib/freelance/reply-rules";
import type { Tenant } from "../lib/tenant";
import { GeminiStandIn } from "./gemini-standin";
import { DAY, HOUR, iso, listing, madeUpPerson, standInForNext, throwawayAccounts } from "./helpers";
import { MailboxStandIn, SmtpStandIn } from "./mail-standins";

/** Answers to what contractor and freelance workspaces sent. Made-up people and messages, a stand-in mailbox. */

throwawayAccounts();
standInForNext();

const MINE = "me.sender@example.test";
const STUDIO = "hello@studio.example";
const mail = new MailboxStandIn();
const smtp = new SmtpStandIn(mail);
const ai = new GeminiStandIn();
type User = Awaited<ReturnType<typeof madeUpPerson>>;
let me: User;
let other: User;
let jobs: Tenant;
let con: Tenant; // a contractor workspace
let free: Tenant; // a freelance one, same person
const m = {} as {
  accounts: typeof import("../lib/accounts");
  tenant: typeof import("../lib/tenant");
  db: typeof import("../lib/db");
  settings: typeof import("../lib/settings");
  secrets: typeof import("../lib/secrets");
  delivery: typeof import("../lib/delivery");
  limit: typeof import("../lib/gmail-limit");
  gmail: typeof import("../lib/gmail");
  text: typeof import("../lib/text");
  schema: typeof import("../lib/freelance/schema");
  store: typeof import("../lib/freelance/store");
  crm: typeof import("../lib/freelance/crm");
  proposals: typeof import("../lib/freelance/proposals");
  mailbox: typeof import("../lib/freelance/mailbox");
  outbox: typeof import("../lib/freelance/outbox");
  sends: typeof import("../lib/freelance/sends");
  rules: typeof import("../lib/freelance/reply-rules");
  perm: typeof import("../lib/freelance/reply-settings");
  replies: typeof import("../lib/freelance/replies");
  outboxList: typeof import("../lib/freelance/outbox-list");
  timeline: typeof import("../lib/freelance/timeline");
  actions: typeof import("../lib/freelance/actions");
  jobReplies: typeof import("../lib/replies");
  auto: typeof import("../lib/freelance/automation");
  work: typeof import("../lib/freelance/work-settings");
  next: typeof import("../lib/freelance/work-next");
  pass: typeof import("../lib/freelance/work-pass");
  stop: typeof import("../lib/stop");
  ledger: typeof import("../lib/mailbox-ledger");
};

before(async () => {
  await Promise.all([mail.start(), smtp.start(), ai.start()]);
  Object.assign(process.env, { GMAIL_IMAP_HOST: "127.0.0.1", GMAIL_IMAP_PORT: String(mail.port), GMAIL_SMTP_HOST: "127.0.0.1", GMAIL_SMTP_PORT: String(smtp.port) });
  m.accounts = await import("../lib/accounts");
  m.tenant = await import("../lib/tenant");
  m.db = await import("../lib/db");
  m.settings = await import("../lib/settings");
  m.secrets = await import("../lib/secrets");
  m.delivery = await import("../lib/delivery");
  m.limit = await import("../lib/gmail-limit");
  m.gmail = await import("../lib/gmail");
  m.text = await import("../lib/text");
  m.schema = await import("../lib/freelance/schema");
  m.store = await import("../lib/freelance/store");
  m.crm = await import("../lib/freelance/crm");
  m.proposals = await import("../lib/freelance/proposals");
  m.mailbox = await import("../lib/freelance/mailbox");
  m.outbox = await import("../lib/freelance/outbox");
  m.sends = await import("../lib/freelance/sends");
  m.rules = await import("../lib/freelance/reply-rules");
  m.perm = await import("../lib/freelance/reply-settings");
  m.replies = await import("../lib/freelance/replies");
  m.outboxList = await import("../lib/freelance/outbox-list");
  m.timeline = await import("../lib/freelance/timeline");
  m.actions = await import("../lib/freelance/actions");
  m.jobReplies = await import("../lib/replies");
  m.auto = await import("../lib/freelance/automation");
  m.work = await import("../lib/freelance/work-settings");
  m.next = await import("../lib/freelance/work-next");
  m.pass = await import("../lib/freelance/work-pass");
  m.stop = await import("../lib/stop");
  m.ledger = await import("../lib/mailbox-ledger");
  me = await madeUpPerson("work-replies@example.test");
  other = await madeUpPerson("work-replies-other@example.test");
  jobs = m.accounts.tenantOf(me);
  const { createFreelanceWorkspace, tenantIn } = await import("../lib/workspaces");
  con = tenantIn(me, await createFreelanceWorkspace(me.id, { name: "Contracts", mode: "contractor" }));
  free = tenantIn(me, await createFreelanceWorkspace(me.id, { name: "Studio", mode: "freelance" }));
});
after(() => Promise.all([mail.stop(), smtp.stop(), ai.stop()]));

const connect = (address: string) => {
  m.settings.putSetting("gmail_address", address);
  m.secrets.setSecret("gmail_app_password", "abcd efgh ijkl mnop");
};

beforeEach(() => {
  mock.restoreAll();
  mock.method(dns, "resolveMx", async () => [{ exchange: "mx.example", priority: 1 }]);
  smtp.mode = "ok";
  smtp.got = [];
  mail.mails = [];
  mail.searches = [];
  mail.logins = [];
  mail.uidValidity = 1;
  mail.refuseLogin = mail.findsEverything = false;
  ai.asked = [];
  ai.refuse = "no";
  for (const t of ["mailbox_sends", "mailbox_pauses", "pipeline_runs"]) m.accounts.homeDb().exec(`DELETE FROM ${t}`);
  m.accounts.homeDb().exec("UPDATE workspace_feeds SET next_work_at = NULL");
  (globalThis as { __flMailPause?: Map<string, unknown> }).__flMailPause?.clear();
  m.stop.stopForAll(false);
  m.accounts.setAppSetting("blocked_sender_domains", "employer.example");
  m.tenant.runAs(jobs, () => {
    m.db.db().exec("DELETE FROM drafts; DELETE FROM companies; DELETE FROM runs;");
    for (const k of ["gmail_limit_until", "bounced_emails", "reply_synced_at"]) m.settings.deleteSetting(k);
    connect(MINE);
  });
  for (const t of [con, free])
    m.tenant.runAs(t, () => {
      for (const x of ["opportunities", "clients", "client_events", "proposals", "proposal_sends", "work_days", "work_replies"]) m.schema.freelanceDb().exec(`DELETE FROM ${x}`);
      for (const k of ["freelance_mailbox", "freelance_mailbox_user", "work_automation", "send_from_name", "send_reply_to", "gmail_address", "gmail_limit_until", "bounced_emails", "replies_from", "replies_state", "replies_keep_days", "ai_classify_replies", "lock:replies"])
        m.settings.deleteSetting(k);
      m.secrets.setSecret("gmail_app_password", null);
      m.secrets.setSecret("gemini_api_key", "AIza-test-key-0123456789abcdef");
      m.settings.saveSettings({ gemini_tier: "paid", gemini_monthly_usd: 5 });
      m.db.db().exec("DELETE FROM ai_cache");
      Object.assign(m.tenant.tenantBag(), { __flExhausted: undefined, __flLastCall: undefined });
    });
});

const at = <T>(t: Tenant, fn: () => T): T => m.tenant.runAs(t, fn);
const LETTER = "Hi,\n\nYou need a React dashboard, and that is close to the booking app I built. I would start with the screens you use most.\n\nWould a short call this week work?\n\nTest Person";
let n = 0;

/** A listing, its client and a draft to `to`. */
function draft(to?: string): { proposal: number; client: number; to: string; title: string } {
  const id = `r${++n}`;
  const title = `React dashboard ${n}`;
  const contract = m.tenant.currentTenant()!.workspace!.mode === "contractor";
  m.store.takeFound([listing({ employment: contract ? "Contract" : "Freelance", externalId: id, title, client: `Client ${n}`, url: `https://news.example.test/${id}`, text: `We need a React dashboard. Email work@client-${n}.example.`, postedAt: iso(Date.now() - 2 * HOUR) })]);
  const row = m.schema.freelanceDb().prepare("SELECT id FROM opportunities ORDER BY id DESC LIMIT 1").get() as { id: number };
  const client = m.crm.clientForOpportunity(m.store.getOpportunity(row.id)!);
  m.crm.setStage(client.id, "proposal_drafted");
  const address = to ?? `work@client-${n}.example`;
  const t = iso(Date.now());
  const proposal = Number(
    m.schema
      .freelanceDb()
      .prepare("INSERT INTO proposals (opportunity_id, client_id, channel, to_email, to_by, subject, body, created_at, updated_at) VALUES (?, ?, 'email', ?, 'post', ?, ?, ?, ?)")
      .run(row.id, client.id, address, title, LETTER, t, t).lastInsertRowid,
  );
  return { proposal, client: client.id, to: address, title };
}
/** ... that was sent, two hours ago as far as everyone knows. */
async function sent(to?: string) {
  const d = draft(to);
  const w = await m.outbox.sendNow(d.proposal);
  assert.equal(w.did, "sent", w.line);
  const t = iso(Date.now() - 2 * HOUR);
  m.schema.freelanceDb().prepare("UPDATE proposal_sends SET sent_at = ?, claimed_at = ? WHERE id = ?").run(t, t, w.send.id);
  const copy = mail.mails.find((x) => x.raw.includes(w.send.messageId!))!;
  copy.at = t;
  return { ...d, send: w.send.id, messageId: w.send.messageId! };
}
const use = (kind: "personal" | "business") => {
  if (kind === "business") {
    m.schema.putWorkSetting("gmail_address", STUDIO);
    m.secrets.setSecret("gmail_app_password", "efgh efgh efgh efgh");
  }
  m.mailbox.setMailboxChoice(kind);
};
const send = (id: number) => m.sends.getSend(id)!;
const stage = (client: number) => m.crm.getClient(client)!.stage;
const list = (o: Partial<import("../lib/freelance/replies").ReplyFilter> = {}) => m.replies.listReplies({ view: "all", q: "", source: "", kind: "", days: 0, page: 1, ...o });
const why = async (fn: () => unknown): Promise<string> => {
  try {
    await fn();
    return "";
  } catch (e) {
    return (e as Error).message;
  }
};
const notice = (o: { subject?: string; failed: string; ref: string; action: string; text: string }) =>
  mail.addRaw(
    [
      "From: Mail Delivery Subsystem <mailer-daemon@googlemail.com>", `To: ${MINE}`, `Subject: ${o.subject ?? "Delivery Status Notification (Failure)"}`, `Date: ${new Date().toUTCString()}`, `Message-ID: <n${++n}@mail.example>`,
      `In-Reply-To: ${o.ref}`, `References: ${o.ref}`, `X-Failed-Recipients: ${o.failed}`, "Auto-Submitted: auto-replied", "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "", o.text, "", `Final-Recipient: rfc822; ${o.failed}`, `Action: ${o.action}`,
    ].join("\r\n"),
  );

// ---------------------------------------------------------------- the rules, without a mailbox

const letter = (o: Partial<Letter> = {}): Letter => ({ id: 1, to: "ana@north.example", subject: "React dashboard for bookings", messageId: "<one@studio.example>", thread: "111", sentAt: "2026-12-20T10:00:00.000Z", ...o });
const message = (o: Partial<Message> = {}): Message => ({ uid: 5, from: "ana@north.example", name: "Ana", at: "2026-12-21T10:00:00.000Z", subject: "Hello", headers: {}, messageId: "<five@north.example>", thread: "999", mine: false, ...o });
const mineIs = (a: string) => a === MINE;
const match = (letters: Letter[], messages: Message[], others?: Partial<Others>) => m.rules.matchLetters(letters, messages, mineIs, { wroteTo: () => false, sent: () => false, ...others }).map((x) => [x.message.uid, x.letter?.id ?? null, x.by, x.maybe.join()]);

test("an answer belongs to the letter it names, or whose conversation it's in", () => {
  const two = letter({ id: 2, to: "bo@south.example", subject: "Shop", messageId: "<two@studio.example>", thread: "222" });
  const all = [letter(), two];
  assert.deepEqual(match(all, [message({ headers: { "in-reply-to": "<ONE@studio.example>" } })]), [[5, 1, "thread", ""]]);
  assert.deepEqual(match(all, [message({ headers: { references: "<x@y> <two@studio.example>" } })]), [[5, 2, "thread", ""]], "even from the address of the other one");
  assert.deepEqual(match(all, [message({ from: "boss@elsewhere.example", thread: "111" })]), [[5, 1, "thread", ""]], "a colleague writing from anywhere, in the same Gmail conversation");
  assert.deepEqual(match(all, [message()]), [[5, 1, "address", ""]], "a new email from the very address");
  assert.deepEqual(match(all, [message({ from: "cto@north.example", subject: "Re: React dashboard for bookings" })]), [[5, 1, "subject", ""]]);
  assert.deepEqual(match(all, [message({ from: "cto@north.example", subject: "Invoice" })]), [[5, null, "unsure", "1"]], "their company, but about what?");
  assert.deepEqual(match(all, [message({ at: "2026-12-19T10:00:00.000Z" })]), [], "before the letter went");
});

test("what isn't an answer isn't taken for one", () => {
  const all = [letter(), letter({ id: 2, to: "bo@gmail.com", messageId: "<two@studio.example>", thread: "222" }), letter({ id: 3, to: "apply@workable.com", messageId: "<three@studio.example>", thread: "333" })];
  assert.deepEqual(match(all, [message({ mine: true, thread: "111" })]), [], "Gmail has it under Sent");
  assert.deepEqual(match(all, [message({ from: MINE, thread: "111" })]), [], "your own address");
  assert.deepEqual(match(all, [message({ from: "mailer-daemon@googlemail.com", thread: "111" })]), []);
  assert.deepEqual(match(all, [message({ headers: { "list-unsubscribe": "<https://north.example/u>" } })]), [], "a newsletter");
  assert.deepEqual(match(all, [message({ from: "someone@gmail.com", subject: "React dashboard for bookings" })]), [], "another person at a free mail service");
  assert.deepEqual(match(all, [message({ from: "noreply@workable.com", subject: "React dashboard for bookings" })]), [], "a hiring platform isn't the company");
  assert.deepEqual(match(all, [message({ from: "x@nowhere.example" })]), []);
  assert.deepEqual(match(all, [message({ from: "cto@north.example", headers: { "in-reply-to": "<z@z>" } })]), [], "their company, answering some other email");
});

test("when it could be about something else, you're asked", () => {
  assert.deepEqual(match([letter()], [message({ headers: { "in-reply-to": "<another@x>" } })]), [[5, null, "unsure", "1"]], "the right person, answering another email");
  assert.deepEqual(match([letter()], [message()], { wroteTo: (a) => a === "ana@north.example" }), [[5, null, "unsure", "1"]], "this mailbox wrote to them for something else too");
  assert.deepEqual(match([letter()], [message({ headers: { "auto-submitted": "auto-replied" } })], { wroteTo: () => true }), [], "a machine's answer to who knows what");
  assert.deepEqual(match([letter()], [message({ headers: { "in-reply-to": "<job@x>" } })], { sent: (id) => id === "<job@x>" }), [], "it answers your job search: that's where it belongs");
  const twins = [letter(), letter({ id: 2, to: "bo@north.example", messageId: "<two@studio.example>", thread: "222" })];
  assert.deepEqual(match(twins, [message({ from: "cto@north.example", subject: "Re: React dashboard for bookings" })]), [[5, null, "unsure", "2,1"]], "two letters to that company with that subject");
});

test("your own later messages in a conversation are your answers to them", () => {
  const got = m.rules.ownAnswers([letter()], [message({ uid: 1, from: MINE, mine: true, thread: "111", messageId: "<one@studio.example>", at: "2026-12-20T10:00:01.000Z" }), message({ uid: 9, from: "alias@me.example", mine: true, thread: "111", at: "2026-12-22T10:00:00.000Z" })], mineIs);
  assert.deepEqual([...got], [[1, "2026-12-22T10:00:00.000Z"]], "not the letter itself");
});

test("kinds: what the rules make of made-up answers", () => {
  const say = (text: string, subject = "Re: React dashboard", automatic = false) => m.rules.classifyWorkReply(subject, text, automatic);
  assert.equal(say("Thanks! Are you free for a call on Thursday?"), "meeting");
  assert.equal(say("Are you available for a three-month contract?"), "other", "not a time to talk");
  assert.equal(say("Hi, book a slot here: https://calendly.com/ana/30min"), "meeting");
  assert.equal(say("We'd love to go ahead with your proposal. Please send over the contract."), "accepted");
  assert.equal(say("We are pleased to offer you the role."), "accepted");
  assert.equal(say("What's your hourly rate?"), "pricing");
  assert.equal(say("How much would this cost us?"), "pricing");
  assert.equal(say("Our budget is limited. Could you do it for 2,000?"), "negotiation");
  assert.equal(say("Could you share your portfolio and a few details about the booking app?"), "info");
  assert.equal(say("Sounds great, I'd love to learn more."), "interested");
  assert.equal(say("We went with someone else in the end, sorry."), "declined");
  assert.equal(say("Unfortunately we are not moving forward."), "declined");
  assert.equal(say("Not interested, please remove me."), "declined");
  assert.equal(say("Thank you for applying. We have received your application and will be in touch."), "auto");
  assert.equal(say("Unfortunately, we won't be moving forward.", "Your application", true), "declined", "a form letter's no is a no");
  assert.equal(say("I'm on vacation until 5 January.", "Automatic reply: hello", true), "ooo");
  assert.equal(say("Hello?"), "other");
  assert.equal(say("We approved your proposal, but unfortunately the role is filled."), "other", "both at once: yours to sort");
});

test("long and hostile texts are sorted quickly", () => {
  const nasty = ["we ".repeat(4000), "could you ".repeat(2000), `${"a ".repeat(3000)}call`, "(".repeat(20_000), "are you available for a ".repeat(900), "+1 2 3 4 5 6 7 8 9 0 ".repeat(1000), "a@".repeat(8000), `${"x.".repeat(8000)}com`, `https://${"a/".repeat(9000)}`, "<" + "a".repeat(20_000), `${"no budget ".repeat(1500)}for`, "\n".repeat(20_000)];
  for (const t of nasty) {
    const from = performance.now();
    m.rules.classifyWorkReply(t, t, false);
    m.text.hideContacts(t);
    m.rules.refsOf({ headers: { references: t, "in-reply-to": t } });
    m.limit.noticeKind(t);
    const ms = performance.now() - from;
    assert.ok(ms < 150, `${Math.round(ms)} ms for ${JSON.stringify(t.slice(0, 30))}`);
  }
});

test("Gmail's notices: the address, the limit, or only a delay", () => {
  const kind = (s: string) => m.limit.noticeKind(s);
  assert.equal(kind("Delivery Status Notification (Failure)\nAddress not found\nAction: failed"), "bounce");
  assert.equal(kind("Delivery Status Notification (Failure)\nYou have reached a limit for sending mail. Your message was not sent."), "limit");
  assert.equal(kind("Delivery Status Notification (Delay)\nGmail will retry for 46 more hours. You'll be notified if the delivery fails permanently.\nAction: delayed"), "delay");
  assert.equal(kind("Delivery Status Notification (Failure)\nThere was a temporary problem delivering your message, and it wasn't sent.\nAction: failed"), "bounce", "the last word after days of trying");
});

test("contact details don't go to the AI", () => {
  const t = m.text.hideContacts("Call me on +44 (0)20 7946 0958 or write to ana.p@north.example. See https://north.example/x?y=1 or book https://calendly.com/ana. Budget 2,500 for 2026, 3-4 weeks.");
  assert.equal(t, "Call me on (number) or write to (address). See (link) or book (booking link) Budget 2,500 for 2026, 3-4 weeks.");
});

// ---------------------------------------------------------------- with a mailbox

test("nothing is read until someone allows it, for that address, and only they can for their own Gmail", () =>
  at(con, async () => {
    use("personal");
    const s = await sent();
    mail.logins = [];
    mail.add({ from: s.to, to: MINE, subject: `Re: ${s.title}`, inReplyTo: s.messageId, text: "Let's talk." });
    assert.deepEqual(await m.replies.readReplies(), { read: 0, answers: 0, automatic: 0, unsure: 0, bounced: 0, limited: 0, problems: [] });
    assert.equal(m.perm.nextRead(), null, "nor by the background");
    assert.equal(mail.logins.length, 0, "being able to send from it doesn't let it be read");
    assert.equal(list().total, 0);
    assert.deepEqual(m.perm.notCovered(), [{ from: MINE, letters: 1 }], "and the page can say so");
    assert.match(await why(() => m.perm.allowReading("business")), /Connect the address first/);
    const stranger = { ...m.accounts.tenantOf(other), dbUrl: con.dbUrl, secretMaterial: con.secretMaterial, localPath: con.localPath, workspace: con.workspace };
    assert.match(await at(stranger, () => why(() => m.perm.allowReading("personal"))), /isn't connected in Regular Jobs/, "another member can't allow yours");

    assert.equal(m.perm.allowReading("personal"), MINE);
    assert.deepEqual(m.perm.notCovered(), []);
    const r = (await m.replies.readReplies())!;
    assert.equal(r.answers, 1);
    assert.deepEqual(mail.logins, [MINE]);
  }));

test("a person's answer: kept as a preview, and the client's card moves once, to Client replied", () =>
  at(con, async () => {
    use("personal");
    const s = await sent();
    assert.equal(stage(s.client), "submitted");
    m.perm.allowReading("personal");
    mail.add({ from: `Ana North <${s.to}>`, to: MINE, subject: `Re: ${s.title}`, inReplyTo: s.messageId, text: "Thanks for this. Are you free on Thursday?\n\nOn Mon, 21 Dec 2026 at 10:00, Test Person wrote:\n> Hi," });
    mail.add({ from: "news@shop.example", to: MINE, subject: "Sale", text: "Nothing to do with it." });
    assert.equal((await m.replies.readReplies())!.answers, 1);
    const [r] = list().rows;
    assert.equal(r.kind, "meeting");
    assert.equal(r.by, "thread");
    assert.equal(r.fromName, "Ana North");
    assert.equal(r.snippet, "Thanks for this. Are you free on Thursday?", "their words, without the letter quoted below");
    assert.equal(r.letter!.id, s.send);
    assert.equal(r.seen, false);
    assert.equal(stage(s.client), "replied", "not Meeting: nobody has met yet");
    assert.ok(send(s.send).repliedAt);
    assert.match(m.crm.clientEvents(s.client)[0].body, /Submitted → Client replied \(they answered\)/);
    assert.deepEqual(m.replies.replyBadge(), { unread: 1, answer: 1, sort: 0 });
    assert.ok(!mail.searches.some((q) => /shop\.example/.test(q)), "other senders aren't searched for");
    m.crm.setStage(s.client, "negotiation");
    mail.add({ from: s.to, to: MINE, subject: `Re: ${s.title}`, inReplyTo: s.messageId, text: "Any news?" });
    await m.replies.readReplies();
    assert.equal(stage(s.client), "negotiation", "never back");
    assert.equal(m.replies.replyBadge().answer, 1, "one conversation to answer, not two");
  }));

test("it goes on where it stopped: only newer mail is searched, and nothing is taken twice", () =>
  at(con, async () => {
    use("personal");
    const s = await sent();
    m.perm.allowReading("personal");
    mail.add({ from: s.to, to: MINE, subject: `Re: ${s.title}`, inReplyTo: s.messageId, text: "Sounds good." });
    await m.replies.readReplies();
    const upTo = m.perm.readState(MINE).cursor!;
    assert.deepEqual(upTo, { validity: "1", uid: mail.mails.at(-1)!.uid });
    mail.searches = [];
    await m.replies.readReplies();
    const looks = mail.searches.filter((q) => !/nobody-/.test(q));
    assert.ok(looks.length > 0 && looks.every((q) => new RegExp(`UID ${upTo.uid + 1}:\\*`).test(q)), looks.join("\n"));
    assert.equal(list().total, 1, "the newest message is always in n:*, and isn't taken again");
    // a letter sent since then gets its own look back
    const later = await sent();
    mail.add({ from: later.to, to: MINE, subject: "A question", text: "Could you share your portfolio?" });
    await m.replies.readReplies();
    assert.deepEqual(list().rows.map((r) => [r.kind, r.by]), [["info", "address"], ["interested", "thread"]]);
    // Gmail starts its numbers over
    mail.uidValidity = 2;
    mail.mails.forEach((x, i) => (x.uid = i + 1));
    assert.equal((await m.replies.readReplies())!.answers, 0);
    assert.equal(list().total, 2, "known by their Message-ID");
    assert.equal(m.perm.readState(MINE).cursor!.validity, "2");
  }));

test("Gmail can't be reached or says no: that's said, nothing is skipped, and no other mailbox stands in", () =>
  at(free, async () => {
    use("business");
    const s = await sent();
    m.perm.allowReading("business");
    await m.replies.readReplies();
    const before = m.perm.readState(STUDIO).cursor;
    mail.add({ from: s.to, to: STUDIO, subject: `Re: ${s.title}`, inReplyTo: s.messageId, text: "Let's talk." });
    mail.refuseLogin = true;
    mail.logins = [];
    const r = (await m.replies.readReplies())!;
    assert.equal(r.read, 0);
    assert.match(r.problems[0], /didn't accept that address and app password/);
    assert.deepEqual(m.perm.readState(STUDIO).cursor, before);
    assert.match(m.perm.readState(STUDIO).error!, /app password/);
    assert.ok(m.perm.nextRead()! > Date.now() + 110 * 60_000, "it doesn't hammer on the door");
    mail.refuseLogin = false;
    mail.findsEverything = true;
    assert.match((await m.replies.readReplies())!.problems[0], /can't be trusted/);
    mail.findsEverything = false;
    assert.deepEqual([...new Set(mail.logins)], [STUDIO], "never the personal Gmail");
    assert.equal((await m.replies.readReplies())!.answers, 1, "found once it can be read");
    assert.equal(m.perm.readState(STUDIO).error, null);
    // another address in its place isn't covered by the permission
    m.schema.putWorkSetting("gmail_address", "new@studio.example");
    mail.logins = [];
    assert.match((await m.replies.readReplies())!.problems[0], /new@studio\.example is connected now instead of hello@studio\.example/);
    assert.equal(mail.logins.length, 0);
  }));

test("your own messages and machines aren't answers from a person", () =>
  at(con, async () => {
    use("personal");
    const s = await sent();
    m.perm.allowReading("personal");
    mail.add({ from: MINE, to: s.to, subject: `Re: ${s.title}`, inReplyTo: s.messageId, text: "One more thing.", sent: true });
    mail.add({ from: "alias@me.example", to: s.to, subject: `Re: ${s.title}`, inReplyTo: s.messageId, text: "From my other address.", sent: true });
    mail.add({ from: s.to, to: MINE, subject: "Automatic reply: hello", inReplyTo: s.messageId, headers: { "Auto-Submitted": "auto-replied" }, text: "I'm on annual leave until 5 January." });
    const r = (await m.replies.readReplies())!;
    assert.deepEqual([r.answers, r.automatic], [0, 1]);
    assert.equal(list().rows[0].kind, "ooo");
    assert.equal(stage(s.client), "submitted");
    assert.equal(send(s.send).repliedAt, null);
    assert.deepEqual(m.replies.replyBadge(), { unread: 0, answer: 0, sort: 0 });
    // they answer, and you answer them in Gmail
    mail.add({ from: s.to, to: MINE, subject: `Re: ${s.title}`, inReplyTo: s.messageId, text: "Sounds good.", at: iso(Date.now() - 60_000) });
    await m.replies.readReplies();
    assert.equal(m.replies.replyBadge().answer, 1);
    mail.add({ from: MINE, to: s.to, subject: `Re: ${s.title}`, inReplyTo: s.messageId, text: "Great, Thursday then.", sent: true });
    await m.replies.readReplies();
    assert.deepEqual(m.replies.replyBadge(), { unread: 0, answer: 0, sort: 0 }, "you've been there");
    assert.ok(list({ kind: "interested" }).rows[0].answeredAt);
  }));

test("it came back: the address, the mailbox's limit, or only a delay", () =>
  at(con, async () => {
    use("personal");
    const [bad, late, over] = [await sent(), await sent(), await sent()];
    m.perm.allowReading("personal");
    notice({ failed: late.to, ref: late.messageId, action: "delayed", subject: "Delivery Status Notification (Delay)", text: "There was a temporary problem delivering your message. Gmail will retry for 46 more hours." });
    assert.deepEqual(await m.replies.readReplies(), { read: 1, answers: 0, automatic: 0, unsure: 0, bounced: 0, limited: 0, problems: [] });
    assert.equal(m.delivery.bouncedAddress(late.to), null, "it's still being delivered");
    notice({ failed: bad.to, ref: bad.messageId, action: "failed", text: "Address not found" });
    const r = (await m.replies.readReplies())!;
    assert.equal(r.bounced, 1);
    assert.equal(send(bad.send).state, "bounced");
    assert.equal(stage(bad.client), "proposal_drafted", "nobody has it");
    assert.equal(m.proposals.getProposal(bad.proposal)!.status, "draft");
    assert.match(m.proposals.getProposal(bad.proposal)!.held!, /came back/);
    assert.ok(m.delivery.bouncedAddress(bad.to));
    assert.match(await why(() => m.outbox.sendNow(bad.proposal)), /bounced before|written to/);
    notice({ failed: over.to, ref: over.messageId, action: "failed", text: "You have reached a limit for sending mail. Your message was not sent." });
    assert.equal((await m.replies.readReplies())!.limited, 1);
    assert.equal(send(over.send).state, "failed");
    assert.equal(m.delivery.bouncedAddress(over.to), null, "the address is fine");
    assert.ok(m.mailbox.activeMailbox()!.pausedUntil! > Date.now() + 20 * HOUR, "and the mailbox rests, wherever it's used");
    assert.equal((await m.replies.readReplies())!.bounced, 0, "once each");
  }));

test("one mailbox for two workspaces and the job search: each sees only the answers to its own", async () => {
  const a = await at(con, async () => {
    use("personal");
    return sent();
  });
  const b = await at(free, async () => {
    use("personal");
    return sent();
  });
  at(jobs, () => {
    m.db.db().prepare("INSERT INTO companies (id, name, created_at, updated_at, key) VALUES (1, 'Third', ?, ?, 'third.example')").run(iso(Date.now()), iso(Date.now()));
    m.db
      .db()
      .prepare("INSERT INTO drafts (company_id, kind, subject, body, status, to_email, sent_at, message_id, provider, created_at, updated_at) VALUES (1, 'first', 'Backend role', 'Hi', 'sent', 'cto@third.example', ?, '<job@example.test>', 'gmail', ?, ?)")
      .run(iso(Date.now() - 2 * HOUR), iso(Date.now()), iso(Date.now()));
  });
  mail.add({ from: a.to, to: MINE, subject: `Re: ${a.title}`, inReplyTo: a.messageId, text: "Contract sounds good." });
  mail.add({ from: b.to, to: MINE, subject: `Re: ${b.title}`, inReplyTo: b.messageId, text: "Project sounds good." });
  mail.add({ from: "cto@third.example", to: MINE, subject: "Re: Backend role", inReplyTo: "<job@example.test>", text: "Let's talk." });
  await at(con, async () => {
    m.perm.allowReading("personal");
    await m.replies.readReplies();
    assert.deepEqual(list().rows.map((r) => r.snippet), ["Contract sounds good."]);
  });
  await at(free, async () => {
    assert.equal(m.perm.nextRead(), null, "allowed in one workspace isn't allowed in the other");
    m.perm.allowReading("personal");
    await m.replies.readReplies();
    assert.deepEqual(list().rows.map((r) => r.snippet), ["Project sounds good."]);
  });
  await at(jobs, async () => {
    assert.deepEqual((await m.gmail.syncReplies({ force: true })).replies.map((r) => r.from), ["cto@third.example"]);
  });
  // the other way round: an answer to client work from someone at a company the job search wrote to
  await at(jobs, async () => {
    m.db.db().prepare("UPDATE drafts SET status = 'sent', reply_at = NULL, reply_from = NULL").run();
    const row = { id: 1, kind: "first", parent_id: null, company_id: 1, to_email: "cto@third.example", subject: "Backend role", message_id: "<job@example.test>", sent_at: iso(Date.now() - 2 * HOUR), reply_note: null };
    const answer = (id: string) => ({ from: "cto@third.example", at: iso(Date.now()), subject: "Re: hello", headers: { "in-reply-to": id } });
    assert.deepEqual([...m.ledger.mailboxLetters(MINE, [a.messageId.toLowerCase(), "<job@example.test>"])], [a.messageId.toLowerCase()], "the ledger knows client work's letters by a keyed hash");
    const theirs = m.ledger.mailboxLetters(MINE, [a.messageId.toLowerCase()]);
    assert.equal(m.gmail.matchReplies([row], [answer(a.messageId)], [MINE], (id) => theirs.has(id)).replies.length, 0);
    assert.equal(m.gmail.matchReplies([row], [answer("<something@else>")], [MINE], (id) => theirs.has(id)).replies.length, 1, "as before");
  });
  // the job search wrote to someone this workspace also wrote to by hand: a new email from them could be about either
  await at(con, async () => {
    const d = draft("cto@third.example");
    m.proposals.markProposalSent(d.proposal);
    m.schema.freelanceDb().prepare("UPDATE proposal_sends SET sent_at = ? WHERE proposal_id = ?").run(iso(Date.now() - HOUR), d.proposal);
    mail.add({ from: "cto@third.example", to: MINE, subject: "Quick question", text: "Secret words." });
    assert.equal((await m.replies.readReplies())!.unsure, 1);
    const [r] = list({ view: "sort" }).rows;
    assert.deepEqual([r.letter, r.snippet, r.subject], [null, null, "Quick question"], "its words stay in the mailbox until you say");
    assert.equal(r.maybe[0].proposalId, d.proposal);
    assert.equal(stage(d.client), "submitted");
  });
});

test("you say what an unsure one answers, or that it's nothing: then it's gone, and stays gone", () =>
  at(con, async () => {
    use("personal");
    const s = await sent();
    m.perm.allowReading("personal");
    mail.add({ from: s.to, to: MINE, subject: "Catching up", inReplyTo: "<something-else@example.test>", text: "We'd like to go ahead with your proposal." });
    mail.add({ from: "sales@" + s.to.split("@")[1], to: MINE, subject: "Our new product", text: "Buy it." });
    assert.equal((await m.replies.readReplies())!.unsure, 2);
    const rows = list({ view: "sort" }).rows;
    const [theirs, noise] = [rows.find((r) => r.subject === "Catching up")!, rows.find((r) => r.subject === "Our new product")!];
    assert.equal(theirs.snippet, null);
    await m.replies.assignReply(theirs.id, s.send);
    const now = list({ view: "answer" }).rows[0];
    assert.deepEqual([now.by, now.kind, now.snippet], ["you", "accepted", "We'd like to go ahead with your proposal."]);
    assert.equal(stage(s.client), "replied", "an accepted proposal is still yours to mark as won");
    assert.equal(m.replies.dropReply(noise.id), true);
    const left = m.schema.freelanceDb().prepare("SELECT * FROM work_replies WHERE id = ?").get(noise.id) as Record<string, unknown>;
    assert.deepEqual([left.from_email, left.subject, left.snippet, left.message_id, left.found_in], ["", "", null, null, null]);
    assert.match(String(left.message_key), /^[0-9a-f]{40}$/, "a fingerprint, not its Message-ID");
    m.perm.noteRead(MINE, null); // from the start again
    assert.equal((await m.replies.readReplies())!.unsure, 0);
    assert.equal(list().total, 1);
  }));

test("a mistake can be put right: the card goes back, with the reason on the timeline", () =>
  at(con, async () => {
    use("personal");
    const s = await sent();
    m.perm.allowReading("personal");
    mail.add({ from: s.to, to: MINE, subject: "Hello", text: "Wrong person, but hello." });
    await m.replies.readReplies();
    const [first] = list().rows;
    assert.equal(stage(s.client), "replied");
    m.replies.setKind(first.id, "auto");
    assert.equal(stage(s.client), "submitted");
    assert.equal(send(s.send).repliedAt, null);
    assert.match(m.crm.clientEvents(s.client)[0].body, /Client replied → Submitted \(that email wasn't their answer\)/);
    m.replies.setKind(first.id, "interested");
    assert.equal(stage(s.client), "replied");
    // it answers another letter to the same client: the card doesn't go back and forth
    const second = Number(m.schema.freelanceDb().prepare("INSERT INTO proposal_sends (proposal_id, client_id, channel, state, subject, body, sent_at, created_at, updated_at) VALUES (?, ?, 'link', 'manual', 'Again', 'Hi', ?, ?, ?)").run(draft().proposal, s.client, iso(Date.now() - HOUR), iso(Date.now()), iso(Date.now())).lastInsertRowid);
    const before = m.crm.clientEvents(s.client).length;
    await m.replies.assignReply(first.id, second);
    assert.deepEqual([stage(s.client), send(s.send).repliedAt, Boolean(send(second).repliedAt), m.crm.clientEvents(s.client).length], ["replied", null, true, before]);
    await m.replies.assignReply(first.id, s.send);
    // a second answer holds the card when the first is removed
    mail.add({ from: s.to, to: MINE, subject: `Re: ${s.title}`, inReplyTo: s.messageId, text: "Sounds good." });
    await m.replies.readReplies();
    m.replies.dropReply(first.id);
    assert.equal(stage(s.client), "replied");
    m.replies.dropReply(list().rows[0].id);
    assert.equal(stage(s.client), "submitted");
    // one you moved on yourself isn't touched
    mail.add({ from: s.to, to: MINE, subject: `Re: ${s.title}`, inReplyTo: s.messageId, text: "Sounds good again." });
    await m.replies.readReplies();
    m.crm.setStage(s.client, "meeting");
    m.replies.dropReply(list().rows[0].id);
    assert.equal(stage(s.client), "meeting");
  }));

test("a letter you sent yourself is found in Sent mail, with answers from before you said so", () =>
  at(free, async () => {
    use("business");
    m.perm.allowReading("business");
    const d = draft();
    mail.add({ from: STUDIO, to: d.to, subject: "Something else", at: iso(Date.now() - 9 * DAY), sent: true, messageId: "<older@studio.example>" });
    mail.add({ from: STUDIO, to: d.to, subject: d.title, at: iso(Date.now() - 2 * DAY), sent: true, messageId: "<byhand@studio.example>" });
    mail.add({ from: d.to, to: STUDIO, subject: `Re: ${d.title}`, inReplyTo: "<byhand@studio.example>", at: iso(Date.now() - DAY), text: "Sounds great." });
    m.proposals.markProposalSent(d.proposal); // two days late
    await m.replies.readReplies();
    const [r] = list().rows;
    assert.deepEqual([r?.by, r?.kind], ["thread", "interested"]);
    assert.equal(send(r.letter!.id).messageId, "<byhand@studio.example>");
    assert.equal(send(r.letter!.id).state, "manual", "you said it was sent; that's still what it says");
  }));

test("a letter's copy is looked for in each mailbox it could be in, and one that isn't there yet is looked for again", () =>
  at(free, async () => {
    use("business");
    const s = await sent();
    m.schema.freelanceDb().prepare("UPDATE proposal_sends SET reply_to = ?, thread_ref = NULL WHERE id = ?").run(MINE, s.send);
    m.perm.allowReading("personal"); // answers go there; the letter itself is in the other one
    m.perm.allowReading("business");
    await m.replies.readReplies();
    const thread = mail.mails.find((x) => x.raw.includes(s.messageId))!.thread;
    assert.equal(send(s.send).thread, thread);
    m.perm.noteRead(MINE, null);
    await m.replies.readReplies();
    assert.equal(send(s.send).thread, thread, "a mailbox without it doesn't undo that");
    // one whose copy Gmail hasn't filed yet
    const late = await sent();
    const copy = mail.mails.splice(mail.mails.findIndex((x) => x.raw.includes(late.messageId)), 1)[0];
    m.schema.freelanceDb().prepare("UPDATE proposal_sends SET sent_at = ?, thread_ref = NULL WHERE id = ?").run(iso(Date.now() - 60_000), late.send);
    await m.replies.readReplies();
    assert.equal(send(late.send).thread, null, "too early to say it isn't there");
    mail.mails.push(copy);
    await m.replies.readReplies();
    assert.equal(send(late.send).thread, copy.thread);
    const gone = await sent();
    mail.mails.splice(mail.mails.findIndex((x) => x.raw.includes(gone.messageId)), 1);
    m.schema.freelanceDb().prepare("UPDATE proposal_sends SET thread_ref = NULL WHERE id = ?").run(gone.send);
    await m.replies.readReplies();
    assert.equal(send(gone.send).thread, "", "two hours on: it was deleted there");
  }));

test("an answer that came another way is written down by you", () =>
  at(free, async () => {
    const d = draft();
    m.proposals.markProposalSent(d.proposal, { confirmed: true });
    const s = m.sends.liveSend(d.proposal)!;
    const today = iso(Date.now()).slice(0, 10);
    const add = (o: Partial<import("../lib/freelance/replies").OwnReply>) => why(() => m.replies.addReply({ sendId: s.id, kind: "pricing", day: today, from: "Ana <b>", text: "What's your rate?\n\n-- \nAna", ...o }));
    assert.match(await add({ sendId: 9999 }), /Pick which/);
    assert.match(await add({ kind: "nonsense" }), /what kind/);
    assert.match(await add({ day: "2026-01-02" }), /before you wrote/);
    assert.match(await add({ day: "2030-01-02" }), /still to come/);
    assert.equal(await add({}), "");
    const [r] = list().rows;
    assert.deepEqual([r.by, r.kind, r.snippet, r.seen, r.foundIn], ["you", "pricing", "What's your rate?", true, null]);
    assert.equal(stage(d.client), "replied");
    assert.equal(mail.logins.length, 0);
  }));

test("previews go after the time you chose, and reading can end with everything deleted", () =>
  at(con, async () => {
    use("personal");
    const s = await sent();
    m.perm.allowReading("personal");
    mail.add({ from: s.to, to: MINE, subject: `Re: ${s.title}`, inReplyTo: s.messageId, text: "Sounds good." });
    mail.add({ from: s.to, to: MINE, subject: "Another matter", inReplyTo: "<z@z.example>", text: "?" });
    await m.replies.readReplies();
    assert.match(await why(() => m.perm.setKeepDays(7)), /how long/);
    m.perm.setKeepDays(30);
    assert.equal(m.replies.tidyReplies(Date.now() + 29 * DAY), 0);
    assert.equal(m.replies.tidyReplies(Date.now() + 31 * DAY), 1);
    const kept = list().rows.find((r) => r.letter)!;
    assert.deepEqual([kept.snippet, kept.trimmed, kept.kind], [null, true, "interested"], "what the numbers are made of stays");
    assert.equal(m.replies.replyNumbers(0).replied, 1);
    assert.equal(list({ view: "sort" }).total, 1);
    m.replies.tidyReplies(Date.now() + 46 * DAY);
    assert.equal(list({ view: "sort" }).total, 0, "never sorted: let go");
    // nobody reads there any more: the words still go when their time comes
    mail.add({ from: s.to, to: MINE, subject: `Re: ${s.title}`, inReplyTo: s.messageId, text: "One more." });
    await m.replies.readReplies();
    m.replies.endReading(MINE, false);
    assert.equal(m.perm.nextRead(), null);
    m.auto.stopWork(true);
    const t = m.next.nextWork()!;
    assert.ok(Math.abs(t - Date.now() - 30 * DAY) < 5 * 60_000, new Date(t).toISOString());
    m.auto.stopWork(false);
    m.perm.allowReading("personal");
    m.replies.endReading(MINE, true);
    assert.equal(list().total, 0);
    assert.equal((m.schema.freelanceDb().prepare("SELECT COUNT(*) AS n FROM work_replies").get() as { n: number }).n, 1, "only the fingerprint of the one that was let go");
    assert.equal(m.replies.replyNumbers(0).replied, 0);
    assert.equal(stage(s.client), "replied", "your client's card is yours");
    mail.logins = [];
    await m.replies.readReplies();
    assert.equal(mail.logins.length, 0);
  }));

test("the numbers say what they count", () =>
  at(con, async () => {
    use("personal");
    const [a, b, c, gone] = [await sent(), await sent(), await sent(), await sent()];
    m.perm.allowReading("personal");
    await m.outbox.lookInSent(() => {}, { force: true });
    m.schema.freelanceDb().prepare("UPDATE proposal_sends SET state = 'accepted' WHERE id = ?").run(c.send);
    const d = draft();
    m.proposals.markProposalSent(d.proposal);
    mail.add({ from: a.to, to: MINE, subject: `Re: ${a.title}`, inReplyTo: a.messageId, text: "Are you free for a call?" });
    mail.add({ from: a.to, to: MINE, subject: `Re: ${a.title}`, inReplyTo: a.messageId, text: "What's your rate?" });
    mail.add({ from: b.to, to: MINE, subject: `Re: ${b.title}`, inReplyTo: b.messageId, text: "Unfortunately, no." });
    mail.add({ from: c.to, to: MINE, subject: "Out of office", inReplyTo: c.messageId, headers: { "Auto-Submitted": "auto-replied" }, text: "Back on 5 January." });
    notice({ failed: gone.to, ref: gone.messageId, action: "failed", text: "Address not found" });
    await m.replies.readReplies();
    const planned = await m.outbox.approve(draft().proposal, { when: "later" });
    const x = m.replies.replyNumbers(30);
    assert.deepEqual(x, { accepted: 1, confirmed: 2, yours: 1, sent: 4, replied: 2, meeting: 1, positive: 1, declined: 1, bounced: 1, failed: 0, unsure: 0, planned: 1 }, "conversations, not messages; the one that came back isn't among the sent");
    assert.deepEqual(m.replies.numbersBySource(30), [{ source: "jobicy", sent: 4, replied: 2 }]);
    m.schema.freelanceDb().prepare("UPDATE proposal_sends SET sent_at = ? WHERE id = ?").run(iso(Date.now() - 40 * DAY), a.send);
    assert.equal(m.replies.replyNumbers(30).replied, 1, "by when it was sent");
    assert.equal(send(planned.id).state, "scheduled");
  }));

test("finding one again: by client, project, sender, words, source, kind and time", () =>
  at(con, async () => {
    use("personal");
    const [a, b] = [await sent(), await sent()];
    m.perm.allowReading("personal");
    mail.add({ from: `Ana_North <${a.to}>`, to: MINE, subject: `Re: ${a.title}`, inReplyTo: a.messageId, text: "What's your rate?", at: iso(Date.now() - HOUR) });
    mail.add({ from: b.to, to: MINE, subject: `Re: ${b.title}`, inReplyTo: b.messageId, text: "Are you free on Friday?" });
    await m.replies.readReplies();
    const ids = (o: Parameters<typeof list>[0]) => list(o).rows.map((r) => r.letter!.id);
    assert.deepEqual(ids({}), [b.send, a.send]);
    assert.deepEqual(ids({ q: a.title.toUpperCase() }), [a.send]);
    assert.deepEqual(ids({ q: "ana_n" }), [a.send], "an underscore is an underscore");
    assert.deepEqual(ids({ q: "%" }), []);
    assert.deepEqual(ids({ q: "friday" }), [b.send]);
    assert.deepEqual(ids({ kind: "pricing" }), [a.send]);
    assert.deepEqual(ids({ source: "nowhere" }), []);
    assert.deepEqual(list().sources, ["jobicy"]);
    m.replies.markSeen(list({ kind: "pricing" }).rows[0].id, true);
    assert.deepEqual(ids({ view: "unread" }), [b.send]);
    assert.equal(m.replies.markAllSeen(), 1);
    assert.equal(list({ view: "unread" }).total, 0);
    assert.equal(m.replies.answersOf(a.client)[0].kind, "pricing");
  }));

test("what waits for you: gone once you answered or said there's nothing to answer, and back with their next message", () =>
  at(con, async () => {
    use("personal");
    const s = await sent();
    m.perm.allowReading("personal");
    mail.add({ from: s.to, to: MINE, subject: `Re: ${s.title}`, inReplyTo: s.messageId, text: "Great, I'll pass it on to my colleague.", at: iso(Date.now() - HOUR) });
    await m.replies.readReplies();
    const [r] = list().rows;
    assert.deepEqual([list({ view: "answer" }).total, r.done, r.seen], [1, false, false]);
    m.replies.setDone(r.id, true);
    assert.deepEqual([list({ view: "answer" }).total, list().rows[0].done, list().rows[0].seen], [0, true, true], "saying so is reading it");
    assert.deepEqual(m.replies.replyBadge(), { unread: 0, answer: 0, sort: 0 });
    m.replies.setDone(r.id, false);
    assert.equal(list({ view: "answer" }).total, 1);
    m.replies.setDone(r.id, true);
    mail.add({ from: s.to, to: MINE, subject: `Re: ${s.title}`, inReplyTo: s.messageId, text: "What's your rate?" });
    await m.replies.readReplies();
    assert.deepEqual(list({ view: "answer" }).rows.map((x) => x.kind), ["pricing"], "a new message waits again");
    assert.deepEqual(list().rows.map((x) => x.newest), [true, false], "only the last of a conversation asks for an answer");
  }));

test("the Outbox and the client's page show what came back, in the order it happened", () =>
  at(con, async () => {
    use("personal");
    const [a, b] = [await sent(), await sent()];
    m.perm.allowReading("personal");
    const box = (view: "all" | "answered") => m.outboxList.listOutbox({ view, q: "", source: "", days: 0, page: 1 });
    assert.equal(box("answered").total, 0);
    mail.add({ from: `Ana <${a.to}>`, to: MINE, subject: `Re: ${a.title}`, inReplyTo: a.messageId, text: "What's your rate?", at: iso(Date.now() - 50 * 60_000) });
    mail.add({ from: b.to, to: MINE, subject: "Out of office", inReplyTo: b.messageId, headers: { "Auto-Submitted": "auto-replied" }, text: "Back on 5 January." });
    await m.replies.readReplies();
    assert.deepEqual([box("answered").rows.map((x) => x.id), box("answered").counts.answered, box("all").total], [[a.send], 1, 2], "a machine's answer isn't one");
    assert.ok(box("answered").rows[0].repliedAt);
    assert.deepEqual(list({ letter: a.send }).rows.map((x) => x.letter!.id), [a.send]);
    assert.equal(list({ letter: 999 }).total, 0);

    m.crm.addNote(a.client, "They pay in euros.");
    const mine = `<mine-${++n}@example.test>`;
    mail.add({ from: MINE, to: a.to, subject: `Re: ${a.title}`, inReplyTo: a.messageId, messageId: mine, sent: true, text: "60 euros an hour.", at: iso(Date.now() - 20 * 60_000) });
    await m.replies.readReplies();
    const lines = m.timeline.clientTimeline(a.client);
    const seen = lines.filter((x) => x.what === "answer" || x.what === "you" || x.body === "They pay in euros.").map((x) => x.what);
    assert.deepEqual(seen, ["note", "you", "answer"], JSON.stringify(lines.map((x) => [x.what, x.at, x.body])));
    assert.match(lines.find((x) => x.what === "answer")!.body, /^Ana: What's your rate\?$/);
    assert.equal(lines.find((x) => x.what === "answer")!.sendId, a.send);
    assert.deepEqual([...lines].sort((x, y) => y.at.localeCompare(x.at)).map((x) => x.key), lines.map((x) => x.key), "newest first");
    assert.equal(m.timeline.clientTimeline(b.client).filter((x) => x.what === "answer").length, 1, "the machine's is there too, as what it is");
  }));

test("what the settings show: each mailbox, whether it's read, and what's wrong with it", () =>
  at(con, async () => {
    assert.deepEqual(m.perm.readingView(), { boxes: [{ kind: "personal", address: MINE, on: false, theirs: false, okAt: null, error: null }], missing: [], keep: 180 });
    use("business");
    await sent();
    assert.deepEqual(m.perm.readingView().boxes.map((b) => [b.address, b.on]), [[MINE, false], [STUDIO, false]]);
    assert.deepEqual(m.perm.readingView().missing, [{ from: STUDIO, letters: 1 }]);
    m.perm.allowReading("business");
    assert.deepEqual(m.perm.readingView().missing, []);
    mail.refuseLogin = true;
    await m.replies.readReplies();
    const [studio] = m.perm.readingView().boxes.filter((b) => b.on);
    assert.deepEqual([studio.address, studio.okAt], [STUDIO, null]);
    assert.ok(studio.error, "why it can't be read is on the page");
    // another address connected later isn't covered by that permission, and isn't read in its place
    m.schema.putWorkSetting("gmail_address", "new@studio.example");
    const now = m.perm.readingView().boxes;
    assert.deepEqual(now.map((b) => [b.address, b.on]), [[STUDIO, true], [MINE, false], ["new@studio.example", false]]);
    assert.match(now[0].error!, /new@studio\.example is connected now/);
    // another member sees whose Gmail is read, not a switch for it
    m.perm.allowReading("personal");
    const stranger = { ...m.accounts.tenantOf(other), dbUrl: con.dbUrl, secretMaterial: con.secretMaterial, localPath: con.localPath, workspace: con.workspace };
    assert.deepEqual(at(stranger, () => m.perm.readingView()).boxes.filter((b) => b.kind === "personal").map((b) => [b.address, b.on, b.theirs]), [[MINE, true, true]]);
  }));

test("the page's buttons say what happened", () =>
  at(con, async () => {
    const form = (o: Record<string, string>) => Object.entries(o).reduce((f, [k, v]) => (f.set(k, v), f), new FormData());
    assert.match(await m.actions.checkAnswersAction(), /No mailbox may be read yet/);
    assert.match((await m.actions.allowReadingAction("business"))!, /Connect the address first/);
    use("personal");
    const s = await sent();
    assert.equal(await m.actions.allowReadingAction("personal"), null);
    assert.ok(m.next.nextWork()! <= Date.now() + 1000, "the next run looks");
    mail.add({ from: s.to, to: MINE, subject: `Re: ${s.title}`, inReplyTo: s.messageId, text: "Are you free for a call?" });
    mail.add({ from: s.to, to: MINE, subject: "Another matter", inReplyTo: "<z@z.example>", text: "?" });
    assert.equal(await m.actions.checkAnswersAction(), "Found: 1 new answer, 1 to sort.");
    assert.equal(await m.actions.checkAnswersAction(), "Nothing new.");
    const sort = list({ view: "sort" }).rows[0];
    assert.match((await m.actions.assignAnswerAction(sort.id, 9999))!, /isn't here any more/);
    assert.equal(await m.actions.assignAnswerAction(sort.id, s.send), null);
    assert.equal(list({ view: "sort" }).total, 0);
    assert.match(await m.actions.addAnswerAction(null, form({ letter: String(s.send), kind: "pricing", day: "2030-01-01" })), /still to come/);
    assert.equal(await m.actions.addAnswerAction(null, form({ letter: String(s.send), kind: "pricing", day: iso(Date.now()).slice(0, 10), from: "Ana", text: "By phone" })), "Added.");
    assert.match(await m.actions.saveAnswerSettingsAction(null, form({ keep: "7" })), /how long/);
    assert.equal(m.settings.getSettings().ai_classify_replies, false, "nothing is saved with it");
    assert.equal(await m.actions.saveAnswerSettingsAction(null, form({ keep: "90", ai: "on" })), "Saved.");
    assert.deepEqual([m.perm.keepDays(), m.settings.getSettings().ai_classify_replies], [90, true]);
    await m.actions.saveAnswerSettingsAction(null, form({ keep: "90" }));
    assert.equal(m.settings.getSettings().ai_classify_replies, false);
    assert.equal(m.replies.hasPreviews(), true);
    assert.match(await m.actions.forgetPreviewsAction(), /^Deleted: 3 previews\./);
    assert.equal(await m.actions.forgetPreviewsAction(), "There were none.");
    mail.refuseLogin = true;
    assert.match(await m.actions.checkAnswersAction(), /me\.sender@example\.test/, "why it couldn't look");
    mail.refuseLogin = false;
    await m.actions.stopReadingAction(MINE, true);
    assert.deepEqual(list().rows.map((x) => x.by), ["you"], "what you wrote down yourself stays");
    assert.equal(m.perm.replyConsents().length, 0);
  }));

test("a database that had the table before the newest column gets it", () =>
  at(free, () => {
    const c = m.schema.freelanceDb();
    c.exec("DROP TABLE work_replies; CREATE TABLE work_replies (id INTEGER PRIMARY KEY AUTOINCREMENT, message_key TEXT NOT NULL UNIQUE, message_id TEXT, send_id INTEGER, found_in TEXT, matched_by TEXT NOT NULL, maybe TEXT NOT NULL DEFAULT '[]', from_email TEXT NOT NULL DEFAULT '', from_name TEXT NOT NULL DEFAULT '', subject TEXT NOT NULL DEFAULT '', snippet TEXT, kind TEXT NOT NULL, kind_by TEXT NOT NULL DEFAULT 'rules', at TEXT NOT NULL, seen_at TEXT, answered_at TEXT, moved_from TEXT, trimmed_at TEXT, dropped_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)");
    c.exec("INSERT INTO work_replies (message_key, matched_by, kind, at, created_at, updated_at) VALUES ('kept', 'unsure', 'other', '2026-12-23', '2026-12-23', '2026-12-23')");
    m.schema.putWorkSetting("freelance_schema", "6");
    Object.assign(m.tenant.tenantBag(), { __flFreelanceReady: false });
    assert.equal(list().total, 1, "what was there is still there");
    m.replies.setDone(list().rows[0].id, true);
    assert.equal(list().rows[0].done, true);
  }));

test("the background looks when it's time, also while everything else here is stopped", async () => {
  const s = await at(con, async () => {
    use("personal");
    const x = await sent();
    m.perm.allowReading("personal");
    m.auto.stopWork(true);
    assert.ok(m.next.nextWork()! <= Date.now() + 1000, "it was just allowed");
    return x;
  });
  mail.add({ from: s.to, to: MINE, subject: `Re: ${s.title}`, inReplyTo: s.messageId, text: "Are you free tomorrow?" });
  const lines: string[] = [];
  const r = await m.pass.workPass({ log: (l) => lines.push(l) });
  assert.deepEqual([r.opened, r.answers, r.sent], [1, 1, 0]);
  assert.ok(!lines.join("\n").includes("@") && !lines.join("\n").includes(s.title), "the log is public");
  assert.match(lines.join("\n"), /1 answer found/);
  at(con, () => {
    const t = m.next.nextWork()! - Date.now();
    assert.ok(t > 25 * 60_000 && t < 31 * 60_000, "about every half hour while something was sent lately");
    m.schema.freelanceDb().prepare("UPDATE proposal_sends SET sent_at = ?, claimed_at = ?").run(iso(Date.now() - 20 * DAY), iso(Date.now() - 20 * DAY));
    assert.ok(m.next.nextWork()! - Date.now() > 2.5 * HOUR);
    m.schema.freelanceDb().prepare("UPDATE proposal_sends SET sent_at = ?, claimed_at = ?").run(iso(Date.now() - 100 * DAY), iso(Date.now() - 100 * DAY));
    assert.equal(m.perm.nextRead(), null, "after 90 days nothing is looked for");
    assert.ok(m.next.nextWork()! - Date.now() > 179 * DAY, "only the preview is still to be deleted, when its time comes");
  });
  mail.logins = [];
  assert.equal((await m.pass.workPass()).status, null, "not due yet");
  assert.equal(mail.logins.length, 0);
});

test("the AI sorts only what the rules can't, only when you switched it on, and sees no contact details", () =>
  at(con, async () => {
    use("personal");
    m.perm.allowReading("personal");
    ai.answer = () => ({ kind: "info" });
    const a = await sent();
    mail.add({ from: a.to, to: MINE, subject: `Re: ${a.title}`, inReplyTo: a.messageId, text: "Hmm, ping Ana on +44 20 7946 0958 or ana@north.example." });
    await m.replies.readReplies();
    assert.equal(ai.asked.length, 0, "off until you say so");
    assert.equal(list().rows[0].kind, "other");
    m.settings.saveSettings({ ai_classify_replies: true });
    const b = await sent();
    mail.add({ from: b.to, to: MINE, subject: `Re: ${b.title}`, inReplyTo: b.messageId, text: "Hmm, ping Ana on +44 20 7946 0959 or ana@north.example." });
    mail.add({ from: b.to, to: MINE, subject: `Re: ${b.title}`, inReplyTo: b.messageId, text: "What's your rate?" });
    await m.replies.readReplies();
    assert.equal(ai.asked.length, 1);
    const asked = JSON.stringify(ai.asked[0]);
    assert.ok(!asked.includes("7946") && !asked.includes("ana@north.example"), asked.slice(0, 600));
    assert.deepEqual(list().rows.map((r) => [r.kind, r.kindBy]).sort(), [["info", "ai"], ["other", "rules"], ["pricing", "rules"]]);
    ai.refuse = "day";
    const c = await sent();
    mail.add({ from: c.to, to: MINE, subject: `Re: ${c.title}`, inReplyTo: c.messageId, text: "Hmm, something else altogether." });
    assert.equal((await m.replies.readReplies())!.answers, 1, "no AI: it's kept, unsorted");
  }));

test("an answer proves a letter went out, whatever Gmail's own answer was", () =>
  at(con, async () => {
    use("personal");
    m.perm.allowReading("personal");
    const d = draft();
    smtp.mode = "drop-kept";
    assert.equal((await m.outbox.sendNow(d.proposal)).did, "unsure");
    const s = m.sends.liveSend(d.proposal)!;
    m.schema.freelanceDb().prepare("UPDATE proposal_sends SET claimed_at = ? WHERE id = ?").run(iso(Date.now() - HOUR), s.id);
    mail.add({ from: d.to, to: MINE, subject: `Re: ${d.title}`, inReplyTo: s.messageId!, text: "Got it, sounds good." });
    await m.replies.readReplies();
    assert.equal(send(s.id).state, "confirmed");
    assert.equal(m.proposals.getProposal(d.proposal)!.status, "sent");
    assert.equal(stage(d.client), "replied");
  }));

test("the job search: a delay isn't a bounce, and an automatic no ends the thread", () =>
  at(jobs, async () => {
    const c = m.db.db();
    const t = iso(Date.now() - 2 * HOUR);
    for (const [id, name] of [[1, "First"], [2, "Second"]] as const) {
      c.prepare("INSERT INTO companies (id, name, created_at, updated_at, key) VALUES (?, ?, ?, ?, ?)").run(id, name, t, t, `${name}.example`.toLowerCase());
      c.prepare("INSERT INTO drafts (company_id, kind, subject, body, status, to_email, sent_at, message_id, provider, created_at, updated_at) VALUES (?, 'first', 'Backend role', 'Hi', 'sent', ?, ?, ?, 'gmail', ?, ?)").run(id, `jobs@${name.toLowerCase()}.example`, t, `<${name}@example.test>`, t, t);
    }
    notice({ failed: "jobs@first.example", ref: "<First@example.test>", action: "delayed", subject: "Delivery Status Notification (Delay)", text: "Gmail will retry for 46 more hours." });
    mail.add({ from: "jobs@second.example", to: MINE, subject: "Your application", inReplyTo: "<Second@example.test>", headers: { "Auto-Submitted": "auto-replied" }, text: "Unfortunately, we won't be moving forward with your application." });
    const r = await m.gmail.syncReplies({ force: true });
    assert.deepEqual(r.bounced, []);
    assert.equal(m.delivery.bouncedAddress("jobs@first.example"), null);
    assert.deepEqual(r.replies.map((x) => x.from), ["jobs@second.example"]);
    assert.equal((c.prepare("SELECT reply_kind AS k FROM drafts WHERE company_id = 2").get() as { k: string }).k, "rejection");
  }));

test("the job search: finding a reply by where the job was listed, and by when it came", () =>
  at(jobs, () => {
    const c = m.db.db();
    const t = iso(Date.now() - 100 * DAY);
    c.exec("DELETE FROM jobs");
    [["One", "yc", 2], ["Two", "hn", 40], ["Three", null, 3]].forEach(([name, source, days], i) => {
      const id = i + 1;
      const came = iso(Date.now() - Number(days) * DAY);
      c.prepare("INSERT INTO companies (id, name, created_at, updated_at, key) VALUES (?, ?, ?, ?, ?)").run(id, name, t, t, `${name}.example`.toLowerCase());
      if (source) c.prepare("INSERT INTO jobs (id, company_id, source, source_id, title, created_at) VALUES (?, ?, ?, ?, 'Backend role', ?)").run(id, id, source, `x${id}`, t);
      c.prepare("INSERT INTO drafts (company_id, job_id, kind, subject, body, status, to_email, sent_at, reply_at, reply_kind, provider, created_at, updated_at) VALUES (?, ?, 'first', 'Backend role', 'Hi', 'sent', ?, ?, ?, 'positive', 'gmail', ?, ?)").run(id, source ? id : null, `jobs@${id}.example`, t, came, t, t);
    });
    const names = (o: Parameters<typeof m.jobReplies.listReplies>[0]) => m.jobReplies.listReplies(o).map((r) => r.company);
    assert.deepEqual(names({}), ["One", "Three", "Two"]);
    assert.deepEqual(names({ source: "hn" }), ["Two"]);
    assert.deepEqual(names({ days: 30 }), ["One", "Three"]);
    assert.deepEqual(names({ days: 30, source: "yc", filter: "positive" }), ["One"]);
    assert.deepEqual(m.jobReplies.replySources(), ["hn", "yc"]);
    assert.deepEqual([m.jobReplies.replyCounts().all, m.jobReplies.replyCounts({ days: 30 }).unread, m.jobReplies.replyCounts({ q: "two" }).positive], [3, 2, 1], "the tabs count what the search found");
  }));
