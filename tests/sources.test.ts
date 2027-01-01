import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { DAILY_LINKS } from "../lib/daily-links";
import { SOURCES } from "../lib/freelance/sources";
import { keptOut } from "../lib/http";
import { BOARD_IDS, BOARDS } from "../lib/ingest/names";
import { HEALTH_ID, JOB_SOURCES } from "../lib/job-sources";
import { FACTS, type FactsId, type SourceInfo } from "../lib/source-facts";
import { sourcesDoc } from "../scripts/sources-doc";

const both: [string, SourceInfo[]][] = [["Regular Jobs", JOB_SOURCES], ["client work", SOURCES]];

test("docs/sources.md is the list the app uses (npm run sources-doc writes it)", () => {
  assert.equal(fs.readFileSync("docs/sources.md", "utf8"), sourcesDoc());
});

test("every platform is said once per product, with where its rules are and when they were read", () => {
  for (const [what, list] of both) {
    assert.equal(new Set(list.map((s) => s.id)).size, list.length, what);
    for (const s of list) {
      const f = FACTS[s.id];
      assert.match(f.checked, /^(?:2026-12|2027-\d\d)-\d\d$/, s.name);
      assert.ok(f.docs.length && f.docs.every((d) => d.startsWith("https://")), s.name);
      for (const [k, v] of Object.entries(f)) assert.ok(v.length > 0, `${s.name}: ${k}`);
      if (s.status === "integrated") assert.ok(s.everyMinutes && s.everyMinutes >= 20, `${s.name} has a pace`);
    }
  }
  const used = new Set(both.flatMap(([, list]) => list.map((s) => s.id)));
  assert.deepEqual((Object.keys(FACTS) as FactsId[]).filter((id) => !used.has(id)), [], "no fact is left over");
});

test("what a product reads is what its list says it reads", () => {
  // Regular Jobs: every board of the refresh is listed, at its own pace
  for (const id of BOARD_IDS) {
    const s = JOB_SOURCES.find((x) => (HEALTH_ID[x.id] ?? x.id) === id);
    assert.ok(s, BOARDS[id].name);
    assert.equal(s.everyMinutes, BOARDS[id].everyMinutes, BOARDS[id].name);
  }
  // client work: a reader for every source marked as read, and none for the others
  const readers = [...fs.readFileSync("lib/freelance/fetch.ts", "utf8").matchAll(/^ {2}(\w+)(?::|,)/gm)].map((m) => m[1]);
  for (const s of SOURCES.filter((x) => x.status === "integrated")) assert.ok(readers.includes(s.id), `${s.name} has a reader`);
});

test("a site that isn't to be read can't be, even by accident", () => {
  for (const [, list] of both)
    for (const s of list.filter((x) => x.status === "restricted" || x.status === "links")) {
      const host = new URL(s.site).host;
      assert.ok(keptOut(host), `${s.name} (${host})`);
    }
  // these are read somewhere else than the address shown: companies' own sites, news feeds, Hacker News's API
  const elsewhere = ["boards", "vcboards", "funding", "hn"];
  for (const s of JOB_SOURCES.filter((x) => x.status === "integrated" && !elsewhere.includes(x.id))) assert.ok(!keptOut(new URL(s.site).host), s.name);
});

test("a site said to have search links has them in Daily searches", () => {
  const sites = DAILY_LINKS.flatMap((g) => g.links.map((l) => new URL(l.url).host.replace(/^(www|in)\./, "")));
  for (const s of JOB_SOURCES.filter((x) => x.status === "links")) {
    const host = new URL(s.site).host.replace(/^www\./, "").split(".")[0];
    assert.ok(sites.some((h) => h.startsWith(host)), s.name);
  }
});
