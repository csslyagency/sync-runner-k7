import assert from "node:assert/strict";
import { test } from "node:test";
import Database from "libsql";
import { yearsRead } from "../lib/freelance/facts";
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
