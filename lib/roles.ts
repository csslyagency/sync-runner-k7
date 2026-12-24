/**
 * Ready-made roles and projects to look for, and what counts as the same title. Presets are only
 * starting points: a person switches them on beside titles of their own, for any profession.
 * Words and rules only, used by the server and the browser.
 */

export interface Preset {
  id: string;
  label: string;
  /** what it stands for: job titles (a role) or words in the post (a project) */
  titles: string[];
}

export const ROLE_PRESETS: Preset[] = [
  { id: "software-engineer", label: "Software engineer", titles: ["Software engineer"] },
  { id: "developer", label: "Developer", titles: ["Developer"] },
  { id: "sde-1", label: "SDE 1", titles: ["SDE 1"] },
  { id: "sde-2", label: "SDE 2", titles: ["SDE 2"] },
  { id: "frontend", label: "Frontend", titles: ["Frontend developer"] },
  { id: "react", label: "React", titles: ["React developer"] },
  { id: "nextjs", label: "Next.js", titles: ["Next.js developer"] },
  { id: "ai-engineer", label: "AI engineer", titles: ["AI engineer"] },
  { id: "genai", label: "GenAI", titles: ["GenAI engineer"] },
  { id: "llm", label: "LLM", titles: ["LLM engineer"] },
  { id: "rag", label: "RAG", titles: ["RAG engineer"] },
  { id: "full-stack", label: "Full stack", titles: ["Full stack developer"] },
  { id: "node", label: "Node.js", titles: ["Node.js developer"] },
  { id: "golang", label: "Go / Golang", titles: ["Golang developer"] },
  { id: "backend", label: "Backend", titles: ["Backend developer"] },
];

/** A few outside software; anything else is typed in. */
export const OTHER_ROLE_PRESETS: Preset[] = [
  { id: "ui-ux", label: "UI/UX designer", titles: ["UX designer"] },
  { id: "graphic-design", label: "Graphic designer", titles: ["Graphic designer"] },
  { id: "writer", label: "Writer", titles: ["Writer"] },
  { id: "marketing", label: "Marketing", titles: ["Marketing specialist"] },
  { id: "video", label: "Video editor", titles: ["Video editor"] },
  { id: "data", label: "Data analyst", titles: ["Data analyst"] },
  { id: "project-manager", label: "Project manager", titles: ["Project manager"] },
  { id: "assistant", label: "Virtual assistant", titles: ["Virtual assistant"] },
];

/** Projects a client asks for: found in the post's words, not only in its title. */
export const PROJECT_PRESETS: (Preset & { re: RegExp })[] = [
  { id: "paid-project", label: "Paid projects", titles: ["paid project"], re: /\bpaid (project|gig|work)\b|\b(short|one[- ]off|fixed[- ]price|small) project\b|\bproject[- ]based\b/i },
  { id: "mvp", label: "MVP builds", titles: ["MVP"], re: /\bmvps?\b|\bminimum viable product\b|\bprototype\b|\bproof[- ]of[- ]concept\b/i },
  { id: "website-saas", label: "Websites and SaaS", titles: ["website", "SaaS"], re: /\b(web ?sites?|landing pages?|web ?apps?|web applications?|saas|online (shop|store)|e-?commerce (site|store|shop)|shopify|wordpress|webflow)\b/i },
  { id: "chatbot", label: "Chatbots", titles: ["chatbot"], re: /\bchat ?bots?\b|\bvoice ?(bots?|agents?)\b|\bconversational (ai|agents?)\b|\bsupport (bot|agent)\b|\b(ai|virtual) assistant (for|that|on|to)\b/i },
  { id: "ai-automation", label: "AI automation", titles: ["AI automation"], re: /\b(ai|llm|gpt|agentic)[^.\n]{0,40}\bautomat\w+|\bautomat\w+[^.\n]{0,40}\b(ai|llms?|gpt|agents?)\b|\b(n8n|zapier|make\.com)\b|\bworkflow automation\b/i },
  { id: "dashboard", label: "Dashboards", titles: ["dashboard"], re: /\bdashboards?\b|\badmin panels?\b|\binternal tools?\b|\breporting (tool|portal)\b/i },
  { id: "app-development", label: "App development", titles: ["app development"], re: /\b(mobile|ios|android|iphone|flutter|react native)\b[^.\n]{0,30}\bapps?\b|\bapps?\b[^.\n]{0,30}\b(ios|android|flutter|react native)\b|\bapp development\b/i },
  { id: "subcontracting", label: "Agency and subcontracting", titles: ["subcontractor", "development partner"], re: /\bsub-?contract(ors?|ing)?\b|\bwhite[- ]label\b|\boverflow (work|projects?)\b|\boutsourc\w+\b|\b(development|agency|delivery|tech(nology|nical)?) partners?\b/i },
];

/** What a project is searched by: a client's words for it, not a job title. */
const PROJECT_WORDS: Record<string, string> = { "paid-project": "paid project developer", mvp: "build an MVP", "website-saas": "website developer needed", chatbot: "AI chatbot developer", "ai-automation": "AI automation", dashboard: "dashboard developer", "app-development": "app developer needed", subcontracting: "agency subcontractor" };
export const projectWords = (id: string): string => PROJECT_WORDS[id] ?? PROJECT_PRESETS.find((p) => p.id === id)?.titles[0] ?? id;

export const ALL_PRESETS: Preset[] = [...ROLE_PRESETS, ...OTHER_ROLE_PRESETS, ...PROJECT_PRESETS];
export const presetById = (id: string): Preset | undefined => ALL_PRESETS.find((p) => p.id === id);
export const tidyPresets = (xs: unknown): string[] => (Array.isArray(xs) ? ALL_PRESETS.filter((p) => xs.includes(p.id)).map((p) => p.id) : []);

/** What people write when they're hiring or have work to give: the ways one search is asked. */
export const HIRING_PHRASES = ["hiring", "join our team", "send CV", "looking for", "immediate requirement"];
export const WORK_PHRASES = ["contract", "consulting", "paid project", "freelance", "development partner"];

// ---------------------------------------------------------------- the same title in other words

/** Spellings of one thing. Applied to lower-case text; what's left is compared word by word. */
const SPELLINGS: [RegExp, string][] = [
  [/\bfront[\s-]?end\b/g, "frontend"],
  [/\bback[\s-]?end\b/g, "backend"],
  [/\bfull[\s-]?stack\b/g, "fullstack"],
  [/\breact[\s-]native\b/g, "reactnative"],
  [/\breact(\.js|js)\b/g, "react"],
  [/\bnext(\.js|js)\b/g, "nextjs"],
  [/\bnode(\.js|js)\b/g, "node"],
  [/\bvue(\.js|js)\b/g, "vue"],
  [/\bangular(\.js|js)\b/g, "angular"],
  [/\bgolang\b|\bgo(?=[\s/-]+(lang|developer|engineer|dev|programmer|backend|software|microservices)\b)/g, "golang"],
  [/\bgen[\s-]?ai\b|\bgenerative[\s-](ai|artificial intelligence)\b/g, "genai"],
  [/\bartificial intelligence\b/g, "ai"],
  [/\bmachine[\s-]learning\b/g, "ml"],
  [/\bllms\b|\blarge[\s-]language[\s-]models?\b/g, "llm"],
  [/\bretrieval[\s-]augmented([\s-]generation)?\b/g, "rag"],
  [/\bs\.?d\.?e\b|\bsoftware dev(elopment)? engineer\b|\bswe\b/g, "software engineer"],
  [/\b(ui\s*[/&+]\s*ux|ux\s*[/&+]\s*ui|ui ux|ux ui|user experience|user interface)\b/g, "ux"],
  [/\bcopy[\s-]?writ(er|ing)\b/g, "copywriter writer"],
  [/\b(content|technical|blog|ghost|script|grant)[\s-]?writ(ing)\b/g, "$1 writer"],
  [/\bdevs?\b/g, "developer"],
  [/\bprogrammers?\b|\bcoders?\b/g, "developer"],
  [/\bdevelopers\b/g, "developer"],
  [/\bengineers\b/g, "engineer"],
  [/\bdesigners\b/g, "designer"],
  [/\bwriters\b/g, "writer"],
  [/\beditors\b/g, "editor"],
  [/\bmarketers?\b/g, "marketing"],
  [/\bmanagers\b/g, "manager"],
  [/\banalysts\b/g, "analyst"],
  [/\bconsultants\b/g, "consultant"],
  [/\b(junior|jr\.?|entry[\s-]level|new grad(uate)?|graduate|associate|fresher)\b/g, "level1"],
  [/\b(mid[\s-]?level|intermediate|mid[\s-]senior)\b/g, "level2"],
];

export function normalTitle(s: string): string {
  let t = ` ${String(s ?? "").toLowerCase().normalize("NFKC")} `;
  for (const [re, to] of SPELLINGS) t = t.replace(re, to);
  // "Engineer II", "SDE-1": a level right after the job's name
  t = t.replace(/\b(engineer|developer|analyst|designer|manager)[\s,-]*(?:level\s*)?(iii|ii|i|1|2|3)\b/g, (_, w: string, n: string) => `${w} level${n === "i" ? 1 : n === "ii" ? 2 : n === "iii" ? 3 : n}`);
  return t.replace(/[^\p{L}\p{N}+#. ]+/gu, " ").replace(/\.(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
}

/** Words that say "someone who builds it": any of them does for "developer" or "engineer". */
const BUILDER = new Set(["developer", "engineer", "architect", "consultant", "specialist", "expert", "freelancer", "contractor", "lead"]);
const PLAIN = new Set(["a", "an", "the", "and", "or", "of", "for", "in", "with", "to", "senior", "sr", "remote", "freelance", "contract", "part", "time", "full"]);
/** What a software job's title has in it, when it doesn't say "software". */
const SOFTWARE = /\b(software|web|fullstack|frontend|backend|mobile|applications?|apps?|platform|python|java|javascript|typescript|react|reactnative|nextjs|node|golang|php|laravel|ruby|rails|django|\.net|c#|c\+\+|rust|scala|kotlin|swift|ios|android|flutter|vue|angular|ai|ml|llm|genai|rag|devops|cloud|data|product|founding|wordpress|shopify)\b/;
const NOT_SOFTWARE = /\b(mechanical|electrical|civil|chemical|structural|sales|hardware|manufacturing|industrial|process|field|audio|sound|real estate|property|business|curriculum|hvac|biomedical|environmental|land|training|people|learning)\b/;

interface Wanted {
  words: string[];
  builder: boolean;
}
const wantedCache = new Map<string, Wanted>();
function wantedOf(role: string): Wanted {
  let w = wantedCache.get(role);
  if (!w) {
    const all = normalTitle(role).split(" ").filter((x) => x && !PLAIN.has(x));
    w = { words: all.filter((x) => !BUILDER.has(x) || x === "consultant" || x === "architect"), builder: all.some((x) => BUILDER.has(x)) };
    if (wantedCache.size > 2000) wantedCache.clear();
    wantedCache.set(role, w);
  }
  return w;
}

let lastTitle = { raw: "", tidy: "" };

/**
 * Is this title the role someone wants? "same": every word of it is there ("React developer" →
 * "Senior React.js Engineer"). "close": a wider or a narrower name for it ("Software engineer" →
 * "Backend developer"). null: something else.
 */
export function titleFit(title: string, role: string): "same" | "close" | null {
  if (title !== lastTitle.raw) lastTitle = { raw: title, tidy: normalTitle(title) }; // one title is compared with many roles
  const t = lastTitle.tidy;
  if (!t) return null;
  const has = new Set(t.split(" "));
  const w = wantedOf(role);
  if (!w.words.length && !w.builder) return null;
  const builds = [...BUILDER].some((b) => has.has(b));
  const software = SOFTWARE.test(t) && builds && !NOT_SOFTWARE.test(t);
  // "Developer", "Engineer": any job that builds software
  if (!w.words.length) return (has.has("developer") && !NOT_SOFTWARE.test(t)) || software ? "same" : null;
  const missing = w.words.filter((x) => !has.has(x));
  if (!missing.length) return !w.builder || builds || w.words.length > 1 ? "same" : "close";
  if (w.words.length === 1 && w.words[0] === "software") return software ? "close" : null;
  // "SDE 1" and a title without its level: the right job, the level unsaid
  if (missing.every((x) => /^level\d$/.test(x)) && missing.length < w.words.length) return /\blevel\d\b|\bsenior\b|\bsr\b|\blead\b|\bstaff\b|\bprincipal\b/.test(t) ? null : software ? "close" : null;
  return null;
}

export interface RoleHit {
  /** the role or project it answers to, as the person named it */
  name: string;
  how: "same" | "close" | "text";
}

/** The best of someone's roles for this listing: by its title first, then by what the post says. */
export function roleFor(title: string, text: string, roles: string[], projects: string[]): RoleHit | null {
  let close: RoleHit | null = null;
  for (const name of roles) {
    const how = titleFit(title, name);
    if (how === "same") return { name, how };
    if (how && !close) close = { name, how };
  }
  const head = `${title}\n${text.slice(0, 900)}`;
  for (const id of projects) {
    const p = PROJECT_PRESETS.find((x) => x.id === id);
    if (p?.re.test(title)) return { name: p.label, how: "same" };
  }
  if (close) return close;
  // a post that names the role in its first lines ("We need a React developer for…")
  const said = ` ${normalTitle(text.slice(0, 600))} `;
  for (const name of roles) {
    const phrase = normalTitle(name);
    if (phrase.includes(" ") && said.includes(` ${phrase} `)) return { name, how: "text" };
  }
  for (const id of projects) {
    const p = PROJECT_PRESETS.find((x) => x.id === id);
    if (p?.re.test(head)) return { name: p.label, how: "text" };
  }
  return null;
}

// ---------------------------------------------------------------- words, compared

/** "Next.js" and "nextjs", "Golang" and "Go": the same word, without its dots, capitals and spellings. */
export const tidy = (s: string) =>
  s
    .toLowerCase()
    .replace(/\.(js|io|ai)\b/g, "$1")
    .replace(/\bgolang\b/g, "go")
    .replace(/\bpostgres\b/g, "postgresql")
    .replace(/[^\p{L}\p{N}+#]+/gu, " ")
    .trim();

/** The first of these words that's in one of the parts (a title, a tag, an employer), as a word of its own. */
export function leftOut(parts: string[], words: string[]): string | null {
  if (!words.length) return null;
  const where = ` ${parts.map(tidy).join(" | ")} `;
  return words.find((w) => tidy(w) && where.includes(` ${tidy(w)} `)) ?? null;
}

/** Titles that come to the same once: "SDE 1" and "Software engineer 1". */
export function onceEach(roles: string[]): string[] {
  const seen = new Set<string>();
  return roles.filter((r) => {
    const key = normalTitle(r);
    return key !== "" && !seen.has(key) && Boolean(seen.add(key));
  });
}
