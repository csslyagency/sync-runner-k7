import assert from "node:assert/strict";
import { test } from "node:test";
import Database from "libsql";
import { yearsRead } from "../lib/freelance/facts";
import { experienceAsk } from "../lib/ingest/hn";
import { bandsOf, bandsSql, mostYears, sayYears, yearsBar, yearsBarSql } from "../lib/relevance/years";

const read = (text: string) => {
  const r = yearsRead(text);
  return { years: r.years, yearsTo: r.to, yearsSoft: r.soft };
};

test("years: required, a range, only preferred, one skill beside the whole, and not said", () => {
  const cases: [string, [number | null, number | null, number | null]][] = [
    ["1-2 years of experience", [1, 2, null]],
    ["3–5 years of experience in web development", [3, 5, null]],
    ["4+ years of professional experience", [4, null, null]],
    ["at least 5 years of experience", [5, null, null]],
    ["Up to 2 years of experience", [0, 2, null]],
    ["2+ years with React. 5+ years of experience overall.", [5, null, null]],
    ["3+ years of experience required.\nNice to have:\n- 5+ years of experience with Go", [3, null, 5]],
    ["5+ years of experience preferred", [null, null, 5]],
    ["Senior Engineer. You will build things.", [null, null, null]],
  ];
  for (const [text, want] of cases) assert.deepEqual(Object.values(read(text)), want, text);
  assert.deepEqual([sayYears(read("3-5 years of experience")), sayYears(read("5+ years of experience preferred"))], ["3–5 years", "5+ years preferred, not required"]);
});

test("years: a firm number stays firm beside a wish for something else, and a wish stays a wish", () => {
  const firm: [string, number][] = [
    ["- You have 5+ years of experience shipping enterprise products for complex use cases, ideally with an AI slant to them", 5],
    ["Nice to have:\n- Go\n\nWhat You'll Need\n\n- Minimum 8+ years of related professional experience, with prior software engineering experience preferred.", 8],
    ["Must-haves\n\nDegree in Engineering\n\nMinimum 5 years of post-graduation work-experience in software development for control systems ideally in Automotive", 5],
    ["Must Have:\n● AWS\n● 4-5 Yrs in Java, 2-3 exp - Spark\n● Good to have\n● Unix Shell scripting\n\nJD ● Minimum of 8 years of experience in building complex Data Platforms", 8],
    ["Ideally you also love music.\nLooking for 5+ years building web products and at least one you owned end to end", 5],
    ["5 plus years of experience required.", 5], ["Looking for 6+ years.", 6], ["minimum five (5) years of experience", 5], ["Experience Required: 8 Years", 8], ["You need 7 years of experience, React is a plus", 7],
    ["Bachelor's degree in Marketing or a related field; MBA a plus 7+ years of progressive marketing experience", 7], ["Computer Science or a related field, advanced certifications a plus 10+ years of software engineering experience", 10], ["CPA or equivalent preferred Over 3 years of accounting experience", 3],
    ["Preferred Qualifications Kotlin and Go. Requirements 5+ years of experience", 5],
  ];
  for (const [text, years] of firm) assert.equal(read(text).years, years, text);
  for (const text of ["Ideally, you have 5+ years of experience.", "5+ years of experience, preferred", "6+ years of experience in React, Node and Go preferred", "Nice to have:\n- at least 5 years of Go", "5+ years of Kotlin is a plus", "Preferably 7 years of experience", "Preferred Qualifications Bachelor’s degree 4+ years of golfing experience"]) assert.equal(read(text).years, null, text);
  for (const text of ["Our company has 15 years of experience serving clients", "For nearly 20 years, we have helped organizations", "We have over 12 years of experience in banking", "vesting over 4 years", "a 5 year roadmap"]) assert.deepEqual(Object.values(read(text)), [null, null, null], text);
  assert.equal(read(`${"We build tools for developers. ".repeat(300)}\n\nMandatory 6+ years in developer relations`).years, 6, "far down a long post");
  // the field the list shows comes from the same reading
  assert.deepEqual(["3 to 6 years of experience in backend work", "5+ years of experience preferred", "8+ years of experience", "You will build things."].map(experienceAsk), ["3–6 years", null, "8+ years", null]);
});

test("years: long and odd text stays quick", () => {
  const t = Date.now();
  for (const s of ["a ".repeat(60_000), "5 years, ".repeat(5000), "one ".repeat(20_000), `${"word ".repeat(11)}\n`.repeat(2000) + "5 years of experience", "preferred ".repeat(5000) + "5 years", "- \n".repeat(20_000) + "6+ years", "(5) ".repeat(10_000) + "years"]) read(s);
  assert.ok(Date.now() - t < 2000, `${Date.now() - t} ms`);
});

test("nothing goes by itself past the years you have, or where a listing doesn't say; the database agrees", () => {
  const no = (text: string, own: number | null, unsaid = false) => Boolean(yearsBar(read(text), own, unsaid));
  assert.deepEqual([no("3-5 years of experience", 3), no("4+ years of experience", 3), no("4+ years of experience", 4), no("4+ years of experience", null)], [false, true, false, true]);
  assert.deepEqual([no("You will build things.", 3), no("You will build things.", 3, true), no("5+ years of experience preferred", 3, true)], [true, false, false]);
  const db = new Database(":memory:");
  for (const years of [null, 0, 1, 3, 4, 6])
    for (const to of [null, 2, 5])
      for (const own of [null, 1, 4])
        for (const unsaid of [true, false]) {
          const [r] = db.prepare(`SELECT ${yearsBarSql("y", "t", own, unsaid)} AS ok FROM (SELECT ? AS y, ? AS t)`).all(years, to) as { ok: number }[];
          assert.equal(Boolean(r.ok), yearsBar({ years, yearsTo: to }, own, unsaid) === null, JSON.stringify({ years, to, own, unsaid }));
        }
});

test("the chips: a listing is under every band its range reaches, and the limit is 4 unless you have more", () => {
  const db = new Database(":memory:");
  const under = (text: string) => {
    const r = read(text);
    return ["0-1", "1-2", "2-3", "3-5", "5+", "unknown"].filter((b) => (db.prepare(`SELECT ${bandsSql(bandsOf(b), "y", "t")} AS ok FROM (SELECT ? AS y, ? AS t)`).get(r.years, r.yearsTo) as { ok: number | null }).ok);
  };
  assert.deepEqual(under("1-2 years of experience"), ["1-2"]);
  assert.deepEqual(under("2-4 years of experience"), ["2-3", "3-5"]);
  assert.deepEqual(under("3-5 years of experience"), ["3-5"]);
  assert.deepEqual(under("4+ years of experience"), ["3-5"]);
  assert.deepEqual(under("5+ years of experience"), ["5+"]);
  assert.deepEqual(under("You will build things."), ["unknown"]);
  assert.deepEqual(bandsOf("3-5,5 ,nonsense"), ["3-5", "5+"]);
  assert.deepEqual([mostYears(null), mostYears(2.5), mostYears(7)], [4, 4, 9]);
});
