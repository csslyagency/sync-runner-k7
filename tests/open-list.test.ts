import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { parquetWriteBuffer } from "hyparquet-writer";
import type { OpenListFiles } from "../lib/ingest/open-list";
import type { Asking } from "../lib/relevance/asking";
import type { Tenant } from "../lib/tenant";
import { DAY, throwawayAccounts } from "./helpers";

/** Stapply's open list, as made-up files: what's taken, what's left, and what a bad day there may not do. */
const dir = throwawayAccounts();
let n = 0;
let me: Tenant;
type M = typeof import("../lib/ingest/open-list") & typeof import("../lib/relevance/asking") & typeof import("../lib/tenant") & typeof import("../lib/db") & typeof import("../lib/ingest/store") & typeof import("../lib/relevance/regular");
let m: M;
let looks: Asking;
before(async () => {
  m = Object.assign({}, ...(await Promise.all([import("../lib/ingest/open-list"), import("../lib/relevance/asking"), import("../lib/tenant"), import("../lib/db"), import("../lib/ingest/store"), import("../lib/relevance/regular")]))) as M;
  const who = m.seekerFrom({ headline: "Full Stack Developer (React, Node.js)", location: "Pune, India", analysis_json: null, preferences_json: JSON.stringify({ roles: ["Full Stack Developer"] }) }, {});
  looks = m.forJobSearch(m.askOf([who]));
});
beforeEach(() => (me = { userId: ++n, email: "a@example.test", name: "A", role: "member", dbUrl: `file:${dir}/list-${n}.db`, secretMaterial: "a" }));

const WORDS = "You write TypeScript for our React and Node.js apps and review code with the team.";
interface R { id: string; title?: string; place?: string; iso?: string | null; remote?: boolean | null; days?: number | null; words?: string; url?: string; stale?: boolean; company?: string; req?: string | null }
const ago = (d: number) => new Date(Date.now() - d * DAY).toISOString();
function file(rows: R[], group = 2): ArrayBuffer {
  const col = (name: string, of: (r: R) => unknown, type: "STRING" | "BOOLEAN" = "STRING") => ({ name, data: rows.map(of), type, nullable: true });
  return parquetWriteBuffer({
    rowGroupSize: group,
    columnData: [
      col("global_id", (r) => `x:${r.id}`), col("ats_id", (r) => r.id), col("url", (r) => r.url ?? `https://jobs.big.example.test/${r.id}`), col("title", (r) => r.title ?? "Full Stack Engineer"),
      col("company", (r) => r.company ?? `Big ${r.id}`), col("location", (r) => r.place ?? "Pune"), col("country_iso", (r) => (r.iso === undefined ? "IN" : r.iso)), col("is_remote", (r) => r.remote ?? null, "BOOLEAN"),
      col("posted_at", (r) => (r.days === null ? null : ago(r.days ?? 2))), col("requisition_id", (r) => r.req ?? null), col("is_stale", (r) => r.stale ?? false, "BOOLEAN"), col("description", (r) => r.words ?? WORDS),
    ],
  });
}
/** The list as it stands on one day, and how much of it was asked for. */
function list(files: Record<string, R[] | "broken">, more: object = {}): OpenListFiles & { opened: string[] } {
  const made = Object.fromEntries(Object.entries(files).map(([k, rows]) => [k, rows === "broken" ? null : file(rows)]));
  const opened: string[] = [];
  return {
    opened,
    manifest: async () => ({ by_ats: Object.fromEntries(Object.entries(files).map(([k, rows]) => [k, { parquet: `https://storage.stapply.ai/jobs/v1/${k}/jobs.parquet`, parquet_size_bytes: made[k]?.byteLength ?? 9, parquet_sha256: JSON.stringify(rows).length + k + JSON.stringify(rows).slice(0, 60), rows: rows === "broken" ? 5 : rows.length }])), stale_sources: {}, ...more }),
    open: (url, size) => {
      const k = url.split("/").at(-2)!;
      opened.push(k);
      return { byteLength: size, slice: (a, b) => { if (!made[k]) throw new Error("cut short"); return made[k]!.slice(a, b); } };
    },
  };
}
const said: string[] = [];
const read = (files: OpenListFiles, more: { most?: number; reads?: number } = {}, a = looks) => m.collectingFor(a, () => m.runAs(me, () => m.collectOpenList((l) => void said.push(l), { files, ...more })));
const jobs = () => m.runAs(me, () => m.db().prepare("SELECT j.source, j.source_id AS id, j.location, j.remote, j.board, j.posted_at, j.closed_at, j.text, c.name AS company FROM jobs j JOIN companies c ON c.id = j.company_id ORDER BY j.source_id").all() as { source: string; id: string; location: string; remote: string | null; board: string; posted_at: string; closed_at: string | null; text: string; company: string }[]);
const open = () => jobs().filter((j) => !j.closed_at).map((j) => j.id);

test("only what somebody here could take is kept, with the employer's own page", async () => {
  const r = await read(list({ oracle: [
    { id: "ok" }, { id: "remote", place: "Anywhere", iso: null, remote: true }, { id: "nurse", title: "Staff Nurse" }, { id: "office-abroad", place: "Berlin", iso: "DE" }, { id: "us-only", place: "United States", iso: "US", remote: true },
    { id: "old", days: 45 }, { id: "undated", days: null }, { id: "stale", stale: true }, { id: "senior", words: `${WORDS} You have 9+ years of experience.` }, { id: "no-words", words: "" },
    { id: "http", url: "http://jobs.big.example.test/1" }, { id: "closed-site", url: "https://wellfound.com/jobs/1" }, { id: "script", url: "javascript:alert(1)" }, { id: "chips", title: "Physical Design Engineer" }, { id: "cad", title: "FEA & CAD engineer", words: "You build models of parts in CATIA and write reports for the test team." }, { id: "roads", title: "Senior Engineer", words: "You plan roads and drains with the council and check the site." },
    { id: "texas", place: "Remote, Texas", iso: "US", remote: true }, { id: "plain-title", title: "Engineer II", words: "You build APIs in Node.js, write TypeScript and deploy to AWS with the team." },
  ] }));
  assert.deepEqual(open(), ["ok", "plain-title", "remote"]);
  assert.deepEqual([r.files, r.kept, r.waiting], [1, 3, 0]);
  const ok = jobs().find((j) => j.id === "ok")!;
  assert.deepEqual([ok.source, ok.location, ok.board, ok.company], ["oracle", "Pune, India", "stapply:oracle", "Big ok"]);
  assert.match(ok.text, /TypeScript/);
});

test("the same file isn't read twice; a new one adds, keeps and closes", async () => {
  const one = list({ phenom: [{ id: "a" }, { id: "b" }, { id: "c" }] });
  await read(one);
  await read(one);
  assert.deepEqual(one.opened, ["phenom"]);
  const r = await read(list({ phenom: [{ id: "b" }, { id: "c", days: 40 }, { id: "d" }] }));
  assert.deepEqual([open(), r.closed], [["b", "c", "d"], 1], "one that's still listed stays, however old");
});

test("a bad day there closes nothing, and one system's trouble is its own", async () => {
  await read(list({ oracle: [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }], phenom: [{ id: "p" }] }));
  const r = await read(list({ oracle: [{ id: "a" }], phenom: "broken", avature: [{ id: "v" }] }));
  assert.deepEqual([open(), r.closed], [["a", "b", "c", "d", "p", "v"], 0]);
  assert.match(said.at(-2)! + said.at(-1)!, /phenom: failed/);
  await assert.rejects(read(list({ phenom: "broken" })), /couldn't be read/);
  // the next whole one closes as it should
  assert.equal((await read(list({ oracle: [{ id: "a" }, { id: "b" }, { id: "c" }] }))).closed, 1);
});

test("a stale system, or a file anywhere but where it belongs, is left alone", async () => {
  const stale = list({ oracle: [{ id: "a" }] }, { stale_sources: { oracle: "2026-12-17" } });
  assert.equal((await read(stale)).files, 0);
  const at = (parquet: unknown, more = {}) => m.fileOf({ by_ats: { oracle: { parquet, parquet_size_bytes: 9, parquet_sha256: "m", rows: 1, ...more } } }, "oracle");
  assert.ok(at("https://storage.stapply.ai/jobs/v1/oracle/jobs.parquet"));
  for (const bad of ["https://elsewhere.example.test/jobs.parquet", "http://storage.stapply.ai/jobs/v1/x", "https://storage.stapply.ai.evil.test/jobs/v1/x", 5, null]) assert.equal(at(bad), null);
  assert.equal(at("https://storage.stapply.ai/jobs/v1/oracle/jobs.parquet", { rows: "many" }), null);
  for (const odd of [null, {}, { by_ats: [] }, "no"]) assert.equal(m.fileOf(odd, "oracle"), null);
});

test("so many a run, the newest first; the rest follow, and nothing is closed or lost on the way", async () => {
  const files = () => list({ darwinbox: [{ id: "a", days: 9 }, { id: "b", days: 1 }, { id: "c", days: 5 }], workday: [{ id: "w", req: "R1", url: "https://acme.wd1.myworkdayjobs.com/x/job/1" }] });
  const r = await read(files(), { most: 2 });
  assert.deepEqual([open(), r.waiting, r.more], [["b", "c"], 1, true]);
  await read(files(), { most: 2 });
  assert.deepEqual(open(), ["a", "acme:R1", "b", "c"]);
  const last = files();
  await read(last, { most: 2 });
  assert.deepEqual(last.opened, []);
});

test("an opening from a board ColdDoor reads itself stays that board's", async () => {
  m.runAs(me, () => {
    const company_id = m.upsertCompany({ name: "Acme" });
    m.upsertJob({ source: "workday", source_id: "acme:R1", company_id, title: "Full Stack Engineer", location: "Pune, India", url: "https://acme.wd1.myworkdayjobs.com/x/job/1", board: "workday:acme|wd1|x" });
  });
  await read(list({ workday: [{ id: "w1", req: "R1", url: "https://acme.wd1.myworkdayjobs.com/x/job/1" }, { id: "w2", req: "R2", url: "https://acme.wd1.myworkdayjobs.com/x/job/2" }] }));
  assert.deepEqual(jobs().map((j) => [j.id, j.board]), [["acme:R1", "workday:acme|wd1|x"], ["acme:R2", "stapply:workday"]]);
  await read(list({ workday: [{ id: "w2", req: "R2", url: "https://acme.wd1.myworkdayjobs.com/x/job/2" }, { id: "w3", title: "Chef" }] }));
  assert.deepEqual(open(), ["acme:R1", "acme:R2"]);
});

test("what was nobody's isn't read again each day, until what's looked for changes", async () => {
  const rows = (x: string): R[] => [{ id: "senior", words: `${WORDS} You have 6+ years of experience.` }, { id: x }];
  assert.equal((await read(list({ oracle: rows("a") }))).kept, 1);
  assert.equal((await read(list({ oracle: rows("bb") }), { reads: 1 })).kept, 1, "its turn isn't spent on the old one");
  await read(list({ oracle: rows("ccc") }), {}, { ...looks, cap: 8 });
  assert.ok(open().includes("senior"));
});

test("one role put up many times is there twice; the others wait until those are gone", async () => {
  const row = (id: string, days: number): R => ({ id, days, company: "Giant", title: "Application Engineer" });
  const all = [row("a", 9), row("b", 1), row("c", 5), row("d", 2), { id: "x", company: "Giant", title: "React Developer" }];
  assert.deepEqual([(await read(list({ workday: all }))).kept, open()], [3, ["b", "d", "x"]], "the two newest, and the other role");
  await read(list({ workday: [...all.slice(0, 4), { id: "y", company: "Other" }] }));
  assert.deepEqual(open(), ["b", "d", "y"], "those alike aren't read again while one of them stands for the rest");
  await read(list({ workday: [row("a", 9), row("c", 5), { id: "y", company: "Other" }, { id: "z", company: "Third" }] }));
  assert.deepEqual(open(), ["a", "c", "y", "z"], "with both gone their turn has come");
});

test("thousands under one title: each is called by its must-have, and only those somebody here has are kept", async () => {
  const row = (id: string, must: string): R => ({ id, company: "Giant", title: "Custom Software Engineer", words: `Project Role : Custom Software Engineer Must have skills : ${must} Good to have skills : NA Minimum 3 year(s) of experience is required. ${WORDS}` });
  await read(list({ workday: [row("node", "Node.js"), row("react", "React.js"), row("car", "Automotive ECU Software"), row("sap", "SAP ABAP"), row("full", "Full Stack Development"), row("node2", "Node.js"), row("node3", "Node.js")] }), {}, { ...looks, skills: ["React", "Node.js", "TypeScript"] });
  const rows = m.runAs(me, () => m.db().prepare("SELECT source_id AS id, title FROM jobs ORDER BY title, source_id").all() as { id: string; title: string }[]);
  assert.deepEqual([...new Set(rows.map((x) => x.title))], ["Custom Software Engineer (Full Stack Development)", "Custom Software Engineer (Node.js)", "Custom Software Engineer (React.js)"]);
  assert.equal(rows.filter((x) => x.id.startsWith("node")).length, 2);
});

test("a hiring system's address is never taken for the company's own", async () => {
  const { isCompanyHost } = await import("../lib/text");
  for (const h of ["acme.fa.us2.oraclecloud.com", "acme.eightfold.ai", "acme.darwinbox.in", "acme.darwinbox.com", "acme.avature.net", "acme.wd1.myworkdaysite.com", "career5.successfactors.eu"]) assert.equal(isCompanyHost(h), false, h);
  for (const h of ["oracle.com", "careers.arm.com", "avatures.example.test"]) assert.equal(isCompanyHost(h), true, h);
});
