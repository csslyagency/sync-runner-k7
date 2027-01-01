import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import manifest from "../extension/manifest.json";
import { Browser, type Page } from "./browser-standin";
import { ada, ai, at, bens, cleanDesk, codeFor, con, free, idOf, jobs, m, opening, say, startDesk, stopDesk, work } from "./extension-kit";
import { DAY, iso } from "./helpers";
import type { Tenant } from "../lib/tenant";

/**
 * The extension's worker (the real extension/background.js) against ColdDoor's real API, with a stand-in
 * browser and made-up career pages: what it fills, when it presses Submit, and what's left when the
 * browser stops it halfway, a page is closed or the connection is gone.
 */

let b: Browser;
const server = async (req: Request): Promise<Response> => {
  const params = Promise.resolve({ op: new URL(req.url).pathname.replace(/^\/api\/ext\//, "") });
  return (req.method === "GET" ? m.route.GET : m.route.POST)(req, { params });
};
before(startDesk);
after(stopDesk);
beforeEach(async () => {
  cleanDesk();
  b?.close();
  b = new Browser(manifest, server);
  await b.start();
});
after(() => b?.close());

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Item = Record<string, any>;
/** Connects this browser the way Settings does: with a code that works once. */
const connect = async (t: Tenant = jobs, workspaces: Tenant[] = [t], permissions?: import("./extension-kit").Perm[]) => {
  const r = await b.say({ type: "colddoor-connect", code: codeFor(t, workspaces, permissions) });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r;
};
const GH = (co: string, n = 1) => `https://boards.greenhouse.io/${co}/jobs/${4000000 + n}`;
let n = 0;
/** A made-up opening with its page; what ColdDoor's Dashboard sends for it. */
function role(page: Page = {}, o: { company?: string; title?: string; url?: string; score?: number } = {}) {
  const company = o.company ?? `Co${++n}`;
  const title = o.title ?? "Backend engineer";
  const url = o.url ?? GH(company.toLowerCase(), ++n);
  b.pages[url] = { heading: `${title} at ${company}`, ...page };
  const job = at(jobs, () => opening({ company, title, url, score: o.score }));
  return { job, url, title, company };
}
type Role = ReturnType<typeof role>;
const fill = async (list: Role[], more: object = {}): Promise<Record<number, Item>> => {
  const r = await b.say({ type: "colddoor-batch", jobs: list, ...more });
  assert.ok(r.items, JSON.stringify(r));
  return b.settled();
};
const submit = (r: Role): Promise<Item> => b.say({ type: "colddoor-submit", job: r.job });
const last = (r: Role) => at(jobs, () => m.attempts.lastAttempt(r.job));
const applied = (r: Role) => at(jobs, () => (m.db.db().prepare("SELECT status FROM job_marks WHERE job_id = ?").get(r.job) as { status: string } | undefined)?.status ?? null);
const autoOn = () => at(jobs, () => m.settings.saveSettings({ auto_submit: true }));
const phone = { id: "m-phone", label: "Phone", question: "Phone", type: "text", required: true };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- connecting

test("connecting: a code goes in, the key stays inside, and other sites aren't listened to", async () => {
  assert.deepEqual(await b.say({ type: "colddoor-ping" }), { installed: true, connected: false, version: manifest.version, ended: null });
  for (const type of ["colddoor-ping", "colddoor-connect", "colddoor-batch", "colddoor-state"]) assert.equal(await b.say({ type }, "https://evil.example"), "ignored", type);
  assert.equal(await b.say({ type: "colddoor-ping" }, "https://colddoor.vercel.app.evil.example"), "ignored");
  assert.match((await b.say({ type: "colddoor-connect", code: "nonsense" })).error, /isn't a code/);
  assert.equal((await b.say({ type: "colddoor-batch", jobs: [] })).code, "not-connected");
  const r = await connect(jobs, [jobs, con]);
  assert.deepEqual(Object.keys(r).sort(), ["ok", "who"]);
  assert.match(b.store.local.key, /^cdx_/);
  const ping = await b.say({ type: "colddoor-ping" });
  assert.deepEqual([ping.connected, ping.who, ping.workspaces.map((w: Item) => w.id)], [true, at(jobs, () => m.keys.myWhoCode()), [0, idOf(con)]]);
  assert.ok(!JSON.stringify(ping).includes(b.store.local.key), "a page never sees the key");
  // the code was for once
  assert.ok(!JSON.stringify(b.store.local).includes("cdc_"));
});

test("a page signed in as somebody else can't use this browser's connection", async () => {
  await connect();
  const r = role();
  const asBen = at(bens, () => m.keys.myWhoCode());
  const no = await b.say({ type: "colddoor-batch", who: asBen, jobs: [r] });
  assert.equal(no.code, "other-account");
  assert.equal((await b.say({ type: "colddoor-open", who: asBen, job: r.job, url: r.url })).code, "other-account");
  assert.equal(b.created.length, 0);
  assert.ok((await b.say({ type: "colddoor-batch", who: at(jobs, () => m.keys.myWhoCode()), jobs: [r] })).items);
});

test("somebody else connecting in this browser starts with an empty list", async () => {
  await connect();
  await fill([role()]);
  await connect(bens);
  assert.deepEqual(await b.list(), {});
});

test("a key that ended says why, once, and nothing is filled with it", async () => {
  await connect();
  at(jobs, () => m.keys.disconnectBrowser());
  const r = role();
  await b.say({ type: "colddoor-batch", jobs: [r] });
  const ping = await b.until(async () => ((p) => (p.connected ? null : p))(await b.say({ type: "colddoor-ping" })), "the key to be forgotten");
  assert.match(ping.ended, /[Cc]onnect/);
  assert.equal(b.store.local.key, undefined);
  assert.equal(b.page(r.url).filled, undefined);
  assert.deepEqual([(await b.say({ type: "colddoor-state" })).code, (await b.say({ type: "colddoor-state" })).error], ["not-connected", ping.ended]);
});

test("a week-old key is swapped for a new one by itself", async () => {
  await connect();
  const was = b.store.local.key;
  m.accounts.homeDb().prepare("UPDATE extension_keys SET created_at = ?").run(iso(Date.now() - 8 * DAY));
  await b.inside({ type: "me" });
  await b.until(() => b.store.local.key !== was, "a new key");
  assert.equal((await b.inside({ type: "me" })).name, "Ada Example");
});

// ---------------------------------------------------------------- filling the list

test("the list fills in the background, two at a time, and nothing is submitted", async () => {
  await connect();
  const done = role();
  const asks = role({ steps: [{ missing: [phone, { id: "m-ok", label: "I agree to the privacy policy", type: "consent", required: true }] }] });
  const captcha = role({ steps: [{ captcha: true }] });
  const apply = role({ applyButton: true });
  const late = role({ late: 3 });
  const linkedin = role({}, { url: "https://www.linkedin.com/jobs/view/5" });
  const workday = role({}, { url: "https://acme.wd3.myworkdayjobs.com/en-US/jobs/job/6" });
  const own = role({}, { url: "https://careers.acme.example/jobs/7" });
  const nothing = role({ steps: [{ noResume: true, review: true }] });
  const list = await fill([done, asks, captcha, apply, late, linkedin, workday, own, nothing, { ...role(), url: "javascript:alert(1)" }]);
  assert.equal(Object.keys(list).length, 9, "an address that isn't a web page is left out");
  assert.ok(b.mostOpening <= 2 && b.created.every((t) => !t.active));
  assert.deepEqual([list[done.job].status, list[done.job].filled, list[done.job].resume], ["ready", 1, "attached"]);
  assert.deepEqual([list[asks.job].status, list[asks.job].missing.length], ["needs", 2]);
  assert.deepEqual([list[captcha.job].status, list[captcha.job].captcha], ["ready", true]);
  assert.deepEqual([list[apply.job].status, list[late.job].status], ["ready", "ready"]);
  assert.deepEqual([list[linkedin.job].status, list[linkedin.job].reason], ["blocked", "terms"]);
  assert.deepEqual([list[workday.job].status, /press Fill/.test(list[workday.job].message)], ["blocked", true]);
  assert.deepEqual([list[own.job].status, list[own.job].reason, /Allow on every site/.test(list[own.job].message)], ["blocked", "permission", true]);
  assert.deepEqual([list[nothing.job].status, /No application form/.test(list[nothing.job].message)], ["failed", true]);
  for (const r of [linkedin, workday]) assert.equal(b.created.some((t) => t.url === r.url), false, "not even opened");
  // Ada's own details and file went in
  assert.equal(b.page(done.url).filled![0].values.email, "ada@example.test");
  assert.ok(b.page(done.url).file!.text.includes("Ada's own résumé"));
  assert.ok(Object.values(b.pages).every((p) => !p.presses) && !b.asked.some((a) => a.op === "claim"));
  assert.ok(!b.alarms.has("batch"), "it stops looking once nothing is running");
  // pressing the button again opens nothing twice
  const before = b.created.length;
  await fill([done, asks]);
  assert.equal(b.created.length, before);
});

test("a site that leads to a place where tools aren't allowed is left alone there", async () => {
  await connect();
  const r = role({ applyButton: "https://www.linkedin.com/jobs/view/99" });
  b.granted.push("https://*/*");
  const list = await fill([r]);
  assert.notEqual(list[r.job].status, "ready");
  assert.equal(b.page("https://www.linkedin.com/jobs/view/99").filled, undefined);
});

test("what you type goes in, is kept for the next forms, and consent never is", async () => {
  await connect();
  const r = role({ steps: [{ missing: [{ id: "m-size", label: "T-shirt size", question: "T-shirt size", type: "text" }, { id: "m-ok", label: "I agree to the privacy policy", question: "I agree to the privacy policy", type: "consent" }] }] });
  await fill([r]);
  const out = await b.say({ type: "colddoor-answers", job: r.job, keep: true, answers: [{ id: "m-size", question: "T-shirt size", type: "text", value: "M" }, { id: "m-ok", question: "I agree to the privacy policy", type: "consent", value: "yes" }] });
  assert.equal(out.items[0].status, "ready");
  assert.deepEqual([b.page(r.url).typed, b.page(r.url).ticked], [{ "m-size": "M" }, ["m-ok"]]);
  assert.deepEqual(at(jobs, () => m.saved.listSavedAnswers()).map((s) => [s.question, s.value]), [["T-shirt size", "M"]]);
  // the next form gets it by itself
  const next = role();
  await fill([next]);
  assert.deepEqual(b.page(next.url).filled![0].saved.map((s) => s.value), ["M"]);
  // "Remember these" off: not kept
  await b.say({ type: "colddoor-answers", job: next.job, keep: false, answers: [{ id: "x", question: "Favourite colour", type: "text", value: "Green" }] });
  assert.equal(at(jobs, () => m.saved.listSavedAnswers()).length, 1);
});

test("a resume that was to be tailored and couldn't be: nothing is attached or sent by itself, and it says so", async () => {
  await connect();
  autoOn();
  at(jobs, () => m.settings.putSetting("tailoring", JSON.stringify({ auto: true, fallback: "wait", base: "main", perDay: 5 }))); // and Claude isn't connected
  const r = role();
  const list = await fill([r], { submit: true });
  assert.equal(list[r.job].status, "needs");
  assert.equal(b.page(r.url).file, undefined);
  assert.equal(last(r), null, "Submit was never pressed");
  // its owner lets the usual one go instead
  at(jobs, () => m.settings.putSetting("tailoring", JSON.stringify({ auto: true, fallback: "original", base: "main", perDay: 5 })));
  const next = role();
  assert.equal((await fill([next], { submit: true }))[next.job].status, "submitted");
  assert.match(b.page(next.url).file!.text, /Ada's own/);
});

test("a question about years is answered by ColdDoor's sum, and a guess waits for your yes", async () => {
  await connect();
  autoOn();
  const sum = role({ steps: [{ questions: [{ id: "q1", label: "How many years of experience do you have in Java?", type: "short" }] }] });
  const guess = role({ steps: [{ questions: [{ id: "q1", label: "How many years of experience do you have with Kubernetes?", type: "short" }] }] });
  const list = await fill([sum, guess], { submit: true });
  assert.equal(b.page(sum.url).answers![0].answers.q1, "2.5");
  assert.deepEqual([list[sum.job].status, last(sum)?.state], ["submitted", "confirmed"]);
  assert.deepEqual(last(sum)!.answers, [{ label: "How many years of experience do you have in Java?", answer: "2.5" }]);
  // it isn't on the résumé: 0 is offered, and nothing goes out before you've said so
  assert.deepEqual([list[guess.job].status, list[guess.job].missing[0].suggested, b.page(guess.url).presses], ["needs", "0", undefined]);
});

// ---------------------------------------------------------------- Submit

test("Submit: written down first, pressed once, and applied only in the site's own words", async () => {
  await connect();
  const r = role();
  b.page(r.url).onPress = () => assert.equal(last(r)?.state, "pressed", "ColdDoor knew before the button was pressed");
  b.page(r.url).thanks = "Thank you for applying to Acme! Your reference GH-77.";
  await fill([r]);
  const [one, two] = await Promise.all([submit(r), submit(r)]);
  assert.equal(b.page(r.url).presses, 1, "a double click presses once");
  assert.ok([one, two].some((x) => /being worked on/.test(x.error ?? "")));
  const item = (await b.list())[r.job];
  assert.deepEqual([item.status, /Thank you for applying/.test(item.message)], ["submitted", true]);
  const a = last(r)!;
  assert.deepEqual([a.state, a.settled_by, a.proof, a.host, a.resume, a.auto, a.evidence!.reference], ["confirmed", "site", "Thank you for applying to Acme!", "boards.greenhouse.io", "Ada_Example_Resume.pdf · Main résumé", 0, "GH-77"]);
  assert.equal(applied(r), "applied");
  await b.until(() => !b.tabOf(r.url), "its page to close: ColdDoor opened it, and the site has said it arrived");
  await submit(r);
  assert.equal(b.page(r.url).presses, 1);
});

test("a vanished form, a thank-you address, a CAPTCHA, a sign-in or silence is “not sure”, and it's never pressed again by itself", async () => {
  await connect();
  autoOn();
  for (const after of ["silent", "gone", "captcha", "sign-in", "closes"] as const) {
    const r = role({ after });
    await fill([r]);
    await submit(r);
    const item = (await b.list())[r.job];
    assert.deepEqual([after, item.status, last(r)!.state, applied(r)], [after, "unsure", "unknown", null]);
    if (after === "gone") assert.ok(last(r)!.evidence!.signs!.includes("The form went away") && last(r)!.evidence!.signs!.some((s) => /thank-you page/.test(s)));
    if (after === "closes") assert.match(item.message, /page was closed/);
    // pressing again, filling again, or the whole list again: no
    assert.match((await submit(r)).error, /already pressed|page was closed/);
    await fill([r], { submit: true });
    assert.equal((await b.list())[r.job].status, "unsure");
    assert.equal(b.page(r.url).presses, 1, after);
  }
});

test("words that stood there before Submit are no proof", async () => {
  await connect();
  const r = role({ text: "Thank you for applying at Acme. We read everything.", after: "silent" });
  await fill([r]);
  await submit(r);
  assert.deepEqual([(await b.list())[r.job].status, last(r)!.state, applied(r)], ["unsure", "unknown", null]);
});

test("you say what happened: it arrived, or it didn't and may go again", async () => {
  await connect();
  const [yes, no] = [role({ after: "silent" }), role({ after: "silent" })];
  await fill([yes, no]);
  await submit(yes);
  await submit(no);
  // on ColdDoor's page: it tells ColdDoor itself, and the extension that it did
  for (const [r, arrived] of [[yes, true], [no, false]] as const) {
    at(jobs, () => m.ext.settleByHand(r.job, arrived));
    await b.say({ type: "colddoor-said", job: r.job, arrived });
  }
  assert.deepEqual([(await b.list())[yes.job].status, applied(yes)], ["submitted", "applied"]);
  assert.deepEqual([(await b.list())[no.job].status, applied(no)], ["closed", null]);
  b.page(no.url).after = "says";
  b.page(no.url).sent = false;
  await fill([no]);
  await submit(no);
  assert.deepEqual([b.page(no.url).presses, last(no)!.state], [2, "confirmed"]);
  assert.equal(at(jobs, () => m.attempts.attemptCounts().pressed), 3);
});

test("the site asks to fix something: nothing went out, and Submit works again", async () => {
  await connect();
  const r = role({ after: "errors" });
  await fill([r]);
  const out = await submit(r);
  assert.deepEqual([out.items[0].status, /Phone/.test(out.items[0].message), last(r)!.state], ["page", true, "failed"]);
  Object.assign(b.page(r.url), { after: "says", sent: false });
  await submit(r);
  assert.deepEqual([(await b.list())[r.job].status, last(r)!.state], ["submitted", "confirmed"]);
});

test("a CAPTCHA or an empty required field: never pressed", async () => {
  await connect();
  autoOn();
  const cap = role({ steps: [{ captcha: true }] });
  const empty = role({ steps: [{ missing: [phone] }] });
  let list = await fill([cap, empty], { submit: true });
  assert.deepEqual([list[cap.job].status, /CAPTCHA/.test(list[cap.job].message), list[empty.job].status], ["ready", true, "needs"]);
  await submit(cap);
  await submit(empty);
  list = await b.list();
  assert.deepEqual([list[cap.job].status, list[empty.job].status], ["page", "needs"]);
  assert.deepEqual([b.page(cap.url).presses, b.page(empty.url).presses], [undefined, undefined]);
  assert.deepEqual([last(cap)?.state, last(empty)?.state], ["failed", "failed"], "written down as not sent");
  assert.deepEqual(at(jobs, () => m.ext.openJobPresses()), []);
});

test("by itself: only with your switch, only on sites whose terms leave room, only when nothing is in doubt", async () => {
  await connect();
  autoOn();
  const ok = role();
  const ashby = role({}, { url: "https://jobs.ashbyhq.com/acme/1234" });
  const id = role({ steps: [{ idNumber: true }] });
  const other = role({ applyButton: "https://boards.greenhouse.io/else/jobs/1" });
  b.pages["https://boards.greenhouse.io/else/jobs/1"] = { heading: "Office manager" };
  const right = role({ applyButton: "https://boards.greenhouse.io/same/jobs/2" }, { title: "Senior Backend Engineer" });
  b.pages["https://boards.greenhouse.io/same/jobs/2"] = { heading: "Senior Backend Engineer, Remote" };
  const list = await fill([ok, ashby, id, other, right], { submit: true });
  assert.deepEqual([list[ok.job].status, list[ok.job].sentByItself, last(ok)!.auto, last(ok)!.state], ["submitted", true, 1, "confirmed"]);
  assert.equal(b.tabOf(ok.url), undefined, "confirmed and written down: its page is closed");
  assert.equal(list[ashby.job].status, "ready");
  assert.equal(b.page(ashby.url).presses, undefined);
  assert.match(list[id.job].message, /ID or bank number/);
  assert.match(list[other.job].message, /right job/);
  assert.equal(list[right.job].status, "submitted");
  assert.deepEqual([b.page(id.url).presses, b.page("https://boards.greenhouse.io/else/jobs/1").presses], [undefined, undefined]);
  // on Ashby your own click works
  await submit(ashby);
  assert.deepEqual([b.page(ashby.url).presses, last(ashby)!.state, last(ashby)!.auto], [1, "confirmed", 0]);
  // the switch is ColdDoor's: a list that says "submit" while it's off presses nothing
  at(jobs, () => m.settings.saveSettings({ auto_submit: false }));
  const off = role();
  const l = await fill([off], { submit: true });
  assert.deepEqual([l[off.job].status, b.page(off.url).presses], ["ready", undefined]);
});

test("a guess never goes out by itself, required or not, however often the page is looked at", async () => {
  await connect();
  autoOn();
  say({ "remote team": { answer: "Yes", basis: "unsure", confidence: "low", why: "Your profile doesn't say it" } });
  const q = { id: "q1", label: "Have you worked in a remote team before?", type: "select", options: ["Yes", "No"] };
  const must = role({ steps: [{ questions: [q] }] });
  const may = role({ steps: [{ questions: [{ ...q, required: false }] }] });
  const list = await fill([must, may], { submit: true });
  assert.deepEqual([b.page(must.url).filled!.length > 1, b.page(may.url).filled!.length > 1], [true, true], "both were looked at again");
  assert.deepEqual([list[must.job].status, list[may.job].status, b.page(must.url).presses, b.page(may.url).presses], ["needs", "ready", undefined, undefined]);
  assert.match(list[may.job].message, /isn't sure/);
  // you change it, and press: your word goes in, and is what's written down
  const id = list[may.job].missing[0].id;
  await b.say({ type: "colddoor-answers", job: may.job, keep: true, answers: [{ id, question: q.label, type: "select", value: "No" }] });
  await submit(may);
  assert.deepEqual([b.page(may.url).holds, last(may)!.answers, last(may)!.auto], [{ q1: "No" }, [{ label: q.label, answer: "No" }], 0]);
});

test("what only you can say is left empty, and such a form waits for you", async () => {
  await connect();
  autoOn();
  say({ "authorized to work": { answer: "Yes", basis: "known", from: ["H1"], confidence: "high" }, "criminal record": { answer: "No", basis: "known", from: [], confidence: "high" } });
  const rights = { id: "q1", label: "Are you legally authorized to work in India?", type: "select", options: ["Yes", "No"] };
  const law = { id: "q1", label: "Do you have a criminal record?", type: "select", options: ["Yes", "No"], required: false };
  const [a, c] = [role({ steps: [{ questions: [rights] }] }), role({ steps: [{ questions: [law] }] })];
  const list = await fill([a, c], { submit: true });
  assert.deepEqual([list[a.job].status, list[c.job].status, b.page(a.url).presses, b.page(c.url).presses], ["needs", "ready", undefined, undefined]);
  assert.match(list[c.job].message, /only you can say/);
  assert.deepEqual([b.page(a.url).holds, b.page(c.url).holds, list[a.job].missing[0].suggested], [undefined, undefined, undefined], "nothing was put in or offered");
  assert.equal(ai.asked.length, 0, "with nothing you've said about it to go by, the AI isn't even asked");
  // you say it; the next form with the same question gets your answer by itself
  await b.say({ type: "colddoor-answers", job: a.job, keep: true, answers: [{ id: "q1", question: rights.label, type: "select", value: "Yes" }] });
  await submit(a);
  assert.deepEqual(last(a)!.answers, [{ label: rights.label, answer: "Yes" }]);
  const next = role();
  await fill([next], { submit: true });
  assert.deepEqual(b.page(next.url).filled![0].saved.map((s) => s.value), ["Yes"]);
  // worded another way: offered from your own answer, and still yours to confirm
  say({ "right to work": { answer: "Yes", basis: "known", from: ["A1"], confidence: "high" } });
  const other = role({ steps: [{ questions: [{ ...rights, label: "Do you have the right to work in India?" }] }] });
  const l = await fill([other], { submit: true });
  assert.deepEqual([l[other.job].status, l[other.job].missing[0].suggested, b.page(other.url).holds, b.page(other.url).presses], ["needs", "Yes", undefined, undefined]);
  assert.match(l[other.job].missing[0].why, /your own answers/);
});

test("the AI can't be reached: a form with questions left empty isn't sent by itself, and personal answers stay out of the record", async () => {
  await connect();
  autoOn();
  ai.refuse = "day";
  const r = role({ steps: [{ questions: [{ id: "q1", label: "What do you like about our tools?", type: "long", required: false }], missing: [{ id: "m-g", label: "Gender", question: "Gender", type: "text", required: false, personal: true }] }] });
  const list = await fill([r], { submit: true });
  assert.deepEqual([list[r.job].status, b.page(r.url).presses], ["ready", undefined]);
  assert.match(list[r.job].message, /couldn't be answered/);
  await b.say({ type: "colddoor-answers", job: r.job, keep: false, answers: [{ id: "m-g", question: "Gender", type: "text", value: "Woman" }, { id: "m-q1", question: "What do you like about our tools?", type: "long", value: "They're quick." }] });
  await submit(r);
  assert.deepEqual(last(r)!.answers, [{ label: "What do you like about our tools?", answer: "They're quick." }]);
});

test("Stop: nothing more is opened or sent", async () => {
  await connect();
  autoOn();
  const list = Array.from({ length: 6 }, () => role());
  await b.say({ type: "colddoor-batch", submit: true, jobs: list });
  await b.say({ type: "colddoor-stop" });
  const now = await b.settled();
  assert.ok(list.every((r) => !b.page(r.url).presses));
  assert.ok(list.slice(2).every((r) => now[r.job].status === "closed" && !b.created.some((t) => t.url === r.url)));
});

// ---------------------------------------------------------------- when things stop halfway

test("the worker was stopped while filling: that one is filled again, once", async () => {
  await connect();
  const r = role();
  b.page(r.url).onFill = () => b.kill();
  await b.say({ type: "colddoor-batch", jobs: [r] });
  await b.until(() => b.page(r.url).filled, "the fill");
  b.page(r.url).onFill = undefined;
  await b.start();
  b.alarm("batch");
  await wait(40);
  assert.equal((await b.list())[r.job].status, "filling", "given three minutes first");
  b.store.session.batch.items[r.job].at -= 4 * 60_000;
  b.alarm("batch");
  const list = await b.settled();
  assert.equal(list[r.job].status, "ready");
  assert.equal(b.created.length, 1, "in the page that was already open");
  assert.equal(b.page(r.url).filled!.length, 2);
});

test("the worker was stopped right after Submit: not sure, told to ColdDoor, never pressed again", async () => {
  await connect();
  autoOn();
  const r = role({ after: "silent" });
  b.page(r.url).onPress = () => b.kill();
  await b.say({ type: "colddoor-batch", submit: true, jobs: [r] });
  await b.until(() => b.page(r.url).presses, "Submit");
  await b.start();
  assert.equal((await b.list())[r.job].status, "submitting");
  assert.match((await b.say({ type: "colddoor-drop", job: r.job })).error, /being submitted/);
  b.store.session.batch.items[r.job].at -= 4 * 60_000;
  b.alarm("batch");
  const list = await b.settled();
  assert.deepEqual([list[r.job].status, last(r)!.state], ["unsure", "unknown"]);
  assert.match(last(r)!.evidence!.signs![0], /stopped right after Submit/);
  await fill([r], { submit: true });
  assert.equal(b.page(r.url).presses, 1);
});

test("the browser was closed: what may have gone stays “not sure”, the rest can start again", async () => {
  await connect();
  autoOn();
  const [ready, sent, sending] = [role(), role(), role()];
  await fill([ready, sent]);
  await submit(sent);
  b.page(sending.url).onPress = () => b.kill();
  await b.say({ type: "colddoor-batch", submit: true, jobs: [sending] });
  await b.until(() => b.page(sending.url).presses, "Submit");
  assert.ok(!JSON.stringify(b.store.local.list).includes("ada@example.test"), "what's on disk holds no answers");
  await b.restart();
  let list = await b.list();
  assert.deepEqual([ready, sent, sending].map((r) => list[r.job].status), ["closed", "submitted", "unsure"]);
  await b.until(() => last(sending)!.state === "unknown", "ColdDoor to be told");
  assert.match(last(sending)!.evidence!.signs![0], /browser was closed/);
  list = await fill([ready, sent, sending], { submit: true });
  assert.deepEqual([b.page(ready.url).presses, b.page(sent.url).presses, b.page(sending.url).presses], [1, 1, 1]);
});

test("ColdDoor can't be reached: nothing is pressed; one that was pressed is told about later", async () => {
  await connect();
  const [a, c] = [role(), role()];
  await fill([a, c]);
  b.offline = true;
  const no = await submit(a);
  assert.match(no.error, /Not submitted: Couldn't reach ColdDoor/);
  assert.deepEqual([b.page(a.url).presses, last(a)], [undefined, null]);
  // the connection goes right when Submit is pressed
  b.offline = false;
  b.page(c.url).onPress = () => void (b.offline = true);
  const out = await submit(c);
  assert.equal(out.items.find((i: Item) => i.job === c.job).status, "submitted", "you see what the site said");
  assert.deepEqual([last(c)!.state, b.store.local.toTell.length], ["pressed", 1]);
  // still nothing, then it's back
  b.alarm("daily");
  await wait(40);
  assert.equal(b.store.local.toTell.length, 1);
  b.offline = false;
  await b.restart();
  b.alarm("daily");
  await b.until(() => last(c)!.state === "confirmed", "ColdDoor to hear of it");
  assert.deepEqual([last(c)!.proof, applied(c), b.store.local.toTell], ["Thank you for applying to Acme!", "applied", []]);
});

test("closing a page: one that wasn't sent can start again, one that may have been stays", async () => {
  await connect();
  const [open, unsure] = [role(), role({ after: "silent" })];
  await fill([open, unsure]);
  await submit(unsure);
  for (const r of [open, unsure]) b.closeTab(b.tabOf(r.url)!.id);
  await b.until(async () => (await b.list())[open.job].status === "closed", "the page to be missed");
  const list = await b.list();
  assert.deepEqual([list[open.job].status, list[unsure.job].status, list[unsure.job].open], ["closed", "unsure", false]);
  assert.match((await submit(open)).error, /page was closed/);
  await b.say({ type: "colddoor-drop", job: open.job });
  assert.equal((await b.list())[open.job], undefined);
});

// ---------------------------------------------------------------- forms with steps

const three = (): Page => ({
  steps: [
    { questions: [{ id: "q1", label: "How many years of experience do you have in Java?", type: "short" }] },
    { noResume: true, missing: [{ id: "m-start", label: "Start date", question: "Start date", type: "text", required: true }] },
    { review: true },
  ],
});

test("a form with steps: on when you say so, its answers kept together, and Submit only at the end", async () => {
  await connect();
  const r = role(three());
  let list = await fill([r]);
  assert.deepEqual([list[r.job].status, list[r.job].steps, /more: go to the next step/.test(list[r.job].message)], ["ready", true, true]);
  assert.match((await submit(r)).items[0].message, /more steps/);
  await b.say({ type: "colddoor-step", job: r.job });
  list = await b.list();
  assert.deepEqual([list[r.job].status, list[r.job].step, list[r.job].missing[0].label, b.page(r.url).step], ["needs", 2, "Start date", 1]);
  // it doesn't go on while something's empty
  assert.match((await b.say({ type: "colddoor-step", job: r.job })).error, /Still empty: Start date/);
  await b.say({ type: "colddoor-answers", job: r.job, keep: false, answers: [{ id: "m-start", question: "Start date", type: "text", value: "1 February" }] });
  await b.say({ type: "colddoor-step", job: r.job });
  list = await b.list();
  assert.deepEqual([list[r.job].status, b.page(r.url).step, /last step/.test(list[r.job].message)], ["ready", 2, true]);
  assert.equal(b.page(r.url).presses, undefined);
  await submit(r);
  assert.deepEqual([b.page(r.url).presses, last(r)!.state, last(r)!.answers[0].answer], [1, "confirmed", "2.5"], "what went into the first step is on record too");
});

test("through the steps by itself: only when you switched that on, and never past a doubt or in circles", async () => {
  await connect();
  const r = role(three());
  b.store.local.autoNext = true;
  let list = await fill([r]);
  assert.deepEqual([b.page(r.url).step, list[r.job].status], [1, "needs"], "it stops where something is yours to say");
  const easy = role({ steps: [{}, {}, {}] });
  list = await fill([easy]);
  assert.deepEqual([b.page(easy.url).step, list[easy.job].status, b.page(easy.url).presses], [2, "ready", undefined], "at the end it waits for your Submit");
  const round = role({ steps: [{}, {}], sentBy: "continue", loops: true });
  list = await fill([round]);
  assert.deepEqual([list[round.job].status, /step it had before/.test(list[round.job].message)], ["page", true]);
  autoOn();
  const all = role({ steps: [{}, {}, {}] });
  list = await fill([all], { submit: true });
  assert.deepEqual([list[all.job].status, b.page(all.url).presses, last(all)!.state], ["submitted", 1, "confirmed"]);
});

test("a form that's sent with its last “Continue” is written down in the site's words", async () => {
  await connect();
  const r = role({ steps: [{}, {}], sentBy: "continue" });
  await fill([r]);
  await b.say({ type: "colddoor-step", job: r.job });
  await b.say({ type: "colddoor-step", job: r.job });
  assert.deepEqual([(await b.list())[r.job].status, last(r)!.state, last(r)!.proof, applied(r)], ["submitted", "confirmed", "Thank you for applying to Acme!", "applied"]);
  // the same by itself, for your list
  b.store.local.autoNext = true;
  const own = role({ steps: [{}, {}], sentBy: "continue" });
  assert.deepEqual([(await fill([own]))[own.job].status, last(own)!.state], ["submitted", "confirmed"]);
  // the form goes away without a word: it may have been sent
  const quiet = role({ steps: [{}, {}], sentBy: "continue", after: "gone" });
  assert.deepEqual([(await fill([quiet]))[quiet.job].status, last(quiet)!.state, applied(quiet)], ["unsure", "unknown", null]);
  await fill([quiet]);
  assert.equal(b.page(quiet.url).presses, 1);
});

test("a step filled again, or a form started over, stays in order", async () => {
  await connect();
  const q = (id: string, label: string) => ({ id, label, type: "short" });
  const r = role({ steps: [{ questions: [q("q1", "How many years of experience do you have in Java?")] }, { questions: [q("q2", "Total years of experience")] }, {}] });
  await fill([r]);
  const tab = b.tabOf(r.url)!.id;
  await b.say({ type: "colddoor-step", job: r.job });
  assert.equal((await b.list())[r.job].step, 2);
  const again = await b.inside({ type: "fill", tabId: tab, job: r.job });
  assert.deepEqual([again.step, again.trail.length], [2, 1], "the same step once more");
  b.page(r.url).step = 0; // the page was loaded again: back at the start
  const over = await b.inside({ type: "fill", tabId: tab, job: r.job });
  assert.deepEqual([over.step, over.trail.length], [1, 0]);
  // two quick presses go on by one step only
  const [one, two] = await Promise.all([b.inside({ type: "step", tabId: tab }), b.inside({ type: "step", tabId: tab })]);
  assert.ok([one, two].some((x) => /right now/.test(x.error ?? "")));
  assert.equal(b.page(r.url).step, 1);
  await b.inside({ type: "step", tabId: tab });
  await submit(r);
  assert.deepEqual(last(r)!.answers.map((a) => a.answer), ["2.5", "2.5"]);
});

// ---------------------------------------------------------------- opened from ColdDoor, and the box in the page

test("a listing opened from a client-work workspace is filled with that workspace's details and file", async () => {
  await connect(jobs, [jobs, con]);
  const url = "https://boards.greenhouse.io/westshop/jobs/5000001";
  b.pages[url] = { heading: "React storefront" };
  const id = at(con, () => work({ client: "West Shop", url }));
  const w = idOf(con);
  assert.equal((await b.say({ type: "colddoor-open", job: id, url, workspace: idOf(free) })).code, "workspace-not-allowed");
  assert.equal(b.created.length, 0);
  assert.deepEqual(await b.say({ type: "colddoor-open", job: id, url, workspace: w }), { ok: true });
  await b.until(() => b.page(url).box?.done, "the fill");
  assert.equal(b.page(url).filled![0].values.email, "contracts@ada.example");
  assert.ok(b.page(url).file!.text.includes("The contractor's own file"));
  assert.ok(b.asked.filter((a) => ["context", "resume"].includes(a.op)).every((a) => a.workspace === String(w)));
  // you press Submit in the page yourself: its words are noticed and kept, in that workspace
  const tab = b.tabOf(url)!;
  b.page(url).sent = true;
  await b.inside({ type: "page-says" }, tab.id);
  at(con, () => {
    const a = m.attempts.lastAttempt(id)!;
    assert.deepEqual([a.state, a.settled_by, a.auto, a.proof], ["confirmed", "site", 0, "Thank you for applying to Acme!"]);
    assert.equal(m.store.getOpportunity(id)!.status, "applied");
  });
  assert.equal(at(jobs, () => m.attempts.attemptCounts().pressed), 0);
});

test("a page can only speak for the job it was filled for", async () => {
  await connect(jobs, [jobs, con]);
  const [a, other] = [role(), role()];
  await b.say({ type: "colddoor-open", job: a.job, url: a.url });
  await b.until(() => b.page(a.url).box?.done, "the fill");
  const tab = b.tabOf(a.url)!.id;
  // whatever a script in the page manages to send: only its own job, and nothing of the rest
  for (const type of ["me", "search", "workspace", "fill", "look", "colddoor-state"]) assert.equal(await b.inside({ type, tabId: tab }, tab), "ignored", type);
  await b.inside({ type: "applied", job: other.job, workspace: idOf(con) }, tab);
  assert.deepEqual([applied(a), applied(other)], ["applied", null]);
  // words that aren't there are looked for, not believed
  const c = role();
  await b.say({ type: "colddoor-open", job: c.job, url: c.url });
  await b.until(() => b.page(c.url).box?.done, "the fill");
  await b.inside({ type: "page-says" }, b.tabOf(c.url)!.id);
  assert.equal(last(c), null);
});

test("a job opened from ColdDoor fills once; where only you may press Fill it waits for that", async () => {
  await connect();
  const r = role();
  await b.say({ type: "colddoor-open", job: r.job, url: r.url });
  await b.until(() => b.page(r.url).box?.done, "the fill");
  const tab = b.tabOf(r.url)!;
  b.fireUpdated(tab.id);
  await wait(60);
  assert.equal(b.page(r.url).filled!.length, 1, "a reload doesn't fill again");
  const wd = role({}, { url: "https://acme.wd3.myworkdayjobs.com/en-US/jobs/job/77" });
  await b.say({ type: "colddoor-open", job: wd.job, url: wd.url });
  await b.until(() => b.page(wd.url).note, "a note");
  assert.match(b.page(wd.url).note!, /press Alt\+Shift\+F/);
  assert.equal(b.page(wd.url).filled, undefined);
  const done = await b.inside({ type: "fill", tabId: b.tabOf(wd.url)!.id, job: wd.job, workspace: 0 });
  assert.equal(done.done, true, JSON.stringify(done));
  assert.equal(b.page(wd.url).filled!.length, 1);
  // LinkedIn: not even when asked to
  const li = role({}, { url: "https://www.linkedin.com/jobs/view/78" });
  b.granted.push("https://*/*");
  const t = b.openTab(li.url);
  const no = await b.inside({ type: "fill", tabId: t.id, job: li.job });
  assert.deepEqual([no.terms, b.page(li.url).filled, b.page(li.url).looks], [true, undefined, undefined]);
});

test("Next opens the next one of today's list, leaving out what may have gone", async () => {
  await connect();
  const [a, c, d] = [role({}, { score: 95 }), role({ after: "silent" }, { score: 90 }), role({}, { score: 85 })];
  await fill([c]);
  await submit(c);
  await b.say({ type: "colddoor-open", job: a.job, url: a.url });
  await b.until(() => b.page(a.url).box?.done, "the fill");
  const tab = b.tabOf(a.url)!.id;
  const r = await b.inside({ type: "next" }, tab);
  assert.equal(r.job.id, d.job);
  await b.until(() => b.page(d.url).box?.done, "the next fill");
  assert.deepEqual([b.tabs.get(tab)!.url, b.page(d.url).filled!.length], [d.url, 1]);
  assert.match((await b.inside({ type: "next" }, tab)).message, /everything on today's list/);
});

// ---------------------------------------------------------------- every day

test("apply every day: from your hour, once a day, and only the job search", async () => {
  const [a, c] = [role({}, { score: 95 }), role({}, { score: 90 })];
  at(jobs, () => m.settings.saveSettings({ apply_daily: true, apply_daily_hour: 0, auto_submit: true }));
  await connect(jobs, [con]);
  b.alarm("daily");
  await wait(60);
  assert.equal(b.created.length, 0, "Regular Jobs isn't ticked for this browser");
  await connect();
  at(jobs, () => m.settings.saveSettings({ apply_daily: false }));
  b.alarm("daily");
  await wait(60);
  assert.equal(b.created.length, 0, "switched off");
  at(jobs, () => m.settings.saveSettings({ apply_daily: true }));
  b.alarm("daily");
  await b.until(() => b.page(a.url).presses && b.page(c.url).presses, "today's list");
  const list = await b.settled();
  assert.deepEqual([list[a.job].status, list[c.job].status], ["submitted", "submitted"]);
  role({}, { score: 80 });
  const asked = b.asked.filter((x) => x.op === "daily").length;
  b.alarm("daily");
  await wait(60);
  assert.equal(b.asked.filter((x) => x.op === "daily").length, asked);
});

test("installing opens the settings once; an update doesn't", async () => {
  b.installed("install");
  await b.until(() => b.options === 1, "the settings");
  b.installed("update");
  await wait(20);
  assert.equal(b.options, 1);
  assert.ok(b.alarms.has("daily"));
  assert.equal(ada.email, "ada@example.test");
});

// ---------------------------------------------------------------- 30 December: tabs, pop-ups, pause, skip, second tries

test("a finished page closes only if ColdDoor opened it, you're still on it, and you didn't switch that off", async () => {
  await connect();
  const [mine, stays, off, wrong] = [role(), role(), role(), role()];
  await fill([mine, stays, wrong]);
  b.page(wrong.url).after = "errors";
  await submit(mine);
  await b.until(() => !b.tabOf(mine.url), "the confirmed one to close");
  assert.equal((await b.list())[mine.job].status, "submitted");
  await submit(wrong);
  assert.ok(b.tabOf(stays.url) && b.tabOf(wrong.url), "one that waits, and one the site found fault with, stay open");
  b.store.local.closeDone = false;
  await fill([off]);
  await submit(off);
  await wait(60);
  assert.ok(b.tabOf(off.url), "you wanted them left open");
  b.store.local.closeDone = true;
  // a page you opened yourself, filled with the icon and sent there
  const own = role();
  const tab = b.openTab(own.url).id;
  await b.inside({ type: "fill", tabId: tab, job: own.job });
  await b.inside({ type: "applied", tabId: tab, job: own.job });
  await wait(60);
  assert.ok(b.tabOf(own.url), "never one of yours");
});

test("stopped right after Submit, while the page already said thank you: read then, counted once, and closed", async () => {
  await connect();
  autoOn();
  const r = role();
  b.page(r.url).onPress = () => b.kill();
  await b.say({ type: "colddoor-batch", submit: true, jobs: [r] });
  await b.until(() => b.page(r.url).presses, "Submit");
  await b.start();
  b.store.session.batch.items[r.job].at -= 4 * 60_000;
  b.alarm("batch");
  await b.until(async () => (await b.list())[r.job].status === "submitted", "the page's words");
  await b.until(() => !b.tabOf(r.url), "its tab to close");
  assert.deepEqual([last(r)!.state, b.page(r.url).presses, applied(r)], ["confirmed", 1, "applied"]);
});

test("whose tab it is outlives the worker: marked applied in ColdDoor, or stopped just before closing", async () => {
  await connect();
  const [marked, slow, elsewhere] = [role({ after: "silent" }), role(), role({ after: "silent" })];
  for (const r of [marked, elsewhere]) {
    await b.say({ type: "colddoor-open", job: r.job, url: r.url });
    await b.until(() => b.page(r.url).box?.done, "the fill");
  }
  const mine = b.openTab(`${marked.url}?mine`).id;
  b.kill();
  b.store.session = {}; // an update of the extension forgets this browser session
  await b.start();
  await b.say({ type: "colddoor-applied", job: marked.job, workspace: 0, applied: true });
  await b.until(() => ![...b.tabs.values()].some((t) => t.url === marked.url), "the marked one to close");
  assert.ok(b.tabs.has(mine), "the same page, opened by you, stays");
  // one you've taken somewhere else since is yours
  const gone = b.tabOf(elsewhere.url)!;
  gone.url = "https://boards.another.example/reading";
  await b.say({ type: "colddoor-applied", job: elsewhere.job, workspace: 0, applied: true });
  await wait(80);
  assert.ok(b.tabs.has(gone.id));
  // stopped in the seconds you're given to read it
  await b.say({ type: "colddoor-open", job: slow.job, url: slow.url });
  await b.until(() => b.page(slow.url).box?.done, "the fill");
  const tab = b.tabOf(slow.url)!;
  tab.active = true;
  b.page(slow.url).sent = true;
  void b.inside({ type: "page-says" }, tab.id);
  await b.until(() => Object.values(b.store.local.tabs as Record<string, { state: string }>).some((t) => t.state === "closing"), "it to be written down");
  b.kill();
  for (const t of Object.values(b.store.local.tabs as Record<string, { closeAt?: number }>)) t.closeAt = Date.now() - 1;
  await b.start();
  await b.until(() => !b.tabs.has(tab.id), "the next worker to close it");
});

test("an employer's Apply that opens a tab of its own: filled there, both close, and a page you opened to read stays", async () => {
  await connect();
  const r = role();
  const ad = r.url.replace(/(\d+)$/, "ad/$1");
  b.pages[ad] = { heading: "About this role", applyButton: true };
  await b.say({ type: "colddoor-open", job: r.job, url: ad });
  const from = b.tabOf(ad)!;
  const form = b.openFrom(from.id, r.url);
  await b.until(() => b.page(r.url).box?.done, "the fill in the new tab");
  const policy = b.openFrom(form.id, "https://boards.greenhouse.io/acme/privacy");
  b.page(r.url).sent = true;
  await b.inside({ type: "page-says" }, form.id);
  await b.until(() => !b.tabs.has(form.id) && !b.tabs.has(from.id), "both tabs to close");
  assert.ok(b.tabs.has(policy.id));
  assert.equal(applied(r), "applied");
});

test("a page's own pop-ups don't hold anything up: a skill that's there already is nothing, a question is yours", async () => {
  await connect();
  autoOn();
  const [skills, failed, sure, thanks] = [role(), role(), role(), role()];
  b.page(skills.url).popups = Array.from({ length: 10 }, () => ({ kind: "alert" as const, text: "Skill already added", on: "fill" as const }));
  b.page(failed.url).popups = [{ kind: "alert", text: "Something is wrong with this page.", on: "fill" }];
  b.page(sure.url).popups = [{ kind: "confirm", text: "Are you sure?", on: "submit" }];
  b.page(sure.url).after = "silent";
  b.page(thanks.url).popups = [{ kind: "alert", text: "Thank you for applying!", on: "submit" }];
  b.page(thanks.url).after = "silent";
  const list = await fill([skills, failed]);
  assert.deepEqual([list[skills.job].status, list[skills.job].note], ["ready", null]);
  assert.match(list[failed.job].note, /The page said: Something is wrong/);
  await fill([sure, thanks]);
  await submit(sure);
  assert.deepEqual([(await b.list())[sure.job].status, last(sure)!.state], ["page", "failed"], "it was answered with no, so nothing went out");
  assert.match((await b.list())[sure.job].message, /it asks “Are you sure\?”: press Submit on the page yourself/);
  await submit(thanks);
  assert.deepEqual([(await b.list())[thanks.job].status, last(thanks)!.proof], ["submitted", "Thank you for applying!"]);
  assert.ok([skills, failed, sure].every((r) => b.page(r.url).held === false), "the page has its pop-ups back afterwards");
});

test("pause, resume, skip and stop", async () => {
  await connect();
  autoOn();
  const list = [role(), role(), role(), role(), role()];
  await b.say({ type: "colddoor-batch", submit: true, jobs: list });
  const p = await b.say({ type: "colddoor-pause" });
  assert.equal(p.paused, true);
  await wait(120);
  const held = await b.list();
  assert.ok(list.every((r) => !b.page(r.url).presses), "nothing is sent while it's paused");
  assert.ok(list.some((r) => held[r.job].status === "queued"), "and nothing more is opened");
  const waiting = list.find((r) => held[r.job].status === "queued")!;
  assert.equal((await b.say({ type: "colddoor-skip", job: waiting.job })).items.find((i: Item) => i.job === waiting.job).status, "skipped");
  assert.equal((await b.say({ type: "colddoor-resume" })).paused, false);
  await b.until(async () => list.filter((r) => b.page(r.url).presses === 1).length === 4, "the other four");
  assert.equal(b.page(waiting.url).presses, undefined, "the skipped one never");
  const done = await b.settled();
  assert.deepEqual(list.map((r) => done[r.job].status).sort(), ["skipped", "submitted", "submitted", "submitted", "submitted"]);
  assert.ok(done[list[0].job].log.map((l: Item) => l.say).join(" > ").includes("Opening the page > Filling the form"), "each step is written down");

  const more = [role(), role(), role()];
  await b.say({ type: "colddoor-batch", submit: true, jobs: more });
  await b.say({ type: "colddoor-stop" });
  await wait(120);
  assert.ok(more.every((r) => !b.page(r.url).presses), "stopped: none is sent, not even the one being filled");
});

test("a page that won't answer is tried once more, then left, and the rest goes on; forty go in, not twenty-five", async () => {
  await connect();
  const [bad, good] = [role(), role()];
  b.page(bad.url).onFill = () => {
    throw new Error("The page stopped answering.");
  };
  const tries = async () => (await b.list())[bad.job].log.filter((l: Item) => l.say.startsWith("Filling")).length;
  let list = await fill([bad, good]);
  assert.deepEqual([list[bad.job].status, list[good.job].status, await tries()], ["retry", "ready", 1]);
  for (let i = 0; i < 2; i++) {
    b.store.session.batch.items[bad.job].at -= 3 * 60_000;
    b.alarm("batch");
    list = await b.settled();
  }
  assert.deepEqual([list[bad.job].status, await tries()], ["failed", 2], "never for ever");
  const many = Array.from({ length: 40 }, () => role());
  assert.equal((await b.say({ type: "colddoor-batch", jobs: many })).items.filter((i: Item) => many.some((r) => r.job === i.job)).length, 40);
  await b.say({ type: "colddoor-stop" });
});
