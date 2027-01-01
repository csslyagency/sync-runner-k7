/** Small text helpers shared by the collectors. No dependencies on purpose. */

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  euro: "€",
  pound: "£",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

/** HN comment HTML -> plain text, keeping paragraph breaks and link targets. */
export function htmlToText(html: string): string {
  const withBreaks = html
    .replace(/<p>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(li|div|h\d)>/gi, "\n")
    .replace(/<a\s[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gi, (_m, href: string, label: string) => {
      const target = decodeEntities(href);
      const text = decodeEntities(label.replace(/<[^>]+>/g, ""));
      // HN shortens long links to "https://example.com/..." — prefer the real href.
      if (!text || text.endsWith("...") || target.includes(text.replace(/\.\.\.$/, ""))) return target;
      return `${text} (${target})`;
    })
    .replace(/<[^>]+>/g, "");
  return decodeEntities(withBreaks)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .toWellFormed();
}

export function stripTags(html: string): string {
  return decodeEntities(html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

const PERSONAL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "outlook.com",
  "hotmail.com",
  "icloud.com",
  "me.com",
  "proton.me",
  "protonmail.com",
  "hey.com",
  "fastmail.com",
  "aol.com",
  "live.com",
]);

export function isPersonalDomain(domain: string): boolean {
  return PERSONAL_DOMAINS.has(domain.toLowerCase());
}

const EMAIL_RE = /\b[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}\b/gi;

/**
 * Finds emails in free text, including the obfuscated forms people use on HN:
 * "jobs [at] acme [dot] com", "name (at) acme.io", "name at acme dot com".
 */
export function extractEmails(text: string): string[] {
  let t = text;
  t = t.replace(/\s*[[({<]\s*(?:at|@)\s*[\])}>]\s*/gi, "@");
  t = t.replace(/\s*[[({<]\s*(?:dot|\.)\s*[\])}>]\s*/gi, ".");
  // "name at company dot com" (only when it clearly looks like an address)
  t = t.replace(
    /\b([a-z0-9][a-z0-9._+-]{0,40})\s+(?:at|AT)\s+([a-z0-9-]{2,40}(?:\s+(?:dot|DOT)\s+[a-z0-9-]{2,24})+)\b/g,
    (_m, user: string, rest: string) => `${user}@${rest.replace(/\s+(?:dot|DOT)\s+/g, ".")}`,
  );
  t = t.replace(/\b([a-z0-9._+-]+)@([a-z0-9-]+)\s+(?:dot|DOT)\s+([a-z]{2,24})\b/gi, "$1@$2.$3");
  const found = new Set<string>();
  for (const m of t.matchAll(EMAIL_RE)) {
    const email = m[0].toLowerCase().replace(/\.+$/, "");
    if (/\.(png|jpe?g|gif|svg|webp|css|js)$/.test(email)) continue;
    if (/^(example|you|your|name|firstname|first|email)@/.test(email)) continue;
    if (/@(example|domain|email|company)\.(com|org)$/.test(email)) continue;
    if (/(sentry|wixpress|cloudflare|godaddy)/.test(email)) continue;
    found.add(email);
  }
  return [...found];
}

const GENERIC_LOCAL = /^(jobs?|careers?|hiring|hire|recruit(ing|ment)?|talent|hr|people|apply|work|join|team|hello|hi|contact|info|founders?|engineering|eng|cv|resumes?)$/;

export function isGenericEmail(email: string): boolean {
  const local = email.split("@")[0];
  return GENERIC_LOCAL.test(local.replace(/[+].*$/, ""));
}

export function domainOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.startsWith("http") ? url : `https://${url}`);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    return host.includes(".") ? host : null;
  } catch {
    return null;
  }
}

/** Hosts that are not a company's own site (job boards, link shorteners, socials). */
const NOT_COMPANY_HOSTS =
  /(^|\.)(news\.ycombinator\.com|ycombinator\.com|workatastartup\.com|greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|recruitee\.com|breezy\.hr|bamboohr\.com|rippling\.com|smartrecruiters\.com|wellfound\.com|angel\.co|linkedin\.com|twitter\.com|x\.com|github\.com|gitlab\.com|notion\.site|notion\.so|google\.com|docs\.google\.com|forms\.gle|bit\.ly|calendly\.com|typeform\.com|airtable\.com|youtube\.com|medium\.com|substack\.com|jobs\.gem\.com|gem\.com|dover\.com|join\.com|personio\.de|personio\.com|teamtailor\.com|homerun\.co|jobvite\.com|icims\.com|myworkdayjobs\.com|myworkdaysite\.com|oraclecloud\.com|eightfold\.ai|darwinbox\.(?:com|in)|avature\.net|phenompeople\.com|talentbrew\.com|radancy\.(?:com|net)|successfactors\.(?:com|eu)|taleo\.net|dayforcehcm\.com|paylocity\.com|apply\.workable\.com|trinethire\.com|pinpointhq\.com|deel\.com|welcometothejungle\.com|otta\.com|hn\.algolia\.com|grnh\.se|lnkd\.in|t\.co|tinyurl\.com|loom\.com|discord\.gg|discord\.com|hire\.withgoogle\.com|zohorecruit\.com|freshteam\.com|keka\.com|careers\.hireology\.com)$/i;

export function isCompanyHost(host: string): boolean {
  return !NOT_COMPANY_HOSTS.test(host);
}

export function companyKey(name: string, domain: string | null): string {
  if (domain) return domain.replace(/^(careers|jobs|www|app)\./, "");
  return name
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** What an address is for, or somebody's job: "Ceo", read out of ceo@company.com, is nobody's name. */
const NOT_A_NAME =
  /^(?:ceo|cto|coo|cfo|cpo|cmo|vp|md|founders?|co-?founders?|owner|director|manager|president|partner|hr|admin|administrator|info|hello|hey|hi|mail|email|office|team|staff|careers?|jobs?|work|hiring|hire|recruit(?:er|ers|ing|ment)?|talent|people|apply|join|contact|support|help|sales|marketing|press|media|legal|finance|billing|dev|devs|developers?|engineering|eng|tech|product|design|cv|resumes?|noreply|no-?reply|sir|madam|dear|there|unknown|none|null|undefined|n\/?a)$/i;
export const isPersonsName = (full: string | null | undefined): boolean => {
  const name = (full ?? "").trim();
  return Boolean(name) && !/inbox|\(HN\)|@|\d/i.test(name) && !NOT_A_NAME.test(name.split(/\s+/)[0].replace(/[.,]+$/, ""));
};
/** A company as people say it: without its legal form and its number in a register. One that's only described ("Audio/Video Collaboration company") has no name to use. */
export function companyInWords(name: string): string {
  const said = name
    .replace(/\s*[([][^)\]]*[)\]]\s*$/g, "")
    .replace(/[\s,.-]*\b(?:company|registration|reg\.?|registered)\s*(?:no|nr|number|num)\b\.?\s*:?\s*[\w-]*\d[\w-]*.*$/i, "")
    .replace(/(?:[\s,]+(?:inc|llc|llp|ltd|limited|gmbh|pvt|private|plc|s\.?r\.?l|pte|pty|corp|corporation)\b\.?)+\s*$/i, "")
    .trim();
  return /\s(?:company|startup|start-up|firm|business|organi[sz]ation|client)$/.test(said) || said.length < 2 ? "" : said;
}
/** Whom an email greets: the person, when that's a person; else the company's team; else nobody by name. */
export function greetingName(person: string | null | undefined, company: string): string {
  if (isPersonsName(person)) return firstName(person!);
  const said = companyInWords(company);
  return said ? `${said} team` : "there";
}
/** An email that greets somebody by what isn't a name: what it says there, or null. */
export function wrongGreeting(body: string): string | null {
  const m = /^\s*(?:hi|hello|hey|dear)\s+([^\n,]{1,60}),/i.exec(body);
  return m && !/^(?:there|team|all|hiring (?:team|manager))$/i.test(m[1].trim()) && NOT_A_NAME.test(m[1].trim()) ? m[1].trim() : null;
}

export function firstName(full: string): string {
  return (full || "").trim().split(/\s+/)[0] ?? "";
}

/** Shortens text without ever splitting an emoji (a half character would be invalid UTF-8 in the database). */
export function truncate(s: string, n: number): string {
  if (s.length <= n) return s.toWellFormed();
  let cut = s.slice(0, n - 1);
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`.toWellFormed();
}

/** Replaces any half characters (lone surrogates) so the text is always valid UTF-8. */
export function wellFormed<T>(v: T): T {
  return (typeof v === "string" ? v.toWellFormed() : v) as T;
}

/** "3 days" / "about 1 month" / "almost 3 years" -> days */
export function relativeAgeToDays(text: string | null | undefined): number | null {
  if (!text) return null;
  const m = /(\d+)\s*(minute|hour|day|week|month|year)s?/i.exec(text);
  if (!m) return /less than a minute|just now/i.test(text) ? 0 : null;
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  const perUnit: Record<string, number> = { minute: 1 / 1440, hour: 1 / 24, day: 1, week: 7, month: 30, year: 365 };
  return n * perUnit[unit];
}

export function daysAgo(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? (Date.now() - t) / 86_400_000 : null;
}

/** "today", "yesterday", "12 days ago" */
export const inDays = (days: number): string => (days < 1 ? "today" : days < 2 ? "yesterday" : `${Math.round(days)} days ago`);

/** A letter without its writer's contact details, for asking an AI what kind of answer it is. A booking link still says it's one. */
export const hideContacts = (text: string): string =>
  text
    .replace(/\bhttps?:\/\/\S{1,500}/gi, (u) => (/calendly\.com|cal\.com\/|zcal\.co|calendar\.(?:google|app)|meet\.google|zoom\.us/i.test(u) ? "(booking link)" : "(link)"))
    .replace(/[^\s@<>()"',;:]{1,64}@[a-z0-9.-]{1,120}\.[a-z]{2,24}/gi, "(address)")
    .replace(/(?<![\w.])\+?\(?\d[\d\s().-]{7,18}\d(?!\w)/g, "(number)");

/** Takes anything that looks like a service's key out of a text before it's shown, logged or stored. */
export const hideKeys = (text: string): string => text.replace(/\b(?:AIza|AQ\.|sk-ant-|sk-|xkeysib-|xsmtpsib-|ya29\.|ghp_|github_pat_)[\w.-]{12,}/g, "(key)");

/**
 * Removes control characters (a model sometimes writes U+0007 where the signature has "·").
 * One between two spaces becomes " · " again; tabs and line breaks stay.
 */
export function cleanControl(text: string): string {
  return text
    .replace(/ [\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f] /g, " · ")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
}

const wordRes = new Map<string, RegExp>();
/** Is this word in the text, as a word of its own? */
export function hasWord(text: string, word: string): boolean {
  let re = wordRes.get(word);
  if (!re) {
    if (wordRes.size > 2000) wordRes.clear();
    wordRes.set(word, (re = new RegExp(`(?<![\\p{L}\\p{N}])${word.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`, "iu")));
  }
  return re.test(text);
}
