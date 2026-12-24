import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Attempt, Result, Traits } from "../lib/relevance/learning";
import type { Tenant } from "../lib/tenant";
import { DAY, HOUR, iso, listing, madeUpPerson, standInForNext, throwawayAccounts } from "./helpers";

/** What somebody's own results show: only clear differences, a few points at most, and never whom a listing is for. */

throwawayAccounts();
standInForNext();
let L: typeof import("../lib/relevance/learning");
let runAs: typeof import("../lib/tenant").runAs;
let db: typeof import("../lib/db").db;
before(async () => {
  L = await import("../lib/relevance/learning");
  ({ runAs } = await import("../lib/tenant"));
  ({ db } = await import("../lib/db"));
});

const tries = (n: number, good: number, traits: Traits, o: Partial<Attempt> = {}): Attempt[] => Array.from({ length: n }, (_, i) => ({ at: iso(Date.now() - 40 * DAY), result: (i < good ? "good" : "none") as Result, traits, ...o }));
const HN = { source: ["hn"] };
const BOARD = { source: ["himalayas"] };

test("the intervals are the textbook's", () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.0005, `${a} is not ${b}`);
  const [a, b] = L.wilson(5, 10);
  near(a, 0.2366), near(b, 0.7634);
  near(L.wilson(0, 10)[1], 0.2775);
  // Newcombe's own example (56/70 against 48/80): 0.0524 to 0.3339
  const [c, d] = L.difference({ good: 56, n: 70 }, { good: 48, n: 80 });
  near(c, 0.0524), near(d, 0.3339);
});

test("few tries say nothing, however good they look; many tries with a clear difference do", () => {
  const kind = (xs: Attempt[], v = "hn") => L.compareKinds(xs).find((k) => k.trait === "source" && k.value === v)!;
  assert.equal(kind([...tries(3, 3, HN), ...tries(100, 2, BOARD)]).than, "few", "3 of 3 is luck as far as anybody can tell");
  assert.equal(kind([...tries(100, 10, HN), ...tries(5, 0, BOARD)]).than, "few", "nothing to compare with");
  assert.equal(kind([...tries(40, 2, HN), ...tries(40, 2, BOARD)]).than, "few", "too few good answers altogether");
  assert.equal(kind([...tries(40, 5, HN), ...tries(60, 5, BOARD)]).than, "", "12% against 8%: no difference anybody could be sure of");
  assert.equal(kind([...tries(40, 16, HN), ...tries(200, 8, BOARD)]).than, "more");
  assert.equal(kind([...tries(40, 16, HN), ...tries(200, 8, BOARD)], "himalayas").than, "fewer");
  // what isn't over yet counts for nobody
  const waiting = tries(100, 0, HN).map((a) => ({ ...a, result: "waiting" as const }));
  assert.equal(kind([...waiting, ...tries(25, 10, HN), ...tries(100, 4, BOARD)]).n, 25);
});

test("chance alone hardly ever teaches anything", () => {
  let seed = 7;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  let wrong = 0;
  for (let run = 0; run < 200; run++) {
    // 240 tries over five sources, four roles, three ways to apply and four ages, all with the same one in eight
    const xs: Attempt[] = Array.from({ length: 240 }, () => ({ at: iso(0), result: random() < 0.125 ? "good" : "none", traits: { source: [`s${Math.floor(random() * 5)}`], role: [`r${Math.floor(random() * 4)}`], via: [`v${Math.floor(random() * 3)}`], age: [`a${Math.floor(random() * 4)}`] } }));
    if (L.learnFrom(xs).lessons.length) wrong++;
  }
  assert.ok(wrong <= 10, `${wrong} of 200 runs learned something from nothing`);
});

test("a lesson moves a fit by a few points and says why; who it's for stays as it was", async () => {
  const { judge } = await import("../lib/relevance/judge");
  const { readPost } = await import("../lib/relevance/read");
  const { regularSeeker } = await import("../lib/relevance/seeker");
  const { NO_PREFS } = await import("../lib/relevance/prefs");
  const { DEFAULT_PREFERENCES } = await import("../lib/profile");
  const { NO_WISHES } = await import("../lib/wishes");
  const learned = L.learnFrom([...tries(40, 20, HN), ...tries(300, 6, BOARD)], new Date(), (id) => (id === "hn" ? "Hacker News" : id));
  assert.deepEqual([learned.n, learned.good], [340, 26]);
  assert.match(learned.lessons.find((l) => l.value === "hn")!.say, /^Hacker News: 20 of 40 brought you a good answer, against 6 of 300 others$/);
  assert.ok(learned.lessons.every((l) => Math.abs(l.points) <= 3 && l.points !== 0));
  const me = (learn: boolean, least: number | null = null) => regularSeeker({ profile: { headline: "", location: "Pune, India", analysis: null, preferences: { ...DEFAULT_PREFERENCES, skills: ["React"], wishes: { ...NO_WISHES, titles: ["Software engineer"] } } } as never, prefs: { ...NO_PREFS, learn, least }, learned });
  const see = (title: string, text: string, who = me(true), source = "hn") => judge({ title, company: "Acme", source, reading: readPost({ title, text, location: "" }), postedAt: iso(Date.now() - HOUR), channel: "link" }, who);
  const WORLD = "Work from anywhere in the world. React code.";
  const plain = see("Software Engineer", WORLD, me(false));
  const with_ = see("Software Engineer", WORLD);
  assert.equal(with_.score - plain.score, 3);
  assert.equal(plain.parts.some((p) => p.id === "learned"), false, "switched off, it counts for nothing");
  assert.equal(see("Software Engineer", WORLD, me(true), "himalayas").score < plain.score, true);
  // another profession, or a place that's closed: no result makes it theirs
  assert.equal(see("Copywriter", "Work from anywhere in the world. Write articles.").verdict, "out");
  assert.equal(see("Software Engineer", "US residents only. React code.").verdict, "out");
  assert.equal(see("Software Engineer", "Fully remote. React code.").verdict, "review");
  // and it neither saves one from the lowest fit they set, nor pushes one under it
  const edge = plain.score;
  assert.equal(see("Software Engineer", WORLD, me(true, edge), "himalayas").verdict, "fit");
  assert.equal(see("Software Engineer", WORLD, me(true, edge + 1), "hn").verdict, "out");
  // never more than five points, whatever adds up
  assert.equal(L.lessonFor({ source: ["a"], role: ["b"], via: ["c"] }, { at: "", n: 0, good: 0, lessons: [["source", "a"], ["role", "b"], ["via", "c"]].map(([trait, value]) => ({ trait: trait as "source", value, points: 3, say: "x" })) })!.points, 5);
  assert.equal(L.learnedFrom('{"at":"2026-12-24","lessons":[{"trait":"source","value":"hn","points":99,"say":"x"},{"trait":"__proto__","value":"x","points":3}]}')!.lessons.map((l) => l.points).join(), "3");
  assert.equal(L.learnedFrom("not json"), null);
});

let n = 0;
/** Somebody's sent emails and applications, with what came of them. */
async function history(t: Tenant): Promise<void> {
  const store = await import("../lib/ingest/store");
  const { readJobs } = await import("../lib/relevance/regular");
  runAs(t, () => {
    const sent = (source: string, o: { ago?: number; kind?: string; status?: string; mark?: string; email?: boolean; bounced?: boolean } = {}) => {
      const id = ++n;
      const at = iso(Date.now() - (o.ago ?? 40) * DAY);
      const co = store.upsertCompany({ name: `Co ${id}`, website: `https://c${id}.example.test`, domain: `c${id}.example.test`, country: "United States" });
      const job = store.upsertJob({ source: source as never, source_id: `x${id}`, company_id: co, title: "Backend Engineer", text: "Work from anywhere in the world. Node.js.", location: "Worldwide", url: `https://example.test/${id}`, posted_at: iso(Date.now() - ((o.ago ?? 40) + 0.5) * DAY), contact_emails: source === "hn" ? [`jobs@c${id}.example.test`] : [] });
      if (o.email !== false)
        db().prepare("INSERT INTO drafts (company_id, job_id, to_email, subject, body, kind, status, sent_at, reply_at, reply_kind, delivery, created_at, updated_at) VALUES (?, ?, 'x@example.test', 's', 'b', 'first', ?, ?, ?, ?, ?, ?, ?)").run(co, job, o.status ?? "sent", at, o.kind ? at : null, o.kind ?? null, o.bounced ? "bounced" : null, at, at);
      if (o.mark) db().prepare("INSERT INTO job_marks (job_id, status, applied_at, updated_at) VALUES (?, ?, ?, ?)").run(job, o.mark, at, at);
      return job;
    };
    for (let i = 0; i < 30; i++) sent("hn", i < 14 ? { kind: i % 2 ? "positive" : "interview" } : {});
    for (let i = 0; i < 60; i++) sent("greenhouse", { email: false, mark: "applied" });
    sent("greenhouse", { kind: "rejection" }); // an answer, but no good one
    sent("greenhouse", { kind: "auto" }); // a machine's
    sent("greenhouse", { ago: 3 }); // too early to say
    sent("greenhouse", { bounced: true }); // never arrived
    sent("greenhouse", { email: false, mark: "offer" });
    sent("greenhouse", { email: false, mark: "saved" }); // not a try
    readJobs();
  });
}

test("Regular Jobs learns from what was sent and what came back, and the next comparing uses it", async () => {
  const { tenantOf } = await import("../lib/accounts");
  const { getProfile, saveProfile } = await import("../lib/profile");
  const { NO_WISHES } = await import("../lib/wishes");
  const results = await import("../lib/relevance/results");
  const { rescoreAll } = await import("../lib/score");
  const me = tenantOf(await madeUpPerson("learner@example.test"));
  const other = tenantOf(await madeUpPerson("bystander@example.test"));
  for (const t of [me, other]) runAs(t, () => { const p = getProfile(); saveProfile({ ...p, name: "Test Person", location: "Pune, India", preferences: { ...p.preferences, skills: ["Node.js"], wishes: { ...NO_WISHES, titles: ["Backend developer"] } } }); });
  await history(me);
  runAs(me, () => {
    const a = results.jobAttempts();
    const count = (r: Result) => a.filter((x) => x.result === r).length;
    assert.deepEqual([a.length, count("good"), count("answered"), count("waiting"), count("none")], [94, 15, 1, 1, 77]);
    assert.deepEqual(a[0].traits.open, ["anywhere"]);
    assert.deepEqual([...new Set(a.flatMap((x) => x.traits.via!))].sort(), ["direct", "link"]);
    rescoreAll();
    const score = () => (db().prepare("SELECT rule_score AS s, fit_parts AS p FROM jobs WHERE source = 'hn' ORDER BY id LIMIT 1").get() as { s: number; p: string });
    const was = score();
    assert.equal(results.learnJobs(), true, "something new was learned");
    assert.equal(results.learnJobs(), false, "not again for half a day");
    rescoreAll();
    const is = score();
    assert.ok(is.s > was.s && is.s <= was.s + 5, `${was.s} → ${is.s}`);
    assert.match(is.p, /"learned"/);
  });
  runAs(other, () => assert.deepEqual([results.jobAttempts().length, results.learnJobs(Date.now(), { now: true })], [0, false], "nobody else's results are seen, and nothing is learned from none"));
});

test("a workspace of client work learns from its own proposals only", async () => {
  const { createFreelanceWorkspace, tenantIn } = await import("../lib/workspaces");
  const { freelanceDb } = await import("../lib/freelance/schema");
  const { saveWorkSearch, EMPTY_SEARCH } = await import("../lib/freelance/search");
  const { takeFound, whoIsLooking } = await import("../lib/freelance/store");
  const { learnWork, workAttempts } = await import("../lib/freelance/results");
  const owner = await madeUpPerson("maker@example.test");
  const one = tenantIn(owner, await createFreelanceWorkspace(owner.id, { name: "One", mode: "contractor" }));
  const two = tenantIn(owner, await createFreelanceWorkspace(owner.id, { name: "Two", mode: "contractor" }));
  runAs(one, () => {
    saveWorkSearch({ ...EMPTY_SEARCH, titles: ["React developer"], places: ["India"] });
    const from = (source: string, i: number) => listing({ source, externalId: `${source}${i}`, url: `https://example.test/${source}/${i}`, client: `${source} client ${i}`, title: `React developer ${i}`, text: "Contract. Work from anywhere in the world. React.", location: "Worldwide" });
    takeFound([...Array.from({ length: 30 }, (_, i) => from("jobicy", i)), ...Array.from({ length: 70 }, (_, i) => from("remoteok", i))]);
    const c = freelanceDb();
    const at = iso(Date.now() - 30 * DAY);
    for (const o of c.prepare("SELECT id, source, external_id FROM opportunities").all() as { id: number; source: string; external_id: string }[]) {
      const send = Number(c.prepare("INSERT INTO proposal_sends (proposal_id, opportunity_id, channel, state, subject, body, sent_at, created_at, updated_at) VALUES (?, ?, 'email', 'confirmed', 's', 'b', ?, ?, ?)").run(o.id, o.id, at, at, at).lastInsertRowid);
      if (o.source === "jobicy" && Number(o.external_id.slice(6)) < 15) c.prepare("INSERT INTO work_replies (message_key, send_id, matched_by, kind, at, created_at, updated_at) VALUES (?, ?, 'thread', 'interested', ?, ?, ?)").run(`k${o.id}`, send, at, at, at);
    }
    assert.equal(workAttempts().filter((a) => a.result === "good").length, 15);
    assert.equal(learnWork(), true);
    assert.match(whoIsLooking().learned!.lessons[0].say, /Jobicy: 15 of 30 brought you a good answer, against 0 of 70 others|Remote OK: 0 of 70/);
  });
  runAs(two, () => assert.deepEqual([workAttempts().length, learnWork(), whoIsLooking().learned!.lessons.length], [0, false, 0]));
});
