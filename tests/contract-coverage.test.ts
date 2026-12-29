import assert from "node:assert/strict";
import { test } from "node:test";
import { classify } from "../lib/freelance/classify";
import { factsOf } from "../lib/freelance/facts";
import { parsePlainRss, type Found } from "../lib/freelance/fetch";
import { funnelOf } from "../lib/freelance/funnel";
import { belongs, kindFor, KINDS_OF } from "../lib/freelance/kinds";
import { matchOne } from "../lib/freelance/match";
import { prepareFound } from "../lib/freelance/prepare";
import { EMPTY_PROFILE } from "../lib/freelance/profile";
import { EMPTY_SEARCH, meFrom } from "../lib/freelance/search";
import * as asking from "../lib/relevance/asking";
import { NO_PREFS } from "../lib/relevance/prefs";
import { DAY, iso, listing } from "./helpers";

const DEV = "You will build and maintain our web application in TypeScript, React and Node.js, write tests and review code.";
const one = (externalId: string, title: string, o: Partial<Found> = {}): Found => listing({ externalId, title, text: DEV, location: "Worldwide", url: `https://jobs.example.test/${externalId}`, client: `Client ${externalId}`, postedAt: iso(Date.now() - DAY), ...o });
const SMALL: Found[] = [
  one("contract", "React Developer", { employment: "Contractor" }),
  one("both", "Node.js Developer", { employment: "Contractor", text: `Contract: freelance to start, project-based. ${DEV}` }),
  one("project", "Freelance web developer", { employment: "Freelance" }),
  one("employee", "Software Engineer", { employment: "Full-time" }),
  one("part", "Part-time React developer", { employment: "Part Time" }),
  one("other", "Contract Accountant", { employment: "Contractor", text: "Books, payroll and tax returns." }),
  one("training", "Software Engineer, Physics (AI Task Creation)", { employment: "Contractor" }),
  one("unclear", "Someone to fix our web app", { employment: "" }),
  one("contract", "React Developer", { employment: "Contractor" }),
  one("old", "Python Developer", { employment: "Contractor", postedAt: iso(Date.now() - 60 * DAY) }),
  one("abroad", "Go Developer", { employment: "Contractor", location: "United States", text: `US residents only. ${DEV}` }),
];
const me = meFrom({ ...EMPTY_SEARCH, places: ["India"] }, EMPTY_PROFILE, new Date(), NO_PREFS, "combined");

test("a small mixed delivery: who it's for, on what terms, and why the rest isn't shown", () => {
  const once = prepareFound(SMALL);
  assert.equal(once.length, SMALL.length - 1, "the same one twice is one");
  const kinds = Object.fromEntries(SMALL.map((f) => [f.externalId, classify(f)]));
  assert.deepEqual(["contract", "both", "project"].map((x) => belongs(kinds[x]).work), ["contractor", "freelance", "freelance"]);
  assert.equal(kindFor(kinds.both, "Contractor", KINDS_OF.contractor).cls, "contract", "a contractors' workspace has it too, as the contract it's listed as");
  assert.equal(kindFor(kinds.project, "Freelance", KINDS_OF.contractor).cls, "freelance", "only where its board says contract");
  for (const mode of ["contractor", "freelance", "combined"] as const) assert.ok(!KINDS_OF[mode].includes("part_time") && !KINDS_OF[mode].includes(kinds.employee.cls), mode);
  assert.equal(belongs(kinds.unclear).work, "unclear");
  const can = (x: string) => matchOne(SMALL.find((f) => f.externalId === x)!, kinds[x].cls, factsOf(SMALL.find((f) => f.externalId === x)!), me);
  assert.deepEqual(["contract", "project", "other", "training", "abroad"].map((x) => can(x).can), ["yes", "yes", "no", "no", "no"]);
  assert.deepEqual([can("other").code, can("training").code, can("abroad").code], ["profession", "training", "place"]);

  const ask = asking.askOf([{ ...matchSeeker() }]);
  const { at: _at, ...n } = funnelOf(once.map((p) => p.f), ask, Date.now());
  assert.deepEqual(n, { read: 10, employed: 2, other: 2, closed: 1, old: 1, unclear: 1, contractor: 1, freelance: 2 });
});

function matchSeeker() {
  return seekerOf(me);
}
import { seekerOf } from "../lib/freelance/match";

test("feeds without fields: the kind of work comes from the post's words, and a missing date stays missing", () => {
  const item = (title: string, body: string, date = "") => `<item><title>${title}</title><link>https://board.example.test/${title.length}</link>${date && `<pubDate>${date}</pubDate>`}<description><![CDATA[${body}]]></description></item>`;
  const wp = parsePlainRss(`<rss>${item("Fix my shop's checkout", "<p>A one-off freelance job on our WooCommerce site.</p>", "Mon, 28 Dec 2026 10:00:00 +0000")}</rss>`, "wordpress");
  assert.deepEqual([wp[0].employment, wp[0].postedAt], ["Freelance", "2026-12-28T10:00:00.000Z"]);
  const py = parsePlainRss(`<rss>${item("Backend Engineer, Example Data GmbH", "Berlin, Germany<br/>\nA contract role.")}</rss>`, "pythonorg");
  assert.deepEqual([py[0].title, py[0].client, py[0].postedAt, py[0].employment], ["Backend Engineer", "Example Data GmbH", null, "Contract"]);
});

test("Himalayas is read page by page until the listings are too old, and an error halfway keeps what came", async (t) => {
  const pages: number[] = [];
  const reply = (jobs: unknown[], totalCount: number) => new Response(JSON.stringify({ jobs, totalCount }), { headers: { "content-type": "application/json" } });
  let fail = false;
  process.env.COLDDOOR_FREELANCE_TEST_BASE ??= "http://127.0.0.1:1"; // no waiting between requests
  t.after(() => void (process.env.COLDDOOR_FREELANCE_TEST_BASE === "http://127.0.0.1:1" && delete process.env.COLDDOOR_FREELANCE_TEST_BASE));
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const u = new URL(String(input instanceof Request ? input.url : input));
    const [page, q] = [Number(u.searchParams.get("page")), u.searchParams.get("q")];
    if (q !== "developer") return reply([], 0);
    pages.push(page);
    if (fail && page === 2) return new Response("", { status: 404 });
    const age = page < 3 ? DAY : 40 * DAY; // the third page is past what's kept
    return reply(Array.from({ length: 20 }, (_, i) => ({ title: `Web Developer ${page}-${i}`, companyName: "Example", guid: `https://h.example.test/${page}-${i}`, employmentType: "Contractor", pubDate: Math.floor((Date.now() - age) / 1000), description: DEV })), 200);
  });
  const { fromHimalayas } = await import("../lib/freelance/fetch");
  const ask = asking.askOf([{ ...seekerOf(meFrom(EMPTY_SEARCH, EMPTY_PROFILE, new Date(), NO_PREFS, "combined")) }]);
  assert.equal((await asking.collectingFor(ask, fromHimalayas)).length, 60);
  assert.deepEqual(pages, [1, 2, 3], "not a fourth of ten");
  fail = true;
  assert.equal((await asking.collectingFor(ask, fromHimalayas)).length, 20);
});
