import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { before, test } from "node:test";
import { sentenceOf } from "../lib/told";
import { iso, madeUpPerson, request, standInForNext, throwawayAccounts, WentTo, whereTo } from "./helpers";

/**
 * Every door, tried one after the other: each button and each address without signing in; each button
 * pressed by an ordinary member, on every kind of page and with the owner's numbers in it; and upload
 * forms with files that aren't what they say they are.
 */

throwawayAccounts();
const { NextRequest } = require("next/server") as typeof import("next/server");
const { proxy } = require("../proxy") as typeof import("../proxy");
standInForNext();

const load = async () => ({
  accounts: await import("../lib/accounts"),
  auth: await import("../lib/auth"),
  tenant: await import("../lib/tenant"),
  session: await import("../lib/session"),
  db: await import("../lib/db"),
  workspaces: await import("../lib/workspaces"),
  freelance: await import("../lib/freelance/schema"),
  settings: await import("../lib/settings"),
  actions: (await import("../app/actions")) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>,
});
let m: Awaited<ReturnType<typeof load>>;
type User = import("../lib/accounts").UserRow;
type Workspace = import("../lib/workspaces").Workspace;
let owner: User, member: User;
let studio: Workspace, bens: Workspace; // the owner's client-work workspace, and the member's

/** In every text of the owner's. Seen anywhere the member looks, something leaked. */
const MARK = "Zebrafinch";
/** Number 1 is in everybody's databases; this one only in the owner's. */
const THEIRS = 7001;

const signIn = async (u: { id: number } | null, workspace = 0) => {
  request.cookies.clear();
  request.path = workspace ? "/f" : "/";
  if (!u) return;
  const v = (m.accounts.homeDb().prepare("SELECT session_version FROM users WHERE id = ?").get(u.id) as { session_version: number }).session_version;
  request.cookies.set(m.auth.AUTH_COOKIE, await m.auth.signSession(u.id, v));
  request.cookies.set(m.session.WORKSPACE_COOKIE, String(workspace));
  request.cookies.set(m.session.AREA_COOKIE.freelance, String(workspace));
};
const buttons = () => Object.keys(m.actions).filter((n) => typeof m.actions[n] === "function");

/** One made-up record of each kind, with this number and this word in it. */
function fill(u: User, w: Workspace, id: number, word: string) {
  const at = iso(Date.now());
  m.tenant.runAs(m.accounts.tenantOf(u), () => {
    const c = m.db.db();
    c.prepare('INSERT OR REPLACE INTO companies (id, "key", name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, `acme${id}`, `${word} Acme`, at, at);
    c.prepare("INSERT OR REPLACE INTO people (id, company_id, full_name, email, email_status) VALUES (?, ?, ?, ?, 'public')").run(id, id, `Jo ${word}`, `jo@${word}.example`);
    c.prepare("INSERT OR REPLACE INTO jobs (id, company_id, source, source_id, title, url, text, created_at) VALUES (?, ?, 'hn', ?, ?, ?, ?, ?)").run(id, id, `s${id}`, `${word} Engineer`, `https://acme.example/${word}`, `${word} builds things.`, at);
    c.prepare("INSERT OR REPLACE INTO drafts (id, company_id, person_id, job_id, to_email, subject, body, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)").run(id, id, id, id, `jo@${word}.example`, `${word} hello`, `A made-up letter to ${word}.`, at, at);
    c.prepare("INSERT OR REPLACE INTO runs (id, kind, status, message, started_at, finished_at) VALUES (?, 'draft', 'done', ?, ?, ?)").run(id, `${word} done`, at, at);
  });
  m.tenant.runAs(m.workspaces.tenantIn(u, w), () => {
    const c = m.freelance.freelanceDb();
    c.prepare("INSERT OR REPLACE INTO opportunities (id, source, external_id, title, url, class, confidence, reason, fingerprint, first_seen_at, updated_at) VALUES (?, 'jobicy', ?, ?, ?, 'freelance', 1, 'made up', ?, ?, ?)").run(id, `e${id}`, `${word} website`, `https://listing.example/${word}`, `f${id}`, at, at);
    c.prepare("INSERT OR REPLACE INTO clients (id, name, opportunity_id, created_at, updated_at, stage_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, `${word} Cafe`, id, at, at, at);
    c.prepare("INSERT OR REPLACE INTO proposals (id, opportunity_id, client_id, channel, to_email, subject, body, created_at, updated_at) VALUES (?, ?, ?, 'email', ?, ?, ?, ?, ?)").run(id, id, id, `client@${word}.example`, `${word} offer`, `A made-up offer to ${word}.`, at, at);
  });
}

before(async () => {
  m = await load();
  owner = await madeUpPerson("owner@example.test", `Asha ${MARK}`);
  m.accounts.homeDb().prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(owner.id);
  m.accounts.forgetUser(owner.id);
  owner = m.accounts.getUser(owner.id)!;
  member = await madeUpPerson("member@example.test", "Ben Member");
  studio = await m.workspaces.createFreelanceWorkspace(owner.id, { name: `${MARK} Studio`, mode: "freelance" });
  bens = await m.workspaces.createFreelanceWorkspace(member.id, { name: "Ben's work", mode: "freelance" });
  for (const id of [1, THEIRS]) fill(owner, studio, id, MARK);
  fill(member, bens, 1, "Sparrow");
});

test("no button does anything for someone who isn't signed in", async () => {
  await signIn(null);
  const open: string[] = [];
  assert.ok(buttons().length > 150, `only ${buttons().length} buttons found`);
  for (const name of buttons()) {
    const to = await whereTo(() => m.actions[name](1, new FormData(), 1)).catch((e) => `threw ${(e as Error).message}`);
    if (!/^\/login/.test(to)) open.push(`${name}: ${to}`);
  }
  assert.deepEqual(open, []);
});

test("no page and no address opens for someone who isn't signed in", async () => {
  const under = (at: string, file: string): string[] => fs.readdirSync(at, { recursive: true }).map(String).filter((f) => path.basename(f) === file).map((f) => path.dirname(f));
  const address = (f: string) => `/${f.split(path.sep).filter((x) => x !== "." && !/^\(.*\)$/.test(x)).join("/")}`.replace(/\[op\]/, "daily").replace(/\[\w+\]/g, "1");
  const pages = under("app/(app)", "page.tsx").map(address);
  assert.ok(pages.length > 50, `only ${pages.length} pages found`);
  const seen: string[] = [];
  for (const p of [...pages, "/start", "/welcome"]) {
    const r = await proxy(new NextRequest(`https://colddoor.example${p}`));
    const to = new URL(r.headers.get("location") ?? "https://nowhere.example/");
    if (to.pathname !== "/login" || (p !== "/" && to.searchParams.get("next") !== p)) seen.push(p);
  }
  // these check a key or a signature of their own instead, or are how you get in
  const OWN = new Set(["/api/cron/daily", "/api/cron/freelance", "/api/ext/daily", "/api/print", "/api/login", "/api/signup", "/api/forgot", "/api/reset", "/api/auth/google", "/api/auth/google/callback"]);
  const apis = under("app/api", "route.ts").map((f) => address(path.join("api", f)));
  assert.ok(apis.length > 12);
  for (const p of apis) {
    const r = await proxy(new NextRequest(`https://colddoor.example${p}`));
    if (!OWN.has(p) && r.status !== 401) seen.push(p);
  }
  assert.deepEqual(seen, []);
  assert.deepEqual([...OWN].filter((p) => !apis.includes(p)), [], "an exception for an address that's gone");
});

test("a member can't press the owner's buttons", async () => {
  // the ones that say so in their code, and every one the Admin page has
  const code = fs.readFileSync("lib/actions-impl.ts", "utf8").split(/\nexport async function /).slice(1);
  const says = code.filter((f) => /\bassertAdmin\(\)/.test(f.split("\n}")[0])).map((f) => /^\w+/.exec(f)![0]);
  const admin = [...fs.readFileSync("app/(app)/admin/page.tsx", "utf8").matchAll(/\b(\w+Action)\b/g)].map((x) => x[1]);
  const theirs = [...new Set([...says, ...admin])].filter((n) => m.actions[n]);
  assert.ok(theirs.length >= 9, String(theirs));
  await signIn(member);
  const open: string[] = [];
  for (const name of theirs) {
    const r = await m.actions[name](owner.id, new FormData()).then((x) => JSON.stringify(x), (e) => (e instanceof WentTo ? e.to : (e as Error).message));
    if (!/Only the owner/.test(String(r))) open.push(`${name}: ${r}`);
  }
  assert.deepEqual(open, []);
});

/** What each button takes, read from its own code: its types and names, in order. */
function takes(): Map<string, { page: boolean; inputs: { name: string; type: string }[] }> {
  const FILES = { impl: "lib/actions-impl.ts", ai: "lib/ai-settings.ts", ws: "lib/workspace-actions.ts", freelance: "lib/freelance/actions.ts", companies: "lib/companies/actions.ts", tailoring: "lib/tailor-actions.ts" };
  const code = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, fs.readFileSync(f, "utf8")]));
  const list = (src: string, from: number) => {
    // up to the bracket that closes the list, split where a comma isn't inside anything
    const parts = [""];
    for (let i = from, depth = 0; ; i++) {
      const c = src[i];
      if ("([{<".includes(c)) depth++;
      else if (")]}>".includes(c) && src[i - 1] !== "=" && depth-- === 0) break;
      if (c === "," && !depth) parts.push("");
      else parts[parts.length - 1] += c;
    }
    return parts.map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
  };
  const out: ReturnType<typeof takes> = new Map();
  for (const [, name, own, body] of fs.readFileSync("app/actions.ts", "utf8").matchAll(/export async function (\w+)\(([^]*?)\) \{\n([^]*?)\n\}/g)) {
    const [, file, fn] = /\b(impl|ai|ws|freelance|companies|tailoring)\.(\w+)\(/.exec(body) ?? assert.fail(`${name}: what does it run?`);
    const at = new RegExp(`export async function ${fn}(<\\w+>)?\\(`).exec(code[file]) ?? assert.fail(`${fn} isn't in ${FILES[file as "impl"]}`);
    const inputs = list(code[file], at.index + at[0].length).map((p) => ({ name: /^\w+/.exec(p)![0], type: (/^\w+\??: (.*?)( = .*)?$/.exec(p)?.[1] ?? "").trim() }));
    out.set(name, { page: /^page: number/.test(own), inputs });
  }
  return out;
}

/** Something of the right shape for an input or a form's field, with this number wherever one is asked for. */
function guess(name: string, id: number): string {
  if (/(^|[a-z_])(id|Id|user|workspace|client|job|draft|proposal|opportunity|company|person|w)$/.test(name)) return String(id);
  if (/mail|^to$|address/i.test(name)) return "owner@example.test";
  if (/url|link|website|site/i.test(name)) return "https://listing.example/new";
  if (/key|token|secret|password|code/i.test(name)) return "a-made-up-key-1234567890abcdef";
  if (/role/i.test(name)) return "admin";
  if (/kind/i.test(name)) return "freelance";
  if (/stage|status/i.test(name)) return "won";
  if (/json/i.test(name)) return JSON.stringify({ name: "Changed", headlines: {}, summaries: {}, experience: [], skills: {} });
  if (/cap|limit|max|min|seats|days|hours|minutes|budget|rate|per_|value|score|amount|count/i.test(name)) return "5";
  if (/^on$|enabled|auto|agree|consent|tick|paid|allow|stop/i.test(name)) return "on";
  return "Changed";
}
class AnyForm extends FormData {
  constructor(readonly id: number) {
    super();
    for (const k of ["id", "user", "workspace", "name", "email"]) this.set(k, guess(k, id));
  }
  get(name: string) {
    return name === "file" ? new File([new Uint8Array(pdf("A made-up person who builds web apps with React and Node. ".repeat(6)))], "cv.pdf", { type: "application/pdf" }) : guess(name, this.id);
  }
  getAll(name: string) {
    return [this.get(name)!];
  }
  has() {
    return true;
  }
}
function given({ name, type }: { name: string; type: string }, id: number): unknown {
  if (type === "FormData") return new AnyForm(id);
  if (/^_/.test(name)) return null;
  if (/^number\[\]/.test(type)) return [id];
  if (/^number/.test(type)) return id;
  if (/^boolean/.test(type)) return true;
  const known: Record<string, unknown> = { JobMark: "applied", ResumeChoice: "none", Variant: "fullstack", EmailStatus: "verified", Grant: { permissions: ["fill", "list", "save", "answer"], workspaces: [0, id] } };
  const named = /^(\w+)/.exec(type)?.[1] ?? "";
  if (named in known) return known[named];
  if (/^\(?"/.test(type)) return /"([^"]+)"/.exec(type)![1];
  if (type.startsWith("{")) return Object.fromEntries([...type.matchAll(/(\w+)\??: (\w+)/g)].map(([, k, t]) => [k, t === "boolean" ? true : t === "number" ? id : guess(k, id)]));
  if (/^string/.test(type)) return guess(name, id);
  return undefined; // it has a value of its own
}

/** Everything in a database, as text. (What a row took to read is in there too: the driver adds it.) */
function contents(run: () => ReturnType<typeof m.db.db>): string {
  const c = run();
  const tables = (c.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
  return JSON.stringify(tables.map((t) => [t, c.prepare(`SELECT * FROM "${t}"`).all()]), (k, v) => (k === "_metadata" ? undefined : v));
}
const jobsOf = (u: User) => m.tenant.runAs(m.accounts.tenantOf(u), () => contents(() => m.db.db()));
const workOf = (u: User, w: Workspace) => m.tenant.runAs(m.workspaces.tenantIn(u, w), () => contents(() => m.freelance.freelanceDb() as never));

test("whatever a member presses, on whatever page and with whatever number, nothing of anybody else's is changed or shown", async () => {
  const inputs = takes();
  assert.deepEqual(buttons().filter((n) => !inputs.has(n)), []);
  const all = (sql: string, ...v: number[]) => JSON.stringify(m.accounts.homeDb().prepare(sql).all(...v), (k, x) => (k === "_metadata" ? undefined : x));
  const theirs = () => ({
    jobs: jobsOf(owner),
    work: workOf(owner, studio),
    account: all("SELECT * FROM users WHERE id = ?", owner.id),
    everybody: all("SELECT id, email, role, status, db_url FROM users ORDER BY id"),
    app: all('SELECT * FROM app_settings ORDER BY "key"'),
    workspaces: all("SELECT * FROM workspaces WHERE owner_user_id = ?", owner.id),
    members: all("SELECT * FROM workspace_members WHERE user_id = ? OR workspace_id = ? ORDER BY user_id", owner.id, studio.id),
    keys: ["extension_keys", "extension_codes", "password_resets"].map((t) => all(`SELECT * FROM ${t} WHERE user_id = ?`, owner.id)),
  });
  const was = theirs();
  assert.ok(was.jobs.split(MARK).length > 8 && was.work.split(MARK).length > 8, "the owner's records are in there");

  const PAGES = [
    { page: "their own job search", w: 0 },
    { page: "their own client work", w: bens.id },
    { page: "the owner's client work", w: studio.id },
  ];
  /** Stopped by the shape of what it was given, not by what it does: such a press proves nothing. */
  const crude = /is not a function|Cannot read propert|downcast|can only bind|not iterable|That belongs to|switched=1/;
  const reached = new Set<string>();
  const slow: string[] = [];
  const shown: string[] = [];
  const broke = new Set<string>();
  for (const { page, w } of PAGES) {
    for (const id of [1, THEIRS]) {
      for (const [name, { page: hasPage, inputs: list }] of inputs) {
        // whatever the button before did to the member's own things: back as it was
        m.accounts.homeDb().prepare("UPDATE workspaces SET archived_at = NULL WHERE id = ?").run(bens.id);
        m.workspaces.forgetWorkspaces(member.id);
        fill(member, bens, 1, "Sparrow");
        await signIn(member, w);
        const args = list.map((i) => given(i, id));
        const said = await Promise.race([
          m.actions[name](...(hasPage ? [w, ...args] : args)).then((x) => JSON.stringify(x) ?? "", (e) => (e instanceof WentTo ? `went to ${e.to}` : `${sentenceOf(e) ? "threw" : "broke:"} ${(e as Error).message}`)),
          new Promise<string>((r) => setTimeout(() => r("slow"), 3000).unref()),
        ]);
        if (process.env.DOORS_LOG) fs.appendFileSync(process.env.DOORS_LOG, `${page}\t${id}\t${name}\t${said.slice(0, 160)}\n`);
        assert.ok(!said.startsWith("went to /login"), `${name}: the member isn't signed in any more, so from here on nothing is tried`);
        if (said === "slow") slow.push(name);
        if (said.startsWith("broke:")) broke.add(`${name}: ${said.slice(7, 160)}`);
        if (said.includes(MARK)) shown.push(`${name} on ${page}: ${said.slice(0, 200)}`);
        if (!crude.test(said)) reached.add(name);
      }
    }
  }
  assert.deepEqual(shown, []);
  const now = theirs();
  for (const k of Object.keys(was) as (keyof typeof was)[]) assert.deepEqual(now[k], was[k], `the owner's ${k} changed`);
  for (const own of [jobsOf(member), workOf(member, bens)]) assert.ok(!own.includes(MARK), "something of the owner's was copied to the member");
  assert.deepEqual([...inputs.keys()].filter((n) => !reached.has(n)), [], "pressed, but never got past its inputs");
  assert.deepEqual(slow, []);
  assert.deepEqual([...broke], [], "thrown without a sentence for the person who pressed (lib/told.ts)");
  // and with accounts, no button starts a program on the server or opens the files of a copy used by one person
  const refused = (globalThis as unknown as { __guardRefused: string[] }).__guardRefused;
  assert.deepEqual([...new Set(refused)].filter((r) => /^(start|use) /.test(r) && !/Google Chrome/.test(r)), []);
});

test("somebody else's number in an address opens nothing", async () => {
  await signIn(member);
  const get = async (route: string, at: string, params?: Record<string, string>) => {
    const { GET } = (await import(`../app/api/${route}/route`)) as { GET: (r: Request, c: unknown) => Promise<Response> };
    const r = await GET(new Request(`http://localhost${at}`), { params: Promise.resolve(params ?? {}) });
    return { status: r.status, text: await r.text() };
  };
  assert.equal((await get("resume/[id]", "/api/resume/7001", { id: String(THEIRS) })).status, 404);
  assert.equal((await get("runs", `/api/runs?id=${THEIRS}`)).status, 404);
  assert.equal((await get("export", `/api/export?type=everything&w=${studio.id}`)).status, 404);
  assert.equal((await get("resume-file", "/api/resume-file?name=..%2Fresumes%2Fx")).status, 404);
  for (const at of ["/api/runs", "/api/export?type=drafts", "/api/export?type=startups", "/api/export?type=everything&w=0", `/api/export?type=everything&w=${bens.id}`]) {
    const { status, text } = await get(/export/.test(at) ? "export" : "runs", at);
    assert.equal(status, 200, at);
    assert.ok(!text.includes(MARK), `${at} shows the owner's`);
  }
  await signIn(owner);
  assert.ok((await get("export", `/api/export?type=everything&w=${studio.id}`)).text.includes(MARK), "the owner gets their own");
});

/** A small real PDF: `pages` pages with this text on each. */
function pdf(text: string, pages = 1, extra = "", trailer = ""): Buffer {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => `${4 + i * 2} 0 R`).join(" ")}] >>`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  const words = text.match(/.{1,80}/g) ?? [];
  const draw = `BT /F1 10 Tf 40 760 Td 12 TL ${words.map((w) => `(${w.replace(/[()\\]/g, "")}) Tj T*`).join(" ")} ET`;
  for (let i = 0; i < pages; i++) objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
  if (extra) objects.push(extra);
  let out = "%PDF-1.4\n";
  const at = objects.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; });
  const table = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${trailer} >>\nstartxref\n${table}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

test("an upload that isn't what it says gets a sentence, not an error page", async () => {
  await signIn(member);
  const upload = (bytes: Uint8Array | string, name = "me.pdf", kind = "resume") => {
    const f = new FormData();
    f.set("kind", kind);
    f.set("file", new File([bytes as never], name, { type: "application/pdf" }));
    return m.actions.uploadPdfAction(null, f) as Promise<string>;
  };
  const text = "Made-up person. Builds web apps with React and Node for made-up companies in made-up places. ".repeat(4);
  const good = pdf(text);
  assert.match(await upload(""), /^Choose a PDF first/);
  assert.match(await upload("<html><script>alert(1)</script></html>"), /isn't a PDF/);
  assert.match(await upload(Buffer.concat([Buffer.from("%PDF-1.7\n"), crypto.randomBytes(4000)])), /couldn't be read/);
  assert.match(await upload(pdf(text, 1, `<< /Filter /Standard /V 1 /R 2 /P -4 /O <${"41".repeat(32)}> /U <${"42".repeat(32)}> >>`, `/Encrypt 6 0 R /ID [<${"43".repeat(16)}> <${"43".repeat(16)}>]`)), /protected by a password/);
  assert.match(await upload(pdf("")), /scanned image/);
  assert.match(await upload(pdf(text, 41)), /has 41 pages/);
  assert.match(await upload(Buffer.concat([good, Buffer.alloc(11 * 1024 * 1024)])), /over 10 MB/);
  process.env.VERCEL = "1";
  try {
    assert.match(await upload(Buffer.concat([good, Buffer.alloc(5 * 1024 * 1024)])), /over 4 MB/, "Vercel refuses 4.5 MB and more before the app sees it");
  } finally {
    delete process.env.VERCEL;
  }
  for (const cut of [0.2, 0.5, 0.9]) assert.match(await upload(good.subarray(0, Math.floor(good.length * cut))), /couldn't be read|scanned image|Resume read/, `cut off at ${cut}`);
  assert.match(await upload(good, "../../<img src=x>.pdf"), /^Resume read: 1 page/);
  const kept = m.tenant.runAs(m.accounts.tenantOf(member), () => ({ ref: m.settings.getSettings().resume_path, name: m.settings.setting("resume_filename") }));
  assert.match(String(kept.name), /^[\w.-]+\.pdf$/);
  assert.doesNotMatch(String(kept.ref), /\.\.\/|<|>/);
  assert.match(await upload(good, "x.pdf", "version-frontend"), /version saved \(1 page\)/);
  assert.match(await upload(crypto.randomBytes(300), "x.pdf", "version-ai"), /isn't a PDF/);
});
