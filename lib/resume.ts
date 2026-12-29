import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { putSetting, setting } from "./settings";
import { putFile } from "./files";
import { canPrintPdf, printPdf } from "./pdf";
import { pdfText } from "./pdftext";
import { multiUser } from "./tenant";
import { Told } from "./told";

/**
 * Tailored resumes. data/resume.json holds your resume as data; for each application
 * we pick the headline and summary that fit the job, put the skills it asks for first
 * and order bullets by relevance. Nothing is added or invented. The page is printed with
 * headless Chrome to the same one-page design as the original.
 */

export type Variant = "fullstack" | "ai" | "frontend" | "backend";

export interface Resume {
  name: string;
  headlines: Record<Variant, string>;
  contact: { text: string; url?: string }[];
  links: { text: string; url: string }[];
  summaries: Record<Variant, string>;
  skills: { label: string; items: string[] }[];
  experience: { org: string; dates: string; title: string; where: string; bullets: string[] }[];
  projects: { title: string | null; link: { text: string; url: string } | null; text: string }[];
  education: { school: string; dates: string; degree: string }[];
  /** certifications, languages, awards: kept as they are */
  other?: { title: string; lines: string[] }[];
}

// The resume data lives in the database (settings.resume_json) so every copy of the app shares it;
// data/resume.json is only read once, as a starting point, on a fresh install.
const RESUME_JSON = path.join(process.cwd(), "data", "resume.json");

export function loadResume(): Resume | null {
  const stored = setting("resume_json");
  const row = stored ? { value: stored } : undefined;
  // with accounts, only what this person saved (the local file is one person's)
  const raw = row?.value ?? (!multiUser() && fs.existsSync(RESUME_JSON) ? fs.readFileSync(RESUME_JSON, "utf8") : null);
  if (!raw) return null;
  try {
    return complete(JSON.parse(raw) as Partial<Resume>);
  } catch {
    return null;
  }
}

const list = <T,>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : []);
/** What was saved before the check below existed may miss a part: an empty one then, never an error halfway through a letter. */
const complete = (r: Partial<Resume>): Resume => ({
  ...r,
  name: r.name ?? "",
  headlines: r.headlines ?? ({} as Resume["headlines"]),
  summaries: r.summaries ?? ({} as Resume["summaries"]),
  contact: list(r.contact),
  links: list(r.links),
  skills: list(r.skills).map((g) => ({ ...g, items: list(g.items) })),
  experience: list(r.experience).map((e) => ({ ...e, bullets: list(e.bullets) })),
  projects: list(r.projects),
  education: list(r.education),
});

const text = z.string();
const perKind = z.looseObject({ fullstack: text });
const link = z.looseObject({ text, url: text });
/** The résumé data as it has to be to make a page of it. Parts that may be left out are empty then. */
const RESUME = z.looseObject({
  name: text.min(1),
  headlines: perKind,
  summaries: perKind,
  contact: z.array(z.looseObject({ text, url: text.nullish() })).default([]),
  links: z.array(link).default([]),
  skills: z.array(z.looseObject({ label: text, items: z.array(text) })).default([]),
  experience: z.array(z.looseObject({ org: text, dates: text, title: text, where: text.default(""), bullets: z.array(text).default([]) })),
  projects: z.array(z.looseObject({ title: text.nullish(), link: link.nullish(), text })).default([]),
  education: z.array(z.looseObject({ school: text, dates: text.default(""), degree: text.default("") })).default([]),
});
const KINDS: Record<string, string> = { array: "a list, in [ ]", string: "text, in quotes", object: "a group, in { }" };

/** The first thing wrong, and where: "experience, number 2, bullets: this has to be a list, in [ ]". */
function whatIsWrong(e: z.ZodError): string {
  const i = e.issues[0];
  const where = i.path.map((p) => (typeof p === "number" ? `number ${p + 1}` : String(p))).join(", ");
  return `${where || "the data"}: ${i.code === "invalid_type" ? `this has to be ${KINDS[i.expected] ?? i.expected}` : i.code === "too_small" ? "this can't be empty" : i.message}`;
}

export function saveResume(json: string): Resume {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (e) {
    throw new Told(`that isn't valid JSON (${(e as Error).message}). A comma or a quote too many or too few is the usual reason.`);
  }
  const read = RESUME.safeParse(data);
  if (!read.success) throw new Told(`${whatIsWrong(read.error)}.`);
  putSetting("resume_json", JSON.stringify(read.data, null, 2));
  return read.data as unknown as Resume;
}

export function resumeAvailable(): boolean {
  return Boolean(loadResume()) && canPrintPdf();
}

// ---------------------------------------------------------------- tailoring

/** Topics a job can ask for and a resume line can show. Matching is by topic, so
 *  "rental subscriptions and checkout" in a post meets "Stripe store" on the resume. */
const TOPICS: Record<string, string[]> = {
  commerce: ["e-commerce", "ecommerce", "online store", "store", "shop", "checkout", "cart", "payments", "payment", "stripe", "razorpay", "subscription", "subscriptions", "billing", "rental", "rent", "renting", "orders", "retail", "d2c", "marketplace", "medusa"],
  ai: ["ai", "llm", "llms", "genai", "claude", "anthropic", "openai", "gpt", "agent", "agents", "agentic", "prompt", "rag", "machine learning", "ai coding"],
  crm: ["crm", "leads", "sales", "pipeline", "hubspot", "salesforce", "bigin"],
  frontend: ["frontend", "front-end", "react", "next.js", "ui", "ux", "pagespeed", "lighthouse", "accessibility", "core web vitals", "responsive", "tailwind", "css", "figma", "design system", "performance"],
  backend: ["backend", "back-end", "node", "node.js", "express", "rest", "graphql", "postgres", "postgresql", "sql", "supabase", "database", "migrations", "fastapi", "python"],
  security: ["security", "secure", "row-level security", "rls", "auth", "authentication", "vulnerabilities", "advisories", "compliance"],
  analytics: ["analytics", "ga4", "tracking", "seo", "conversion", "dashboard", "metrics", "reporting"],
  devops: ["docker", "aws", "azure", "gcp", "terraform", "ci/cd", "deploy", "deployment", "vercel", "linux", "infrastructure"],
  internal: ["internal tools", "admin", "dashboard", "back office", "operations", "workflow", "automation"],
  cms: ["strapi", "cms", "headless", "content"],
  mobile: ["react native", "mobile app", "mobile apps", "mobile engineer", "mobile development", "ios", "android", "expo"],
  scale: ["15+", "production", "end to end", "ship", "shipping", "owner", "ownership", "startup", "early-stage", "founding"],
};

export function termsIn(text: string): Set<string> {
  const t = ` ${text.toLowerCase()} `;
  const out = new Set<string>();
  for (const [topic, words] of Object.entries(TOPICS)) {
    for (const w of words) {
      if (new RegExp(`(^|[^a-z0-9+])${w.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}([^a-z0-9]|$)`).test(t)) {
        out.add(topic);
        out.add(`w:${w}`);
      }
    }
  }
  return out;
}

/** The job title decides; the body only tips a generic title towards AI when AI clearly dominates it. */
export function pickVariant(title: string, text: string): Variant {
  const t = title.toLowerCase();
  if (/\b(ai|llm|ml|machine learning|genai|agents?|applied ai)\b/.test(t)) return "ai";
  if (/front[\s-]?end|\bui\b|design engineer|web developer|react developer|\bseo\b|growth engineer/.test(t)) return "frontend";
  if (/back[\s-]?end|platform|api engineer|infrastructure|data engineer/.test(t)) return "backend";
  const w = topicWeights(title, text);
  const ai = w.get("ai") ?? 0;
  if (ai >= 4 && ai >= 1.4 * Math.max(w.get("frontend") ?? 0, w.get("backend") ?? 0)) return "ai";
  return "fullstack";
}

/** Topics that say what a product is about count fully; stack topics most posts share count half. */
const DOMAIN_TOPICS = new Set(["commerce", "ai", "crm", "analytics", "mobile", "cms"]);

const BOOST: Record<Variant, RegExp> = {
  ai: /claude|ai interview|llm|ai coding/i,
  frontend: /frontend|pagespeed|lighthouse|responsive|\bui\b/i,
  backend: /crm|supabase|postgres|stripe|security|apis/i,
  fullstack: /15\+ production/i,
};

export interface Tailored {
  resume: Resume;
  variant: Variant;
  matched: string[];
}

const wordRe = (w: string) => new RegExp(`(^|[^a-z0-9+])${w.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}(?=[^a-z0-9]|$)`, "g");

/** How much a post talks about each topic; words in the job title count five times. */
export function topicWeights(title: string, text: string, about = ""): Map<string, number> {
  const t = ` ${title.toLowerCase()} `;
  const body = ` ${text.toLowerCase()} `;
  const company = ` ${about.toLowerCase()} `;
  const weights = new Map<string, number>();
  for (const [topic, words] of Object.entries(TOPICS)) {
    let n = 0;
    for (const w of words) n += (body.match(wordRe(w)) ?? []).length + 5 * (t.match(wordRe(w)) ?? []).length + 0.5 * (company.match(wordRe(w)) ?? []).length;
    if (n) weights.set(topic, Math.log2(1 + n));
  }
  return weights;
}

export function tailor(base: Resume, job: { title: string; text: string; about?: string }): Tailored {
  const variant = pickVariant(job.title, job.text);
  const want = termsIn(`${job.title}\n${job.text}`);
  const weights = topicWeights(job.title, job.text, job.about ?? "");
  // Too little in the post to judge: keep the resume's own order (it leads with the broadest work).
  const thin = job.text.length < 400 && [...weights.values()].reduce((a, b) => a + b, 0) < 4;
  // a line scores by its strongest topic in this post, plus a quarter of the others and a little per exact shared word
  const score = (line: string) => {
    const vals: number[] = [];
    let words = 0;
    for (const term of termsIn(line)) {
      if (term.startsWith("w:")) {
        if (want.has(term)) words += 0.3;
        continue;
      }
      let w = weights.get(term) ?? 0;
      if (!DOMAIN_TOPICS.has(term)) w *= 0.5;
      if (term === "ai" && variant !== "ai") w *= 0.6; // nearly every 2026 post mentions AI
      vals.push(w);
    }
    vals.sort((a, b) => b - a);
    let n = (vals[0] ?? 0) + 0.25 * vals.slice(1).reduce((a, b) => a + b, 0) + Math.min(words, 1.5);
    if (BOOST[variant].test(line)) n += 1.5;
    return n;
  };
  const stableSort = <T,>(arr: T[], key: (x: T) => number) =>
    arr
      .map((x, i) => ({ x, i, k: key(x) }))
      .sort((a, b) => b.k - a.k || a.i - b.i)
      .map((o) => o.x);
  const resume: Resume = {
    ...base,
    skills: base.skills.map((g) => ({ ...g, items: stableSort(g.items, (item) => (termsIn(item).size && [...termsIn(item)].some((w) => want.has(w)) ? 1 : 0)) })),
    experience: base.experience.map((e) => ({ ...e, bullets: thin ? e.bullets : stableSort(e.bullets, score) })),
  };
  return { resume, variant, matched: [...want].filter((w) => !w.startsWith("w:")) };
}

// ---------------------------------------------------------------- rendering

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const CSS = `@page { size: Letter; margin: 0.4in 0.5in 0.36in 0.5in; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; font-size: 9.2pt; line-height: 1.27; color: #111; font-variant-ligatures: none; }
a { color: #0b3d91; text-decoration: none; }
header { text-align: center; margin-bottom: 3pt; }
h1 { font-size: 19pt; line-height: 1.1; margin: 0; font-weight: 700; letter-spacing: .2pt; }
.headline { font-size: 9.8pt; font-weight: 600; margin-top: 2pt; }
.contact { font-size: 8.9pt; margin-top: 1.2pt; color: #222; }
h2 { font-size: 9.6pt; text-transform: uppercase; letter-spacing: .9pt; margin: 6pt 0 2.5pt; padding-bottom: 1.3pt; border-bottom: .8pt solid #333; }
p { margin: 0; }
.skills p { margin: 0 0 1pt; }
.job { margin-bottom: 4pt; }
.row { display: flex; justify-content: space-between; gap: 12pt; }
.org { font-weight: 700; }
.sub { font-style: italic; color: #222; }
ul { margin: 1.2pt 0 0; padding-left: 12pt; }
li { margin: 0 0 1.1pt; }`;

export function renderHtml(r: Resume, variant: Variant): string {
  const link = (l: { text: string; url?: string | null }) => (l.url ? `<a href="${esc(l.url)}">${esc(l.text)}</a>` : esc(l.text));
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(r.name)} - Resume</title>
<meta name="author" content="${esc(r.name)}"><style>${CSS}</style></head><body>
<header><h1>${esc(r.name)}</h1><div class="headline">${esc(r.headlines[variant] ?? r.headlines.fullstack)}</div>
<div class="contact">${r.contact.map(link).join(" | ")}</div><div class="contact">${r.links.map(link).join(" | ")}</div></header>
${r.summaries[variant] ?? r.summaries.fullstack ? `<section><h2>Summary</h2><p>${esc(r.summaries[variant] ?? r.summaries.fullstack)}</p></section>` : ""}
<section class="skills">${r.skills.length ? "<h2>Skills</h2>" : ""}${r.skills.map((g) => `<p><b>${esc(g.label)}:</b> ${esc(g.items.join(", "))}</p>`).join("")}</section>
<section>${r.experience.length ? "<h2>Experience</h2>" : ""}${r.experience
    .map(
      (e) => `<div class="job"><div class="row"><span class="org">${esc(e.org)}</span><span>${esc(e.dates)}</span></div>
<div class="row sub"><span>${esc(e.title)}</span><span>${esc(e.where)}</span></div><ul>${e.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul></div>`,
    )
    .join("")}</section>
<section>${r.projects.length ? "<h2>Projects and Achievements</h2>" : ""}<ul>${r.projects
    .map((p) => `<li>${p.title ? `<b>${esc(p.title)}</b>${p.link ? ` (${link(p.link)})` : ""}: ` : ""}${esc(p.text)}</li>`)
    .join("")}</ul></section>
<section>${r.education.length ? "<h2>Education</h2>" : ""}${r.education
    .map((e) => `<div class="row"><span class="org">${esc(e.school)}</span><span>${esc(e.dates)}</span></div><div class="sub">${esc(e.degree)}</div>`)
    .join("")}</section>
${(r.other ?? []).map((o) => `<section><h2>${esc(o.title)}</h2>${o.lines.map((l) => `<p>${esc(l)}</p>`).join("")}</section>`).join("")}
</body></html>`;
}

/** Prints a tailored one-page PDF into the database. Drops the least relevant bullets if it would spill onto page two. */
export async function buildTailoredPdf(
  job: { title: string; text: string; about?: string },
  outName: string,
): Promise<{ ref: string; variant: Variant; pages: number; matched: string[] }> {
  const base = loadResume();
  if (!base) throw new Told("No resume data yet (add it on Best fit)");
  if (!canPrintPdf()) throw new Told("Google Chrome is needed to print the PDF");
  const { resume, variant, matched } = tailor(base, job);
  let bytes: Uint8Array = new Uint8Array();
  let pages = 0;
  for (let attempt = 0; attempt < 5; attempt++) {
    bytes = await printPdf(renderHtml(resume, variant));
    pages = (await pdfText(bytes)).pages;
    if (pages <= 1) break;
    // trim the last (least relevant) bullet of the job with the most bullets, keeping at least two each
    const longest = [...resume.experience].sort((a, b) => b.bullets.length - a.bullets.length)[0];
    if (!longest || longest.bullets.length <= 2) break;
    longest.bullets = longest.bullets.slice(0, -1);
  }
  const ref = putFile(`resumes/${outName}.pdf`, bytes);
  return { ref, variant, pages, matched };
}
