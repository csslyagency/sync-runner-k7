import { hoursApart } from "../places";
import { judge, type Reason, type Said } from "../relevance/judge";
import type { Access } from "../relevance/open";
import { readPost } from "../relevance/read";
import { workSeeker, type Seeker } from "../relevance/seeker";
import type { PartScore } from "../relevance/weights";
import { tidy } from "../roles";
import { namesSkill } from "../skills";
import type { OpportunityClass } from "./classify";
import { hourly, type Facts, type KeptFacts, type Per } from "./facts";
import type { Found } from "./fetch";
import { sayPay } from "./say";
import type { Me } from "./search";

/**
 * A listing against what you're looking for, by rules you can read: is it for you (yes, no, or
 * "check first"), how well it fits, what it asks for that you haven't named, and how much the post
 * gave to go on. Whether it's your kind of work and open to you is decided by the same rules as for
 * permanent jobs (lib/relevance/judge.ts); what only client work has (who may apply, rates, hours,
 * length) is added here. No AI and no network: the same listing and the same profile always give the
 * same answer. "No" only when the post itself says so, or your own preferences do.
 */

export interface Match {
  can: "yes" | "no" | "check";
  /** why not, or what to check; empty when nothing stands in the way */
  canWhy: string[];
  score: number | null;
  why: string[];
  /** asked for, and not in your profile */
  missing: string[];
  /** how much the post says to judge by */
  sure: "high" | "medium" | "low";
  /** what the score is made of */
  parts: PartScore[];
  /** what kind of reason the first of `canWhy` is */
  code: Reason | null;
  /** how it's open to you and which country it belongs to, in a word each */
  access: Access;
  from: string;
}

const round = (n: number) => (n >= 100 ? Math.round(n) : Math.round(n * 10) / 10);
const money = (n: number, cur: string | null, per: Per | null) => `${cur ? `${cur} ` : ""}${round(n).toLocaleString("en")}${per ? (per === "project" ? " for the project" : ` ${/^[aeiou]|^hour/.test(per) ? "an" : "a"} ${per}`) : ""}`;

/** The skills a post asks for that aren't among yours: from its own tags, and from the words after "experience with", "must have"… */
export function missingSkills(f: Pick<Found, "title" | "text" | "tags">, mine: string[]): string[] {
  const known = new Set(mine.map(tidy));
  const has = (w: string) => {
    const v = tidy(w);
    return !v || known.has(v) || [...known].some((k) => k.length > 2 && (v.split(" ").includes(k) || k.split(" ").includes(v)));
  };
  const asked = new Map<string, string>();
  const add = (w: string) => {
    const word = w.trim().replace(/^[\s\-•*]+|[\s.,;:!]+$/g, "");
    if (word.length < 2 || word.length > 32 || NOT_A_SKILL.test(word) || has(word)) return;
    if (!asked.has(tidy(word))) asked.set(tidy(word), word);
  };
  for (const t of f.tags) add(t);
  // names: "React", "C#", "Next.js", "Adobe Premiere", "AWS": capitals or symbols inside what's asked for
  for (const m of f.text.matchAll(ASKED)) for (const name of m[1].slice(0, 220).matchAll(NAME)) add(name[0]);
  return [...asked.values()].slice(0, 8);
}
const ASKED = /(?:experience (?:with|in|using|of)|proficien(?:t|cy) (?:in|with)|knowledge of|skilled in|skills?:|must have:?|required:?|requirements?:?|stack:?|tools?:?|familiar(?:ity)? with|expert(?:ise)? in|fluent in|comfortable with|strong|solid|tech(?:nologies)?:|you know|you(?:'ve| have) (?:used|worked with|built with))[ \n]((?:[^.\n]|\.(?=\S)){3,220})/gi;
const NAME = /(?<![\p{L}\p{N}])(?:[A-Z][\p{L}\p{N}]*[+#]*(?:[.\-/][\p{L}\p{N}+#]+)*(?: [A-Z][\p{L}\p{N}+#.]+){0,2}|[A-Z]{2,}[+#\d]*)(?![\p{L}\p{N}])/gu;
const NOT_A_SKILL =
  /^(?:remote|full[- ]?time|part[- ]?time|contract(?:or)?|freelance|senior|junior|mid|lead|staff|principal|intern(?:ship)?|engineer(?:ing)?|developer|development|designer|design|manager|management|software(?: development)?|programming|technical|digital nomad|non tech|exec|jobs?|work|project|projects|experience|strong|solid|excellent|good|great|must|have|you|your|we|our|the|this|that|a|an|and|or|in|with|to|for|of|on|as|at|is|are|be|it|if|by|please|apply|bonus|nice|plus|required|requirements?|years?|minimum|english|us|usa|uk|eu|europe|india|remote only|worldwide|anywhere|asap|cv|resume|portfolio|location|rate|pay|salary|budget|start|duration|hours?|monday|tuesday|wednesday|thursday|friday|january|february|march|april|may|june|july|august|september|october|november|december|other|general|business|marketing|sales|customer support|operations|finance|legal|education|hr|human resources|all others|programming jobs|full stack programming|back end programming|front end programming|dev|ops|web|mobile|degree|bachelor'?s?|master'?s?|phd|b2b|saas|ok|yes|no|new|open|high|low|fast|quick|team|company|client|clients|role|position|individual|agency|agencies)$/i;

const seekers = new WeakMap<Me, Seeker>();
/** You as the shared rules see you: worked out once for a whole delivery. */
export function seekerOf(me: Me): Seeker {
  let s = seekers.get(me);
  if (!s) seekers.set(me, (s = workSeeker(me)));
  return s;
}

type Listed = Pick<Found, "title" | "text" | "tags"> & Partial<Pick<Found, "client" | "postedAt" | "applyUrl" | "url" | "location" | "source">>;

/** Past projects that used the skills it asks for. */
function portfolio(skills: string[], me: Me): { part: number; say: string } {
  if (!me.past.length) return { part: 0.5, say: "no past projects in your profile to compare" };
  const alike = skills.length ? me.past.filter((p) => skills.filter((s) => namesSkill(p, s)).length >= Math.min(2, skills.length)).length : 0;
  return { part: alike >= 2 ? 1 : alike ? 0.8 : 0.3, say: alike ? `${alike} of your past projects used the same skills` : "none of your past projects names its skills" };
}

export function matchOne(f: Listed, cls: OpportunityClass, facts: Facts, me: Me, at = Date.now()): Match {
  const no: Said[] = [];
  const check: Said[] = [];
  const out = (code: Reason, text: string) => void no.push({ code, text });
  const ask = (code: Reason, text: string) => void check.push({ code, text });
  const seeker = seekerOf(me);
  const reading = facts.reading ?? readPost({ title: f.title, text: f.text, location: f.location ?? "", tags: f.tags, client: f.client });

  // ---- terms of client work: who may apply, for how long, for how much
  let terms: { part: number; say: string } = { part: 0.6, say: "says little about its terms" };
  if (facts.permitIn.length && me.allowed.some((c) => facts.permitIn.includes(c))) terms = { part: 1, say: "you have the right to work it asks for" };
  if (facts.who === "employees") {
    if (me.as === "company") out("terms", "Only for employees of the client (US W-2), not for businesses.");
    else if (me.from.length && !me.from.includes("US") && !me.allowed.includes("US")) out("terms", "Only on a US payroll (W-2).");
    else ask("terms", "Only on a US payroll (W-2), not as a contractor.");
  }
  const wantsCompany = facts.who === "companies" || cls === "agency";
  if (facts.who === "individuals" && me.as === "company") out("terms", "It asks for an individual, not an agency or company.");
  if (wantsCompany && me.as === "individual") out("terms", "It asks for an agency or company, not one person.");
  if (wantsCompany && me.as !== "individual") terms = { part: 1, say: "takes on agencies and companies" };
  else if (facts.who === "individuals") terms = { part: 1, say: "takes on individuals" };
  if (facts.zone && me.offset !== null && me.apart === null) {
    const d = hoursApart(me.offset, facts.zone);
    const over = facts.zone.overlap !== null ? Math.max(0, d - (8 - facts.zone.overlap)) : d;
    if (over > 4) ask("hours", `It works ${facts.zone.name}, ${round(d)} hours from yours.`);
  }
  let paid: { part: number; say: string } = facts.pay ? { part: 0.7, say: `pays ${sayPay(facts.pay)}` } : { part: 0.45, say: "names no pay" };
  if (facts.pay) {
    const { pay } = facts;
    const top = pay.max ?? pay.min;
    const project = pay.per === "project";
    const least = project ? me.leastProject : me.least?.amount;
    if (least && top !== null) {
      if (!pay.currency || pay.currency !== me.currency) (paid = { part: 0.5, say: `pays ${money(top, pay.currency, pay.per)}` }), ask("pay", `It pays ${money(top, pay.currency, pay.per)}${pay.currency ? "" : " (no currency given)"}; your least is in ${me.currency}, so compare them yourself.`);
      else if (project) {
        if (top < least) out("pay", `It pays ${money(top, pay.currency, "project")}, under your smallest project.`);
        else paid = { part: 1, say: "pays your smallest project or more" };
      } else {
        const theirs = hourly(top, pay.per);
        const mine = hourly(me.least!.amount, me.least!.per);
        if (pay.per === "piece") ask("pay", `It pays by the piece (${sayPay(pay)}), so work out what an hour comes to.`);
        else if (theirs === null || mine === null) ask("pay", `It pays ${money(top, pay.currency, pay.per)}: the post doesn't say for how long.`);
        else if (theirs < mine) out("pay", `It pays up to ${money(top, pay.currency, pay.per)}, under the least you'd take.`);
        else paid = { part: 1, say: "pays your rate or more" };
      }
    }
  }
  if (facts.hours !== null && me.hours !== null && facts.hours > me.hours) out("terms", `${facts.hours} hours a week, more than the ${me.hours} you can give.`);
  if (facts.months !== null) {
    if (me.shortest !== null && facts.months < me.shortest) out("terms", `About ${facts.months} months, shorter than you want.`);
    else if (me.longest !== null && facts.months > me.longest) out("terms", `About ${facts.months} months, longer than you want.`);
  }

  // ---- the same decision as everywhere: is it your work, may you take it, how well does it suit you
  const missing: string[] = [];
  if (facts.years !== null && me.years !== null && facts.years > me.years) missing.push(`${facts.years}+ years (you have ${me.years})`);
  if (me.skills.length) missing.push(...missingSkills(f, [...me.skills, ...me.services]));
  const direct = facts.reading ? /@/.test(f.text) && applyByEmail.test(f.text) : false;
  const d = judge(
    { title: f.title, company: f.client ?? "", source: f.source, tags: f.tags, reading, postedAt: f.postedAt ?? null, channel: direct ? "direct" : f.applyUrl ? "form" : f.url ? "link" : "none", text: f.text },
    seeker,
    { no, check, parts: { terms, pay: paid, portfolio: portfolio(reading.skills, me) } },
    at,
  );
  // nothing said of yourself yet: there's nothing to rank by
  const known = me.skills.length > 0 || me.roles.length > 0 || me.projects.length > 0 || Boolean(me.prefs.field);
  const why = !known ? ["Add your skills to the business profile to rank these."] : d.verdict === "out" ? d.why : [...d.parts].filter((p) => p.id === "work" || p.part >= 0.7).map((p) => p.say);

  // ---- how much is there to judge by?
  const told = [f.text.length > 400, f.tags.length > 0 || missing.length > 0, facts.mode !== null || facts.only.length > 0, facts.pay !== null, cls !== "uncertain"].filter(Boolean).length;
  const sure = !known ? "low" : told >= 4 ? "high" : told >= 2 ? "medium" : "low";
  return { can: d.verdict === "out" ? "no" : d.verdict === "review" ? "check" : "yes", canWhy: d.why, score: known ? d.score : null, why, missing: missing.slice(0, 8), sure, parts: d.parts, code: d.code, access: d.access, from: d.from };
}
/** It asks to be written to; which address, and whether it's for that, is lib/freelance/channel.ts's to say. */
const applyByEmail = /\b(?:e-?mail|send|apply|contact|write|reach)\b[^\n]{0,80}@|@[^\s]+\b[^\n]{0,60}\b(?:apply|cv|resume|portfolio)/i;

/** What's kept of its facts with the listing: they and what the filters compare. */
export function keptFacts(facts: Facts, me: Pick<Me, "offset">): KeptFacts {
  const top = facts.pay ? (facts.pay.max ?? facts.pay.min) : null;
  const hr = hourly(top, facts.pay?.per ?? null);
  return { ...facts, hr: hr === null ? null : Math.round(hr * 100) / 100, apart: facts.zone && me.offset !== null ? hoursApart(me.offset, facts.zone) : null };
}
