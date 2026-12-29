import { freshness, type Freshness } from "../bands";
import { countryName, hoursApart, type Country } from "../places";
import { leftOut } from "../roles";
import { JOB_MODES, JOB_TYPES } from "../wishes";
import { suits, type Suits } from "./aim";
import { INDUSTRIES } from "./industries";
import { lessonFor, traitsOf } from "./learning";
import { accessOf, homeOf, openFor, type Access, type Openness, type Tag } from "./open";
import type { Reading } from "./read";
import { sayYears } from "./years";
import { LEVELS } from "./read";
import { levelRank, type Seeker } from "./seeker";
import { PART_IDS, total, type Part, type PartScore } from "./weights";

/**
 * Is this listing for this person? The one place that decides, for permanent jobs, contracts and
 * projects alike. First what can't be made up for by anything else: the profession, whether they may
 * take it at all, what they leave out. "out" keeps a listing away from every list, alert, email and
 * application; "review" shows it with what to check, and nothing is written or sent about it by
 * itself; "fit" passed. Only then the fit, from 0 to 100, each part with its reason. Rules only: the
 * same listing and the same preferences always get the same answer.
 */

export type Verdict = "fit" | "review" | "out";

/** Every reason there is for leaving a listing out or checking it first, for counts and filters. */
export const REASONS = {
  left_out: "Has something you leave out",
  profession: "Another profession",
  corner: "Another corner of your field",
  training: "AI-training work",
  unclear: "Can't tell what work it is",
  place: "Not open to where you are",
  permit: "Asks for a right to work or a clearance",
  unsaid: "Doesn't say who may apply",
  kind: "Another kind of employment",
  mode: "Not where you'd work",
  hours: "Working hours too far from yours",
  pay: "Pay",
  terms: "Terms",
  years: "Asks for more years than your limit",
  level: "Years or level",
  skills: "None of the skills you require",
  middleman: "Recruiter or staffing firm",
  least: "Under your lowest fit",
} as const;
export type Reason = keyof typeof REASONS;
export const isReason = (x: unknown): x is Reason => typeof x === "string" && Object.hasOwn(REASONS, x);
export interface Said {
  code: Reason;
  text: string;
}

export interface Candidate {
  title: string;
  company: string;
  /** where it was found, for what your own results say of it */
  source?: string;
  tags?: string[];
  reading: Reading;
  postedAt: string | null;
  /** the countries its company is from, by the company's own details */
  hq?: Country[];
  /** a person to write to, a form ColdDoor knows, only a link, or nothing */
  channel: "direct" | "form" | "link" | "none";
  /** the listing's words, for what the reading doesn't hold (skills the list doesn't know, words left out) */
  text?: string;
}
/** What only one kind of workspace knows: its limits on pay, hours and terms. */
export interface Extra {
  no?: Said[];
  check?: Said[];
  parts?: Partial<Record<Part, { part: number; say: string }>>;
}
export interface Judged {
  verdict: Verdict;
  /** why it's out, or what to check; `code` is the first one's */
  why: string[];
  code: Reason | null;
  score: number;
  parts: PartScore[];
  /** which of their titles or projects it answers to */
  suits: Suits;
  open: Openness;
  /** the same in one word, and the country it belongs to, for counts */
  access: Access;
  from: string;
  /** their skills it names */
  skills: string[];
  /** more that speaks for it, worth a line though it weighs nothing here */
  more?: string[];
}

const FRESH: Record<Exclude<Freshness, "old">, number> = { critical: 1, very_high: 1, high: 1, normal: 0.85, low: 0.7, optional: 0.55, unknown: 0.3 };
export function freshPart(postedAt: string | null, at: number): { part: number; say: string } {
  const f = freshness(postedAt, at);
  if (f !== "old") return { part: FRESH[f], say: f === "unknown" ? "nobody says when it was posted" : f === "critical" || f === "very_high" || f === "high" ? "posted in the last few hours" : f === "normal" ? "posted in the last day" : f === "low" ? "posted 1 to 2 days ago" : "posted 2 to 3 days ago" };
  const days = (at - Date.parse(postedAt!)) / 86_400_000;
  return days <= 7 ? { part: 0.35, say: "posted this week" } : days <= 14 ? { part: 0.2, say: "posted in the last 2 weeks" } : { part: 0.05, say: "posted more than 2 weeks ago" };
}

/** `far`: so far from what they look for that nothing should be written about it unasked. */
function experience(r: Reading, me: Seeker): { part: number; say: string; far: string | null } {
  const said = sayYears(r);
  const asks = r.years === 0 && r.yearsTo === null ? "open to any experience" : said ? `asks for ${said}` : "";
  const level = r.level ? LEVELS[r.level].toLowerCase() : "";
  const gap = r.level === null || r.level === "intern" ? 0 : me.levels.length ? Math.min(...me.levels.map((l) => Math.abs(levelRank(l) - levelRank(r.level!)))) : Math.max(0, levelRank(r.level) - me.top);
  if (r.level === "intern" && !me.kinds.has("internship") && !me.levels.includes("intern")) return { part: 0, say: "an internship", far: "It's an internship." };
  let part = r.level === null ? 0.7 : gap === 0 ? 1 : gap === 1 ? 0.5 : 0.1;
  let far = gap >= 2 && r.level ? `It's a ${level} role, a long way from what you look for.` : null;
  if (r.years !== null && me.maxYears !== null) {
    const over = r.years - me.maxYears;
    if (over <= 0) (part = gap === 0 ? 1 : gap === 1 ? 0.85 : 0.5), (far = gap >= 3 ? far : null);
    else if (over <= 2) part = Math.min(part, 0.5);
    else (part = Math.min(part, 0.1)), (far = `It asks for ${r.years}+ years, and you look for up to ${me.maxYears}.`);
  }
  if (me.minYears !== null && r.years !== null && r.years < me.minYears) part = Math.min(part, 0.5);
  return { part, say: [level, asks].filter(Boolean).join(", ") || "says nothing about years or level", far };
}

const ABROAD: Tag[] = ["employee", "contractor", "freelancer", "eor", "agency"];
const ABROAD_SAYS: Partial<Record<Tag, string>> = { employee: "has people in several countries", contractor: "works with contractors abroad", freelancer: "works with freelancers anywhere", eor: "employs through an Employer of Record", agency: "works with agencies" };
/** What the listing shows of hiring across borders. A company with customers abroad shows nothing. */
function abroad(c: Candidate, me: Seeker): { part: number; say: string } {
  const o = c.reading.open;
  const mine = [...new Set([...me.where.home, ...me.where.allowed])];
  const from = c.hq ?? [];
  const home = from.length > 0 && from.every((x) => mine.includes(x));
  let r: { part: number; say: string };
  const shown = ABROAD.find((t) => o.tags.includes(t));
  if (o.anywhere) r = { part: 1, say: "hires from anywhere" };
  else if (from.length && !home && o.only.some((x) => mine.includes(x))) r = { part: 1, say: `a company in ${from.slice(0, 2).map(countryName).join(" and ")} open to ${mine.filter((x) => o.only.includes(x)).slice(0, 2).map(countryName).join(" and ")}` };
  else if (shown) r = { part: 0.9, say: `${ABROAD_SAYS[shown]} (“${o.said[shown]}”)` };
  else if (o.visa === "yes" && me.where.relocate !== "no") r = { part: 0.8, say: `helps with a visa (“${o.said.visa}”)` };
  else if (home) r = { part: me.hq === "abroad" ? 0.2 : 0.6, say: `a company in ${countryName(from[0])}` };
  else r = { part: 0.4, say: "doesn't say whether it hires in other countries" };
  if (me.countries.length && from.length) {
    const wanted = from.some((x) => me.countries.includes(x));
    r = { part: wanted ? Math.min(1, r.part + 0.2) : me.hq === "listed" ? Math.max(0, r.part - 0.3) : r.part, say: wanted ? `${r.say}; ${countryName(from.find((x) => me.countries.includes(x))!)} is a country you want to work for` : r.say };
  }
  return r;
}

const CHANNEL: Record<Candidate["channel"], { part: number; say: string }> = {
  direct: { part: 1, say: "somebody to write to" },
  form: { part: 0.8, say: "a form ColdDoor can fill" },
  link: { part: 0.55, say: "a link to apply" },
  none: { part: 0.1, say: "no way to apply was found" },
};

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

export function judge(c: Candidate, me: Seeker, extra: Extra = {}, at = Date.now()): Judged {
  const { reading: r } = c;
  const no: Said[] = [];
  const check: Said[] = [];
  const out = (code: Reason, text: string) => void no.push({ code, text });
  const ask = (code: Reason, text: string) => void check.push({ code, text });

  // ---- what they leave out holds in every mode
  const word = leftOut([c.title, c.company, ...(c.tags ?? [])], me.leaveOut);
  if (word) out("left_out", `It has “${word}”, which you leave out.`);
  const inside = me.leaveWords.find((w) => hasWord(`${c.title}\n${c.text ?? ""}`, w));
  if (inside && !word) out("left_out", `It says “${inside}”, which you leave out.`);
  const trade = r.industries.find((x) => me.leaveIndustries.includes(x));
  if (trade) out("left_out", `${INDUSTRIES[trade]}: an industry you leave out.`);

  // ---- their profession, then whether they may take it
  const s = suits({ title: c.title, text: c.text ?? "" }, r.work, me.aim);
  // what can't be told is held back too, under its own reason, until its words (or the AI, if asked) say more
  if (s.can !== "yes") out(s.code, s.why);
  const o = openFor(r.open, me.where);
  /** nothing in it says who may take it, and nothing speaks against anybody */
  const silent = r.open.mode === "remote" && !r.open.only.length && !r.open.permit && !r.open.town && !r.open.doubt;
  if (o.can === "no") for (const w of o.why) out(o.code, w);
  else if (o.can === "check" && !(me.unsure && silent)) for (const w of o.why) ask(o.code, w);
  // a permanent job is taken from where somebody lives: until they've said where that is, only "anywhere" answers it
  else if (o.can === "yes" && me.mode === null && !r.open.anywhere && !me.where.home.length && !me.where.allowed.length && !(me.unsure && silent && !r.open.except.length)) ask("unsaid", "You haven't said where you live, so ColdDoor can't tell whether it's open to you. Say it in Preferences.");

  // ---- how they want to work
  // "Full-time. Outside the US you'd join as an independent contractor": employment for its own country only
  const t = r.open.tags;
  const hired = me.mode === null && t.includes("contractor") && !t.includes("employee") && !t.includes("eor") && (r.open.anywhere || !r.open.only.some((x) => me.where.home.includes(x)));
  if (hired && !me.kinds.has("contract") && !r.kinds.every((k) => k === "contract")) {
    const say = `People abroad join as contractors (“${r.open.said.contractor}”), not as employees`;
    if (me.contractsApart) out("kind", `${say}: your Contractor workspace is for that.`);
    else ask("kind", `${say}.`);
  } else if (r.kinds.length && r.kinds.every((k) => k === "contract") && me.contractsApart && !me.kinds.has("contract")) out("kind", "It's contract work: your Contractor workspace is for that.");
  else if (me.kinds.size && r.kinds.length && !r.kinds.some((k) => me.kinds.has(k))) out("kind", `${JOB_TYPES[r.kinds[0]]}, which you don't look for.`);
  else if (me.mode === null && !me.kinds.size && r.kinds.length && r.kinds.every((k) => k === "contract")) ask("kind", "It's contract work, not a permanent job.");
  if (me.modes.size && r.open.mode && !me.modes.has(r.open.mode)) out("mode", me.mode === null ? `${JOB_MODES[r.open.mode]}, which you don't look for.` : `${r.open.mode === "hybrid" ? "Partly at an office" : "On site"}${r.open.onlySaid ? ` (${r.open.onlySaid})` : ""}, and you look for remote work only.`);
  const far = r.open.zone && me.where.offset !== null ? hoursApart(me.where.offset, r.open.zone) : null;
  // "4 hours of overlap": an eight-hour day moved by up to four hours still shares four
  const over = far === null ? null : r.open.zone!.overlap !== null ? Math.max(0, far - (8 - r.open.zone!.overlap)) : far;
  if (over !== null && me.apart !== null && over > me.apart) out("hours", `It works ${r.open.zone!.name}, ${Math.round(far! * 10) / 10} hours from yours.`);

  // ---- the parts of the fit
  const mine = r.skills.filter((x) => me.skills.has(x));
  const own = c.text ? me.own.filter((x) => hasWord(c.text!, x)) : [];
  const skills = [...mine, ...own];
  const named = (x: string) => r.skills.includes(x) || (c.text ? hasWord(`${c.title}\n${c.text}`, x) : false);
  if (me.required.length && !me.required.some(named)) ask("skills", `It names none of the skills you require (${me.required.slice(0, 4).join(", ")}).`);
  const wanted = me.preferred.filter(named);
  const share = !me.skills.size && !me.own.length ? null : !r.skills.length && !own.length ? null : Math.min(1, skills.length / Math.max(2, Math.min(6, r.skills.length + own.length)));
  const work = Math.min(1, s.part * (share === null ? 0.9 : 0.62 + 0.38 * share) + Math.min(0.12, wanted.length * 0.04) + (r.industries.some((x) => me.industries.includes(x)) ? 0.06 : 0));
  const e = experience(r, me);
  if (r.years !== null && r.years > me.cap) out("years", `It asks for ${sayYears({ ...r, yearsSoft: null })}, and your limit is ${me.cap}.`);
  if (e.far && (me.strictYears || r.level === "intern")) ask("level", e.far);
  if (me.mode === null && r.middleman) ask("middleman", `It looks like a recruiter's post (“${r.middleman}”).`);
  check.push(...(extra.check ?? []));
  no.push(...(extra.no ?? []));

  const zone = far === null ? { part: 0.6, say: r.open.zone ? `works ${r.open.zone.name}` : "names no working hours" } : over! <= 3 ? { part: 1, say: "close to your working hours" } : { part: over! <= 5.5 ? 0.6 : 0.2, say: `works ${r.open.zone!.name}, ${Math.round(far)} hours from yours` };
  const got: Partial<Record<Part, { part: number; say: string }>> = {
    place: { part: o.part, say: o.good[0] ?? o.why[0] ?? "you haven't said where you are" },
    work: {
      part: work,
      say: [s.name ? (s.how === "same" ? `what you look for (${s.name})` : `close to what you look for (${s.name})`) : s.can === "yes" ? (me.aim.from === "usual" ? "software work" : "your kind of work") : "", skills.length ? `names ${skills.slice(0, 6).join(", ")}` : share === null ? "" : "names none of your skills", wanted.length ? `with ${wanted.slice(0, 3).join(", ")}, which you prefer` : ""].filter(Boolean).join("; ") || "you haven't said what you do",
    },
    experience: e,
    fresh: freshPart(c.postedAt, at),
    abroad: abroad(c, me),
    zone,
    channel: CHANNEL[c.channel],
    ...extra.parts,
  };
  const parts: PartScore[] = PART_IDS.filter((id) => me.weights[id] > 0).map((id) => ({ id, of: me.weights[id], part: got[id]?.part ?? 0.5, say: got[id]?.say ?? "the listing doesn't say" }));
  // your own results move the order a little; whether it's for you, and your lowest fit, go by the listing alone
  const plain = total(parts);
  if (!no.length && me.least !== null && plain < me.least) out("least", `Its fit (${plain}) is under the ${me.least} you set.`);
  const lesson = me.learned && c.source ? lessonFor(traitsOf({ source: c.source, reading: r, hq: c.hq ?? [], postedAt: c.postedAt, channel: c.channel, maxYears: me.maxYears, home: me.where.home }, at), me.learned) : null;
  if (lesson) parts.push({ id: "learned", of: 0, part: lesson.points, say: lesson.say });
  // another profession never ranks beside your own, however new it is or well it pays
  const score = s.can !== "yes" ? Math.min(20, plain) : total(parts);
  return { verdict: no.length ? "out" : check.length ? "review" : "fit", why: (no.length ? no : check).map((x) => x.text), code: (no.length ? no : check)[0]?.code ?? null, score, parts, suits: s, open: o, access: accessOf(r.open, o, me.where), from: homeOf(c.hq ?? [], r.open), skills };
}
