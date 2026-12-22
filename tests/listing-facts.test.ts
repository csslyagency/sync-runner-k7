import assert from "node:assert/strict";
import { test } from "node:test";
import { classify, notAnOffer, riskFlags } from "../lib/freelance/classify";
import { factsOf, hoursIn, modeOf, monthsIn, payIn, permitIn, whoIn, yearsIn } from "../lib/freelance/facts";
import { hoursApart, limitsIn, myCountries, offsetOf, openTo, placesIn, zoneIn } from "../lib/places";
import { normalTitle, roleFor, tidyPresets, titleFit } from "../lib/roles";

/** What a post says, read by rules: every example here is made up. */

const pay = (s: string) => {
  const p = payIn(s);
  return p && [p.min, p.max, p.currency, p.per];
};

test("pay is read as it's written: amount, currency and for how long, and nothing that isn't pay", () => {
  const examples: [string, ReturnType<typeof pay>][] = [
    ["Rate: $50-70/hr", [50, 70, "USD", "hour"]],
    ["Day rate £450-£500 outside IR35", [450, 500, "GBP", "day"]],
    ["180 – 220 zł/h + VAT on B2B", [180, 220, "PLN", "hour"]],
    ["Salary: ₹12-18 LPA", [1200000, 1800000, "INR", "year"]],
    ["salary up to €85.000", [null, 85000, "EUR", "year"]],
    ["$5k fixed", [5000, 5000, "USD", "project"]],
    ["Budget is around $5,000-$8,000 for the project", [5000, 8000, "USD", "project"]],
    ["AED 15,000 a month plus visa", [15000, 15000, "AED", "month"]],
    ["from $40/h", [40, null, "USD", "hour"]],
    ["up to £90/hr", [null, 90, "GBP", "hour"]],
    ["$90-110k", [90000, 110000, "USD", null]],
    ["monthly retainer of $2,500", [2500, 2500, "USD", "month"]],
    ["Paying $25 per article", [25, 25, "USD", "project"]],
    ["CA$45/hour", [45, 45, "CAD", "hour"]],
    ["$45 AUD per hour", [45, 45, "AUD", "hour"]],
    ["CHF 110-130 / h", [110, 130, "CHF", "hour"]],
    ["Rs 40,000 per month", [40000, 40000, "INR", "month"]],
    ["Backed by $5 million in funding. Pay: $60/hour", [60, 60, "USD", "hour"]],
    ["We raised $12M Series A and process $3 billion a year", null],
    ["You will manage budgets of up to $50,000 per month in ad spend", null],
    ["registration fee of $50", null],
    ["$1,000 signing bonus", null],
    ["We have 40 people and 3,000 customers", null],
  ];
  for (const [text, want] of examples) assert.deepEqual(pay(text), want, text);
});

test("length, hours and years: only when the post means the work, not its history or notice", () => {
  const at = Date.parse("2026-12-22");
  const months: [string, number | null][] = [["6-month contract", 6], ["3-6 months contract", 3], ["Contract length: 12 months", 12], ["a 6 week project", 1.4], ["until the end of June", 7], ["maternity cover for 9 months", 9], ["ends in March 2027", 4], ["a two-year fixed-term contract", 24], ["at least 3 months of experience", null], ["3 months probation", null], ["with 2 weeks notice", null], ["We've doubled in the last 12 months", null]];
  for (const [text, want] of months) assert.equal(monthsIn(text, at), want, text);
  const hours: [string, number | null][] = [["20 hours per week", 20], ["10-15 hrs/week", 15], ["two days a week", 16], ["20-hour week", 20], ["we work 24 hours a day", null], ["3 days a week in the office", null], ["hybrid, 2 days a week", null]];
  for (const [text, want] of hours) assert.equal(hoursIn(text), want, text);
  const years: [string, number | null][] = [["5+ years of experience", 5], ["3-5 years' experience", 3], ["minimum of two years", 2], ["we have been in business for 12 years", null], ["2 years contract", null], ["18 years old or over", null]];
  for (const [text, want] of years) assert.equal(yearsIn(text), want, text);
});

test("where the work is done, and who may take it", () => {
  const modes: [string, string, unknown][] = [["Remote", "", "remote"], ["Berlin", "Hybrid work model", "hybrid"], ["London", "3 days per week in the office", "hybrid"], ["Dubai", "On-site at our clinic", "onsite"], ["", "remote is not possible", "onsite"], ["Pune", "Build things", null], ["", "We need a remote control app", null]];
  for (const [where, text, want] of modes) assert.equal(modeOf(where, text), want, `${where} | ${text}`);
  const who: [string, unknown][] = [["No agencies please", "individuals"], ["No recruitment agencies please", null], ["W2 only, no C2C", "employees"], ["C2C or W2 welcome", null], ["no freelancers, only agencies", "companies"], ["agencies welcome", null]];
  for (const [text, want] of who) assert.equal(whoIn(text), want, text);
  assert.deepEqual(permitIn("must have the right to work in the UK")?.in, ["GB"]);
  assert.deepEqual(permitIn("No visa sponsorship")?.in, []);
  assert.equal(permitIn("We sponsor visas"), null);
  assert.equal(permitIn("EU work permit required")?.in.length, 27);
});

test("places: countries, cities, states and regions, and limits said in a sentence", () => {
  const open: [string, "yes" | "no" | "unsaid"][] = [["USA Only", "no"], ["Remote (US or Canada)", "no"], ["Anywhere in the World", "yes"], ["Bengaluru, KA, IN", "yes"], ["Austin, TX", "no"], ["EMEA only", "no"], ["Remote", "unsaid"], ["", "unsaid"], ["Atlanta, Georgia", "no"], ["Singapore", "no"]];
  for (const [where, want] of open) assert.equal(openTo(["IN"], placesIn(where)), want, where);
  assert.deepEqual(limitsIn("You must be based in the US to apply.")?.countries, ["US"]);
  assert.deepEqual(limitsIn("Contractors must be based in Poland")?.countries, ["PL"]);
  assert.equal(limitsIn("must be located in US time zones"), null, "a time zone isn't a country limit");
  assert.equal(limitsIn("We must be based in reality"), null);
  assert.deepEqual(myCountries(["India", "uk", "Narnia"]), { countries: ["IN", "GB"], unknown: ["Narnia"] });
});

test("working days are compared in hours", () => {
  const india = offsetOf("Asia/Kolkata")!;
  assert.equal(india, 5.5);
  assert.equal(offsetOf("nope"), null);
  assert.equal(zoneIn("part-time pt"), null);
  assert.equal(hoursApart(india, zoneIn("IST shift")!), 0);
  assert.equal(hoursApart(india, zoneIn("at least 4 hours overlap with PST")!), 10.5, "round the clock: 13.5 one way is 10.5 the other");
  assert.equal(zoneIn("at least 4 hours overlap with PST")?.overlap, 4);
});

test("a title is the role someone wants when it says the same thing in other words", () => {
  const cases: [string, string, "same" | "close" | null][] = [
    ["Senior React.js Engineer", "React developer", "same"],
    ["React Native Developer", "React developer", null],
    ["Backend Developer", "Software engineer", "close"],
    ["Software Engineer II", "SDE 2", "same"],
    ["SDE II - Payments", "SDE 1", null],
    ["Software Engineer", "SDE 1", "close"],
    ["Senior Software Engineer", "SDE 1", null],
    ["Full-Stack Engineer", "Full stack developer", "same"],
    ["Generative AI Engineer", "GenAI engineer", "same"],
    ["Large Language Model Engineer", "LLM engineer", "same"],
    ["Mechanical Engineer", "Developer", null],
    ["Real Estate Developer", "Developer", null],
    ["Go-to-market manager", "Golang developer", null],
    ["Go Developer", "Golang developer", "same"],
    ["Senior UI/UX Designer", "UX designer", "same"],
    ["Registered Nurse", "Nurse", "same"],
    ["What's next for engineers", "Next.js developer", null],
  ];
  for (const [title, role, want] of cases) assert.equal(titleFit(title, role), want, `${title} | ${role} | ${normalTitle(title)}`);
  assert.deepEqual(roleFor("Build an MVP for a booking app", "…", [], ["mvp"]), { name: "MVP builds", how: "same" });
  assert.equal(roleFor("Senior Accountant", "Full time", ["React developer"], ["mvp"]), null);
  assert.deepEqual(tidyPresets(["react", "nonsense", "react"]), ["react"]);
});

const kind = (title: string, text = "", employment = "") => classify({ title, text, employment, tags: [], source: "x" }).cls;

test("the kind of work: clients' and employers' posts apart from self-promotion, and unclear ones left to you", () => {
  const cases: [string, string, string, string][] = [
    ["Software agency wanted", "We need a team to rebuild our portal.", "", "agency"],
    ["Agency account manager", "You have agency experience. Permanent role, 25 days holiday.", "", "full_time"],
    ["Graphic designer", "We are a creative agency hiring a full-time designer in our studio.", "", "full_time"],
    ["Smart Contract Engineer", "Solidity. Permanent position with equity.", "", "full_time"],
    ["Commercial Lawyer", "Draft and negotiate supplier contracts.", "", "uncertain"],
    ["For hire: senior React developer", "I'm a React developer looking for new clients.", "", "irrelevant"],
    ["I build MVPs for startups", "We help startups ship in 4 weeks. DM me for a free quote.", "", "irrelevant"],
    ["Looking for a React developer", "I'm a founder and I need a developer for a small project.", "", "freelance"],
    ["Python bootcamp", "Register now for our workshop. Early-bird tickets until Friday.", "", "irrelevant"],
    ["Backend developer", "B2B contract, 180 PLN/h net + VAT.", "", "b2b"],
    ["HR generalist (maternity cover)", "12 months fixed-term.", "", "fixed_term"],
    ["Data engineer", "Permanent or contract, both considered.", "", "uncertain"],
    ["Monthly retainer: SEO writer", "", "", "retainer"],
    ["Translator needed", "Freelance translators for a one-off project", "", "freelance"],
    ["Nurse", "Contract", "Contract", "contract"],
  ];
  for (const [title, text, label, want] of cases) assert.equal(kind(title, text, label), want, title);
  assert.ok(notAnOffer("For hire: designer", "Available for freelance projects. My rates start at $40/h."));
  assert.equal(notAnOffer("Looking for a designer", "We need a logo. Budget $300."), null);
});

test("warning signs: fees, papers, chat-only contact, unpaid work, hidden links; not the words by themselves", () => {
  const flags = (text: string) => riskFlags({ title: "", text });
  for (const bad of ["Send a scan of your passport and bank details", "Message us on WhatsApp only", "Apply: https://bit.ly/abc", "Unpaid test project first"]) assert.ok(flags(bad).length, bad);
  for (const fine of ["We never ask for a registration fee: no fees at all.", "You must hold a valid UK driver's licence", "Signal processing engineer. https://example.com", "crypto exchange looking for a Solidity developer; salary in EUR"]) assert.deepEqual(flags(fine), [], fine);
});

test("long or hostile text takes a few milliseconds, never seconds", () => {
  const texts = ["a ".repeat(2000), "1 2 3 4 5 6 7 8 9 10 - 20 ".repeat(150), "must be based in ".repeat(240), "$1 ".repeat(1300), "legally currently fully ".repeat(160), "6 months ".repeat(440), "in ".repeat(1300), "a-".repeat(2000)];
  for (const text of texts) {
    const from = performance.now();
    for (let i = 0; i < 5; i++) {
      factsOf({ title: "x", text, location: text.slice(0, 200), budget: null, postedAt: null });
      classify({ title: text.slice(0, 200), text, employment: "", tags: [], source: "x" });
    }
    assert.ok((performance.now() - from) / 5 < 120, `${text.slice(0, 20)}…: ${Math.round((performance.now() - from) / 5)} ms`);
  }
});
