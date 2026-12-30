import type { Resume } from "./resume";
import { builtOn, isField, knownSkill, namesSkill, skillCalled, skillsIn } from "./skills";

/**
 * How long you've done something, worked out from the dates of the roles that show it. Pure: the same
 * résumé and question always give the same answer, and no AI does the sums. A month in two jobs counts
 * once; a skill that's only on a list (or on an old résumé) counts for nothing until a dated role or
 * you say so; and what goes into a form is never rounded up.
 */

// ---------------------------------------------------------------- dates

/** Months, both ends included, each as year × 12 + month. `exact`: both ends had their month. */
export interface Span {
  from: number;
  to: number;
  exact: boolean;
}

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MON = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const POINT = `(?:${MON}[\\s,]*(?:(?:19|20)\\d{2}|['’]?\\d{2}(?!\\d))|(?:0?[1-9]|1[0-2])\\s?[/.]\\s?(?:19|20)\\d{2}|(?:19|20)\\d{2}[/.-](?:0[1-9]|1[0-2])(?!\\d)|(?:19|20)\\d{2})`;
const TODAY = "(?:present|current(?:ly)?|now|today|ongoing|till (?:date|now)|to date|date)";
const RANGE = new RegExp(`(?<![\\p{L}\\d/])(${POINT})\\s*(?:-|–|—|−|to|until|till|through)\\s*(${POINT}|${TODAY})(?![\\p{L}\\d])`, "iu");
const SINCE = new RegExp(`(?<!\\p{L})(?:since|from)\\s+(${POINT})(?![\\p{L}\\d])`, "iu");

function point(text: string): { year: number; month: number | null } | null {
  const t = text.toLowerCase().trim();
  const named = new RegExp(`^(${MON})[\\s,]*['’]?(\\d{2,4})$`, "i").exec(t);
  if (named) {
    const y = Number(named[2]);
    return { year: y < 100 ? (y > 60 ? 1900 : 2000) + y : y, month: MONTH_NAMES.indexOf(named[1].slice(0, 3)) };
  }
  const first = /^(\d{1,2})\s?[/.]\s?(\d{4})$/.exec(t);
  if (first) return { year: Number(first[2]), month: Number(first[1]) - 1 };
  const last = /^(\d{4})[/.-](\d{2})$/.exec(t);
  if (last) return { year: Number(last[1]), month: Number(last[2]) - 1 };
  return /^\d{4}$/.test(t) ? { year: Number(t), month: null } : null;
}

const monthNow = (now: Date) => now.getUTCFullYear() * 12 + now.getUTCMonth();

/** "Jan 2022 – Dec 2023" → its months. Years alone count from the middle of each ("2021 – 2023": two years), and aren't exact. */
export function spanOf(text: string, now = new Date()): Span | null {
  const m = RANGE.exec(text) ?? SINCE.exec(text);
  if (!m) return null;
  const a = point(m[1]);
  const open = !m[2] || new RegExp(`^${TODAY}$`, "i").test(m[2]);
  const b = open ? null : point(m[2]);
  if (!a || (!open && !b)) return null;
  const today = monthNow(now);
  const sameYear = b && b.year === a.year && b.month === null && a.month === null;
  const from = a.year * 12 + (a.month ?? (sameYear ? 3 : 6));
  const to = b ? b.year * 12 + (b.month ?? (sameYear ? 8 : 5)) : today;
  if (from > today || to < from || to > today + 60) return null; // not begun yet, the wrong way round, or no date at all (2021-2099)
  return { from, to: Math.min(to, today), exact: a.month !== null && (open || b!.month !== null) };
}

/** One end of a span as a form asks for it; the month is null when only the year is written. */
export interface End {
  year: number;
  /** 1 to 12 */
  month: number | null;
}
const end = (p: ReturnType<typeof point>): End | null => (p ? { year: p.year, month: p.month === null ? null : p.month + 1 } : null);

/** "Aug 2018 – Jun 2022" → both ends, as written: nothing is made up for a month that isn't there. One year alone is the last one. */
export function endsOf(text: string): { from: End | null; to: End | null; current: boolean } {
  const m = RANGE.exec(text) ?? SINCE.exec(text);
  if (m) {
    const open = !m[2] || new RegExp(`^${TODAY}$`, "i").test(m[2]);
    return { from: end(point(m[1])), to: open ? null : end(point(m[2])), current: open };
  }
  const one = new RegExp(`(?<![\\p{L}\\d/])${POINT}(?![\\p{L}\\d])`, "iu").exec(text);
  return { from: null, to: one ? end(point(one[0])) : null, current: false };
}

/** Months in all, a month in two spans counted once. */
export function monthsIn(spans: Pick<Span, "from" | "to">[]): number {
  let n = 0;
  let end = -Infinity;
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    const from = Math.max(s.from, end + 1);
    if (s.to >= from) n += s.to - from + 1;
    end = Math.max(end, s.to);
  }
  return n;
}

/** The months both have. */
function overlap(a: Span[], b: Span[]): Span[] {
  const out: Span[] = [];
  for (const x of a) for (const y of b) if (Math.max(x.from, y.from) <= Math.min(x.to, y.to)) out.push({ from: Math.max(x.from, y.from), to: Math.min(x.to, y.to), exact: x.exact && y.exact });
  return out;
}

/** 30 → "2 years 6 months" */
export function inWords(months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const say = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  return [y ? say(y, "year") : "", m || !y ? say(m, "month") : ""].filter(Boolean).join(" ");
}

/** 31 → 2.5: whole tenths of a year, never more than it is. */
export const inYears = (months: number): number => Math.floor((months / 12) * 10 + 1e-9) / 10;

// ---------------------------------------------------------------- roles

export interface Role {
  /** what an answer points at: R1, R2… for jobs, P1… for projects */
  id: string;
  title: string;
  org: string;
  dates: string;
  span: Span | null;
  kind: "work" | "project";
  intern: boolean;
  /** everything it says about itself */
  text: string;
  /** kept as data (true), or picked out of a résumé's plain text (false) */
  sure: boolean;
}

const INTERN = /\b(intern|internship|trainee|apprentice\w*)\b/i;
export const roleName = (r: Pick<Role, "title" | "org">): string => [r.title, r.org].filter(Boolean).join(", ");

const HEADING =
  /^[\s•*#\d.)-]*((?:work|professional|relevant|employment|career|industry)?\s*(?:experience|history|employment)|internships?|education(?:al)?(?: background| qualifications?)?|academics?|(?:personal |side |academic |key |selected |open[- ]source )?projects?(?: (?:and|&) .{3,30})?|(?:technical |key |core |professional )?skills(?: .{1,20})?|certifications?.{0,20}|courses?|achievements?|awards?.{0,20}|languages|interests|hobbies|summary|profile|objective|about(?: me)?|publications|volunteer\w*.{0,20}|references)\s*:?\s*$/i;

/** The dated jobs and projects in a résumé's plain text. A best effort: what comes of it is shown to you first. */
export function rolesInText(text: string, now = new Date()): Omit<Role, "id">[] {
  const out: (Omit<Role, "id"> & { lines: string[] })[] = [];
  let section: "work" | "project" | "other" = "work";
  let current: (typeof out)[number] | null = null;
  let loose: string[] = []; // lines before the first dated one of a section
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) continue;
    const head = HEADING.exec(line);
    if (head) {
      const h = head[1].toLowerCase();
      section = /project/.test(h) ? "project" : /experience|history|employment|internship/.test(h) ? "work" : "other";
      current = null;
      loose = [];
      continue;
    }
    const m = RANGE.exec(line) ?? SINCE.exec(line);
    const span = m && section !== "other" ? spanOf(line, now) : null;
    if (!m || !span) {
      (current?.lines ?? loose).push(line);
      continue;
    }
    // the title and the company often stand on the line or two above the dates
    const own = line.replace(m[0], " ").replace(/^[\s|•,;:()–—-]+|[\s|•,;:()–—-]+$/g, "").replace(/\s+/g, " ").trim();
    const above: string[] = [];
    const from: string[] = current?.lines ?? loose;
    while (above.length < (own ? 1 : 2) && from.length && from[from.length - 1].length <= 90 && !/^[•*▪◦·–-]|[.;,]$/.test(from[from.length - 1])) above.unshift(from.pop()!);
    const [title = "", org = ""] = [own, ...above.reverse()].filter(Boolean);
    current = { title: title.slice(0, 120), org: org.slice(0, 120), dates: m[0].trim(), span, kind: section === "project" ? "project" : "work", intern: INTERN.test(`${title} ${org}`), text: "", sure: false, lines: [] };
    out.push(current);
    loose = [];
  }
  return out.map(({ lines, ...r }) => ({ ...r, text: [r.title, r.org, ...lines].filter(Boolean).join("\n") }));
}

/** Your jobs and projects: from the résumé kept as data, else read out of its text. */
export function rolesOf(resume: Resume | null, text: string, now = new Date()): Role[] {
  const list: Omit<Role, "id">[] = [];
  if (resume?.experience?.length) {
    for (const e of resume.experience)
      list.push({ title: e.title ?? "", org: e.org ?? "", dates: e.dates ?? "", span: spanOf(e.dates ?? "", now), kind: "work", intern: INTERN.test(`${e.title} ${e.where ?? ""}`), text: [e.title, e.org, ...(e.bullets ?? [])].join("\n"), sure: true });
    for (const p of resume.projects ?? [])
      list.push({ title: p.title ?? p.text.slice(0, 60), org: "", dates: RANGE.exec(`${p.title ?? ""} ${p.text}`)?.[0] ?? "", span: spanOf(`${p.title ?? ""} ${p.text}`, now), kind: "project", intern: false, text: `${p.title ?? ""}\n${p.text}`, sure: true });
  } else list.push(...rolesInText(text, now));
  const n = { work: 0, project: 0 };
  return list.map((r) => ({ id: `${r.kind === "work" ? "R" : "P"}${++n[r.kind]}`, ...r }));
}

// ---------------------------------------------------------------- how long

export interface Counts {
  /** only paid work ("professional experience"), not your own projects */
  paid?: boolean;
  /** "excluding internships" */
  noInterns?: boolean;
}

export interface Part {
  id: string;
  what: string;
  dates: string;
  months: number;
  /** the tool in that role that can't be used without this one ("Next.js" for React) */
  via?: string;
}

export interface Time {
  months: number;
  /** high: roles with full dates name it; medium: worth a look before it's used; low: nothing dated names it */
  confidence: "high" | "medium" | "low";
  parts: Part[];
  spans: Span[];
  why: string;
}

const listed = (parts: Part[]) => parts.map((p) => `${p.what} (${p.dates}${p.via ? `, with ${p.via}` : ""}: ${inWords(p.months)})`).join("; ");

interface Hit {
  role: Role;
  via?: string;
  /** why this role may not be what's asked */
  doubt?: string;
}

function add(roles: Hit[], what: string): Time {
  const dated = roles.filter((r) => r.role.span);
  const spans = dated.map((r) => r.role.span!);
  const months = monthsIn(spans);
  const parts = dated.map(({ role, via }) => ({ id: role.id, what: roleName(role), dates: role.dates, months: monthsIn([role.span!]), via }));
  if (!months) {
    const where = roles.map((r) => roleName(r.role)).filter(Boolean);
    return { months: 0, confidence: "low", parts: [], spans: [], why: where.length ? `${what} is in ${where.slice(0, 3).join(" and ")}, without dates to count.` : `No dated role on your résumé names ${what}.` };
  }
  const sum = parts.reduce((n, p) => n + p.months, 0);
  const doubts = [
    dated.some((r) => !r.role.sure) && "read from your résumé's text",
    dated.some((r) => !r.role.span!.exact) && "some dates have no month",
    dated.every((r) => r.via) && `your résumé names ${[...new Set(dated.map((r) => r.via))].join(" and ")}, not ${what} itself`,
    ...new Set(dated.map((r) => r.doubt)),
    dated.some((r) => r.role.intern) && "internships are counted",
  ].filter(Boolean);
  return {
    months,
    confidence: doubts.length ? "medium" : "high",
    parts,
    spans,
    why: `${inWords(months)}: ${listed(parts)}.${sum > months ? " Months in two of them count once." : ""}${doubts.length ? ` Check it: ${doubts.join("; ")}.` : ""}`,
  };
}

const counted = (roles: Role[], c: Counts) => roles.filter((r) => (!c.paid || r.kind === "work") && !(c.noInterns && r.intern));

/** How long your résumé's dated roles show one skill. */
export function timeWith(skill: string, roles: Role[], c: Counts = {}): Time {
  const on = builtOn(skill);
  const hits = counted(roles, c).flatMap((role): Hit[] => {
    if (namesSkill(role.text, skill)) return [{ role, doubt: isField(skill) && !namesSkill(role.title, skill) ? "it's mentioned there, but isn't the role's title" : undefined }];
    const via = on.find((n) => namesSkill(role.text, n));
    return via ? [{ role, via }] : [];
  });
  return add(hits, skill);
}

/** How long you've worked in all. */
export function timeInAll(roles: Role[], c: Counts = {}): Time {
  return add(counted(roles, c).filter((r) => r.kind === "work").map((role) => ({ role })), "work");
}

/** Engineers who don't write software. */
const OTHER_ENGINEER = /\b(sales|mechanical|civil|electrical|electronics?|chemical|structural|field|support|service|process|production|manufacturing|industrial|mining|petroleum|audio|sound|hvac|site(?! reliability)|project|quality|network|safety|environmental|biomedical|aerospace|automotive|marine|customer|hardware)\b/i;
const OTHER_DEVELOPER = /\b(business|property|real estate|land|curriculum|course|content|product|talent|people)\s+develop\w*/i;
const writesSoftware = (title: string) =>
  !OTHER_DEVELOPER.test(title) && (/\b(developer|programmer|coder|sde|swe|software|full[\s-]?stack|front[\s-]?end|back[\s-]?end)\b/i.test(title) || (/\bengineer\b/i.test(title) && !OTHER_ENGINEER.test(title)));
const FULL = /\bfull[\s-]?stack\b/i;

/** Lines of work a question may name instead of a tool, and the job titles that show them. `part`: titles that cover some of it. */
const FIELDS: { name: string; said: RegExp; shows: (title: string) => boolean; part?: (title: string) => boolean }[] = [
  { name: "software development", said: /^(?:software|application|programming|coding|(?:software|application) (?:development|engineering|developer|engineer)|developer|programmer|software industry)$/i, shows: writesSoftware },
  { name: "full-stack development", said: /^full[\s-]?stack(?: (?:web )?(?:development|engineering|developer|engineer))?$/i, shows: (t) => FULL.test(t) },
  { name: "front-end development", said: /^(?:front[\s-]?end|ui)(?: (?:web )?(?:development|engineering|developer|engineer))$|^front[\s-]?end$/i, shows: (t) => /\bfront[\s-]?end\b|\bui (?:developer|engineer)\b/i.test(t), part: (t) => FULL.test(t) },
  { name: "back-end development", said: /^back[\s-]?end(?: (?:web )?(?:development|engineering|developer|engineer))?$/i, shows: (t) => /\bback[\s-]?end\b/i.test(t), part: (t) => FULL.test(t) },
  { name: "web development", said: /^web (?:app(?:lication)? )?(?:development|developer|engineering|engineer)$/i, shows: (t) => writesSoftware(t) && /\b(web|front[\s-]?end|back[\s-]?end|full[\s-]?stack)\b/i.test(t), part: writesSoftware },
  { name: "mobile development", said: /^mobile (?:app(?:lication)? )?(?:development|developer|engineering|engineer)$/i, shows: (t) => /\b(mobile|android|ios|flutter|react native)\b/i.test(t) && writesSoftware(t) },
];
export const fieldCalled = (words: string): string | null => FIELDS.find((f) => f.said.test(words.replace(/^(?:senior|junior|lead|staff|principal) /i, "").trim()))?.name ?? null;

/** How long you've worked in a line of work ("software development"), by your job titles. */
export function timeInField(name: string, roles: Role[], c: Counts = {}): Time {
  const f = FIELDS.find((x) => x.name === name);
  if (!f) return add([], name);
  return add(
    counted(roles, c).filter((r) => r.kind === "work").flatMap((role): Hit[] => (f.shows(role.title) ? [{ role }] : f.part?.(role.title) ? [{ role, doubt: `"${role.title}" may be only partly ${name}` }] : [])),
    name,
  );
}

const STOP = /^(a|an|the|of|in|and|or|senior|junior|lead|role|position|similar|as|at|for|with)$/;
/** How long you've held a kind of job ("as a data analyst"): roles with those words in their title. */
export function timeAs(title: string, roles: Role[], c: Counts = {}): Time {
  const field = fieldCalled(title);
  if (field) return timeInField(field, roles, c);
  const same = (w: string) => w.replace(/^(engineer|developer|programmer)s?$/, "engineer");
  const words = (t: string) =>
    t.toLowerCase().replace(/\b(back|front|full)[\s-]+(end|stack)\b/g, "$1$2").split(/[^\p{L}\p{N}+#.]+/u).map(same).filter((w) => w && !STOP.test(w));
  const want = words(title);
  return add(want.length ? counted(roles, c).filter((r) => r.kind === "work" && want.every((w) => words(r.title).includes(w))).map((role) => ({ role })) : [], `work as ${title}`);
}

// ---------------------------------------------------------------- what you said yourself

/** What you said about one skill: it goes before anything worked out from the résumé. */
export interface SkillFact {
  skill: string;
  /** said: so many months; none: you don't have it; asked: a form asked and nobody has said */
  state: "said" | "none" | "asked";
  months: number | null;
  /** where you used it: at work, in your own projects, or both */
  basis: "work" | "own" | null;
  confirmed_at: string | null;
}

/** After this long, what you said is still shown, but as something to confirm. */
export const ASK_AGAIN_DAYS = 180;
export const isOld = (at: string | null, now = Date.now()): boolean => !at || now - Date.parse(at) > ASK_AGAIN_DAYS * 86_400_000;

// ---------------------------------------------------------------- the question

export interface YearsQuestion {
  about: { kind: "total" } | { kind: "skills"; names: string[]; all: boolean } | { kind: "field"; name: string } | { kind: "role"; title: string };
  unit: "years" | "months";
  /** the question or its hint says years (or months), so a bare number is an answer */
  unitSaid: boolean;
  /** "at least 3 years": a yes or no; 0: "do you have experience with…" */
  atLeast: number | null;
  counts: Counts;
}

const FILLER =
  /^(?:(?:hands[- ]?on|professional|commercial|relevant|practical|total|overall|industry|work|working|prior|previous|solid|proven|strong|direct|full[- ]?time|post[- ]?(?:graduate|graduation|qualification)|paid|real[- ]?world|production|building|developing|writing|creating|designing|shipping|coding|programming|scalable|complex|modern|large[- ]?scale|enterprise|of|the|your|any|using|with|in|on)\s+)+/i;
const TAIL =
  /\s*(?:\((?:in |approx\.? )?(?:years?|yrs?|months?|numbers?)(?: only)?\)|\bin (?:years?|yrs?|months?)|\bdo you (?:currently )?(?:have|possess|bring)|\bhave you (?:had|got)|\byou have|\bso far|\bbefore|\bpreviously|\bin the past|\bat work|\bin total|\boverall|\bto date|\bprofessionally|\bin (?:an? )?(?:production|professional|commercial)(?: (?:environment|setting|capacity|context))?|\bexclud\w+ .*|\b(?:not )?includ\w+ intern\w*|\bexperience|\bexp|\b(?:applications?|apps?|services|systems|products|projects|websites|software|solutions|environments?|ecosystem|stack))\s*$/i;
/** Only says "experience" in other words: the question is about all of it. */
const GENERIC = /^(?:(?:work|working|professional|total|overall|industry|full[- ]?time|paid|corporate|hands[- ]?on|commercial|practical|post[- ]?(?:graduation|qualification|graduate)|years?|yrs?|months?|of|in|with|the|your|any)(?:\s+|$))+$/i;
/** Something, but the question doesn't say what: "in this field", "relevant". */
const VAGUE = /^(?:(?:a|an|the|this|that|your|our|similar|same|relevant|related|required|above|these|those|following)\s+)*(?:experience|field|fields|industry|role|roles|position|positions|domain|area|areas|capacity|job|technolog\w+|tools?|skills?|stack|relevant|related|similar|above|this|it|intern\w*)$/i;

const strip = (s: string): string => {
  let t = s.replace(/[?:*]+/g, " ").replace(/\s+/g, " ").trim();
  for (let again = true; again; ) {
    const next = t.replace(TAIL, "").replace(FILLER, "").replace(/^[\s,;–—-]+|[\s,;–—-]+$|\.$/g, "").trim();
    again = next !== t && next !== "";
    if (next) t = next;
  }
  return t;
};

/** "React and Node.js", "React/Next.js", "C/C++" → the skills in it, and whether all of them are meant together. `sure`: only ones the list knows. */
function skillsNamed(subject: string, sure: boolean): { names: string[]; all: boolean } | null {
  const whole = skillCalled(subject);
  if (whole && knownSkill(whole)) return { names: [whole], all: false };
  const parts = subject.split(/\s*(?:,|;|\/|&|\bor\b|\band\b)\s*/i).map((x) => strip(x)).filter(Boolean);
  if (parts.length > 1 && parts.length <= 5) {
    const names = parts.map((p) => skillCalled(p)).filter((n): n is string => Boolean(n));
    if (names.length === parts.length && names.every(knownSkill)) return { names: [...new Set(names)], all: /\band\b|&/i.test(subject) && !/\bor\b/i.test(subject) };
    return null;
  }
  // a word the list doesn't know ("Zustand"): short, or it isn't a tool's name
  return !sure && whole && whole.split(" ").length <= 3 && whole.length <= 40 && !/^(?:an?|our|your|my|their|at|by|managing|leading|running|handling)\b/i.test(whole) ? { names: [whole], all: false } : null;
}

/** "How many years of Java do you have?", "React (years)": nothing in it says experience, so only when all that's left is something the lists know. */
function named(t: string): YearsQuestion["about"] | null {
  if (!/\b(?:years?|yrs?|months?)\b/i.test(t)) return null;
  const left = strip(
    t
      .replace(/(?:at ?least|minimum(?: of)?|min\.?|more than|over|above)?\s*\d+(?:\.\d+)?\s*(?:\+|or more|plus)?\s*(?=(?:years?|yrs?|months?)\b)/gi, " ")
      .replace(/\b(?:years?|yrs?|months?|how many|number of|no\.? of|total|overall|please|enter|specify|mention|state|do you have|have you (?:got|had|done)|do you|have you|you have|of|in|with|on|for)\b|[()[\]?:*–—]|\s-\s/gi, " ")
      .replace(/\s+/g, " "),
  );
  if (!left) return null;
  const found = skillsNamed(left, true);
  if (found) return { kind: "skills", ...found };
  const field = left.split(" ").length <= 3 ? fieldCalled(left) : null;
  return field ? { kind: "field", name: field } : null;
}

/** Is this question about how long you've done something? Null when it's about anything else, or doesn't say what. */
export function yearsQuestion(label: string, help = ""): YearsQuestion | null {
  const t = label.replace(/\s+/g, " ").replace(/^[\s\d.)*-]+(?=\p{L})/u, "").replace(/\byears['’](?=\s)/gi, "years").trim();
  if (t.length > 260) return null;
  const all = `${t} ${help}`;
  const whole = /^(?:total|overall)\s+(?:(?:work|professional|industry|years?|of)\s+)*(?:experience|exp)\b\W*$/i.test(t);
  const unitSaid = /\b(years?|yrs?|months?|yoe)\b/i.test(t) || /^\W*(?:in |number of |no\.? of )?(years?|yrs?|months?)\b/i.test(help);
  const time = unitSaid || whole || /\bhow (?:long|much)\b/i.test(t);
  const bare = /\b(experience|experiences|exp|yoe|worked|working|used|using|coding|programming|developing)\b/i.test(t) ? undefined : named(t);
  if (bare === null) return null;
  if (/\b(notice|join|salary|ctc|relocat\w*|gap|age|old are you|graduat(?:e|ed|ing)|pass(?:ed|ing) out|degree|bachelor\w*|master'?s|since when|legally|visa|sponsor\w*)\b/i.test(t.replace(/post[- ]graduat\w+/gi, ""))) return null;
  const least = /(?:at ?least|minimum(?: of)?|min\.?|more than|over|above)\s*(\d+(?:\.\d+)?)\s*\+?\s*(years?|yrs?|months?)|(\d+(?:\.\d+)?)\s*(?:\+|or more|plus)\s*(years?|yrs?|months?)|(\d+(?:\.\d+)?)\s*(years?|yrs?|months?)\s*(?:\+|or more|plus)/i.exec(t);
  const yesNo = /^(?:do|does|have|are|can|did)\s+you\b/i.test(t);
  if (!time && !yesNo) return null;
  const n = least ? Number(least[1] ?? least[3] ?? least[5]) * (/^m/i.test(least[2] ?? least[4] ?? least[6]) ? 1 : 12) : null;
  const fixed = !least && yesNo ? /\b(\d+(?:\.\d+)?)\s*(?:-|–|to)?\s*(?:\d+)?\s*(years?|yrs?|months?)\b/i.exec(t) : null; // "do you have 3 years of…"
  const atLeast = n ?? (fixed ? Number(fixed[1]) * (/^m/i.test(fixed[2]) ? 1 : 12) : yesNo && !/\bhow (many|long|much)\b/i.test(t) ? 0 : null);
  const unit = /\bmonths?\b/i.test(all.replace(/\d+\s*\+?\s*months?/gi, "")) && !/\byears?\b|\byrs?\b/i.test(t) ? "months" : "years";
  const counts: Counts = {
    paid: /\b(professional(?:ly)?|commercial(?:ly)?|paid|industry|full[- ]?time|corporate|(?:in )?production|work experience)\b/i.test(all) || undefined,
    noInterns: /\b(?:exclud\w+|not (?:including|counting)|without|other than|apart from)\b.{0,20}\bintern\w*|\bpost[- ]?(?:graduation|qualification)\b/i.test(all) || undefined,
  };
  const q = (about: YearsQuestion["about"]): YearsQuestion => ({ about, unit, unitSaid, atLeast, counts });
  if (bare) return q(bare);

  // the threshold isn't part of what it's about
  const said = t.replace(/(?:at ?least|minimum(?: of)?|min\.?|more than|over|above)?\s*\d+(?:\.\d+)?\s*(?:\+|-\s*\d+|–\s*\d+|or more|plus)?\s*(years?|yrs?|months?)(?:\s*(?:\+|or more|plus))?/gi, " $1 ").replace(/\s+/g, " ").trim();
  const role = /\b(?:experience|worked|working|work)\b[^?]*?\bas (?:an? |the )?([\p{L}\p{N}][^?(,;]{2,60})/iu.exec(said);
  if (role) {
    const title = strip(role[1]).replace(/\s+(?:role|position)$/i, "");
    return title && !VAGUE.test(title) && title.split(" ").length <= 6 && !(atLeast === 0 && !fieldCalled(title)) ? q({ kind: "role", title }) : null;
  }
  const tries = [
    /\b(?:experience|exp)\b(?: do you (?:currently )?(?:have|possess)| have you(?: had| got)?| you have)?\s*(?:working|developing|building|programming|coding|writing|creating|designing|shipping)?\s*(?:in|with|using|on|of|for|:|-|–)\s+(.+)$/i,
    /\b(?:experience|exp)\b(?: do you (?:currently )?(?:have|possess)| have you(?: had| got)?| you have)?\s+(?:building|developing|programming|coding|writing|creating|designing|shipping)\s+(.+)$/i,
    /\b(?:years?|yrs?|months?|yoe)(?: of)?\s+(?:(?:hands[- ]on|professional|commercial|relevant|practical|total|overall|industry|work|working)\s+)*(.+?)\s+(?:experience|exp)\b/i,
    /\b(?:worked|working|coded|coding|programmed|programming|developing|developed|used|using)\s*(?:in|with|using|on)?\s+(.+)$/i,
    /^(.+?)\s+(?:experience|exp)\b/i,
  ];
  for (const re of tries) {
    const m = re.exec(said);
    if (!m) continue;
    const subject = strip(m[1]);
    if (!subject || GENERIC.test(subject) || /^(?:how many|how much|number of|no\.? of|total|do|have|what|please)\b/i.test(subject)) continue;
    if (VAGUE.test(subject)) return null;
    const field = fieldCalled(subject);
    if (field) return q({ kind: "field", name: field });
    const found = skillsNamed(subject, atLeast === 0);
    return found ? q({ kind: "skills", ...found }) : null;
  }
  const left = said.replace(/\b(?:how many|how much|number of|no\.? of|what is|what's|please|enter|specify|mention|state|do|does|have|you|is|experience|exp)\b|[^\p{L}\s-]/giu, " ").replace(/\s+/g, " ").trim();
  return !left || GENERIC.test(left) ? q({ kind: "total" }) : null;
}

// ---------------------------------------------------------------- the answer

export interface YearsAnswer {
  months: number;
  /** high: it may go in; medium and low: a suggestion you confirm once */
  confidence: Time["confidence"];
  why: string;
  /** the roles it rests on (R1…), or "you" */
  evidence: string[];
  /** nothing says so, one way or the other */
  unknown: boolean;
}

export interface Known {
  roles: Role[];
  facts: SkillFact[];
  /** your own "years of experience" on the Profile, in months */
  total: number | null;
  /** everything on your résumé and profile, for skills named without a date */
  text: string;
}

function forOne(skill: string, k: Known, c: Counts): YearsAnswer & { spans: Span[] } {
  const f = k.facts.find((x) => x.skill.toLowerCase() === skill.toLowerCase());
  const t = timeWith(skill, k.roles, c);
  if (f && f.state !== "asked") {
    const old = isOld(f.confirmed_at);
    const own = c.paid && f.basis === "own";
    const months = f.state === "none" || own ? 0 : (f.months ?? 0);
    const when = f.confirmed_at ? ` on ${f.confirmed_at.slice(0, 10)}` : "";
    return {
      months,
      confidence: old || own ? "medium" : "high",
      why: own ? `You said ${inWords(f.months ?? 0)} of ${skill} in your own projects; this asks about paid work.` : `${f.state === "none" ? `You said you don't have ${skill}` : `You said ${inWords(months)} of ${skill}`}${when}.${old ? " That was a while ago: still right?" : ""}`,
      evidence: ["you"],
      unknown: false,
      spans: t.spans,
    };
  }
  if (t.months) return { months: t.months, confidence: t.confidence, why: t.why, evidence: t.parts.map((p) => p.id), unknown: false, spans: t.spans };
  const named = namesSkill(k.text, skill) || builtOn(skill).some((n) => namesSkill(k.text, n));
  return {
    months: 0,
    confidence: "low",
    why: named ? `${skill} is on your résumé, but no dated role says how long. Tell ColdDoor once and it's kept.` : `Your résumé doesn't name ${skill}.`,
    evidence: [],
    unknown: named || !knownSkill(skill),
    spans: [],
  };
}

const LEVEL = { high: 2, medium: 1, low: 0 } as const;

/** How long, for the question asked: what you said first, else what your dated roles add up to. */
export function answerYears(q: YearsQuestion, k: Known): YearsAnswer | null {
  if (q.about.kind === "total") {
    const t = timeInAll(k.roles, q.counts);
    if (k.total !== null && !q.counts.noInterns) return { months: k.total, confidence: "high", why: "Your own answer on the Profile page.", evidence: ["you"], unknown: false };
    return t.months ? { months: t.months, confidence: t.confidence, why: t.why, evidence: t.parts.map((p) => p.id), unknown: false } : null;
  }
  if (q.about.kind === "role" || q.about.kind === "field") {
    const t = q.about.kind === "field" ? timeInField(q.about.name, k.roles, q.counts) : timeAs(q.about.title, k.roles, q.counts);
    return t.months ? { months: t.months, confidence: t.confidence, why: t.why, evidence: t.parts.map((p) => p.id), unknown: false } : null;
  }
  const each = q.about.names.map((n) => ({ n, ...forOne(n, k, q.counts) }));
  if (each.length === 1) {
    const { n: _n, spans: _s, ...a } = each[0];
    return a;
  }
  // together: the months with all of them ("React and Node.js"); any of them: the months with at least one
  const said = each.some((e) => e.evidence[0] === "you");
  const months = q.about.all
    ? said ? Math.min(...each.map((e) => e.months)) : monthsIn(each.map((e) => e.spans).reduce((a, b) => overlap(a, b)))
    : said ? Math.max(...each.map((e) => e.months)) : monthsIn(each.flatMap((e) => e.spans));
  const worst = q.about.all ? Math.min(...each.map((e) => LEVEL[e.confidence])) : Math.max(...each.map((e) => LEVEL[e.confidence]));
  return {
    months,
    confidence: worst === 0 ? "low" : "medium", // two skills in one question: always worth a look
    why: `${inWords(months)} with ${q.about.all ? "all of" : "any of"} ${each.map((e) => e.n).join(", ")}. ${each.map((e) => e.why).join(" ")}`.slice(0, 900),
    evidence: [...new Set(each.flatMap((e) => e.evidence))],
    unknown: each.every((e) => e.unknown),
  };
}

// ---------------------------------------------------------------- into the form's field

/** The field it goes into, as far as it matters here. */
export interface Box {
  type: string;
  options?: string[];
  step?: number | null; // null: any number
  min?: number;
  max?: number;
}

const UNIT = "(months?|mos?|m|years?|yrs?|y)";
/** A choice of a list as months: "2-3 years" → 24 to 36, "5+" → 60 and up, "6 months - 1 year", "None", "4" (whole years). */
export function rangeOf(option: string, unit: "years" | "months"): { from: number; to: number } | null {
  const t = option.toLowerCase().replace(/,/g, "").replace(/\s+/g, " ").trim();
  if (/^(none|no|nil|n\/?a|zero|fresher|no (?:prior |previous |relevant )?experience\b.*|i (?:have no|don't have|do not have)\b.*|never\b.*|not applicable)[.!]?$/.test(t)) return { from: 0, to: 0 };
  const per = (u: string | undefined, other: string | undefined) => (/^m/.test(u ?? other ?? unit) ? 1 : 12);
  const open = "(?:years?|yrs?|months?|mos?)?";
  let m = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${UNIT}?\\s*(?:-|–|—|to|and)\\s*(\\d+(?:\\.\\d+)?)\\s*${UNIT}?(?!\\p{L})`, "u").exec(t);
  if (m && !/\band above\b/.test(t)) return { from: Math.round(Number(m[1]) * per(m[2], m[4])), to: Math.round(Number(m[3]) * per(m[4], m[2])) };
  m = new RegExp(`(?:less than|under|below|<)\\s*=?\\s*(\\d+(?:\\.\\d+)?)\\s*${UNIT}?`).exec(t);
  if (m) return { from: 0, to: Math.round(Number(m[1]) * per(m[2], undefined)) - 1 };
  m = new RegExp(`up ?to\\s*(\\d+(?:\\.\\d+)?)\\s*${UNIT}?`).exec(t);
  if (m) return { from: 0, to: Math.round(Number(m[1]) * per(m[2], undefined)) };
  m = new RegExp(`(?:more than|over|above|greater than|at least|minimum|>)\\s*=?\\s*(\\d+(?:\\.\\d+)?)\\s*${UNIT}?`).exec(t) ?? new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${UNIT}?\\s*(?:\\+|plus\\b|${open} ?and (?:above|more|over)|${open} ?or (?:more|above))`).exec(t);
  if (m) return { from: Math.round(Number(m[1]) * per(m[2], /month/.test(t) ? "months" : undefined)), to: Infinity };
  m = new RegExp(`^\\D{0,12}?(\\d+(?:\\.\\d+)?)\\s*${UNIT}?\\D{0,14}$`).exec(t);
  if (!m) return null;
  const by = per(m[2], undefined);
  const from = Math.round(Number(m[1]) * by);
  return { from, to: from + by - 1 }; // "2" means two completed years
}

/** The choice that's true for so many months; the higher of two that both are. Never one that claims more. */
export function pickTime(options: string[], months: number, unit: "years" | "months"): string | null {
  const list = options.map((text) => ({ text, r: rangeOf(text, unit) })).filter((o): o is { text: string; r: { from: number; to: number } } => o.r !== null);
  const holds = (n: number) => list.filter((o) => o.r.from <= n && n <= o.r.to).sort((a, b) => b.r.from - a.r.from || a.r.to - b.r.to)[0]?.text ?? null;
  // "0-1, 2-3": one and a half years is in no choice, so it's the completed years that count
  const exact = holds(months) ?? holds(Math.floor(months / 12) * 12);
  if (exact) return exact;
  // more than the list goes to: its highest is still true
  const top = [...list].sort((a, b) => b.r.from - a.r.from)[0];
  return top && months > top.r.to && top.r.from > 0 ? top.text : null;
}

/** What goes into the field for so many months, never more than it is. Null: this field can't say it. */
export function fitTime(months: number, q: Pick<YearsQuestion, "unit" | "atLeast"> & { unitSaid?: boolean }, box: Box): string | null {
  const options = box.options ?? [];
  const yes = options.find((o) => /^yes\b/i.test(o.trim()));
  const no = options.find((o) => /^no\b/i.test(o.trim()));
  if (box.type === "tick") return q.atLeast === null ? null : months >= Math.max(1, q.atLeast) ? "yes" : "no";
  if (yes && no && options.length <= 4) return q.atLeast === null ? null : months >= Math.max(1, q.atLeast) ? yes : no;
  if (options.length) return pickTime(options, months, q.unit);
  if (box.type === "combo") return String(Math.floor(months / 12)); // the site's own list: typed, then picked from it
  const value = q.unit === "months" ? months : months / 12;
  if (box.type === "number") {
    const step = box.step === undefined ? 1 : box.step;
    const v = step === null ? inYearsOr(value, q.unit) : Math.floor(value / step + 1e-9) * step;
    const n = Math.round(v * 100) / 100;
    if ((box.min !== undefined && n < box.min) || (box.max !== undefined && n > box.max)) return null;
    return String(n);
  }
  if (box.type === "short") {
    if (q.atLeast !== null) return months >= Math.max(1, q.atLeast) ? "Yes" : "No";
    return q.unitSaid === false ? inWords(months) : String(inYearsOr(value, q.unit)); // "how long…?" wants its unit
  }
  return null; // a long box wants a sentence, not a number
}
const inYearsOr = (value: number, unit: "years" | "months") => (unit === "months" ? Math.floor(value) : Math.floor(value * 10 + 1e-9) / 10);

/** What someone typed or picked ("2.5", "18 months", "2 years 6 months") as months; null when it's a range or says nothing exact. */
export function monthsSaid(value: string, unit: "years" | "months"): number | null {
  const t = value.toLowerCase().replace(/,/g, ".").replace(/\s+/g, " ").trim();
  const both = /^(\d+)\s*(?:years?|yrs?|y)\s*(?:and\s*)?(\d+)\s*(?:months?|mos?|m)$/.exec(t);
  if (both) return Number(both[1]) * 12 + Number(both[2]);
  const one = /^(?:about |around |approx\.? |~ ?)?(\d+(?:\.\d+)?)\s*(months?|mos?|m|years?|yrs?|y)?$/.exec(t);
  if (!one) return /^(none|no|zero|nil)$/.test(t) ? 0 : null;
  const n = Number(one[1]) * (/^m/.test(one[2] ?? unit) ? 1 : 12);
  return n >= 0 && n <= 720 ? Math.round(n) : null;
}

// ---------------------------------------------------------------- every skill you have, for the Profile page

export interface SkillRow {
  skill: string;
  months: number | null;
  /** you: said by you; résumé: from dated roles; unknown: named, but nobody says how long; none: you don't have it */
  from: "you" | "resume" | "unknown" | "none";
  confidence: Time["confidence"];
  why: string;
  parts: Part[];
  basis: SkillFact["basis"];
  confirmed_at: string | null;
  /** what the résumé's dates say, when you said something else */
  resume: number | null;
  /** worth another look: said long ago, or it no longer agrees with the résumé */
  check: string | null;
}

export function skillMatrix(k: Known): SkillRow[] {
  const names = new Map<string, true>();
  for (const f of k.facts) names.set(f.skill, true);
  for (const s of skillsIn([k.text, ...k.roles.map((r) => r.text)].join("\n"))) if (![...names.keys()].some((n) => n.toLowerCase() === s.toLowerCase())) names.set(s, true);
  const rows = [...names.keys()].map((skill): SkillRow => {
    const f = k.facts.find((x) => x.skill === skill);
    const t = timeWith(skill, k.roles);
    const base = { skill, parts: t.parts, basis: f?.basis ?? null, confirmed_at: f?.confirmed_at ?? null, resume: t.months || null, check: null };
    if (f && f.state !== "asked") {
      const months = f.state === "none" ? 0 : (f.months ?? 0);
      const check = f.state === "none" && t.months ? "Your résumé shows it in a dated role." : f.state === "said" && t.months > months + 11 ? `Your résumé's dates now add up to ${inWords(t.months)}.` : isOld(f.confirmed_at) ? "You said this a while ago." : null;
      return { ...base, months, from: f.state === "none" ? "none" : "you", confidence: check ? "medium" : "high", why: f.state === "none" ? "You said you don't have it." : "Your own answer.", check };
    }
    if (t.months) return { ...base, months: t.months, from: "resume", confidence: t.confidence, why: t.why };
    return { ...base, months: null, from: "unknown", confidence: "low", why: f ? "A form asked about it, and nothing on your résumé says how long." : "On your résumé, but in no dated role." };
  });
  const order = { unknown: 2, none: 3, you: 0, resume: 1 };
  return rows.sort((a, b) => Number(Boolean(b.check)) - Number(Boolean(a.check)) || order[a.from] - order[b.from] || (b.months ?? 0) - (a.months ?? 0) || a.skill.localeCompare(b.skill));
}
