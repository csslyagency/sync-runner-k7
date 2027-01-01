import assert from "node:assert/strict";
import dns from "node:dns/promises";
import { before, mock, test } from "node:test";
import { DEFAULT_PREFERENCES } from "../lib/profile";
import { NO_PREFS } from "../lib/relevance/prefs";
import { regularSeeker } from "../lib/relevance/seeker";
import type { Tenant } from "../lib/tenant";
import { NO_WISHES } from "../lib/wishes";
import { DAY, iso, throwawayAccounts } from "./helpers";

/** A board whose feed renews the day of an old opening: the day on the opening's own page counts. Made-up company; no connection leaves. */
const dir = throwawayAccounts();
const catalogue: Tenant = { userId: 0, email: "c", name: "c", role: "admin", dbUrl: `file:${dir}/first.db`, secretMaterial: "c" };
const day = (n: number) => iso(Date.now() - n * DAY);
let asked: string[] = [];
let feed: { id: string; name: string; published_date: string }[] = [];
let pages: Record<string, string | null> = {};
const said = (d: string) => `<script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", title: "Software Engineer", datePosted: d })}</script>`;

let read: () => Promise<unknown>;
let rows: () => Record<string, string>;
before(async () => {
  mock.method(dns, "lookup", async () => [{ address: "203.0.113.9", family: 4 }]);
  mock.method(globalThis, "fetch", async (u: string | URL) => {
    const at = new URL(String(u));
    asked.push(at.pathname);
    if (at.pathname === "/robots.txt") return new Response("User-Agent: *\nDisallow: /p/closed", { status: 200 });
    if (at.pathname === "/json") return Response.json(feed.map((j) => ({ ...j, url: `https://acme.breezy.hr/p/${j.id}`, location: { name: "Remote, India", is_remote: true }, type: { name: "Full-Time" } })));
    const p = pages[at.pathname.split("/").at(-1)!];
    return p ? new Response(p, { status: 200 }) : new Response("", { status: 500 });
  });
  const { readBoard } = await import("../lib/ingest/ats");
  const { collectingFor, askOf } = await import("../lib/relevance/asking");
  const { runAs } = await import("../lib/tenant");
  const { db } = await import("../lib/db");
  const me = regularSeeker({ profile: { headline: "Software engineer", location: "India", analysis: null, preferences: { ...DEFAULT_PREFERENCES, wishes: { ...NO_WISHES, titles: ["Software engineer"], places: ["India"] } } } as never, prefs: NO_PREFS, at: new Date() });
  read = () => runAs(catalogue, () => collectingFor(askOf([me]), () => readBoard({ provider: "breezy", slug: "acme", companyId: null, name: "Acme" }, { maxAgeDays: 30, companyCache: new Map() })));
  rows = () => runAs(catalogue, () => Object.fromEntries((db().prepare("SELECT source_id, posted_at FROM jobs WHERE closed_at IS NULL").all() as { source_id: string; posted_at: string }[]).map((r) => [r.source_id.split(":").at(-1)!, r.posted_at.slice(0, 10)])));
});

test("put up again: the first day counts, each page is opened once, and what can't be read changes nothing", async () => {
  feed = ["again", "same", "broken", "closed", "later"].map((id) => ({ id, name: "Software Engineer", published_date: day(2) }));
  pages = { again: said(day(80)), same: said(day(2)), broken: null, closed: said(day(90)), later: said(day(0)) };
  await read();
  assert.deepEqual(rows(), { again: day(80).slice(0, 10), same: day(2).slice(0, 10), broken: day(2).slice(0, 10), closed: day(2).slice(0, 10), later: day(2).slice(0, 10) });
  assert.ok(!asked.includes("/p/closed"), "a page its robots.txt closes isn't opened");
  asked = [];
  pages.broken = said(day(40));
  await read();
  assert.deepEqual(asked.filter((p) => p.startsWith("/p/")), ["/p/broken"], "only the one that couldn't be read is asked again");
  // one that was already stored with the feed's day is put right too
  assert.deepEqual([rows().broken, rows().again], [day(40).slice(0, 10), day(80).slice(0, 10)]);
  feed = feed.map((j) => ({ ...j, published_date: day(0) }));
  await read();
  assert.equal(rows().again, day(80).slice(0, 10), "put up once more: still the first day");
});

test("a feed without days: the page's own day, a page without one leaves it unknown, and nothing is made up", async () => {
  const { firstPosted } = await import("../lib/ingest/ats");
  const { runAs } = await import("../lib/tenant");
  const job = (id: string, postedAt: string | null = null) => ({ id, title: "Software Engineer", url: `https://acme.pinpointhq.com/p/${id}`, location: "", remoteFlag: null, postedAt, text: "" });
  pages = { dated: said("2026-12-20"), undated: "<h1>Software Engineer</h1>", future: said("2099-01-01"), own: said(day(300)) };
  const jobs = [job("dated"), job("undated"), job("future"), job("own", day(3)), job("gone")];
  asked = [];
  await runAs(catalogue, () => firstPosted("pinpoint", "acme", jobs));
  assert.deepEqual(jobs.map((j) => j.postedAt?.slice(0, 10) ?? null), ["2026-12-20", null, null, day(3).slice(0, 10), null]);
  assert.ok(!asked.includes("/p/own"), "a feed that gives a day is believed there");
  asked = [];
  await runAs(catalogue, () => firstPosted("pinpoint", "acme", [job("dated"), job("undated"), job("gone")]));
  assert.deepEqual(asked.filter((p) => p.startsWith("/p/")), ["/p/gone"], "each page once in thirty days");
  asked = [];
  await runAs(catalogue, () => firstPosted("greenhouse", "acme", [job("x")]));
  assert.equal(asked.length, 0, "only the systems known to need it");
});
