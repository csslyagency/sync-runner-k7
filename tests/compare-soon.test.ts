import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Tenant } from "../lib/tenant";
import { HOUR, iso, throwawayAccounts } from "./helpers";

/** After a save of what you look for: nothing to do when it changes nothing, else compared apart from the answer, with nothing shown or done by the old one meanwhile. */
const dir = throwawayAccounts();
const me: Tenant = { userId: 7, email: "a@example.test", name: "A", role: "member", dbUrl: `file:${dir}/a.db`, secretMaterial: "a" };
type M = typeof import("../lib/score") & typeof import("../lib/freshness") & typeof import("../lib/relevance/regular") & typeof import("../lib/tenant") & typeof import("../lib/db") & typeof import("../lib/ingest/store") & typeof import("../lib/scheduler");
let m: M;
const at = <T>(f: () => T): T => m.runAs(me, f);
const verdicts = () => at(() => Object.fromEntries((m.db().prepare("SELECT source_id AS id, verdict, fit_parts, kept_sum FROM jobs ORDER BY id").all() as { id: string; verdict: string; fit_parts: string; kept_sum: string }[]).map((r) => [r.id, r])));
before(async () => {
  m = Object.assign({}, ...(await Promise.all([import("../lib/score"), import("../lib/freshness"), import("../lib/relevance/regular"), import("../lib/tenant"), import("../lib/db"), import("../lib/ingest/store"), import("../lib/scheduler")]))) as M;
  at(() => {
    for (let i = 0; i < 3200; i++) {
      const company_id = i % 40 === 0 ? m.upsertCompany({ name: `Co ${i}`, website: `https://c${i}.example.test`, domain: `c${i}.example.test` }) : Math.floor(i / 40) + 1;
      m.upsertJob({ source: "ashby", source_id: `j${i}`, company_id, title: i % 3 ? "Software Engineer" : "Kubernetes Platform Engineer", location: "Remote", remote: "Remote", text: "Write code in React and Node.js. 2+ years of experience. Work from anywhere in the world.", url: `https://x.example.test/${i}`, apply_url: null, posted_at: iso(Date.now() - 5 * HOUR) });
    }
  });
});

test("every job is compared, page by page, and a second look writes nothing", () => {
  const first = at(() => m.rescoreAll());
  assert.equal(first.for.fit + first.for.review + first.for.out, 3200);
  assert.equal(first.jobs, 3200);
  assert.ok(Object.values(verdicts()).every((r) => r.verdict && r.kept_sum));
  assert.equal(at(() => m.rescoreAll()).jobs, 0);
  // the long parts are known by their sum: one that's gone is put back
  at(() => m.db().prepare("UPDATE jobs SET kept_sum = NULL, fit_parts = '[]' WHERE source_id = 'j5'").run());
  assert.equal(at(() => m.rescoreAll()).jobs, 1);
  assert.notEqual(verdicts().j5.fit_parts, "[]");
});

test("a save that changes none of it has nothing to compare; one that does, has", () => {
  const was = at(() => m.sameAsCompared());
  assert.equal(was!.for.fit + was!.for.review + was!.for.out, 3200);
  at(() => m.savePrefs({ ...m.getPrefs(), unsaidYears: true }));
  assert.ok(at(() => m.sameAsCompared()), "what goes by itself isn't what fits");
  at(() => m.savePrefs({ ...m.getPrefs(), leaveWords: ["kubernetes"] }));
  assert.equal(at(() => m.sameAsCompared()), null);
  at(() => m.savePrefs({ ...m.getPrefs(), leaveWords: [] }));
  assert.ok(at(() => m.sameAsCompared()));
});

test("while it's due nothing is shown or done by the old answers; it ends with the last save, whoever began", async () => {
  at(() => (m.savePrefs({ ...m.getPrefs(), mode: "strict", leaveWords: ["react"] }), m.askToCompare()));
  assert.equal(at(() => m.comparedNow()), false);
  assert.deepEqual([at(() => m.mayAct({ verdict: "fit" })), at(() => m.wantedSql())], [false, "0"]);
  assert.equal(at(() => m.sameAsCompared()), null);
  // another save while it's at work: it starts over with that one
  const work = m.runAs(me, () => m.compareWhatsDue());
  const second = m.runAs(me, () => m.compareWhatsDue());
  at(() => (m.savePrefs({ ...m.getPrefs(), leaveWords: [] }), m.askToCompare()));
  assert.equal(await second, null, "one at a time");
  await work;
  assert.equal(at(() => m.compareDueFor()), null);
  assert.equal(at(() => m.comparedNow()), true);
  assert.ok(at(() => m.sameAsCompared()), "compared by the last save");
  assert.ok(Object.values(verdicts()).some((r) => r.verdict === "fit"));
});

test("cut off halfway it stays due, and the next one finishes it", async () => {
  at(() => m.askToCompare(Date.now() - 90_000));
  const lease = m.takeLease("compare:7", 60_000)!;
  assert.equal(await m.runAs(me, () => m.compareWhatsDue()), null);
  assert.ok(at(() => m.compareDueFor())! >= 90_000);
  lease.release();
  assert.ok(await m.runAs(me, () => m.compareWhatsDue()));
  assert.equal(at(() => m.compareDueFor()), null);
});
