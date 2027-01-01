import assert from "node:assert/strict";
import { test } from "node:test";
import { parquetWriteBuffer } from "hyparquet-writer";
import path from "node:path";
import { DAY, iso, throwawayAccounts } from "./helpers";

/** The whole way of the open job list: the hourly run reads it over the web, in parts, and an account has the job, compared with its owner. */
const dir = throwawayAccounts();
process.env.FOUNDERLINE_CATALOG_WORK = path.join(dir, "work", "catalog-work.db");

test("from the list to somebody's Jobs page, and off it again when it's filled", async () => {
  const [{ homeDb, listUsers, tenantOf }, { refreshAll }, { runAs }, { db }, { listJobs }] = await Promise.all([import("../lib/accounts"), import("../lib/refresh"), import("../lib/tenant"), import("../lib/db"), import("../lib/jobs")]);
  homeDb().prepare("INSERT INTO users (email, name, role, password_hash, db_name, db_url, created_at) VALUES ('p@example.test', 'Person', 'admin', 'none$google', 'p', ?, ?)").run(`file:${dir}/p.db`, iso(Date.now()));
  const me = { ...tenantOf(listUsers()[0]), dbUrl: `file:${dir}/p.db` };
  runAs(me, () => {
    db().prepare("INSERT INTO profile (id, headline, location, analysis_json, updated_at) VALUES (1, 'Full Stack Developer', 'Pune, India', ?, ?) ON CONFLICT(id) DO UPDATE SET headline = excluded.headline, location = excluded.location, analysis_json = excluded.analysis_json").run(JSON.stringify({ skills: ["React", "Node.js"] }), iso(Date.now()));
  });
  runAs({ userId: 0, email: "c", name: "c", role: "admin", dbUrl: process.env.FOUNDERLINE_CATALOG_DB_URL!, secretMaterial: "c" }, () => db());

  // the list as it stands on two days
  const WORDS = "<p>You write React and Node.js code, build APIs and review code with the team.</p><p>2+ years of experience.</p>";
  const day = (ids: string[]) => parquetWriteBuffer({
    columnData: [
      { name: "global_id", data: ids.map((x) => `oracle:${x}`), type: "STRING" }, { name: "ats_id", data: ids, type: "STRING" }, { name: "url", data: ids.map((x) => `https://acme.fa.us2.oraclecloud.com/job/${x}`), type: "STRING" },
      { name: "title", data: ids.map((x) => (x === "chef" ? "Head Chef" : `Software Engineer ${x}`)), type: "STRING" }, { name: "company", data: ids.map(() => "Acme Bank"), type: "STRING" }, { name: "location", data: ids.map(() => "India-Pune"), type: "STRING" },
      { name: "country_iso", data: ids.map(() => "IN"), type: "STRING" }, { name: "posted_at", data: ids.map(() => iso(Date.now() - 2 * DAY)), type: "STRING" }, { name: "company_website", data: ids.map(() => "https://acme.fa.us2.oraclecloud.com"), type: "STRING" },
      { name: "description", data: ids.map(() => WORDS), type: "STRING" },
    ],
  });
  let file = day(["one", "two", "chef"]);
  let mark = "first";
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
    const url = String(u instanceof Request ? u.url : u);
    if (!url.startsWith("https://storage.stapply.ai/jobs/v1/")) return real(u, init);
    asked.push(url);
    if (url.endsWith("manifest.json")) return new Response(JSON.stringify({ by_ats: { oracle: { parquet: "https://storage.stapply.ai/jobs/v1/oracle/jobs.parquet", parquet_size_bytes: file.byteLength, parquet_sha256: mark, rows: 3 } } }));
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec(new Headers(init?.headers).get("range") ?? "")!;
    return new Response(file.slice(Number(from), Number(to) + 1), { status: 206 });
  }) as typeof fetch;
  const lines: string[] = [];
  const run = () => refreshAll({ log: (l) => void lines.push(l), lookUp: { sites: async () => [], emails: async () => 0 }, sources: ["openlist"] });
  const list = () => runAs(me, () => listJobs({ tab: "all", q: "", where: "", mode: "", exp: null, days: null, added: null, min: 0, source: "", sort: "new", page: 1 } as never).rows.map((r) => [r.title, r.source, r.verdict]));
  try {
    const r = await run();
    assert.equal(r.status, "done", lines.join("\n"));
    assert.deepEqual(list().sort(), [["Software Engineer one", "oracle", "fit"], ["Software Engineer two", "oracle", "fit"]], lines.join("\n"));
    const company = runAs(me, () => db().prepare("SELECT name, domain FROM companies").all());
    assert.deepEqual(company, [{ name: "Acme Bank", domain: null }], "the hiring system's address isn't the bank's");
    const before = asked.length;
    await run();
    assert.equal(asked.length, before + 1, "the same list: only looked whether it's new");
    file = day(["two", "chef", "three"]);
    mark = "second";
    await run();
    assert.deepEqual(list().map((x) => x[0]).sort(), ["Software Engineer three", "Software Engineer two"]);
  } finally {
    globalThis.fetch = real;
  }
});
