import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Tenant } from "../lib/tenant";
import { DAY, HOUR, iso, listing, madeUpPerson, throwawayAccounts } from "./helpers";

/** What the Numbers page, the Dashboard's sources and the Outbox's search count and find. Made-up people and listings. */

throwawayAccounts();

let jobs: Tenant;
let work: Tenant;
let runAs: typeof import("../lib/tenant").runAs;
let tenantBag: typeof import("../lib/tenant").tenantBag;
let db: typeof import("../lib/db").db;
let store: typeof import("../lib/freelance/store");
let schema: typeof import("../lib/freelance/schema");
let numbers: typeof import("../lib/freelance/numbers");
const inWork = <T>(f: () => T): T => runAs(work, f);
const now = Date.now();
const some = (source: string, n: number, daysAgo: number) => Array.from({ length: n }, (_, i) => listing({ source, externalId: `${source}-${daysAgo}-${i}`, title: `React developer ${source} ${daysAgo} ${i}`, client: `Client ${source}${daysAgo}${i}`, postedAt: iso(now - daysAgo * DAY - HOUR) }));
const idOf = (external: string) => Number((db().prepare("SELECT id FROM opportunities WHERE external_id = ?").get(external) as { id: number }).id);

before(async () => {
  const me = await madeUpPerson("numbers@example.test");
  const { tenantOf } = await import("../lib/accounts");
  const { createFreelanceWorkspace, tenantIn } = await import("../lib/workspaces");
  jobs = tenantOf(me);
  work = tenantIn(me, await createFreelanceWorkspace(me.id, { name: "Contracts", mode: "contractor" }));
  ({ runAs, tenantBag } = await import("../lib/tenant"));
  ({ db } = await import("../lib/db"));
  store = await import("../lib/freelance/store");
  schema = await import("../lib/freelance/schema");
  numbers = await import("../lib/freelance/numbers");
});

/** One that went out `daysAgo`, about a listing or about none. */
function sent(opportunity: number | null, daysAgo: number, more: { state?: string; answered?: boolean } = {}): void {
  const at = iso(now - daysAgo * DAY);
  const c = schema.freelanceDb();
  const p = c.prepare("INSERT INTO proposals (opportunity_id, channel, subject, body, status, created_at, updated_at) VALUES (?, 'email', 'Hello', 'Made up.', 'sent', ?, ?)").run(opportunity, at, at);
  c.prepare("INSERT INTO proposal_sends (proposal_id, opportunity_id, channel, state, subject, body, sent_at, replied_at, created_at, updated_at) VALUES (?, ?, 'email', ?, 'Hello', 'Made up.', ?, ?, ?, ?)").run(
    Number(p.lastInsertRowid),
    opportunity,
    more.state ?? "accepted",
    at,
    more.answered ? iso(now - (daysAgo - 1) * DAY) : null,
    at,
    at,
  );
}

test("what came in is counted as it arrives: once each, and still after the listings themselves are gone", () => {
  inWork(() => {
    schema.freelanceDb();
    schema.putWorkSetting("arrivals_since", iso(now - 90 * DAY)); // as if this workspace were three months old
    store.takeFound(some("jobicy", 6, 80), now - 80 * DAY);
    store.takeFound(some("wwr", 4, 10), now - 10 * DAY);
    store.takeFound([...some("wwr", 4, 10), ...some("jobicy", 3, 0)], now); // the four again: nothing new. The six old ones are tidied away
    assert.equal((db().prepare("SELECT COUNT(*) AS n FROM opportunities").get() as { n: number }).n, 7);
    assert.equal(numbers.workNumbers(30).steps.found, 7);
    assert.equal(numbers.workNumbers(90).steps.found, 13);
    const by = Object.fromEntries(numbers.workNumbers(90).sources.map((s) => [s.source, [s.found, s.look]]));
    assert.deepEqual(by, { jobicy: [9, 3], wwr: [4, 4] });
    store.addListing({ ...listing({ url: "https://example.test/by-hand", title: "Found it myself" }) }, "contract");
    store.addListing({ ...listing({ url: "https://example.test/by-hand", title: "Found it myself" }) }, "contract");
    const mine = numbers.workNumbers(30).sources.find((s) => s.source === store.BY_HAND);
    assert.deepEqual([mine?.found, mine?.kept, mine?.look], [1, 1, 0]);
  });
});

test("how old the open listings are: each in one group, and together what the menu says is waiting", () => {
  inWork(() => {
    store.takeFound([listing({ externalId: "two", title: "React developer, two days", client: "A", postedAt: iso(now - 2 * DAY) }), listing({ externalId: "five", title: "React developer, five days", client: "B", postedAt: iso(now - 5 * DAY) }), listing({ externalId: "old", title: "React developer, three weeks", client: "C", postedAt: iso(now - 20 * DAY) }), listing({ externalId: "none", title: "React developer, undated", client: "D", postedAt: null })], now);
    const n = numbers.workNumbers(30, now);
    assert.deepEqual(Object.fromEntries(n.ages.map((a) => [a.id, a.n])), { "1": 3, "3": 1, "7": 1, "14": 4, old: 1, none: 1 });
    assert.equal(n.look, store.toLookAt().count);
    store.setOpportunityStatus(idOf("two"), "dismissed");
    assert.equal(numbers.workNumbers(30, now).look, n.look - 1);
  });
});

test("from listing to client: each listing once, a later step never bigger, trial runs and failures nowhere", () => {
  inWork(() => {
    const [a, b, c, d] = ["wwr-10-0", "wwr-10-1", "wwr-10-2", "wwr-10-3"].map(idOf);
    store.setOpportunityStatus(a, "saved");
    sent(b, 8, { answered: true });
    sent(b, 6); // a second one about the same listing
    sent(c, 7);
    sent(d, 7, { state: "dryrun" });
    sent(null, 5, { answered: true }); // no listing
    sent(null, 60);
    const t = iso(now);
    schema.freelanceDb().prepare("INSERT INTO clients (name, stage, opportunity_id, confirmed_value, currency, created_at, updated_at, stage_at) VALUES ('Client C', 'won', ?, 900, 'USD', ?, ?, ?)").run(c, t, t, t);
    const n = numbers.workNumbers(30);
    const { found, ...rest } = n.steps;
    // kept: the one by hand, a, and the three written about. Won means answered, also when the answer isn't recorded
    assert.deepEqual(rest, { kept: 5, written: 3, sent: 2, answered: 2, won: 1 });
    assert.ok(found >= rest.kept && rest.kept >= rest.written && rest.written >= rest.sent && rest.sent >= rest.answered && rest.answered >= rest.won);
    assert.deepEqual([n.sent, n.answered, n.went.length], [4, 2, 4]);
    assert.equal(numbers.workNumbers(90).sent, 5);
    const none = n.sources.find((s) => s.source === "");
    assert.deepEqual([none?.sent, none?.answered], [1, 1]);
    assert.equal(n.sources.reduce((x, s) => x + s.sent, 0), n.sent);
    assert.deepEqual([n.clients.byStage.won, n.clients.confirmed], [1, { USD: 900 }]);
  });
});

test("a workspace from before the counting: the listings still here are counted, and the page says since when it's exact", () => {
  inWork(() => {
    assert.equal(numbers.workNumbers(30).exactFrom, null); // counted from its first day
    const c = schema.freelanceDb();
    c.exec("DROP TABLE arrivals");
    c.exec("DELETE FROM settings WHERE key = 'arrivals_since'");
    schema.putWorkSetting("freelance_schema", "7");
  });
  inWork(() => {
    delete tenantBag<Record<string, unknown>>().__flFreelanceReady; // as a new process would find it
    const here = (db().prepare("SELECT COUNT(*) AS n FROM opportunities").get() as { n: number }).n;
    const n = numbers.workNumbers(30);
    assert.equal(n.steps.found, here);
    assert.equal(n.exactFrom, iso(Date.now()).slice(0, 10));
    store.takeFound(some("jobicy", 2, 1), Date.now());
    assert.equal(numbers.workNumbers(30).steps.found, here + 2);
  });
});

test("the Outbox finds a company, a person, an address or a subject, letter for letter", async () => {
  const { outbox, outboxIds } = await import("../lib/queries");
  runAs(jobs, () => {
    const c = db();
    const t = iso(now);
    const add = (company: string, person: string, email: string, subject: string, status = "draft") => {
      c.prepare("INSERT INTO companies (key, name, created_at, updated_at) VALUES (?, ?, ?, ?)").run(company.toLowerCase(), company, t, t);
      const co = (c.prepare("SELECT id FROM companies WHERE key = ?").get(company.toLowerCase()) as { id: number }).id;
      c.prepare("INSERT INTO drafts (company_id, kind, subject, body, status, to_name, to_email, created_at, updated_at) VALUES (?, 'first', ?, 'Made up.', ?, ?, ?, ?, ?)").run(co, subject, status, person, email, t, t);
    };
    add("Fern Robotics", "Asha Example", "asha@fern.example", "Backend role");
    add("Kelp_Works", "Ravi Example", "ravi@kelp.example", "100% remote work");
    add("Kelpaworks", "Mina Example", "mina@other.example", "Hello");
    add("Fern Bakery", "Lee Example", "lee@bakery.example", "Hello", "sent");
    const find = (q: string) => outbox("drafts", [], 40, q).map((d) => d.company_name).sort();
    assert.deepEqual(find("fern"), ["Fern Robotics"]); // the sent one is on its own tab
    assert.deepEqual(find("RAVI"), ["Kelp_Works"]);
    assert.deepEqual(find("mina@other"), ["Kelpaworks"]);
    assert.deepEqual(find("kelp_"), ["Kelp_Works"]); // not a pattern
    assert.deepEqual(find("100%"), ["Kelp_Works"]);
    assert.deepEqual(find("'; DROP"), []);
    assert.equal(find("").length, 3);
    assert.deepEqual([outboxIds("drafts", [], "example").total, outboxIds("drafts", [], "example").ids.length, outboxIds("drafts", []).total], [3, 3, 3]);
  });
});

test("the Dashboard's sources say how many companies were written to because of them, and how many answered", async () => {
  const { pipelineStats } = await import("../lib/pipeline-stats");
  runAs(jobs, () => {
    const c = db();
    const t = iso(now - HOUR);
    const ids = (c.prepare("SELECT id FROM companies ORDER BY id").all() as { id: number }[]).map((r) => r.id);
    const job = (company: number, source: string, n: number) => {
      c.prepare("INSERT INTO jobs (company_id, source, source_id, title, text, url, created_at, posted_at, last_seen_at) VALUES (?, ?, ?, 'Backend Engineer', 'Made up.', 'https://example.test/j', ?, ?, ?)").run(company, source, `s-${n}`, t, t, t);
      return Number((c.prepare("SELECT id FROM jobs WHERE source_id = ?").get(`s-${n}`) as { id: number }).id);
    };
    const wrote = (company: number, jobId: number, day: number, reply: string | null, note: string | null = null) =>
      c.prepare("INSERT INTO drafts (company_id, job_id, kind, subject, body, status, sent_at, reply_at, reply_note, created_at, updated_at) VALUES (?, ?, 'first', 'Hi', 'Made up.', 'sent', ?, ?, ?, ?, ?)").run(company, jobId, iso(now - day * DAY), reply, note, t, t);
    wrote(ids[0], job(ids[0], "greenhouse", 1), 3, t);
    wrote(ids[1], job(ids[1], "greenhouse", 2), 4, null);
    wrote(ids[2], job(ids[2], "lever", 3), 5, null);
    wrote(ids[3], job(ids[3], "lever", 4), 50, t); // too long ago
    const by = Object.fromEntries(pipelineStats().sources.map((s) => [s.source, [s.open, s.written, s.replied]]));
    assert.deepEqual(by, { greenhouse: [2, 2, 1], lever: [2, 1, 0] });
  });
});
