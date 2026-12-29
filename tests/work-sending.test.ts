import assert from "node:assert/strict";
import dns from "node:dns/promises";
import { after, before, beforeEach, mock, test } from "node:test";
import type { Tenant } from "../lib/tenant";
import { DAY, HOUR, iso, listing, madeUpPerson, standInForNext, throwawayAccounts } from "./helpers";
import { GeminiStandIn } from "./gemini-standin";
import { MailboxStandIn, SmtpStandIn } from "./mail-standins";

/** Sending and working by itself in contractor and freelance workspaces. Made-up people, stand-in servers. */

throwawayAccounts();
standInForNext();

const MINE = "me.sender@example.test";
const STUDIO = "hello@studio.example";
const box = new MailboxStandIn();
const smtp = new SmtpStandIn(box);
const ai = new GeminiStandIn();
type User = Awaited<ReturnType<typeof madeUpPerson>>;
let me: User;
let jobs: Tenant;
let con: Tenant; // a contractor workspace
let free: Tenant; // a freelance one, same person
const m = {} as {
  accounts: typeof import("../lib/accounts");
  tenant: typeof import("../lib/tenant");
  db: typeof import("../lib/db");
  settings: typeof import("../lib/settings");
  secrets: typeof import("../lib/secrets");
  schema: typeof import("../lib/freelance/schema");
  store: typeof import("../lib/freelance/store");
  profile: typeof import("../lib/freelance/profile");
  proposals: typeof import("../lib/freelance/proposals");
  mailbox: typeof import("../lib/freelance/mailbox");
  outbox: typeof import("../lib/freelance/outbox");
  sends: typeof import("../lib/freelance/sends");
  search: typeof import("../lib/freelance/search");
  list: typeof import("../lib/freelance/outbox-list");
  auto: typeof import("../lib/freelance/automation");
  work: typeof import("../lib/freelance/work-settings");
  pass: typeof import("../lib/freelance/work-pass");
  file: typeof import("../lib/freelance/work-file");
  mailer: typeof import("../lib/mailer");
  repeat: typeof import("../lib/repeat-guard");
  stop: typeof import("../lib/stop");
  autopilot: typeof import("../lib/autopilot");
};

before(async () => {
  await Promise.all([box.start(), smtp.start(), ai.start()]);
  Object.assign(process.env, { GMAIL_IMAP_HOST: "127.0.0.1", GMAIL_IMAP_PORT: String(box.port), GMAIL_SMTP_HOST: "127.0.0.1", GMAIL_SMTP_PORT: String(smtp.port) });
  m.accounts = await import("../lib/accounts");
  m.tenant = await import("../lib/tenant");
  m.db = await import("../lib/db");
  m.settings = await import("../lib/settings");
  m.secrets = await import("../lib/secrets");
  m.schema = await import("../lib/freelance/schema");
  m.store = await import("../lib/freelance/store");
  m.profile = await import("../lib/freelance/profile");
  m.proposals = await import("../lib/freelance/proposals");
  m.mailbox = await import("../lib/freelance/mailbox");
  m.outbox = await import("../lib/freelance/outbox");
  m.sends = await import("../lib/freelance/sends");
  m.list = await import("../lib/freelance/outbox-list");
  m.search = await import("../lib/freelance/search");
  m.auto = await import("../lib/freelance/automation");
  m.work = await import("../lib/freelance/work-settings");
  m.pass = await import("../lib/freelance/work-pass");
  m.file = await import("../lib/freelance/work-file");
  m.mailer = await import("../lib/mailer");
  m.repeat = await import("../lib/repeat-guard");
  m.stop = await import("../lib/stop");
  m.autopilot = await import("../lib/autopilot");
  me = await madeUpPerson("work-sending@example.test");
  jobs = m.accounts.tenantOf(me);
  const { createFreelanceWorkspace, tenantIn } = await import("../lib/workspaces");
  con = tenantIn(me, await createFreelanceWorkspace(me.id, { name: "Contracts", mode: "contractor" }));
  free = tenantIn(me, await createFreelanceWorkspace(me.id, { name: "Studio", mode: "freelance" }));
});
after(() => Promise.all([box.stop(), smtp.stop(), ai.stop()]));

const LETTER = `Hi,\n\nYou need a React dashboard, and that is close to the booking app I built with React and Node. I would start with the screens you use most, show you the first one early, and keep each change small enough to review.\n\nWould a short call this week work?\n\nTest Person`;

beforeEach(() => {
  mock.restoreAll();
  mock.method(dns, "resolveMx", async () => [{ exchange: "mx.example", priority: 1 }]);
  smtp.mode = "ok";
  smtp.got = [];
  box.mails = [];
  box.refuseLogin = box.findsEverything = false;
  ai.asked = [];
  ai.refuse = "no";
  ai.answer = () => ({ subject: "React dashboard", body: LETTER, questions: [] });
  for (const t of ["mailbox_sends", "mailbox_pauses", "pipeline_runs"]) m.accounts.homeDb().exec(`DELETE FROM ${t}`);
  m.accounts.homeDb().exec("UPDATE workspace_feeds SET next_work_at = NULL");
  (globalThis as { __flMailPause?: Map<string, unknown> }).__flMailPause?.clear();
  m.stop.stopForAll(false);
  m.accounts.setAppSetting("blocked_sender_domains", "employer.example");
  m.tenant.runAs(jobs, () => {
    m.db.db().exec("DELETE FROM drafts; DELETE FROM companies; DELETE FROM runs;");
    for (const k of ["gmail_limit_until", "bounced_emails", "mx_cache"]) m.settings.deleteSetting(k);
    m.settings.saveSettings({ send_via: "gmail", daily_cap: 100, warmup: false, send_mode: "auto", automation_paused: false });
    m.settings.putSetting("gmail_address", MINE);
    m.secrets.setSecret("gmail_app_password", "abcd efgh ijkl mnop");
  });
  for (const t of [con, free])
    m.tenant.runAs(t, () => {
      for (const x of ["opportunities", "clients", "client_events", "proposals", "proposal_sends", "work_days"]) m.schema.freelanceDb().exec(`DELETE FROM ${x}`);
      for (const k of ["freelance_mailbox", "freelance_mailbox_user", "work_automation", "work_rest", "work_file", "work_search", "send_from_name", "send_reply_to", "gmail_address", "gmail_limit_until", "bounced_emails", "mx_cache"]) m.settings.deleteSetting(k);
      m.secrets.setSecret("gmail_app_password", null);
      m.secrets.setSecret("gemini_api_key", "AIza-test-key-0123456789abcdef");
      for (const x of ["gemini-4-hydrogen", "gemini-3.5-flash-lite"]) m.settings.deleteSetting(`gemini_exhausted:${x}`);
      Object.assign(m.tenant.tenantBag(), { __flExhausted: undefined, __flLastCall: undefined });
      m.settings.saveSettings({ gemini_tier: "paid", gemini_monthly_usd: 5 }); // the free plan spaces calls 12 seconds apart
      m.profile.saveBusinessProfile({ ...m.profile.EMPTY_PROFILE, displayName: "Test Person", description: "Web apps with React and Node.", services: ["Web apps"], skills: ["React", "Node"], experience: "Booking app with React and Node.", portfolio: [{ title: "Booking app", url: "", summary: "React and Node" }], signature: "Test Person" });
      m.search.saveWorkSearch({ ...m.search.EMPTY_SEARCH, places: ["India"], years: 3 }); // nothing goes by itself before it's known where they work from
    });
});

const at = <T>(t: Tenant, fn: () => T): T => m.tenant.runAs(t, fn);
const ASKS = "We need a React dashboard for our bookings. You will build screens with React and Node and talk to our team. You have 2+ years of experience. To apply, email your application to";
let n = 0;
/** An open listing that's a good match, posted two hours ago. */
function post(o: Partial<Parameters<typeof listing>[0]> & { score?: number; can?: string; sure?: string } = {}): number {
  const id = `w${++n}`;
  const { score = 80, can = "yes", sure = "high", ...rest } = o;
  const contract = m.tenant.currentTenant()!.workspace!.mode === "contractor";
  m.store.takeFound([listing({ employment: contract ? "Contract" : "Freelance", externalId: id, title: `React dashboard ${n}`, client: `Client ${n}`, url: `https://news.example.test/${id}`, text: `${ASKS} work@client-${n}.example.`, postedAt: iso(Date.now() - 2 * HOUR), ...rest })]);
  const row = m.schema.freelanceDb().prepare("SELECT id FROM opportunities ORDER BY id DESC LIMIT 1").get() as { id: number };
  m.schema.freelanceDb().prepare("UPDATE opportunities SET can = ?, sure = ?, score = ?, fit_parts = NULL, can_why = '[]', flags = '[]', class = 'contract' WHERE id = ?").run(can, sure, score, row.id);
  return row.id;
}
/** A draft for it, as if written and edited. */
function draft(opportunity: number, o: { to?: string; body?: string } = {}): number {
  const x = m.store.getOpportunity(opportunity)!;
  const route = m.proposals.channelFor(x);
  const t = iso(Date.now());
  return Number(
    m.schema
      .freelanceDb()
      .prepare("INSERT INTO proposals (opportunity_id, channel, to_email, to_by, subject, body, created_at, updated_at) VALUES (?, ?, ?, 'post', ?, ?, ?, ?)")
      .run(opportunity, o.to || route.channel === "email" ? "email" : "link", o.to ?? route.to, x.title, o.body ?? LETTER, t, t).lastInsertRowid,
  );
}
const use = (kind: "personal" | "business") => {
  if (kind === "business") {
    m.schema.putWorkSetting("gmail_address", STUDIO);
    m.secrets.setSecret("gmail_app_password", "efgh efgh efgh efgh");
  }
  m.mailbox.setMailboxChoice(kind);
};
const live = (id: number) => m.sends.liveSend(id);
const why = async (fn: () => unknown): Promise<string> => {
  try {
    await fn();
    return "";
  } catch (e) {
    return (e as Error).message;
  }
};
const ago = (send: number, minutes: number) => m.schema.freelanceDb().prepare("UPDATE proposal_sends SET claimed_at = ? WHERE id = ?").run(iso(Date.now() - minutes * 60_000), send);
const due = (send: number) => m.schema.freelanceDb().prepare("UPDATE proposal_sends SET due_at = ? WHERE id = ?").run(iso(Date.now() - 1000), send);
const ALWAYS = { start: 0, end: 24, weekdays: false };
const anyHour = { hours: () => ALWAYS, gapMs: () => 0 };
const auto = (o: Record<string, unknown> = {}) => m.auto.saveAutomation({ mode: "auto", start: 0, end: 24, weekdays: false, minScore: 60, maxAgeHours: 72, drafts: 5, sends: 5, allow: MINE, ...o });

test("nothing is sent before an address is chosen, and never from an employer's domain or to one", () =>
  at(con, async () => {
    const id = draft(post());
    assert.match(await why(() => m.outbox.sendNow(id)), /Choose where proposals are sent from/);
    m.schema.putWorkSetting("gmail_address", "me@employer.example");
    m.secrets.setSecret("gmail_app_password", "abcdabcdabcdabcd");
    assert.match(await why(() => m.mailbox.setMailboxChoice("business")), /blocked \(work\) address/);
    m.schema.putWorkSetting("freelance_mailbox", "business"); // chosen before the domain was blocked
    assert.match(await why(() => m.outbox.sendNow(id)), /me@employer\.example is a blocked/);
    use("personal");
    assert.match(await why(() => m.outbox.sendNow(draft(post(), { to: "jobs@mail.employer.example" }))), /blocked \(work\) domain/);
    assert.match(m.mailbox.saveIdentity({ name: "", replyTo: "me@employer.example" }) ?? "", /blocked/);
    m.schema.putWorkSetting("send_reply_to", "me@employer.example");
    assert.match(await why(() => m.outbox.sendNow(id)), /Answers would go to me@employer\.example/);
    assert.equal(smtp.got.length, 0);
    assert.equal(live(id), null, "still a draft");
  }));

test("what goes is what was approved: the sender, reply address, text and file, once", () =>
  at(con, async () => {
    use("personal");
    m.file.saveWorkFile("My CV (final).pdf", new TextEncoder().encode("%PDF-1.4 made up"), "upload");
    assert.equal(m.mailbox.saveIdentity({ name: "Test Person <x>", replyTo: "answers@example.test" }), null);
    const o = post();
    const id = draft(o);
    const w = await m.outbox.sendNow(id);
    assert.equal(w.did, "sent");
    assert.equal(smtp.got.length, 1);
    const [mail] = smtp.got;
    assert.equal(mail.to, `work@client-${n}.example`);
    assert.match(mail.raw, /^From: "?Test Person x"? <me\.sender@example\.test>/m);
    assert.match(mail.raw, /^Reply-To: answers@example\.test/m);
    assert.match(mail.raw, /filename="?My_CV_final_\.pdf/);
    assert.ok(mail.raw.includes(w.send.messageId!), "its Message-ID was written down first");
    assert.equal(m.proposals.getProposal(id)!.status, "sent");
    assert.equal(m.store.getOpportunity(o)!.status, "applied");
    assert.match(await why(() => m.outbox.sendNow(id)), /sent already/);
    assert.match(await why(() => m.proposals.saveProposal(id, { subject: "x", body: "y" })), /sent already/);
    assert.equal((await m.outbox.lookInSent(() => {}, { force: true })).confirmed, 1, "its copy is in Sent mail");
    assert.equal(live(id)!.state, "confirmed");
    assert.equal(smtp.got.length, 1);
  }));

test("two presses at once, or two runs: one email", () =>
  at(con, async () => {
    use("personal");
    const id = draft(post());
    const both = await Promise.all([m.outbox.sendNow(id).catch((e: Error) => e.message), m.outbox.sendNow(id).catch((e: Error) => e.message)]);
    assert.equal(smtp.got.length, 1, JSON.stringify(both));
    const planned = await m.outbox.approve(draft(post()), { when: "later" });
    due(planned.id);
    await Promise.all([m.outbox.sendDue(anyHour), m.outbox.sendDue(anyHour)]);
    assert.equal(smtp.got.length, 2);
  }));

test("the line drops after Gmail has it: not sure, never sent again, and Sent mail settles it", () =>
  at(con, async () => {
    use("personal");
    const kept = draft(post());
    smtp.mode = "drop-kept";
    assert.equal((await m.outbox.sendNow(kept)).did, "unsure");
    assert.equal(live(kept)!.state, "unknown");
    assert.equal(m.proposals.getProposal(kept)!.status, "draft");
    assert.match(await why(() => m.outbox.sendNow(kept)), /isn't sure yet/);
    assert.match(await why(() => m.proposals.archiveProposal(kept)), /sure/);
    assert.equal(m.outbox.takeBack(kept), false);
    assert.deepEqual(await m.outbox.lookInSent(), { went: 1, didnt: 0, unsure: 0, confirmed: 0 });
    assert.equal(live(kept)!.state, "confirmed");
    assert.equal(m.proposals.getProposal(kept)!.status, "sent");

    const lost = draft(post());
    smtp.mode = "drop-lost";
    await m.outbox.sendNow(lost);
    assert.equal((await m.outbox.lookInSent()).unsure, 1, "too soon to say it isn't there");
    ago(live(lost)!.id, 11);
    assert.equal((await m.outbox.lookInSent()).didnt, 1);
    assert.equal(live(lost), null);
    assert.match(m.proposals.getProposal(lost)!.held!, /didn't go out/);
    smtp.mode = "ok";
    assert.equal((await m.outbox.sendNow(lost)).did, "sent", "yours to send again");
    assert.equal(smtp.got.length, 3);
  }));

test("Gmail can't be asked: it stays open until you say, and a run that died is found too", () =>
  at(con, async () => {
    use("personal");
    const id = draft(post());
    smtp.mode = "drop-lost";
    await m.outbox.sendNow(id);
    const s = live(id)!;
    ago(s.id, 60);
    box.refuseLogin = true;
    assert.equal((await m.outbox.lookInSent()).unsure, 1);
    assert.equal(live(id)!.state, "unknown");
    assert.equal(m.outbox.settleByHand(s.id, true), true);
    assert.equal(m.outbox.settleByHand(s.id, false), false, "settled once");
    assert.equal(m.proposals.getProposal(id)!.status, "sent");

    box.refuseLogin = false;
    const other = draft(post());
    const p = await m.outbox.approve(other, { when: "later" });
    assert.ok(m.sends.claimSend(p.id, "<gone@example.test>")); // …and then its process stopped
    assert.equal(m.outbox.settleByHand(p.id, false), false, "somebody may still have it");
    ago(p.id, 16);
    assert.equal((await m.outbox.lookInSent()).didnt, 1);
    assert.equal(live(other), null);
  }));

test("a refusal, a full mailbox and a mail server that's away are told apart", () =>
  at(con, async () => {
    use("personal");
    const id = draft(post());
    smtp.mode = "refuse";
    const no = await m.outbox.sendNow(id);
    assert.equal(no.did, "back");
    assert.match(m.proposals.getProposal(id)!.held!, /Gmail didn't take it: .*554/);

    process.env.GMAIL_SMTP_PORT = "1";
    const planned = await m.outbox.approve(id, { when: "later" });
    due(planned.id);
    assert.deepEqual(await m.outbox.sendDue(anyHour), { sent: 0, back: 0, waits: 1, unsure: 0 });
    process.env.GMAIL_SMTP_PORT = String(smtp.port);
    assert.equal(live(id)!.state, "scheduled");
    assert.ok(Date.parse(live(id)!.dueAt!) > Date.now() + 10 * 60_000, "tried again a little later");

    smtp.mode = "limit";
    due(planned.id);
    assert.equal((await m.outbox.sendDue(anyHour)).waits, 1);
    assert.ok(Date.parse(live(id)!.dueAt!) > Date.now() + 23 * HOUR, "not before Gmail's day is over");
    assert.match(await why(() => m.outbox.sendNow(draft(post()))), /sending limit was reached/);
    assert.ok(at(jobs, () => m.mailer.dailyAllowance()) && at(jobs, () => m.settings.setting("gmail_limit_until")), "the job search that shares the Gmail stops too");
    assert.equal((await why(() => at(free, () => (use("personal"), m.outbox.sendNow(draft(post())))))).includes("sending limit was reached"), true, "and so does the other workspace");
  }));

test("one mailbox, one daily limit, whoever uses it", async () => {
  at(con, () => use("personal"));
  at(free, () => use("personal"));
  at(jobs, () => {
    const c = m.db.db();
    const t = iso(Date.now());
    const co = Number(c.prepare(`INSERT INTO companies ("key", name, best_score, created_at, updated_at) VALUES ('k', 'Co', 80, ?, ?)`).run(t, t).lastInsertRowid);
    for (let i = 0; i < 98; i++) c.prepare("INSERT INTO drafts (company_id, to_email, subject, body, kind, status, provider, sent_at, created_at, updated_at) VALUES (?, ?, 's', 'b', 'first', 'sent', 'gmail', ?, ?, ?)").run(co, `x${i}@co.example`, iso(Date.now() - (i + 1) * 60_000), t, t);
  });
  await at(con, () => m.outbox.sendNow(draft(post())));
  assert.equal(at(jobs, () => m.mailer.dailyAllowance()).used, 99, "the job search counts it");
  await at(free, () => m.outbox.sendNow(draft(post())));
  assert.match(await why(() => at(con, () => m.outbox.sendNow(draft(post())))), /about 100 emails in the last 24 hours/);
  assert.equal(at(jobs, () => m.mailer.dailyAllowance()).left, 0);
  const plan = await at(con, () => m.outbox.approve(draft(post()), { when: "later" }));
  assert.ok(Date.parse(plan.dueAt!) > Date.now() + 20 * HOUR, "planned for when there's room again");
  at(free, () => use("business"));
  assert.equal((await at(free, () => m.outbox.sendNow(draft(post())))).did, "sent", "another mailbox has its own day");
});

test("nobody hears from one mailbox twice, and the reason names no other workspace", async () => {
  at(con, () => use("personal"));
  at(free, () => use("personal"));
  const to = "Anna@Shared-Client.example";
  await at(con, () => m.outbox.sendNow(draft(post(), { to })));
  const no = await why(() => at(free, () => m.outbox.sendNow(draft(post(), { to: "anna@shared-client.example" }))));
  assert.match(no, /has written to anna@shared-client\.example before/);
  assert.doesNotMatch(no, /Contracts|contractor/i);
  const asked = { id: 0, kind: "first", status: "approved", to_email: "anna@shared-client.example", parent_id: null, sent_at: null, provider_ref: null } as const;
  const inSent = await at(jobs, () => m.repeat.gmailSentFor([asked], () => {}));
  assert.match(at(jobs, () => m.repeat.repeatProblem(asked, m.repeat.sentIn(inSent, asked.to_email))) ?? "", /^Not sent/, "the job search won't write to them either");

  // the job search first, then client work
  at(jobs, () => {
    const t = iso(Date.now());
    const co = Number(m.db.db().prepare(`INSERT INTO companies ("key", name, best_score, created_at, updated_at) VALUES ('k2', 'Co', 80, ?, ?)`).run(t, t).lastInsertRowid);
    m.db.db().prepare("INSERT INTO drafts (company_id, to_email, subject, body, kind, status, provider, sent_at, created_at, updated_at) VALUES (?, 'founder@both.example', 's', 'b', 'first', 'sent', 'gmail', ?, ?, ?)").run(co, t, t, t);
  });
  assert.match(await why(() => at(con, () => m.outbox.sendNow(draft(post(), { to: "founder@both.example" })))), /before/);
  // written by hand in Gmail, long ago
  box.add({ from: MINE, to: "old@friend.example", at: iso(Date.now() - 200 * DAY), sent: true });
  assert.match(await why(() => at(con, () => m.outbox.sendNow(draft(post(), { to: "old@friend.example" })))), /before/);
  // another mailbox is another sender (with Sent mail of its own)
  at(free, () => use("business"));
  box.mails = [];
  assert.equal((await at(free, () => m.outbox.sendNow(draft(post(), { to: "anna@shared-client.example" })))).did, "sent");
  assert.equal(smtp.got.length, 2);
});

test("a planned email whose world has changed comes back to you", () =>
  at(con, async () => {
    use("personal");
    const plan = async (o = post()) => {
      const id = draft(o);
      const s = await m.outbox.approve(id, { when: "later" });
      due(s.id);
      return { id, s };
    };
    const back = async (x: { id: number }, re: RegExp) => {
      assert.equal((await m.outbox.sendDue(anyHour)).back, 1, String(re));
      assert.match(m.proposals.getProposal(x.id)!.held!, re);
      assert.equal(live(x.id), null);
    };
    const gone = post();
    const a = await plan(gone);
    m.schema.freelanceDb().prepare("UPDATE opportunities SET closed_at = ? WHERE id = ?").run(iso(Date.now()), gone);
    await back(a, /taken down/);

    m.file.saveWorkFile("one.pdf", new TextEncoder().encode("%PDF-1.4 one"), "upload");
    const b = await plan();
    assert.equal(m.db.db().prepare("UPDATE files SET bytes = ? WHERE name LIKE ?").run(Buffer.from("%PDF-1.4 two"), "work/%").changes > 0, true);
    await back(b, /file that was approved/);
    m.file.removeWorkFile();

    const c = await plan();
    m.schema.freelanceDb().prepare("UPDATE proposal_sends SET approved_at = ? WHERE id = ?").run(iso(Date.now() - 5 * DAY), c.s.id);
    await back(c, /couldn't go out for 4 days/);

    const d = await plan();
    use("business");
    await back(d, /approved to go from me\.sender@example\.test/);
    assert.equal(smtp.got.length, 0);
  }));

test("planned and taken back: a draft again, and the person is free to be written to", () =>
  at(con, async () => {
    use("personal");
    const id = draft(post());
    const s = await m.outbox.approve(id, { when: "later" });
    assert.match(s.dueWhy!, /As soon as|Working hours|working hours/);
    assert.match(await why(() => m.proposals.saveProposal(id, { subject: "a", body: "b" })), /Take it back first/);
    assert.match(await why(() => m.outbox.approve(id, { when: "later" })), /planned already/);
    assert.equal(m.outbox.takeBack(id), true);
    assert.equal(live(id), null);
    assert.equal((m.accounts.homeDb().prepare("SELECT COUNT(*) AS n FROM mailbox_sends").get() as { n: number }).n, 0);
    assert.equal(m.proposals.saveProposal(id, { subject: "New subject", body: LETTER }).subject, "New subject");
    assert.equal((await m.outbox.sendNow(id)).did, "sent");
    assert.match(smtp.got[0].raw, /^Subject: New subject/m);
  }));

test("whose hours it waits for is said, never guessed", () =>
  at(con, () => {
    const o = (location: string) => m.outbox.hoursFor({ location });
    assert.equal(o("Berlin, Germany").zone, "Europe/Berlin");
    assert.match(o("Berlin, Germany").why, /the listing says “Berlin, Germany”/);
    assert.equal(o("Remote").zone, null);
    assert.match(o("").why, /neither the listing nor What you look for/);
  }));

test("by itself: off until it's switched on, and sending needs your word for that address", () =>
  at(con, async () => {
    use("personal");
    post();
    assert.equal(m.work.getAutomation().mode, "off");
    assert.equal((await m.pass.workPass({ fresh: [con.workspace!.id] })).status, null);
    const idle = await m.auto.workOn();
    assert.deepEqual([idle.written, idle.sent, ai.asked.length], [0, 0, 0]);

    assert.match(await why(() => auto({ allow: null })), /Tick the box that lets ColdDoor send from me\.sender@example\.test/);
    assert.match(await why(() => auto({ allow: STUDIO })), /Tick the box/);
    assert.equal(m.work.getAutomation().mode, "off");
    assert.match(auto(), /Send by itself: saved/);
    use("business"); // allowed for one address, not for whatever comes next
    const w = await m.auto.workOn({ gapMs: () => 0 });
    assert.match(w.note!, /You allowed me\.sender@example\.test, and hello@studio\.example is chosen now/);
    assert.deepEqual([w.planned, w.sent, smtp.got.length], [0, 0, 0]);
    m.mailbox.setMailboxChoice("personal");
    m.auto.saveAutomation({ mode: "review" });
    assert.equal(m.work.getAutomation().consent, null, "turned down and up again: it asks again");
  }));

test("by itself: a plain listing is written, checked, planned and sent once", async () => {
  at(con, () => (use("personal"), post(), auto()));
  const first = await m.pass.workPass({ gapMs: () => 0 });
  assert.deepEqual([first.status, first.opened, first.written, first.planned, first.sent], ["done", 1, 1, 1, 0]);
  const id = at(con, () => (m.schema.freelanceDb().prepare("SELECT proposal_id AS id, auto FROM proposal_sends").get() as { id: number; auto: number }).id);
  at(con, () => due(live(id)!.id));
  at(con, () => m.accounts.homeDb().prepare("UPDATE workspace_feeds SET next_work_at = ?").run(iso(Date.now())));
  const second = await m.pass.workPass({ gapMs: () => 0 });
  assert.deepEqual([second.sent, second.written], [1, 0]);
  assert.equal(smtp.got.length, 1);
  assert.equal(at(con, () => live(id)!.auto), true);
  const third = await m.pass.workPass({ gapMs: () => 0, fresh: [con.workspace!.id] });
  assert.equal(third.sent, 0);
  assert.equal(smtp.got.length, 1);
  assert.equal(at(free, () => (m.schema.freelanceDb().prepare("SELECT COUNT(*) AS n FROM proposals").get() as { n: number }).n), 0, "the other workspace is untouched");
});

test("by itself: a listing nobody knows is open to you, or that stopped being for you, isn't written to and doesn't go", () =>
  at(con, async () => {
    use("personal");
    m.settings.deleteSetting("work_search"); // where this person works from isn't known
    const a = m.work.tidyAutomation({ mode: "auto", minScore: 60, maxAgeHours: 72 });
    const id = post();
    assert.deepEqual(m.auto.candidates(a).map((o) => o.id), []);
    m.search.saveWorkSearch({ ...m.search.EMPTY_SEARCH, places: ["India"], years: 3 });
    assert.deepEqual(m.auto.candidates(a).map((o) => o.id), [id]);
    // planned by the version before listings were checked: one that isn't for you comes back, once, with why
    const [yes, no] = [draft(post()), draft(post())];
    for (const p of [yes, no]) await m.outbox.approve(p, { when: "later" });
    m.schema.freelanceDb().prepare("UPDATE opportunities SET can = 'no', can_why = ? WHERE id = (SELECT opportunity_id FROM proposals WHERE id = ?)").run(JSON.stringify(["Only open to people in US."]), no);
    m.settings.deleteSetting("fit_checked");
    const r = await m.outbox.sendDue({ gapMs: () => 0 });
    assert.equal(r.back, 1);
    assert.deepEqual([m.sends.liveSend(yes)?.state, m.sends.liveSend(no) ?? null], ["scheduled", null]);
    const back = m.proposals.getProposal(no)!;
    assert.equal(back.status, "draft");
    assert.match(back.held ?? "", /isn't for you by your preferences: Only open to people in US/);
    // you read that, and approve it all the same: it's your word, and it isn't taken back again
    await m.outbox.approve(no, { when: "later" });
    assert.equal((await m.outbox.sendDue({ gapMs: () => 0 })).back, 0);
    assert.equal(smtp.got.length, 0);
  }));

test("after an update, looking at the Automation page compares nothing again; the scheduled turn does", () =>
  at(con, async () => {
    use("personal");
    m.search.saveWorkSearch({ ...m.search.EMPTY_SEARCH, places: ["India"], years: 3 });
    const { automationView } = await import("../lib/freelance/automation-view");
    const every = () => JSON.stringify(m.schema.freelanceDb().prepare("SELECT * FROM opportunities ORDER BY id").all());
    post();
    m.schema.putWorkSetting("match_rules", "2"); // sorted by the version before
    const before = every();
    const page = automationView();
    assert.deepEqual([page.comparing, page.fits.total], [true, 0], "it says so, and offers nothing sorted by old rules");
    assert.equal(every(), before, "a look changes nothing");
    await m.pass.workPass({ gapMs: () => 0, fresh: [con.workspace!.id] });
    assert.equal(automationView().comparing, true, "automation is off: nothing needs comparing for it");
    auto({ mode: "draft" });
    await m.pass.workPass({ gapMs: () => 0, fresh: [con.workspace!.id] });
    assert.equal(automationView().comparing, false, "the turn did it, before choosing anything");
  }));

test("by itself: anything that isn't plain is left for you, with the reason", () =>
  at(con, async () => {
    use("personal");
    const a = m.work.tidyAutomation({ mode: "auto", minScore: 60, maxAgeHours: 72 });
    const no = (o: Parameters<typeof post>[0], re: RegExp) => {
      const list = m.auto.againstListing(m.store.getOpportunity(post(o))!, a);
      assert.ok(list.some((x) => re.test(x)), `${re} not in ${JSON.stringify(list)}`);
    };
    assert.deepEqual(m.auto.againstListing(m.store.getOpportunity(post())!, a), []);
    no({ text: "Build our dashboard with React." }, /project's own page/);
    no({ text: "Build our dashboard. Questions about us? hello@client.example", url: "https://acme.example/jobs/1" }, /own page|doesn't ask/);
    no({ url: "https://www.upwork.com/jobs/~01abc", applyUrl: "https://www.upwork.com/jobs/~01abc" }, /never bids/);
    no({ url: "https://boards.greenhouse.io/acme/jobs/1", applyUrl: "https://boards.greenhouse.io/acme/jobs/1", text: "Build our dashboard with React." }, /application form/);
    no({ postedAt: null }, /isn't known/);
    no({ postedAt: iso(Date.now() - 4 * DAY) }, /more than 72 hours ago/);
    no({ can: "check" }, /isn't clear that it's open to you/);
    no({ can: "no" }, /isn't open to you/);
    no({ sure: "low" }, /too little/);
    no({ score: 59 }, /under your 60/);
    no({ text: `${ASKS} work@client.example. Please include the word "pineapple" so we know you read this.` }, /something special/);
    no({ text: `${ASKS} work@client.example. Please record a short Loom video about yourself and send it.` }, /It asks for/);
    no({ text: `${ASKS} work@employer.example.` }, /blocked \(work\) domain/);
    no({ text: "Designers: send your portfolio to d@acme.example\nDevelopers: send your application to e@acme.example" }, /more than one address/);
  }));

test("by itself: what the AI made up is held, never sent", () =>
  at(con, async () => {
    use("personal");
    auto();
    post();
    ai.answer = () => ({ subject: "React dashboard", body: LETTER.replace("I would start", "I have 12 years of experience and delivered 40 projects for banks. I would start"), questions: [] });
    const w = await m.auto.workOn({ gapMs: () => 0 });
    assert.deepEqual([w.written, w.held, w.planned], [1, 1, 0]);
    const p = m.proposals.listProposals()[0];
    assert.match(p.held!, /12|40/);
    const again = await m.auto.workOn({ gapMs: () => 0 });
    assert.deepEqual([again.written, again.held, again.planned], [0, 0, 0], "not judged, nor written, a second time");
    assert.equal(smtp.got.length, 0);
  }));

test("waiting for your OK, and a trial run: nothing leaves", () =>
  at(con, async () => {
    use("personal");
    post();
    post();
    m.auto.saveAutomation({ mode: "review", start: 0, end: 24, weekdays: false });
    const r = await m.auto.workOn({ gapMs: () => 0 });
    assert.deepEqual([r.written, r.ready, r.planned], [2, 2, 0]);
    assert.equal(m.auto.waitingCounts().ready, 2);
    const edited = m.proposals.listProposals()[0];
    m.proposals.saveProposal(edited.id, { subject: edited.subject, body: `${edited.body}\nOne more line.` });
    assert.equal(m.auto.waitingCounts().ready, 1, "one you changed is yours to send");
    assert.deepEqual(await m.auto.approveReady(), { planned: 1, problem: null });
    assert.deepEqual(m.auto.waitingCounts(), { ready: 0, planned: 1, unsure: 0 });

    post();
    m.auto.saveAutomation({ mode: "dryrun", start: 0, end: 24, weekdays: false });
    const d = await m.auto.workOn({ gapMs: () => 0 });
    assert.deepEqual([d.written, d.trial, d.planned], [1, 1, 0]);
    const trial = m.list.listOutbox({ view: "trial", q: "", source: "", days: 0, page: 1 });
    assert.equal(trial.total, 1);
    assert.ok(trial.rows[0].dueAt && trial.rows[0].to && trial.rows[0].from === MINE);
    assert.equal(smtp.got.length, 0);
  }));

test("the day's numbers hold, and what's over waits for the next day", () =>
  at(con, async () => {
    use("personal");
    for (let i = 0; i < 4; i++) post();
    auto({ drafts: 3, sends: 2 });
    const w = await m.auto.workOn({ gapMs: () => 0 });
    assert.deepEqual([w.written, w.planned], [3, 3]);
    const days = (m.schema.freelanceDb().prepare("SELECT substr(due_at, 1, 10) AS d, COUNT(*) AS n FROM proposal_sends GROUP BY 1 ORDER BY 1").all() as { d: string; n: number }[]).map((x) => x.n);
    assert.ok(Math.max(...days) <= 2, JSON.stringify(days));
    assert.equal((await m.auto.workOn({ gapMs: () => 0 })).written, 0, "today's three are written");
  }));

test("the AI has no quota left: it rests, says why, and sends nothing", () =>
  at(con, async () => {
    use("personal");
    auto();
    post();
    ai.refuse = "day";
    const w = await m.auto.workOn({ gapMs: () => 0 });
    assert.equal(w.written, 0);
    assert.match(w.note!, /couldn't write/);
    assert.ok(m.work.resting());
    const asked = ai.asked.length;
    await m.auto.workOn({ gapMs: () => 0 });
    assert.equal(ai.asked.length, asked, "it isn't asked again while it rests");
  }));

test("stop here: nothing by itself, planned ones keep their place, your own press still sends", () =>
  at(con, async () => {
    use("personal");
    auto();
    post();
    await m.auto.workOn({ gapMs: () => 0 });
    const s = m.sends.sendFromRow(m.schema.freelanceDb().prepare("SELECT * FROM proposal_sends").get() as never);
    due(s.id);
    m.auto.stopWork(true);
    assert.match((await m.auto.workOn({ gapMs: () => 0 })).note!, /Stopped here/);
    assert.equal((await m.pass.workPass({ gapMs: () => 0, fresh: [con.workspace!.id] })).status, null, "the scheduled run doesn't open it");
    assert.equal(live(s.proposalId)!.state, "scheduled");
    assert.equal(smtp.got.length, 0);
    assert.equal((await m.outbox.sendNow(draft(post()))).did, "sent");
    m.auto.stopWork(false);
    assert.equal((await m.auto.workOn({ gapMs: () => 0 })).sent, 1);
  }));

test("a stop pressed while a run is at work is heard before the next email", () =>
  at(con, async () => {
    use("personal");
    const ids = [await m.outbox.approve(draft(post()), { when: "later" }), await m.outbox.approve(draft(post()), { when: "later" })];
    for (const s of ids) due(s.id);
    let sent = 0;
    const r = await m.outbox.sendDue({ ...anyHour, halted: () => sent > 0, gapMs: () => ((sent = smtp.got.length), 0) });
    assert.equal(r.sent, 1);
    assert.equal(smtp.got.length, 1);
    assert.equal(live(ids[1].proposalId)!.state, "scheduled");
  }));

test("the emergency stop: every account's automation, and planned emails come back", async () => {
  at(con, () => (use("personal"), post(), auto()));
  const co = at(jobs, () => {
    const t = iso(Date.now());
    const id = Number(m.db.db().prepare(`INSERT INTO companies ("key", name, best_score, created_at, updated_at) VALUES ('k3', 'Co', 80, ?, ?)`).run(t, t).lastInsertRowid);
    return Number(m.db.db().prepare("INSERT INTO drafts (company_id, to_email, subject, body, kind, status, provider, sent_at, created_at, updated_at) VALUES (?, 'f@planned.example', 's', 'b', 'first', 'scheduled', 'gmail', ?, ?, ?)").run(id, iso(Date.now() + 5 * HOUR), t, t).lastInsertRowid);
  });
  m.stop.stopForAll(true);
  assert.equal((await m.pass.workPass({ gapMs: () => 0, fresh: [con.workspace!.id] })).status, null);
  assert.match((await at(con, () => m.auto.workOn())).note!, /stopped by ColdDoor's owner/);
  assert.match(at(jobs, () => m.mailer.sendBlockers())[0], /stopped by ColdDoor's owner/);
  assert.match(await at(jobs, () => m.autopilot.runAutopilot(() => {})), /^Paused .*1 planned ones? taken back/);
  const back = at(jobs, () => m.db.db().prepare("SELECT status, sent_at FROM drafts WHERE id = ?").get(co)) as { status: string; sent_at: string | null };
  assert.deepEqual([back.status, back.sent_at], ["approved", null]);
  assert.equal(smtp.got.length, 0);
  m.stop.stopForAll(false);
  assert.equal(at(jobs, () => m.mailer.sendBlockers()).length, 0);
});

test("the scheduled run opens only workspaces with something to do", async () => {
  at(con, () => (use("personal"), post()));
  at(free, () => (use("personal"), post(), auto()));
  const lines: string[] = [];
  const r = await m.pass.workPass({ log: (l) => lines.push(l), gapMs: () => 0 });
  assert.equal(r.opened, 1);
  assert.equal(at(con, () => m.proposals.listProposals().length), 0);
  assert.doesNotMatch(lines.join("\n"), /Studio|Contracts|client-|React|@/, "the log is public: counts only");
  const later = await m.pass.workPass({ gapMs: () => 0 });
  assert.equal(later.status, null, "nothing due: nothing opened, nothing recorded");
});

test("sent before this was built: kept as sent, and counted", () =>
  at(free, () => {
    const c = m.schema.freelanceDb();
    const t = iso(Date.now() - 2 * HOUR);
    const old = (via: string | null, to: string | null) => c.prepare("INSERT INTO proposals (channel, to_email, subject, body, status, sent_via, created_at, updated_at, sent_at) VALUES (?, ?, 'Old', 'Text', 'sent', ?, ?, ?, ?)").run(to ? "email" : "link", to, via, t, t, t);
    old(`personal:${MINE}`, "a@before.example");
    old(null, "b@before.example");
    old(null, null);
    m.schema.putWorkSetting("freelance_schema", "4");
    (m.tenant.tenantBag() as { __flFreelanceReady?: boolean }).__flFreelanceReady = false;
    const states = (m.schema.freelanceDb().prepare("SELECT state FROM proposal_sends ORDER BY id").all() as { state: string }[]).map((r) => r.state);
    assert.deepEqual(states, ["accepted", "manual", "manual"]);
    assert.equal((m.accounts.homeDb().prepare("SELECT COUNT(*) AS n FROM mailbox_sends").get() as { n: number }).n, 1, "the one ColdDoor sent counts for that mailbox");
    m.schema.putWorkSetting("freelance_schema", "4");
    (m.tenant.tenantBag() as { __flFreelanceReady?: boolean }).__flFreelanceReady = false;
    assert.equal((m.schema.freelanceDb().prepare("SELECT COUNT(*) AS n FROM proposal_sends").get() as { n: number }).n, 3, "run again: nothing twice");
  }));

test("the Outbox finds things again", () =>
  at(con, async () => {
    use("personal");
    const id = draft(post({ client: "100% Real_Co", title: "Dashboard for a clinic" }));
    await m.outbox.sendNow(id);
    m.proposals.markProposalSent(draft(post({ text: "Apply on our page.", client: "Page Co" })));
    const f = { view: "all" as const, q: "", source: "", days: 0, page: 1 };
    const all = m.list.listOutbox(f);
    assert.deepEqual([all.total, all.counts.sent, all.counts.yours, all.counts.trial], [2, 1, 1, 0]);
    assert.deepEqual(m.list.listOutbox({ ...f, q: "100% real_" }).rows.map((r) => r.proposalId), [id]);
    assert.equal(m.list.listOutbox({ ...f, q: "clinic" }).total, 1);
    assert.equal(m.list.listOutbox({ ...f, q: "%" }).total, 1, "a sign is only a sign");
    assert.equal(m.list.listOutbox({ ...f, source: "hn" }).total, 0);
    assert.equal(m.list.listOutbox({ ...f, view: "yours", days: 7 }).rows[0].client, "Page Co");
  }));
