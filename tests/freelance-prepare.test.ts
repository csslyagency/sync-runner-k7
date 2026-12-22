import assert from "node:assert/strict";
import { test } from "node:test";
import { retryAfter, SourceError, sourceCode } from "../lib/freelance/fetch";
import { canonicalUrl, contentHash, earliestPosted, expiryMoved, placesDiffer, prepareFound } from "../lib/freelance/prepare";
import { DAY, HOUR, iso, listing } from "./helpers";

test("a listing's address is compared without tracking", () => {
  assert.equal(canonicalUrl("https://www.Example.test/jobs/12/?utm_source=a&b=2&a=1&ref=x#top"), "example.test/jobs/12?a=1&b=2");
  assert.equal(canonicalUrl("https://boards.example.test/acme/jobs/9/apply?gh_src=z"), "boards.example.test/acme/jobs/9");
});

test("a home page, a script or nothing isn't a listing's address", () => {
  for (const u of ["https://example.test/", "javascript:alert(1)", "not a url", null]) assert.equal(canonicalUrl(u), null);
});

test("two cities are two openings; a city and its country may be one", () => {
  assert.equal(placesDiffer("Berlin, Germany", "Munich, Germany"), true);
  for (const [a, b] of [["Berlin, Germany", "Remote · Germany"], ["Remote", "Pune"], ["New York, NY", "USA"], ["London", "London, UK"], ["", "Oslo"]]) assert.equal(placesDiffer(a, b), false, `${a} / ${b}`);
});

test("an end date that creeps forward isn't written every time", () => {
  assert.equal(expiryMoved(iso(DAY), iso(DAY + HOUR)), false);
  assert.equal(expiryMoved(iso(DAY), iso(DAY + 7 * HOUR)), true);
  assert.equal(expiryMoved(iso(DAY), iso(DAY - HOUR)), true, "an earlier end always counts");
  assert.equal(expiryMoved(null, iso(DAY)), true);
  assert.equal(expiryMoved(null, null), false);
});

test("a renewed posting date doesn't make an old listing new", () => {
  assert.equal(earliestPosted(iso(DAY), iso(5 * DAY)), iso(DAY));
  assert.equal(earliestPosted(iso(5 * DAY), iso(DAY)), iso(DAY));
  assert.equal(earliestPosted(null, iso(DAY)), iso(DAY));
  assert.equal(earliestPosted(iso(DAY), null), iso(DAY));
});

test("the content hash follows what the listing says, not its dates", () => {
  const a = listing();
  assert.equal(contentHash(a), contentHash({ ...a, postedAt: iso(0), expiresAt: iso(DAY) }));
  assert.notEqual(contentHash(a), contentHash({ ...a, budget: { min: 40, max: 60, currency: "USD", period: "hour" } }));
  assert.notEqual(contentHash(a), contentHash({ ...a, text: "Build other things." }));
});

test("one listing given twice in a read is prepared once", () => {
  assert.equal(prepareFound([listing(), listing(), listing({ externalId: "2" })]).length, 2);
});

test("faults have short codes that are safe for a public log", () => {
  assert.equal(sourceCode(new SourceError("x", "http_502")), "http_502");
  assert.equal(sourceCode(new SyntaxError("Unexpected token")), "format");
  assert.equal(sourceCode(new TypeError("fetch failed")), "network");
  assert.equal(sourceCode(new DOMException("The operation timed out", "TimeoutError")), "timeout");
  assert.equal(sourceCode("odd"), "other");
});

test("Retry-After: seconds or a date, between a minute and a day", () => {
  assert.equal(retryAfter("120"), 120_000);
  assert.equal(retryAfter("5"), 60_000);
  assert.equal(retryAfter("9999999"), DAY);
  assert.equal(retryAfter(new Date(600_000).toUTCString(), 0), 600_000);
  for (const v of ["", null, "soon"]) assert.equal(retryAfter(v), null);
});
