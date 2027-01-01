import assert from "node:assert/strict";
import { before, test } from "node:test";
import { HOUR, iso, madeUpPerson, throwawayAccounts } from "./helpers";

/** Whom an email greets (1 January 2027: one began "Hi Ceo,", read out of an address; another "Hi <company> Ltd. Company No. 12… team,"). */
throwawayAccounts();
let t: typeof import("../lib/text");
before(async () => void (t = await import("../lib/text")));

test("a person by their first name, a company as people say it, and nobody by what isn't a name", () => {
  for (const [person, company, want] of [
    ["Asha Rao", "Fern Studio", "Asha"],
    ["Ceo", "Fern Studio", "Fern Studio team"],
    ["Founders", "Fern Studio", "Fern Studio team"],
    ["Hr Team", "Fern Studio", "Fern Studio team"],
    ["somebody (HN)", "Fern Studio", "Fern Studio team"],
    ["Team inbox", "Fern Studio", "Fern Studio team"],
    ["Ceola Banks", "Fern Studio", "Ceola"],
    ["Dev Patel", "Fern Studio", "Fern Studio team"], // a name as well, but an address says "dev" far more often: the team is never wrong
    [null, "Oakline Ltd. Company No. 12345678", "Oakline team"],
    [null, "Oakline Technologies Pvt. Ltd.", "Oakline Technologies team"],
    [null, "Oakline (YC W24)", "Oakline team"],
    [null, "Company Nord", "Company Nord team"],
    [null, "Audio/Video Collaboration company", "there"],
  ] as const)
    assert.equal(t.greetingName(person, company), want, `${person} at ${company}`);
  assert.equal(t.wrongGreeting("Hi Ceo,\n\nSaw your post"), "Ceo");
  for (const fine of ["Hi Asha,\n\nSaw", "Hi there,\n\n", "Hi Fern Studio team,\n\n", "Hi team,\n", "Saw your post, hi", "Hello Ceola,"]) assert.equal(t.wrongGreeting(fine), null, fine);
});

test("one that was approved all the same is held back, with the reason; once you've looked and approve it again, it goes", async () => {
  const { runAs } = await import("../lib/tenant");
  const { tenantOf } = await import("../lib/accounts");
  const { db } = await import("../lib/db");
  const { holdStaleEmails } = await import("../lib/freshness");
  const me = tenantOf(await madeUpPerson("greets@example.test"));
  runAs(me, () => {
    const c = db();
    const at = iso(Date.now() - HOUR);
    const mail = (key: string, body: string) => {
      const co = Number(c.prepare(`INSERT INTO companies ("key", name, created_at, updated_at) VALUES (?, ?, ?, ?)`).run(key, key, at, at).lastInsertRowid);
      const job = Number(c.prepare("INSERT INTO jobs (company_id, source, source_id, title, verdict, rule_score, url, posted_at, created_at) VALUES (?, 'greenhouse', ?, 'Engineer', 'fit', 80, 'https://example.test/1', ?, ?)").run(co, key, at, at).lastInsertRowid);
      return Number(c.prepare("INSERT INTO drafts (company_id, job_id, kind, status, approved_by, to_email, subject, body, created_at, updated_at) VALUES (?, ?, 'first', 'approved', 'you', ?, 'Hi', ?, ?, ?)").run(co, job, `${key}@example.test`, body, at, at).lastInsertRowid);
    };
    const wrong = mail("one", "Hi Ceo,\n\nSaw your post.");
    const right = mail("two", "Hi Asha,\n\nSaw your post.");
    const state = (id: number) => c.prepare("SELECT status, error FROM drafts WHERE id = ?").get(id) as { status: string; error: string | null };
    assert.equal(holdStaleEmails(), 1);
    assert.equal(state(right).status, "approved");
    assert.equal(state(wrong).status, "draft");
    assert.match(state(wrong).error ?? "", /it greets “Ceo”, which isn't anybody's name\. Put the right name there, then approve it again/);
    c.prepare("UPDATE drafts SET status = 'approved', error = NULL WHERE id = ?").run(wrong);
    assert.equal(holdStaleEmails(), 0, "you looked");
  });
});
