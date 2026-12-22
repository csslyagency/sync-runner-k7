import { db } from "./db";
import { getProfile } from "./profile";
import { loadResume, type Resume } from "./resume";
import { getSettings } from "./settings";

/**
 * "Best fit" report: what your best-matching live openings ask for, what your resume and
 * LinkedIn already show, and ready-to-paste LinkedIn text built only from facts you have.
 */

/** Go the language, not the verb: "Golang", among other technologies, before "developer" or "services", or "in Go". */
const GO =
  /\b[Gg]olang\b|(?<![\w-])[Gg]o(?= (?:developer|engineer|services|microservices|backend)\b)|(?<![\w-])G[oO](?=\s?[,/)&+]|\s(?:and|or)\s[A-Z]|\s(?:programmer|code|codebase|APIs?|modules?)\b)|(?<=\b(?:in|with|using|use|uses|used|know|knows|write|writes|wrote|written|some|and|or)\s)Go\b(?!\s(?:to|ahead|back|live|on|over|through|out|up|deep|from|beyond|big|fast|further|see|get|and (?:see|get|find))\b)/;

const KEYWORDS: [string, RegExp][] = [
  ["TypeScript", /\btypescript\b|\bts\b(?=[\s,/])/i],
  ["JavaScript", /\bjavascript\b|\bes6\b/i],
  ["React", /\breact(\.js|js)?\b(?! native)/i],
  ["Next.js", /\bnext\.?js\b/i],
  ["Node.js", /\bnode(\.js|js)?\b/i],
  ["Express", /\bexpress(\.js)?\b/i],
  ["NestJS", /\bnest\.?js\b/i],
  ["Python", /\bpython\b/i],
  ["FastAPI", /\bfastapi\b/i],
  ["Django", /\bdjango\b/i],
  ["Go", GO],
  ["Java", /\bjava\b(?!script)/i],
  ["Ruby on Rails", /\brails\b|\bruby\b/i],
  ["PostgreSQL", /\bpostgres(ql)?\b/i],
  ["MySQL", /\bmysql\b/i],
  ["MongoDB", /\bmongo(db)?\b/i],
  ["Redis", /\bredis\b/i],
  ["GraphQL", /\bgraphql\b/i],
  ["REST APIs", /\bREST(ful)?\b|\brestful\b/],
  ["Supabase", /\bsupabase\b/i],
  ["Firebase", /\bfirebase\b/i],
  ["Prisma / Drizzle", /\bprisma\b|\bdrizzle\b/i],
  ["AWS", /\baws\b|amazon web services/i],
  ["GCP", /\bgcp\b|google cloud/i],
  ["Azure", /\bazure\b/i],
  ["Docker", /\bdocker\b/i],
  ["Kubernetes", /\bkubernetes\b|\bk8s\b/i],
  ["Terraform", /\bterraform\b/i],
  ["CI/CD", /\bci\/cd\b|\bgithub actions\b/i],
  ["Vercel", /\bvercel\b/i],
  ["Tailwind CSS", /\btailwind\b/i],
  ["Redux", /\bredux\b/i],
  ["React Native", /\breact native\b/i],
  ["Vue", /\bvue(\.js)?\b/i],
  ["Angular", /\bangular\b/i],
  ["Svelte", /\bsvelte(kit)?\b/i],
  ["Testing (Jest, Playwright, Cypress)", /\bjest\b|\bplaywright\b|\bcypress\b|\bvitest\b|unit tests?\b|test-driven/i],
  ["System design", /system design|distributed systems|scalab/i],
  ["Microservices", /\bmicroservices?\b/i],
  ["WebSockets / real-time", /websockets?|real-?time/i],
  ["LLM features", /\bllms?\b|large language model/i],
  ["AI agents", /\bagents?\b|agentic/i],
  ["RAG / vector search", /\brag\b|retrieval|vector (db|database|search)|pgvector|pinecone|embeddings/i],
  ["OpenAI API", /\bopenai\b|\bgpt-?\d/i],
  ["Claude / Anthropic API", /\bclaude\b|\banthropic\b/i],
  ["LangChain / LlamaIndex", /\blangchain\b|\bllamaindex\b/i],
  ["Prompt engineering", /\bprompt(s| engineering| design)\b/i],
  ["AI coding tools (Claude Code, Cursor)", /claude code|\bcursor\b|copilot|codex|ai coding/i],
  ["Machine learning", /machine learning|\bml\b/i],
  ["Stripe / payments", /\bstripe\b|\bpayments?\b/i],
  ["E-commerce", /e-?commerce|shopify|checkout/i],
  ["SaaS / B2B", /\bsaas\b|\bb2b\b/i],
  ["Performance / Core Web Vitals", /core web vitals|lighthouse|web performance|page ?speed/i],
  ["Accessibility", /accessibility|\bwcag\b|\ba11y\b/i],
  ["Security", /\bsecurity\b|owasp|\bsoc ?2\b/i],
  ["SEO", /\bseo\b/i],
  ["Analytics", /\bga4\b|analytics|mixpanel|amplitude|posthog/i],
  ["Figma / design handoff", /\bfigma\b/i],
  ["Open source", /open[- ]source/i],
  ["Startup / early-stage", /early[- ]stage|startup|founding|seed|series a/i],
  ["Product ownership", /ownership|own (features|the product)|end[- ]to[- ]end|product[- ]minded/i],
  ["Strapi / headless CMS", /\bstrapi\b|headless cms/i],
  ["Medusa.js", /\bmedusa(\.js)?\b/i],
];

/** Where demand and evidence differ: "AI coding agents" on a resume is not "built AI agents". */
const EVIDENCE: Record<string, RegExp> = {
  "AI agents": /\b(built|building|shipped|designed)\b[^.]{0,60}\bagents?\b(?! ?\(claude code)|agentic (system|workflow|product)/i,
  "Machine learning": /\b(trained|training|built)\b[^.]{0,40}\b(model|ml)\b|machine learning/i,
};
/** The ones that are a named thing to know, not a field or a way of working ("payments", "real-time"): naming one is a claim. */
const NAMED = new Set(
  "TypeScript|JavaScript|React|Next.js|Node.js|Express|NestJS|Python|FastAPI|Django|Go|Java|Ruby on Rails|PostgreSQL|MySQL|MongoDB|Redis|GraphQL|Supabase|Firebase|Prisma / Drizzle|AWS|GCP|Azure|Docker|Kubernetes|Terraform|Tailwind CSS|Redux|React Native|Vue|Angular|Svelte|LangChain / LlamaIndex|Strapi / headless CMS|Medusa.js".split("|"),
);

/** What a post asks for by name that isn't anywhere in your own texts, to see that an email doesn't claim it. */
export const skillsAsked = (post: string, mine: string): { name: string; re: RegExp }[] => KEYWORDS.filter(([name, re]) => NAMED.has(name) && re.test(post) && !re.test(mine)).map(([name, re]) => ({ name, re }));

/** Not skills you list: useful to know, wrong for a headline or skills section. */
const SOFT = /^(product ownership|startup \/ early-stage|saas \/ b2b|open source|e-commerce)$/i;
const CORE_STACK = /^(react|typescript|next\.js|node\.js|python|postgresql|javascript|express|supabase|graphql)$/i;

export interface KeywordRow {
  keyword: string;
  share: number; // % of your top matches asking for it
  onResume: boolean;
  onLinkedIn: boolean | null; // null = no LinkedIn PDF uploaded yet
}

function resumeText(r: Resume | null): string {
  if (!r) return "";
  return [
    Object.values(r.headlines).join("\n"),
    Object.values(r.summaries).join("\n"),
    r.skills.map((g) => g.items.join(", ")).join("\n"),
    r.experience.map((e) => `${e.title} ${e.org}\n${e.bullets.join("\n")}`).join("\n"),
    r.projects.map((p) => `${p.title ?? ""} ${p.text}`).join("\n"),
  ].join("\n");
}

export function keywordDemand(limit = 150): { rows: KeywordRow[]; jobsRead: number } {
  const p = getProfile();
  const s = getSettings();
  const jobs = db()
    .prepare(
      `SELECT j.title, j.text FROM jobs j JOIN companies c ON c.id = j.company_id
       WHERE j.closed_at IS NULL AND c.status != 'skipped' AND j.rule_score >= ?
       ORDER BY j.rule_score DESC LIMIT ?`,
    )
    .all(Math.max(0, s.min_score - 5), limit) as { title: string | null; text: string | null }[];
  const mine = `${p.resume_text}\n${resumeText(loadResume())}\n${p.proof_points}\n${p.raw_text}\n${(p.analysis?.skills ?? []).join(", ")}`;
  const linkedin = p.linkedin_text?.trim() ? p.linkedin_text : null;
  const rows = KEYWORDS.map(([keyword, re]) => {
    const n = jobs.filter((j) => re.test(`${j.title ?? ""}\n${j.text ?? ""}`)).length;
    const proof = EVIDENCE[keyword] ?? re;
    return { keyword, share: jobs.length ? Math.round((n / jobs.length) * 100) : 0, onResume: proof.test(mine), onLinkedIn: linkedin === null ? null : proof.test(linkedin) };
  })
    .filter((r) => r.share > 0)
    .sort((a, b) => b.share - a.share);
  return { rows, jobsRead: jobs.length };
}

// ---------------------------------------------------------------- LinkedIn suggestions

export interface LinkedInKit {
  headline: string;
  about: string;
  experience: { title: string; org: string; dates: string; where: string; description: string }[];
  skills: string[];
}

export function linkedinKit(rows: KeywordRow[]): LinkedInKit {
  const p = getProfile();
  const r = loadResume();
  const have = rows.filter((x) => x.onResume && !SOFT.test(x.keyword)).map((x) => x.keyword.replace(/ \(.*\)$/, ""));
  // headline: the most-asked skills you have, without near-duplicates (TypeScript covers JavaScript)
  const HEADLINE_OK = /^(react|typescript|next\.js|node\.js|python|postgresql|rest apis|graphql|llm features|claude \/ anthropic api|aws|supabase|stripe \/ payments|react native|fastapi)$/i;
  const top = have.filter((k) => HEADLINE_OK.test(k)).slice(0, 6);
  // what you call yourself: your own headline, the kind of role your read-out names, or your latest title
  const short = (s: string | undefined) => (s ?? "").split(/\s*[|·•,]\s*|\s+at\s+/)[0].trim();
  const role = [short(p.headline), short(p.analysis?.target_roles?.[0]), short(r?.experience?.[0]?.title)].find((x) => x && x.length <= 60) || "Software Developer";
  const remote = p.preferences.remote_ok ? " | Open to remote" : "";
  let headline = `${role}${top.length ? ` | ${top.join(" · ")}` : ""}${remote}`;
  if (headline.length > 220) headline = headline.slice(0, 217 - remote.length).replace(/ · [^·]*$/, "") + remote;

  // proof points ranked by how many in-demand keywords they show
  const proofs = p.proof_points
    .split("\n")
    .map((l) => l.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);
  const demand = rows.slice(0, 20);
  const aiDemand = Math.max(0, ...rows.filter((r) => /llm|claude|openai|ai agents|prompt/i.test(r.keyword)).map((r) => r.share));
  const rank = (line: string) =>
    demand.reduce((n, k) => n + (KEYWORDS.find(([kw]) => kw === k.keyword)?.[1].test(line) ? k.share : 0), 0) + (aiDemand >= 20 && /\bllms?\b|\bai\b|\bagents?\b/i.test(line) ? 60 : 0);
  const best = [...proofs].sort((a, b) => rank(b) - rank(a)).slice(0, 3);
  const years = p.analysis?.years_experience ?? null;
  const stack = have.filter((k) => CORE_STACK.test(k) && !(k === "JavaScript" && have.includes("TypeScript"))).slice(0, 4);
  const stackText = stack.length > 1 ? `${stack.slice(0, -1).join(", ")} and ${stack[stack.length - 1]}` : stack[0];
  const wanted = (p.analysis?.target_roles ?? []).slice(0, 2).map((t) => t.trim()).filter(Boolean);
  const ways = [p.preferences.remote_ok && "remote", p.preferences.relocate_ok && "relocation with visa sponsorship"].filter(Boolean).join(", or ");
  const about = [
    `I'm ${/^[aeiou]/i.test(role) ? "an" : "a"} ${role}${stackText ? ` working in ${stackText}` : ""}${years ? `, with about ${years} years of experience so far` : ""}.`,
    ...best,
    have.length ? `Skills: ${have.slice(0, 14).join(", ")}.` : "",
    `${wanted.length ? `Open to ${wanted.join(" and ")} roles` : "Open to new roles"}${ways ? `: ${ways}` : ""}. ${p.email ? `Reach me at ${p.email}.` : ""}`.trim(),
  ]
    .filter(Boolean)
    .join("\n\n");

  const experience = (r?.experience ?? []).map((e) => ({
    title: e.title,
    org: e.org,
    dates: e.dates,
    where: e.where,
    description: e.bullets.map((b) => `• ${b}`).join("\n"),
  }));
  return { headline, about, experience, skills: have.slice(0, 20) };
}

// ---------------------------------------------------------------- resume vs LinkedIn

export interface Mismatch {
  severity: "fix" | "check";
  text: string;
}

const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
const RANGE = new RegExp(`(${MONTH}\\s+\\d{4})\\s*[-–—]\\s*(present|${MONTH}\\s+\\d{4})`, "i");

function norm(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").replace(/–|—/g, "-").replace(/\bsept\b/, "sep").trim();
}

export function consistency(): Mismatch[] {
  const p = getProfile();
  const r = loadResume();
  const out: Mismatch[] = [];
  const li = p.linkedin_text?.trim() ?? "";
  if (!r) return [{ severity: "check", text: "No structured resume yet (data/resume.json)." }];
  if (!li) {
    out.push({ severity: "check", text: "Upload your LinkedIn PDF (LinkedIn → your profile → More → Save to PDF) to compare it with your resume." });
    for (const f of p.analysis?.found_online ?? []) if (/fix|missing|stale|still shows|gap/i.test(f)) out.push({ severity: "fix", text: f });
    return out;
  }
  const liLow = li.toLowerCase();
  for (const e of r.experience) {
    const key = e.org.replace(/\(.*?\)/g, "").replace(/\b(ltd|llc|inc|pvt|private|limited)\b\.?/gi, "").trim().toLowerCase();
    const idx = liLow.indexOf(key.split(" ")[0]);
    if (idx < 0) {
      out.push({ severity: "fix", text: `LinkedIn doesn't show ${e.title} at ${e.org} (${e.dates}). Add it: it's on your resume.` });
      continue;
    }
    const near = li.slice(idx, idx + 400);
    const m = RANGE.exec(near);
    if (m) {
      const liRange = norm(`${m[1]} - ${m[2]}`);
      const cvRange = norm(e.dates);
      if (liRange !== cvRange) out.push({ severity: "fix", text: `${e.org}: LinkedIn says ${m[1]} – ${m[2]}, your resume says ${e.dates}. Make them match.` });
    }
  }
  const firstLines = li.split("\n").slice(0, 6).join(" ");
  if (!/full[- ]stack/i.test(firstLines)) out.push({ severity: "check", text: "Your LinkedIn headline doesn't say “Full-Stack”, the title most of your matches use." });
  if (!/open to|remote/i.test(li)) out.push({ severity: "check", text: "LinkedIn doesn't say you're open to remote work or relocation; add it to the About section and turn on Open to Work (recruiters only)." });
  return out;
}
