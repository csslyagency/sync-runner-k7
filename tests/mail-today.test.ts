import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { Tenant } from "../lib/tenant";
import { HOUR, iso, madeUpPerson, standInForNext, throwawayAccounts } from "./helpers";
import { MailboxStandIn } from "./mail-standins";

/**
 * "26 of 50 today", when three emails had gone out since midnight (30 Dec 2026): the day is the person's own,
 * only what really went out counts, once, and Gmail's Sent mail has the last word. Also what one page says
 * about résumés, every page says; and what a form is given about a person.
 */

throwawayAccounts();
standInForNext();
const ME = "me.sender@example.test";
const box = new MailboxStandIn();
let me: Tenant;
const m = {} as {
  db: typeof import("../lib/db"); tenant: typeof import("../lib/tenant"); settings: typeof import("../lib/settings"); mailer: typeof import("../lib/mailer"); today: typeof import("../lib/mail-today"); day: typeof import("../lib/day");
  tally: typeof import("../lib/sent-tally"); imap: typeof import("../lib/gmail-imap"); secrets: typeof import("../lib/secrets"); profile: typeof import("../lib/profile"); resumes: typeof import("../lib/resumes-here"); files: typeof import("../lib/files");
  versions: typeof import("../lib/resume-versions"); ext: typeof import("../lib/extension"); personal: typeof import("../lib/personal"); resume: typeof import("../lib/resume"); answers: typeof import("../lib/form-answers"); ledger: typeof import("../lib/mailbox-ledger"); home: typeof import("../lib/accounts"); tailored: typeof import("../lib/tailored");
};
before(async () => {
  await box.start();
  Object.assign(process.env, { GMAIL_IMAP_HOST: "127.0.0.1", GMAIL_IMAP_PORT: String(box.port) });
  const accounts = await import("../lib/accounts");
  me = accounts.tenantOf(await madeUpPerson("today@example.test"));
  Object.assign(m, {
    db: await import("../lib/db"), tenant: await import("../lib/tenant"), settings: await import("../lib/settings"), mailer: await import("../lib/mailer"), today: await import("../lib/mail-today"), day: await import("../lib/day"),
    tally: await import("../lib/sent-tally"), imap: await import("../lib/gmail-imap"), secrets: await import("../lib/secrets"), profile: await import("../lib/profile"), resumes: await import("../lib/resumes-here"), files: await import("../lib/files"),
    versions: await import("../lib/resume-versions"), ext: await import("../lib/extension"), personal: await import("../lib/personal"), resume: await import("../lib/resume"), answers: await import("../lib/form-answers"), ledger: await import("../lib/mailbox-ledger"), home: accounts, tailored: await import("../lib/tailored"),
  });
});
after(() => box.stop());
const here = <T>(fn: () => T): T => m.tenant.runAs(me, fn);
beforeEach(() => {
  box.mails = [];
  m.home.homeDb().exec("DELETE FROM mailbox_sends");
  here(() => {
    for (const t of ["drafts", "companies", "files"]) m.db.db().exec(`DELETE FROM ${t}`);
    for (const k of ["gmail_tally", "resume_versions", "personal_details", "resume_json", "resume_filename", "tailoring"]) m.settings.deleteSetting(k);
    m.settings.putSetting("gmail_address", ME);
    m.secrets.setSecret("gmail_app_password", "abcd efgh ijkl mnop");
    m.settings.saveSettings({ send_via: "gmail", daily_cap: 50, warmup: false, resume_path: "" });
    m.settings.putSetting("opportunity_prefs", JSON.stringify({ zone: "Asia/Kolkata" }));
    (m.tenant.tenantBag as () => Record<string, unknown>)().__flZone = undefined;
  });
});

/** 30 December, 13:00 in India. */
const NOW = Date.parse("2026-12-30T07:30:00Z");
const MIDNIGHT = Date.parse("2026-12-29T18:30:00Z");
let n = 0;
function email(o: { at: number; status?: string; delivery?: string | null; id?: string | null; to?: string; updated?: number; provider?: string }): number {
  const c = m.db.db();
  const t = iso(o.updated ?? o.at);
  const co = Number(c.prepare(`INSERT INTO companies ("key", name, created_at, updated_at) VALUES (?, 'Co', ?, ?)`).run(`k${++n}`, t, t).lastInsertRowid);
  return Number(
    c.prepare("INSERT INTO drafts (company_id, to_email, subject, body, kind, status, provider, sent_at, message_id, delivery, created_at, updated_at) VALUES (?, ?, 's', 'b', 'first', ?, ?, ?, ?, ?, ?, ?)")
      .run(co, o.to ?? `p${n}@co.example`, o.status ?? "sent", o.provider ?? "gmail", iso(o.at), o.id === undefined ? `<m${n}@example.test>` : o.id, o.delivery ?? null, t, t).lastInsertRowid,
  );
}

test("a day begins at your own midnight, also where the clocks change", () => {
  const { dayStart, dayEnd, dayKey } = m.day;
  assert.equal(dayStart(NOW, "Asia/Kolkata"), MIDNIGHT);
  assert.equal(dayKey(MIDNIGHT, "Asia/Kolkata"), "2026-12-30");
  assert.equal(dayKey(MIDNIGHT - 1, "Asia/Kolkata"), "2026-12-29");
  for (const [day, hours] of [["2026-03-29", 23], ["2026-10-25", 25], ["2026-06-01", 24]] as const) {
    const s = dayStart(Date.parse(`${day}T12:00:00Z`), "Europe/London");
    assert.equal((dayEnd(s, "Europe/London") - s) / HOUR, hours, day);
    assert.equal(dayKey(s, "Europe/London"), day);
  }
  // from Preferences, else the place on the Profile, else UTC
  here(() => {
    assert.equal(m.day.myZone(), "Asia/Kolkata");
    m.settings.deleteSetting("opportunity_prefs");
    m.profile.saveProfile({ location: "Bengaluru, India" } as never);
    (m.tenant.tenantBag as () => Record<string, unknown>)().__flZone = undefined;
    assert.equal(m.day.myZone(), "Asia/Kolkata");
  });
});

test("three since midnight and 23 last night: 3 of 50, not 26", () =>
  here(() => {
    for (let i = 0; i < 23; i++) email({ at: MIDNIGHT - (i + 1) * 10 * 60_000 });
    for (let i = 0; i < 3; i++) email({ at: MIDNIGHT + (i + 1) * HOUR });
    const a = m.mailer.dailyAllowance(NOW);
    assert.deepEqual([a.used, a.cap, a.left, a.last24, a.most24], [3, 50, 47, 26, 100]);
    assert.deepEqual(m.mailer.dailyAllowance(NOW), a, "looking again changes nothing");
    assert.equal(m.mailer.dailyAllowance(MIDNIGHT + 24 * HOUR + 60_000).used, 0, "and it starts again at the next midnight");
  }));

test("only what went out counts, once; everything else has a number of its own", () =>
  here(() => {
    email({ at: MIDNIGHT + HOUR });
    email({ at: MIDNIGHT + 2 * HOUR, id: "<same@example.test>" });
    email({ at: MIDNIGHT + 2 * HOUR, id: "<same@example.test>" }); // the same email written down twice
    email({ at: MIDNIGHT + 3 * HOUR, status: "failed", delivery: "bounced" }); // it left, then came back
    email({ at: MIDNIGHT + 3 * HOUR, status: "failed" }); // refused
    email({ at: MIDNIGHT + 3 * HOUR, status: "draft" });
    email({ at: MIDNIGHT + 3 * HOUR, status: "approved" });
    email({ at: NOW - HOUR, status: "scheduled" }); // its time has come, and nobody has said it went
    email({ at: NOW + HOUR, status: "scheduled" });
    email({ at: NOW + 30 * HOUR, status: "scheduled" });
    const t = m.today.mailToday(NOW);
    assert.deepEqual([t.used, t.pending, t.scheduled, t.retrying, t.failed, t.waiting, t.left], [3, 1, 2, 1, 2, 1, 46]);
    assert.equal(t.zone, "Kolkata");
  }));

test("client work from the same Gmail counts once it went; Gmail's 24 hours still hold", () =>
  here(() => {
    const work = (ref: string, at: number, state: "sent" | "planned") => m.ledger.noteMailboxSend(ref, { from: ME, to: `${ref}@x.example`, at: iso(at), state });
    work("w1:1", MIDNIGHT + HOUR, "sent");
    work("w1:2", MIDNIGHT + HOUR, "planned");
    work("w1:3", MIDNIGHT - HOUR, "sent");
    let a = m.mailer.dailyAllowance(NOW);
    assert.deepEqual([a.used, a.elsewhere, a.waiting, a.left], [1, 1, 1, 48]);
    for (let i = 0; i < 90; i++) email({ at: MIDNIGHT - HOUR - i * 60_000 });
    a = m.mailer.dailyAllowance(NOW);
    assert.deepEqual([a.used, a.last24, a.left], [1, 93, 7], "never more than 100 from one Gmail in any 24 hours");
  }));

test("Gmail's Sent mail has the last word on today", async () => {
  const at = MIDNIGHT + HOUR;
  const [there, renamed, gone, fresh] = here(() => [email({ at, id: "<a@example.test>" }), email({ at, id: "<b@example.test>", to: "renamed@co.example" }), email({ at, id: "<c@example.test>" }), email({ at: NOW - 60_000, id: "<d@example.test>" })]);
  const add = (o: { to: string; messageId: string; at: number; sent?: boolean }) => box.add({ from: ME, subject: "s", text: "t", sent: true, ...o, at: iso(o.at) });
  add({ to: "x@co.example", messageId: "<a@example.test>", at });
  add({ to: "renamed@co.example", messageId: "<other@mail.gmail.com>", at });
  add({ to: "friend@example.org", messageId: "<mine@example.org>", at }); // you wrote it yourself
  add({ to: "old@example.org", messageId: "<old@example.org>", at: MIDNIGHT - HOUR });
  const tally = await here(() => m.imap.withGmail(async (c) => {
    const lock = await c.getMailboxLock(await m.imap.allMail(c), { readOnly: true });
    try {
      return await m.tally.tallyIn(c, NOW);
    } finally {
      lock.release();
    }
  }));
  assert.deepEqual([tally.inGmail, tally.mine, tally.missing], [3, 2, [gone]], "one minute old isn't missing yet");
  here(() => {
    const t = m.today.mailToday(NOW);
    assert.deepEqual([t.used, t.waiting, t.gmail?.inGmail], [3, 1, 3], "the one Gmail doesn't have isn't counted as sent, and keeps its place in the limit");
    assert.equal(m.tally.tallyToday(NOW + 24 * HOUR), null, "yesterday's answer says nothing about today");
    for (const id of [there, renamed, gone, fresh]) assert.equal((m.db.db().prepare("SELECT status FROM drafts WHERE id = ?").get(id) as { status: string }).status, "sent", "no email is changed by being counted");
  });
});

const PDF = Buffer.from("%PDF-1.4\nmade up\n%%EOF");
test("résumés: the same answer everywhere, also with versions only, and a broken file isn't one", async () => {
  const setup = await import("../lib/onboarding");
  here(() => {
    assert.match(m.resumes.sayResumes(), /^No resume yet/);
    for (const v of ["fullstack", "frontend", "ai", "backend"] as const) m.versions.saveResumeVersion(v, PDF, `${v}.pdf`, 1);
    assert.equal(m.resumes.sayResumes(), "4 resumes: Full-stack, Frontend, AI and Backend.");
    // …without a main one, nothing says there's none
    assert.equal(setup.setupSteps().find((s) => s.key === "resume")?.done, true);
    assert.equal(m.versions.attachmentPlan({ id: 1, job_id: null, company_id: 1, resume_path: null, resume_variant: "default" }).ref, "db:resume/versions/fullstack.pdf");
    m.settings.saveSettings({ resume_path: m.files.putFile("resume/main.pdf", PDF) });
    assert.equal(m.resumes.heldResumes().length, 5);
    assert.deepEqual(m.tailored.bases().map((b) => b.id), ["main", "fullstack", "frontend", "ai", "backend"]);
    m.db.db().prepare("DELETE FROM files WHERE name = 'resume/versions/ai.pdf'").run();
    m.files.putFile("resume/versions/backend.pdf", Buffer.from("not a pdf"));
    assert.equal(m.resumes.sayResumes(), "3 resumes: Main, Full-stack and Frontend. AI and Backend can't be read any more: upload them again.");
    assert.deepEqual(m.tailored.bases().map((b) => b.id), ["main", "fullstack", "frontend"], "a tailored one never starts from a file that isn't there");
  });
});

test("personal details go to the form and to nobody else; schools and jobs come as they're written", () =>
  here(() => {
    assert.match(m.personal.savePersonal({ date_of_birth: "2030-01-01" }) ?? "", /can't be right/);
    assert.match(m.personal.savePersonal({ date_of_birth: "2000-02-31" }) ?? "", /can't be right/);
    assert.equal(m.personal.savePersonal({ date_of_birth: "2000-08-05", gender: "Female", address: "12 Sample Street", postal_code: "560001" }), null);
    m.resume.saveResume(JSON.stringify({
      name: "Asha Example", headlines: { fullstack: "Dev" }, summaries: { fullstack: "Dev" },
      experience: [{ org: "Beta Co", title: "Intern", dates: "Jul 2022 – Dec 2022" }, { org: "Acme", title: "Developer", dates: "Jan 2023 – Present", bullets: ["Built it."] }],
      education: [{ school: "Example School", dates: "2018", degree: "Class XII" }, { school: "Sample Institute", dates: "Aug 2018 – 2022", degree: "B.Tech in Computer Science" }],
    }));
    const v = m.ext.fillValues();
    assert.deepEqual([v.date_of_birth, v.gender, v.address, v.postal_code], ["2000-08-05", "Female", "12 Sample Street", "560001"]);
    assert.deepEqual(v.education![0], { school: "Sample Institute", degree: "B.Tech", major: "Computer Science", from: { year: 2018, month: 8 }, to: { year: 2022, month: null } }, "a month that isn't written isn't made up");
    assert.deepEqual(v.education![1].to, { year: 2018, month: null });
    assert.deepEqual(v.work!.map((w) => [w.company, w.current]), [["Acme", true], ["Beta Co", false]]);
    const told = [...m.answers.candidateFacts(null)].join("\n") + m.answers.forJob(null).contact;
    for (const secret of ["2000-08-05", "Female", "12 Sample Street", "560001"]) assert.ok(!told.includes(secret), `${secret} is never given to an AI`);
  }));
