import assert from "node:assert/strict";
import { test } from "node:test";
import type { Tenant } from "../lib/tenant";
import { HOUR, iso, throwawayAccounts } from "./helpers";

/** Google for Jobs in Regular Jobs: full-time roles with the owner's own free key, and no more searches than that key's month has. */
const dir = throwawayAccounts();
const me: Tenant = { userId: 3, email: "a@example.test", name: "A", role: "member", dbUrl: `file:${dir}/a.db`, secretMaterial: "a" };

test("two searches twice a day, in turns; a role is kept with where it was posted; a used-up plan stops it", async () => {
  const [{ collectApis }, { runAs }, { db }, asking, { seekerFrom }, { setSecret }] = await Promise.all([import("../lib/ingest/apis"), import("../lib/tenant"), import("../lib/db"), import("../lib/relevance/asking"), import("../lib/relevance/regular"), import("../lib/secrets")]);
  runAs(me, () => setSecret("jsearch_api_key", "k".repeat(40)));
  const who = seekerFrom({ headline: "Full Stack Developer", location: "Pune, India", analysis_json: null, preferences_json: JSON.stringify({ roles: ["Full Stack Developer", "React Developer"] }) }, {});
  const looks = asking.forJobSearch(asking.askOf([who]));
  const asked: URL[] = [];
  let status = 200;
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: string | URL) => {
    asked.push(new URL(String(u)));
    const job = { job_id: `j${asked.length}`, job_title: "React Developer", employer_name: "Acme", job_apply_link: "https://jobs.acme.example.test/1", job_google_link: "https://www.google.com/search?q=1", job_description: "You write React code.", job_posted_at_datetime_utc: iso(Date.now() - 5 * HOUR), job_location: "Pune, India", job_employment_type: "FULLTIME" };
    return new Response(JSON.stringify({ status: "OK", data: { jobs: [job, { ...job, job_id: `n${asked.length}`, job_title: "Staff Nurse" }] } }), { status });
  }) as typeof fetch;
  const read = () => asking.collectingFor(looks, () => runAs(me, () => collectApis(() => {}, { only: ["jsearch"] })));
  const later = () => runAs(me, () => db().prepare("UPDATE source_checks SET checked_at = ? WHERE source = 'jsearch'").run(iso(Date.now() - 12 * HOUR)));
  try {
    assert.deepEqual(await read(), { jobs: 2, read: 1, keys: 1 });
    await read();
    assert.equal(asked.length, 2, "pressing “update” again asks nothing");
    later();
    await read();
    const what = asked.map((u) => `${u.searchParams.get("query")}|${u.searchParams.get("work_from_home")}`);
    assert.equal(new Set(what).size, 4, "the next two in turn");
    assert.ok(asked.every((u) => u.searchParams.get("employment_types") === "FULLTIME" && u.searchParams.get("country") === "in" && !u.href.includes("kkkk")));
    const rows = runAs(me, () => db().prepare("SELECT source, url, apply_url, title, closed_at FROM jobs").all()) as { source: string; url: string; apply_url: string; title: string; closed_at: string | null }[];
    assert.ok(rows.length === 4 && rows.every((r) => r.source === "jsearch" && r.title === "React Developer" && r.apply_url.startsWith("https://jobs.acme") && !r.closed_at), JSON.stringify(rows));
    later();
    status = 429;
    assert.equal((await read()).read, 0);
    assert.equal(asked.length, 5, "one refusal is enough");
  } finally {
    globalThis.fetch = real;
  }
});
