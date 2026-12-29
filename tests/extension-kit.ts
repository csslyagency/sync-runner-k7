import assert from "node:assert/strict";
import type { Tenant } from "../lib/tenant";
import type { FormReply } from "../lib/ai";
import { GeminiStandIn } from "./gemini-standin";
import { HOUR, iso, listing, madeUpPerson, standInForNext, throwawayAccounts } from "./helpers";

/**
 * Two made-up people with their workspaces, details, files and an AI that is a stand-in, for the tests of
 * the browser extension: its API (extension-api.test.ts) and its worker (extension-worker.test.ts).
 */

throwawayAccounts();
standInForNext();
export const ai = new GeminiStandIn();
/** What the AI answers to a form's questions, by a word in each. */
export const say = (by: Record<string, Partial<FormReply>>) => {
  ai.answer = (asked) => {
    const blocks = [...asked.text.matchAll(/<question id="([^"]+)"[^>]*>([\s\S]*?)<\/question>/g)];
    return { answers: blocks.map(([, id, text]) => ({ id, answer: "", ...(Object.entries(by).find(([word]) => text.includes(word))?.[1] ?? {}) })) };
  };
};

type User = Awaited<ReturnType<typeof madeUpPerson>>;
export let ada: User;
export let ben: User;
export let jobs: Tenant; // Ada's Regular Jobs
export let con: Tenant; // … the contractor workspace
export let free: Tenant; // … and the freelance one
export let bens: Tenant;
export const m = {} as {
  accounts: typeof import("../lib/accounts");
  tenant: typeof import("../lib/tenant");
  spaces: typeof import("../lib/workspaces");
  db: typeof import("../lib/db");
  settings: typeof import("../lib/settings");
  secrets: typeof import("../lib/secrets");
  files: typeof import("../lib/files");
  profile: typeof import("../lib/profile");
  jobsLib: typeof import("../lib/jobs");
  resume: typeof import("../lib/resume");
  keys: typeof import("../lib/extension-keys");
  attempts: typeof import("../lib/apply-attempts");
  saved: typeof import("../lib/saved-answers");
  skills: typeof import("../lib/skill-facts");
  list: typeof import("../lib/apply-list");
  ext: typeof import("../lib/extension");
  workExt: typeof import("../lib/freelance/extension");
  schema: typeof import("../lib/freelance/schema");
  store: typeof import("../lib/freelance/store");
  crm: typeof import("../lib/freelance/crm");
  work: typeof import("../lib/freelance/profile");
  workFile: typeof import("../lib/freelance/work-file");
  actions: typeof import("../lib/actions-impl");
  route: typeof import("../app/api/ext/[op]/route");
};

/** Before the tests: the made-up people and their workspaces. */
export async function startDesk(): Promise<void> {
  await ai.start();
  m.accounts = await import("../lib/accounts");
  m.tenant = await import("../lib/tenant");
  m.spaces = await import("../lib/workspaces");
  m.db = await import("../lib/db");
  m.settings = await import("../lib/settings");
  m.secrets = await import("../lib/secrets");
  m.files = await import("../lib/files");
  m.profile = await import("../lib/profile");
  m.jobsLib = await import("../lib/jobs");
  m.resume = await import("../lib/resume");
  m.keys = await import("../lib/extension-keys");
  m.attempts = await import("../lib/apply-attempts");
  m.saved = await import("../lib/saved-answers");
  m.skills = await import("../lib/skill-facts");
  m.list = await import("../lib/apply-list");
  m.ext = await import("../lib/extension");
  m.workExt = await import("../lib/freelance/extension");
  m.schema = await import("../lib/freelance/schema");
  m.store = await import("../lib/freelance/store");
  m.crm = await import("../lib/freelance/crm");
  m.work = await import("../lib/freelance/profile");
  m.workFile = await import("../lib/freelance/work-file");
  m.actions = await import("../lib/actions-impl");
  m.route = await import("../app/api/ext/[op]/route");
  ada = await madeUpPerson("ada@example.test", "Ada Example");
  ben = await madeUpPerson("ben@example.test", "Ben Example");
  jobs = m.accounts.tenantOf(ada);
  bens = m.accounts.tenantOf(ben);
  con = m.spaces.tenantIn(ada, await m.spaces.createFreelanceWorkspace(ada.id, { name: "Contracts", mode: "contractor" }));
  free = m.spaces.tenantIn(ada, await m.spaces.createFreelanceWorkspace(ada.id, { name: "Studio", mode: "freelance" }));
}
export const stopDesk = () => ai.stop();

export const at = <T>(t: Tenant, fn: () => T): T => m.tenant.runAs(t, fn);
export const idOf = (t: Tenant) => t.workspace?.id ?? 0;
const pdf = (words: string) => Buffer.from(`%PDF-1.4\n${words}\n%%EOF`);
const RESUME = {
  name: "Ada Example",
  headlines: { fullstack: "Full stack developer", ai: "", frontend: "", backend: "" },
  contact: [],
  links: [],
  summaries: { fullstack: "", ai: "", frontend: "", backend: "" },
  skills: [{ label: "Languages", items: ["Java", "TypeScript"] }],
  experience: [
    { org: "South Soft", dates: "Jul 2024 – Dec 2024", title: "Developer", where: "Pune", bullets: ["Java services for payments"] },
    { org: "North Labs", dates: "Jan 2022 – Dec 2023", title: "Full stack developer", where: "Pune", bullets: ["Java and React for the booking app"] },
  ],
  projects: [],
  education: [{ school: "Pune University", dates: "2018 – 2021", degree: "BSc Computer Science" }],
};

/** Before each test: everybody as they were, with their own details and files and nothing done yet. */
export function cleanDesk(): void {
  ai.asked = [];
  ai.refuse = "no";
  ai.answer = () => ({ answers: [] });
  const home = m.accounts.homeDb();
  home.exec("DELETE FROM extension_keys; DELETE FROM extension_codes; UPDATE workspaces SET archived_at = NULL; UPDATE users SET status = 'active'");
  m.spaces.forgetWorkspaces(ada.id);
  m.spaces.forgetWorkspaces(ben.id);
  for (const u of [ada, ben]) m.accounts.forgetUser(u.id);
  for (const t of [jobs, con, free, bens])
    at(t, () => {
      const c = m.db.db();
      for (const x of ["job_ai", "job_marks", "jobs", "companies", "saved_answers", "skill_facts", "apply_attempts", "ai_cache", "files", "tailored"]) c.exec(`DELETE FROM ${x}`);
      for (const k of ["resume_json", "resume_path", "resume_filename", "apply_list", "apply_answers", "auto_submit", "apply_daily", "work_file", "tailoring", "tailor_base:work"]) m.settings.deleteSetting(k);
      m.secrets.setSecret("gemini_api_key", "AIza-test-key-0123456789abcdef");
      m.secrets.setSecret("anthropic_api_key", null);
      Object.assign(m.tenant.tenantBag(), { __flTailored: undefined });
      m.settings.saveSettings({ gemini_tier: "paid", gemini_monthly_usd: 5, ai_form_answers: true, auto_submit: false });
      Object.assign(m.tenant.tenantBag(), { __flExhausted: undefined, __flLastCall: undefined });
    });
  at(jobs, () => {
    m.profile.saveProfile({ ...m.profile.getProfile(), name: "Ada Example", email: "ada@example.test", location: "Pune, India", headline: "Full stack developer", resume_text: "Ada Example\nFull stack developer", github: "https://github.example/ada", raw_text: "", website: "", linkedin_url: "", proof_points: "" });
    m.resume.saveResume(JSON.stringify(RESUME));
    m.settings.putSetting("resume_path", m.files.putFile("resume/main.pdf", pdf("Ada's own résumé")));
    m.settings.putSetting("resume_filename", "Ada_Example_Resume.pdf");
  });
  at(con, () => {
    m.schema.freelanceDb().exec("DELETE FROM opportunities; DELETE FROM clients; DELETE FROM client_events; DELETE FROM proposals; DELETE FROM proposal_sends");
    m.work.saveBusinessProfile({ ...m.work.EMPTY_PROFILE, displayName: "Ada Example", email: "contracts@ada.example", skills: ["React"], experience: "Contract developer, West Shop\nJan 2025 – Dec 2025\nReact storefront", hourlyRate: "40", currency: "USD", availability: "Two weeks' notice" });
    m.workFile.saveWorkFile("Contracts.pdf", pdf("The contractor's own file"), "upload");
  });
  at(free, () => {
    m.schema.freelanceDb().exec("DELETE FROM opportunities; DELETE FROM clients; DELETE FROM client_events; DELETE FROM proposals; DELETE FROM proposal_sends");
    m.work.saveBusinessProfile({ ...m.work.EMPTY_PROFILE, displayName: "Fern Studio", email: "hello@fern.example", services: ["Web design"], skills: ["Vue"] });
  });
}

// ---------------------------------------------------------------- calling it the way the extension does

interface Sent {
  key?: string;
  workspace?: number | string;
  body?: unknown;
  query?: string;
}
export async function call(op: string, o: Sent = {}) {
  const get = o.body === undefined;
  const headers: Record<string, string> = { "Content-Type": "application/json", ...(o.key && { Authorization: `Bearer ${o.key}` }), ...(o.workspace !== undefined && { "X-ColdDoor-Workspace": String(o.workspace) }) };
  const req = new Request(`http://localhost/api/ext/${op}${o.query ? `?${o.query}` : ""}`, { method: get ? "GET" : "POST", headers, ...(!get && { body: JSON.stringify(o.body) }) });
  const res = await (get ? m.route.GET : m.route.POST)(req, { params: Promise.resolve({ op }) });
  const isJson = res.headers.get("content-type")?.includes("json");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: res.status, headers: res.headers, body: (isJson ? await res.json() : null) as any, bytes: isJson ? null : Buffer.from(await res.arrayBuffer()) };
}
export type Perm = import("../lib/extension-permissions").Permission;
export const codeFor = (t: Tenant, workspaces: Tenant[] = [t], permissions?: Perm[]) => at(m.accounts.tenantOf(t.userId === ada.id ? ada : ben), () => m.keys.newConnectCode({ workspaces: workspaces.map(idOf), permissions }));
export async function connect(t: Tenant, workspaces: Tenant[] = [t], permissions?: Perm[], browser = "Brave"): Promise<string> {
  const r = await call("connect", { body: { code: codeFor(t, workspaces, permissions), browser } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.key;
}
let n = 0;
/** A made-up opening in Regular Jobs. `verdict`: what came of comparing it with this person's preferences; one that's for them, unless said otherwise. */
export function opening(o: { company?: string; title?: string; url?: string; score?: number; verdict?: "fit" | "review" | "out" | null; text?: string; years?: number | null } = {}): number {
  const c = m.db.db();
  const t = iso(Date.now() - HOUR);
  const name = o.company ?? `Company ${++n}`;
  const had = c.prepare("SELECT id FROM companies WHERE name = ?").get(name) as { id: number } | undefined;
  const co = had?.id ?? Number(c.prepare(`INSERT INTO companies ("key", name, best_score, created_at, updated_at) VALUES (?, ?, 80, ?, ?)`).run(name.toLowerCase(), name, t, t).lastInsertRowid);
  return Number(
    c
      .prepare("INSERT INTO jobs (company_id, source, source_id, title, location, remote, url, apply_url, text, rule_score, verdict, created_at, posted_at, reading) VALUES (?, 'greenhouse', ?, ?, 'Pune, India', 'Remote', ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(co, `s${++n}`, o.title ?? "Backend engineer", o.url ?? `https://boards.greenhouse.io/acme/jobs/${700000 + n}`, o.url ?? `https://boards.greenhouse.io/acme/jobs/${700000 + n}`, o.text ?? "Build Java services.", o.score ?? 80, o.verdict === undefined ? "fit" : o.verdict, t, t, JSON.stringify({ years: o.years === undefined ? 0 : (o.years ?? undefined) })).lastInsertRowid,
  );
}
/** A made-up listing in a client-work workspace. */
export function work(o: { client?: string; url?: string } = {}): number {
  const contract = m.tenant.currentTenant()!.workspace!.mode === "contractor";
  m.store.takeFound([listing({ employment: contract ? "Contract" : "Freelance", externalId: `w${++n}`, title: `React storefront ${n}`, client: o.client ?? `Client ${n}`, url: o.url ?? `https://jobs.example.test/posting/${880000 + n}`, text: "We need a React storefront." })]);
  return (m.schema.freelanceDb().prepare("SELECT id FROM opportunities ORDER BY id DESC LIMIT 1").get() as { id: number }).id;
}
