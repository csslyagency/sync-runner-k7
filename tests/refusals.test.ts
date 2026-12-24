import assert from "node:assert/strict";
import { test } from "node:test";
import { holdsUp, saysMore, type ListingAnswer } from "../lib/relevance/ai-reading";
import { judge, type Judged } from "../lib/relevance/judge";
import { openFor, openOf, visaIn, type Where } from "../lib/relevance/open";
import { NO_PREFS, prefsOf, type OpportunityPrefs } from "../lib/relevance/prefs";
import { readPost } from "../lib/relevance/read";
import { regularSeeker, type RegularFrom } from "../lib/relevance/seeker";
import type { JobWishes } from "../lib/types";
import { NO_WISHES } from "../lib/wishes";
import { HOUR, iso } from "./helpers";

/** A listing that says no: the words of a no are mostly the words of a yes, so each kind is tried both ways. Made-up posts only. */

const WORK = " You'll write code every day in React, Node.js and Python, review pull requests, design REST APIs and deploy to AWS with Docker.";
const lives = (home: Where["home"], o: Partial<Where> = {}): Where => ({ home, allowed: home, relocate: "no", offset: null, ...o });
const can = (text: string, me: Where, location = "Remote") => openFor(openOf({ title: "Software engineer", text: `${text}${WORK}`, location }), me);
const IN = lives(["IN"]);
const US = lives(["US"]);

test("help with a visa: an offer is an offer, and a refusal in any words is none", () => {
  const offers = [
    "Visa sponsorship available.", "We offer visa sponsorship and relocation.", "We are able to sponsor visas.", "We will sponsor your work visa.", "Benefits: health, visa sponsorship, equity.", "Visa support is provided.",
    "Plan your work around your life, and not your life around work! - We offer full visa and relocation support for international candidates", "No matter where you live, we can sponsor your visa.", "We not only sponsor visas, we pay for the flight too.",
  ];
  for (const t of offers) assert.equal(visaIn(t)?.help, "yes", t);
  const refusals = [
    "Visa sponsorship cannot be provided.", "Visa sponsorship cannot be offered for this role.", "Applicants requiring visa sponsorship cannot be considered.", "We aren't able to sponsor visas.", "We are not able to sponsor visas at this time.",
    "Unfortunately we can’t sponsor visas.", "Visa sponsorship is not available.", "Visa sponsorship isn't available for this position.", "Visa sponsorship: no", "Is visa sponsorship offered? No.", "We won't sponsor visas.",
    "Candidates who need sponsorship will not be considered.", "We do not provide visa support.", "This role does not offer visa sponsorship.", "No visa sponsorship.", "We never sponsor work visas.", "Candidates must not require visa sponsorship.", "Work permits cannot be sponsored.",
  ];
  for (const t of refusals) assert.equal(visaIn(t)?.help, "no", t);
  for (const t of ["You'll work on Visa and Mastercard payments.", "Visa sponsorship details were not provided.", "We're a small team."]) assert.equal(visaIn(t), null, t);
  // and so for somebody who would move
  const mover = lives(["IN"], { relocate: "sponsored" });
  assert.equal(can("Visa sponsorship is available.", mover, "Berlin, Germany (on-site)").can, "yes");
  for (const t of ["Visa sponsorship cannot be provided.", "We aren't able to sponsor visas.", "Applicants requiring visa sponsorship cannot be considered."]) assert.equal(can(t, mover, "Berlin, Germany (on-site)").can, "no", t);
});

test("countries it can't take people from: out for them, and no yes for anybody else", () => {
  const refusals = [
    "Not open to candidates from India.", "We currently cannot hire in India.", "We are not able to hire in India at this time.", "We're unable to hire people in India.", "This role is not available in India.", "We can't hire contractors in India or Pakistan.",
    "Unfortunately, we do not accept applications from India.", "Applicants from India will not be considered.", "Candidates based in India are not eligible.", "Residents of India cannot apply.",
    "We cannot hire contractors located in the following countries: India, Pakistan, Cuba.", "We're not able to hire in countries such as India and Pakistan.", "We hire anywhere in the world except India.", "Work from anywhere in the world (excluding India and China).",
  ];
  for (const t of refusals) {
    const mine = can(t, IN);
    assert.equal(mine.can, "no", `${t} → ${JSON.stringify(mine)}`);
    assert.match(mine.why[0], /can't take people in India/, t);
    const theirs = can(t, US);
    assert.notEqual(theirs.can, "no", t);
    assert.equal(theirs.can, /anywhere/.test(t) ? "yes" : "check", `${t}: it doesn't say it's open to anybody`);
  }
  // of a region, all but the one it leaves out
  const europe = openOf({ title: "Software engineer", text: `Open to candidates in Europe, except Germany.${WORK}`, location: "Remote" });
  assert.deepEqual([openFor(europe, lives(["FR"])).can, openFor(europe, lives(["DE"])).can], ["yes", "no"]);
  // living there with a right to work elsewhere: to be asked
  assert.equal(can("We hire anywhere in the world except India.", lives(["IN"], { allowed: ["IN", "DE"] })).can, "check");
});

test("a no about something else takes nothing away", () => {
  for (const [t, me, want] of [
    ["We can't wait to hire in India!", IN, "check"],
    ["We don't just hire in India, we hire anywhere in the world.", IN, "yes"],
    ["Not available in California or Colorado. Candidates must be based in the US.", US, "yes"], // some states aren't the country
    ["You must be based in the US. We can't sponsor visas.", IN, "no"],
    ["We cannot hire outside the United States.", IN, "no"],
    ["We cannot hire outside the United States.", US, "yes"],
    ["Applicants from outside the United States will not be considered.", IN, "no"],
    ["Applicants from outside the United States will not be considered.", US, "yes"],
    ["We don't care where you live, we hire globally.", IN, "yes"],
    ["No matter where you are, we hire worldwide.", IN, "yes"],
    ["This role is not eligible for sponsorship in the United States.", US, "check"],
    ["We are not considering candidates in the United States who require sponsorship.", US, "check"],
    ["Contractors in the United States are not eligible for benefits.", US, "check"],
    ["Work from anywhere in the world. Private health insurance for everyone except US employees.", US, "yes"],
    ["Contractors in India are not eligible for this role.", IN, "no"],
  ] as const) {
    const d = can(t, me);
    assert.equal(d.can, want, `${t} → ${JSON.stringify(d)}`);
  }
});

test("what you don't have to be, or where they don't hire, is no place you must be in, nor the whole world", () => {
  for (const t of ["You don't need to be located in the United States.", "You do not have to live in Germany.", "This role isn't US only.", "We cannot hire globally.", "We don't hire worldwide.", "We're unable to hire from anywhere."]) {
    const o = openOf({ title: "Software engineer", text: `${t}${WORK}`, location: "Remote" });
    assert.deepEqual([o.only, o.anywhere], [[], false], t);
    assert.equal(openFor(o, IN).can, "check", t);
  }
  const need = (t: string) => openOf({ title: "Software engineer", text: `${t}${WORK}`, location: "Remote" });
  for (const t of ["US citizenship is not required.", "You don't need to be authorized to work in the United States."]) assert.equal(need(t).permit, null, t);
  for (const t of ["US citizenship is required.", "If you are not authorized to work in the United States, please don't apply."]) assert.ok(need(t).permit, t);
});

test("a country its own location names and its text refuses: two answers, so you're asked", () => {
  const o = openOf({ title: "Software engineer", text: `We cannot hire in India right now.${WORK}`, location: "Remote, India" });
  const d = openFor(o, IN);
  assert.equal(d.can, "check");
  assert.match(d.why[0], /listed for India, but the text says it can't take people there/);
  const elsewhere = (text: string) => openFor(openOf({ title: "Software engineer", text: `${text}${WORK}`, location: "Remote, Asia" }), IN);
  assert.equal(elsewhere("").can, "yes");
  assert.equal(elsewhere("You must be based in Canada.").can, "check");
  assert.match(elsewhere("You must be based in Canada.").why[0], /listed for India, but the text says “must be based in Canada”: ask before you apply/);
  assert.equal(elsewhere("If you live in California, state law gives you some rights.").can, "yes", "a notice for some isn't a place to be");
});

const someone = (o: { location?: string; prefs?: Partial<OpportunityPrefs>; wishes?: Partial<JobWishes> } = {}) =>
  regularSeeker({ profile: { headline: "", location: o.location ?? "", analysis: null, preferences: { roles: [], skills: ["React"], locations: ["x", "y"], remote_ok: true, relocate_ok: false, avoid: [], max_years_required: 5, wishes: { ...NO_WISHES, titles: ["Software engineer"], ...o.wishes } } } as RegularFrom["profile"], prefs: { ...prefsOf(NO_PREFS), ...o.prefs } });
const see = (text: string, me: ReturnType<typeof someone>, location = "Remote"): Judged => judge({ title: "Software engineer", company: "Acme", reading: readPost({ title: "Software engineer", text: `${text}${WORK}`, location }), postedAt: iso(Date.now() - HOUR), channel: "form", text }, me);

test("nobody knows where you live: only a job open to anybody anywhere is for you, the rest is asked", () => {
  const nowhere = someone({ wishes: { places: [] } });
  assert.deepEqual([nowhere.where.home, nowhere.where.allowed], [[], []]);
  assert.equal(see("Work from anywhere in the world.", nowhere).verdict, "fit");
  for (const [t, at] of [["Candidates must be based in Germany.", "Remote"], ["", "Berlin, Germany (on-site)"], ["", "Remote"]] as const) {
    const d = see(t, nowhere, at);
    assert.deepEqual([d.verdict, d.code], ["review", "unsaid"], `${t} ${at}`);
  }
  assert.match(see("Candidates must be based in Germany.", nowhere).why[0], /haven't said where you live/);
  assert.equal(see("Candidates must be based in Germany.", someone({ location: "Berlin, Germany" })).verdict, "fit");
});

test("“act on the ones that don't say”: only the silent ones, never one that contradicts itself", () => {
  const me = someone({ location: "Pune, India", prefs: { unsure: true } });
  assert.equal(see("", me).verdict, "fit");
  const torn = see("We cannot hire in India right now.", me, "Remote, India");
  assert.equal(torn.verdict, "review");
  assert.equal(see("We cannot hire in India right now.", me).verdict, "out");
  assert.equal(see("We cannot hire in Russia right now.", me).verdict, "fit", "nothing against somebody in India");
  const nowhere = someone({ wishes: { places: [] }, prefs: { unsure: true } });
  assert.equal(see("We cannot hire in Russia right now.", nowhere).verdict, "review", "it may be against them");
  assert.deepEqual([see("", nowhere).verdict, see("Candidates must be based in Germany.", nowhere).verdict], ["fit", "review"]);
});

test("the AI's word needs words that show it: a profession by its work, a place by a yes", () => {
  const NOTHING: ListingAnswer = { field: "unknown", areas: [], category: "", does: [], work_quote: "", employment: "unknown", employment_quote: "", skills: [], years: null, open_to: "unknown", places: [], open_quote: "", permit: "not_asked", permit_quote: "", abroad: "unknown", abroad_quote: "", agencies: "unknown", relevance: 50, eligible: "unknown", confidence: 0.95, reasons: [] };
  const text = "We are a fast-growing startup backed by great investors. You'll ship production code with us. We cannot hire in India. Our customers in Canada love it. We can't employ people from anywhere in the world. You may sit in Portugal or Spain.";
  const x = (a: Partial<ListingAnswer>) => holdsUp({ ...NOTHING, ...a }, { title: "Rockstar", location: "Remote", text }, "m");
  assert.equal(saysMore(x({ field: "software", work_quote: "We are a fast-growing startup" })), false, "about the company");
  assert.equal(x({ field: "software", work_quote: "We are a fast-growing startup", does: ["ship production code"] }).work, "ship production code");
  assert.equal(saysMore(x({ field: "health", work_quote: "ship production code" })), false, "another profession's work");
  assert.equal(saysMore(x({ open_to: "some_places", places: ["India"], open_quote: "We cannot hire in India" })), false, "a no");
  assert.equal(saysMore(x({ open_to: "some_places", places: ["Canada"], open_quote: "Our customers in Canada love it" })), false, "about somebody else");
  assert.equal(saysMore(x({ open_to: "anywhere", open_quote: "We can't employ people from anywhere in the world" })), false);
  assert.deepEqual(x({ open_to: "some_places", places: ["Portugal", "Spain"], open_quote: "You may sit in Portugal or Spain" }).only?.sort(), ["ES", "PT"]);
});
