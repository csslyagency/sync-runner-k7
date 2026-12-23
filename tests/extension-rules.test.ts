import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { readsAsReceived, receivedIn } from "../extension/received.js";
import { mayDo, siteFor, siteForAll, SITES } from "../extension/sites.js";
import { afterFill, canMove, canStart, move, restored, resultOf, signsOf, slim, STATUSES, verdict, type Item, type Status } from "../extension/states.js";
import { questionKey } from "../lib/saved-answers";

/** The browser extension's rules that need no browser: what counts as "it arrived", what may happen when, and where. */

const EXT = path.join(import.meta.dirname ?? __dirname, "..", "extension");
const manifest = JSON.parse(fs.readFileSync(path.join(EXT, "manifest.json"), "utf8")) as { version: string; permissions: string[]; host_permissions: string[]; optional_host_permissions: string[]; externally_connectable: { matches: string[] } };

test("only a site's own words that it got the application count", () => {
  for (const yes of [
    "Thank you for applying!",
    "Thanks so much for your application.",
    "Your application has been submitted.",
    "Application received",
    "Application submitted successfully",
    "We've received your application and will be in touch.",
    "You've successfully applied to Backend Engineer",
    "Your submission was successful. Submission received.",
    "Vielen Dank für deine Bewerbung!",
    "Merci pour votre candidature",
    "Votre candidature a bien été envoyée.",
    "Gracias por postularte",
    "Grazie per la tua candidatura",
    "Obrigado por se candidatar",
    "Bedankt voor je sollicitatie",
    "Tack för din ansökan",
  ])
    assert.ok(readsAsReceived(yes), yes);
  for (const no of [
    "Thank you for your interest in Acme. This role is closed.", // a closed job says that too
    "Your application is complete. Review it and press Submit.", // the last step before Submit
    "Once your application is submitted, we'll email you.",
    "If you've already applied to this role, there's no need to apply again.",
    "Your application could not be submitted.",
    "Unable to send: application not received",
    "By submitting your application you agree to our terms.",
    "Apply now",
    "Submit application",
    "Application form",
    "",
  ])
    assert.ok(!readsAsReceived(no), no);
  // one sentence that says so, among others that don't
  assert.deepEqual(receivedIn("Please fix the errors below. Thank you for applying to Acme.\nWe're hiring for more roles"), ["Thank you for applying to Acme."]);
});

test("after Submit: the site's new words are proof, everything else is only a sign", () => {
  const before = { url: "https://jobs.example/apply?x=1", said: ["Thank you for applying to one of our roles."] };
  const page = (o: object = {}) => ({ url: "https://jobs.example/apply", said: [], invalid: [], errors: [], captcha: false, signIn: false, thanks: false, reference: null, ...o });
  // it was there before Submit: says nothing about this press
  assert.equal(verdict(before, [page({ said: before.said })], { seconds: 10 }), null);
  assert.deepEqual(verdict(before, [page({ said: [...before.said, "Application received."], reference: "REF-123" })], { seconds: 1 }), { state: "submitted", proof: "Application received.", reference: "REF-123" });
  // an address like /thanks, the form gone, the button gone: no proof
  assert.equal(verdict(before, [page({ url: "https://jobs.example/thanks", thanks: true })], { gone: true, seconds: 30 }), null);
  // the page complains, once it had a moment to
  assert.equal(verdict(before, [page({ invalid: ["Phone"] })], { seconds: 1 }), null);
  assert.equal(verdict(before, [page({ invalid: ["Phone"] })], { seconds: 4 })?.state, "errors");
  assert.equal(verdict(before, [page({ captcha: true })], { seconds: 4 })?.state, "captcha");
  assert.equal(verdict(before, [page({ signIn: true })], { gone: true, seconds: 4 })?.state, "sign-in");
  // a word of thanks in one frame beats an old error in another
  assert.equal(verdict(before, [page({ errors: ["Wrong"] }), page({ said: ["Thanks for applying"] })], { seconds: 5 })?.state, "submitted");
  assert.deepEqual(signsOf(before, [page({ url: "https://jobs.example/thanks", thanks: true, errors: ["Something went wrong"] })], { gone: true }), [
    "The form went away",
    "The new address looks like a thank-you page",
    "The page moved to another address",
    "It showed: Something went wrong",
  ]);
  assert.deepEqual(signsOf(before, [], {}), ["The page couldn't be read any more"]);
});

test("what a press came to: sent, nothing sent, or nobody knows", () => {
  assert.equal(resultOf({ state: "submitted", pressed: true }), "submitted");
  assert.equal(resultOf({ state: "missing", pressed: false }), "not-sent");
  assert.equal(resultOf({ state: "errors", pressed: true }), "not-sent"); // the site turned it down
  for (const state of ["captcha", "sign-in", "unknown", "gone"]) assert.equal(resultOf({ state, pressed: true }), "unknown", state);
});

test("an application that may have gone out is never started, filled or pressed again", () => {
  const item = (status: Status) => ({ job: 1, workspace: 0, url: "https://x.example/1", title: "Role", company: "Co", status, message: null, at: 1 }) as unknown as Item;
  for (const s of ["unsure", "submitting", "submitted"] as const) {
    assert.ok(!canStart(item(s)), s);
    for (const to of ["queued", "opening", "filling", "ready", "submitting"] as const) if (to !== s && !(s === "submitting" && to === "ready")) assert.ok(!canMove(s, to), `${s} → ${to}`);
  }
  for (const s of ["failed", "closed", "blocked"] as const) assert.ok(canStart(item(s)), s);
  assert.ok(canStart(null));
  // a step that isn't allowed changes nothing at all
  const unsure = item("unsure");
  assert.equal(move(unsure, { status: "filling", message: "again" }), unsure);
  assert.equal(move(unsure, { status: "submitted" }).status, "submitted");
  // every state can be left again, and leads only to states there are
  for (const s of STATUSES) assert.ok(STATUSES.some((t) => t !== s && canMove(s, t)), s);
});

test("after a restart: what may have gone out waits for your word, the rest can be filled again, nothing goes by itself", () => {
  const now = Date.now();
  const item = (job: number, status: Status, at = now) => ({ job, workspace: 0, url: "https://x.example", title: "T", company: "C", status, message: "m", auto: true, tabId: 7, missing: [{ id: "a" }], ai: [{ id: "b", answer: "private words" }], at }) as unknown as Item;
  const list = { order: [1, 2, 3, 4, 5], items: { 1: item(1, "submitting"), 2: item(2, "ready"), 3: item(3, "submitted"), 4: item(4, "unsure"), 5: item(5, "ready", now - 8 * 86_400_000) } };
  const kept = { order: list.order, items: Object.fromEntries(Object.entries(list.items).map(([id, i]) => [id, slim(i) as Item])) };
  assert.ok(!JSON.stringify(kept).includes("private words"), "answers aren't kept on disk");
  const b = restored(kept, now);
  assert.deepEqual(b.order, [1, 2, 3, 4], "a week-old one is gone");
  assert.deepEqual(Object.values(b.items).map((i) => [i.job, i.status, i.auto, i.tabId]), [
    [1, "unsure", false, null],
    [2, "closed", false, null],
    [3, "submitted", false, null],
    [4, "unsure", false, null],
  ]);
  assert.deepEqual(restored(undefined, now), { order: [], items: {} });
});

test("a filled form is ready only when nothing it needs is open", () => {
  const need = (required: boolean) => ({ id: "x", label: "Phone", question: "Phone", type: "text", required });
  assert.equal(afterFill({ missing: [], resumeBox: false }).status, "ready");
  assert.equal(afterFill({ missing: [need(false)] }).status, "ready"); // optional ones may stay empty
  assert.equal(afterFill({ missing: [need(true)] }).status, "needs");
  assert.equal(afterFill({ missing: [], resumeBox: true, resume: "none" }).status, "needs");
  assert.equal(afterFill({ missing: [], resumeBox: true, resume: "none", resumeRequired: false }).status, "ready");
  assert.equal(afterFill({ missing: [], resumeBox: true, resume: "kept" }).status, "ready");
  assert.match(afterFill({ missing: [], steps: true }).message ?? "", /next step/);
});

test("each site is treated by its own rule, and one nobody has read about is never submitted to by itself", () => {
  const mode = (host: string) => siteFor(host).mode;
  assert.equal(mode("job-boards.greenhouse.io"), "submit");
  assert.equal(mode("my.greenhouse.io"), "hand"); // its own terms, stricter than the boards'
  assert.equal(mode("jobs.lever.co"), "submit");
  assert.equal(mode("jobs.ashbyhq.com"), "fill");
  assert.equal(mode("acme.wd5.myworkdayjobs.com"), "press");
  for (const h of ["www.linkedin.com", "in.indeed.com", "indeed.co.uk", "uk.indeed.com", "www.upwork.com", "www.freelancer.in", "www.naukri.com", "nz.seek.com"]) assert.equal(mode(h), "hand", h);
  // a name inside another host's name is somebody else
  for (const h of ["careers.acme.com", "indeed.example.com", "notlinkedin.com", "lever.co.evil.example"]) assert.deepEqual([siteFor(h).mode, siteFor(h).known], ["fill", false], h);
  const own = siteFor("careers.acme.com");
  assert.ok(mayDo(own, "list") && mayDo(own, "press") && !mayDo(own, "submit"));
  assert.ok(!mayDo(siteFor("www.linkedin.com"), "press"));
  assert.ok(mayDo(siteFor("app.rippling.com"), "press") && !mayDo(siteFor("app.rippling.com"), "list"));
  // a company's page with a careers service's form in a frame: the form's rule; the strictest one wins
  assert.equal(siteForAll(["https://careers.acme.com/jobs/1", "https://jobs.ashbyhq.com/acme/1"]).mode, "fill");
  assert.equal(siteForAll(["https://careers.acme.com/jobs/1", "https://boards.greenhouse.io/embed/job_app?token=1"]).mode, "submit");
  assert.equal(siteForAll(["https://boards.greenhouse.io/acme/jobs/1", "https://www.linkedin.com/x"]).mode, "hand");
  assert.equal(siteForAll(["about:blank", "nonsense"]).mode, "fill");
  for (const s of SITES) if (s.mode !== "submit") assert.ok(s.why, `${s.name} says why`);
});

test("the extension asks for no site it stays out of, and lets no page but ColdDoor's talk to it", () => {
  const hosts = manifest.host_permissions.map((p) => new URL(p.replace("*.", "")).hostname).filter((h) => h !== "colddoor.vercel.app");
  for (const h of hosts) {
    const rule = siteFor(h === "greenhouse.io" ? "boards.greenhouse.io" : h);
    assert.ok(rule.known && rule.mode !== "hand", `${h}: ${rule.mode}`);
  }
  assert.ok(manifest.host_permissions.every((p) => p.startsWith("https://")));
  // every other site only once you allow it
  assert.deepEqual(manifest.permissions.slice().sort(), ["activeTab", "alarms", "scripting", "storage"]);
  assert.ok(manifest.optional_host_permissions.includes("https://*/*") && !manifest.host_permissions.some((p) => /^\w+:\/\/\*\/|<all_urls>/.test(p)));
  assert.deepEqual(manifest.externally_connectable.matches, ["https://colddoor.vercel.app/*", "http://localhost/*", "http://127.0.0.1/*"]);
});

test("the form filler and the server call the same question the same", () => {
  const source = fs.readFileSync(path.join(EXT, "form.js"), "utf8");
  const at = source.indexOf("const questionKey = (q) =>");
  const body = source.slice(at + "const questionKey = ".length, source.indexOf(";", at));
  const theirs = new Function(`return ${body}`)() as (q: string) => string;
  for (const q of ["Available To Join (in days) *", "available to join in days (required)", "C++ / C# experience?", "Años de experiencia", "Notice period  (optional)", "LinkedIn URL:", "How many years of .NET?", "  "]) assert.equal(theirs(q), questionKey(q), q);
});
