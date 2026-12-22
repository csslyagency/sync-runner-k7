import { countryName, hoursApart, openTo } from "../places";
import { roleFor } from "../roles";
import { fit, type OpportunityClass } from "./classify";
import { hourly, type Facts, type KeptFacts, type Per } from "./facts";
import type { Found } from "./fetch";
import { sayPay } from "./say";
import type { Me } from "./search";

/**
 * A listing against what you're looking for, by rules you can read: may you take it (yes, no, or
 * "check first"), how well it fits, what it asks for that you haven't named, and how much the post
 * gave to go on. No AI and no network: the same listing and the same profile always give the same
 * answer. "No" only when the post itself says so, or your own limit does.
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
const tidy = (s: string) =>
  s
    .toLowerCase()
    .replace(/\.(js|io|ai)\b/g, "$1")
    .replace(/\bgolang\b/g, "go")
    .replace(/\bpostgres\b/g, "postgresql")
    .replace(/[^\p{L}\p{N}+#]+/gu, " ")
    .trim();
const ASKED = /(?:experience (?:with|in|using|of)|proficien(?:t|cy) (?:in|with)|knowledge of|skilled in|skills?:|must have:?|required:?|requirements?:?|stack:?|tools?:?|familiar(?:ity)? with|expert(?:ise)? in|fluent in|comfortable with|strong|solid|tech(?:nologies)?:|you know|you(?:'ve| have) (?:used|worked with|built with))[ \n]((?:[^.\n]|\.(?=\S)){3,220})/gi;
const NAME = /(?<![\p{L}\p{N}])(?:[A-Z][\p{L}\p{N}]*[+#]*(?:[.\-/][\p{L}\p{N}+#]+)*(?: [A-Z][\p{L}\p{N}+#.]+){0,2}|[A-Z]{2,}[+#\d]*)(?![\p{L}\p{N}])/gu;
const NOT_A_SKILL =
  /^(?:remote|full[- ]?time|part[- ]?time|contract(?:or)?|freelance|senior|junior|mid|lead|staff|principal|intern(?:ship)?|engineer(?:ing)?|developer|development|designer|design|manager|management|software(?: development)?|programming|technical|digital nomad|non tech|exec|jobs?|work|project|projects|experience|strong|solid|excellent|good|great|must|have|you|your|we|our|the|this|that|a|an|and|or|in|with|to|for|of|on|as|at|is|are|be|it|if|by|please|apply|bonus|nice|plus|required|requirements?|years?|minimum|english|us|usa|uk|eu|europe|india|remote only|worldwide|anywhere|asap|cv|resume|portfolio|location|rate|pay|salary|budget|start|duration|hours?|monday|tuesday|wednesday|thursday|friday|january|february|march|april|may|june|july|august|september|october|november|december|other|general|business|marketing|sales|customer support|operations|finance|legal|education|hr|human resources|all others|programming jobs|full stack programming|back end programming|front end programming|dev|ops|web|mobile|degree|bachelor'?s?|master'?s?|phd|b2b|saas|ok|yes|no|new|open|high|low|fast|quick|team|company|client|clients|role|position|individual|agency|agencies)$/i;

/** Anything you left out, in its title or tags? */
function excluded(f: Pick<Found, "title" | "tags">, words: string[]): string | null {
  const where = ` ${tidy(f.title)} | ${f.tags.map(tidy).join(" | ")} `;
  return words.find((w) => tidy(w) && where.includes(` ${tidy(w)} `)) ?? null;
}

export function matchOne(f: Pick<Found, "title" | "text" | "tags">, cls: OpportunityClass, facts: Facts, me: Me): Match {
  const no: string[] = [];
  const check: string[] = [];
  const good: string[] = [];

  // ---- may you take it?
  const out = excluded(f, me.exclude);
  if (out) no.push(`It has "${out}", which you leave out.`);

  const open = openTo(me.from, { anywhere: facts.anywhere, countries: facts.only, named: [] });
  const local = me.from.length > 0 && facts.only.some((c) => me.from.includes(c) || me.allowed.includes(c));
  if (facts.mode === "onsite" || facts.mode === "hybrid") {
    const kind = facts.mode === "hybrid" ? "Partly at an office" : "On site";
    if (me.remoteOnly) no.push(`${kind}${facts.onlySaid ? ` (${facts.onlySaid})` : ""}, and you look for remote work only.`);
    else if (me.from.length && facts.only.length && !local) no.push(`${kind} in ${facts.onlySaid}.`);
    else if (me.from.length && !facts.only.length) check.push(`${kind}, and the post doesn't say where.`);
  } else if (open === "no" && !local) no.push(`Only open to people in ${facts.onlySaid || facts.only.slice(0, 3).map(countryName).join(", ")}.`);
  else if (open === "yes" && facts.anywhere) good.push("open to anyone, anywhere");
  else if (open === "yes") good.push(`open to people in ${facts.onlySaid}`);
  else if (me.from.length && facts.mode === null) check.push("The post doesn't say whether it's remote.");

  if (facts.permit) {
    if (!facts.permitIn.length) check.push(/clear|nv1|trust/i.test(facts.permit) ? `It asks for a clearance ("${facts.permit}").` : `It says "${facts.permit}".`);
    else if (me.allowed.some((c) => facts.permitIn.includes(c))) good.push("you have the right to work it asks for");
    else if (me.allowed.length || me.from.length) no.push(`It asks for the right to work there ("${facts.permit}").`);
    else check.push(`It asks for a right to work ("${facts.permit}").`);
  }
  if (facts.who === "employees") {
    if (me.as === "company") no.push("Only for employees of the client (US W-2), not for businesses.");
    else if (me.from.length && !me.from.includes("US") && !me.allowed.includes("US")) no.push("Only on a US payroll (W-2).");
    else check.push("Only on a US payroll (W-2), not as a contractor.");
  }
  if (facts.who === "individuals" && me.as === "company") no.push("It asks for an individual, not an agency or company.");
  if ((facts.who === "companies" || cls === "agency") && me.as === "individual") no.push("It asks for an agency or company, not one person.");
  if (facts.zone && me.offset !== null) {
    const d = hoursApart(me.offset, facts.zone);
    // "4 hours of overlap": an eight-hour day moved by up to four hours still shares four
    const over = facts.zone.overlap !== null ? Math.max(0, d - (8 - facts.zone.overlap)) : d;
    if (me.apart !== null && over > me.apart) no.push(`It works ${facts.zone.name}, ${round(d)} hours from yours.`);
    else if (me.apart === null && over > 4) check.push(`It works ${facts.zone.name}, ${round(d)} hours from yours.`);
    else if (d <= 3) good.push("close to your time zone");
  }
  if (facts.pay) {
    const { pay } = facts;
    const top = pay.max ?? pay.min;
    const project = pay.per === "project";
    const least = project ? me.leastProject : me.least?.amount;
    if (least && top !== null) {
      if (!pay.currency || pay.currency !== me.currency) check.push(`It pays ${money(top, pay.currency, pay.per)}${pay.currency ? "" : " (no currency given)"}; your least is in ${me.currency}, so compare them yourself.`);
      else if (project) {
        if (top < least) no.push(`It pays ${money(top, pay.currency, "project")}, under your smallest project.`);
        else good.push("pays your smallest project or more");
      } else {
        const theirs = hourly(top, pay.per);
        const mine = hourly(me.least!.amount, me.least!.per);
        if (pay.per === "piece") check.push(`It pays by the piece (${sayPay(pay)}), so work out what an hour comes to.`);
        else if (theirs === null || mine === null) check.push(`It pays ${money(top, pay.currency, pay.per)}: the post doesn't say for how long.`);
        else if (theirs < mine) no.push(`It pays up to ${money(top, pay.currency, pay.per)}, under the least you'd take.`);
        else good.push("pays your rate or more");
      }
    }
  }
  if (facts.hours !== null && me.hours !== null && facts.hours > me.hours) no.push(`${facts.hours} hours a week, more than the ${me.hours} you can give.`);
  if (facts.months !== null) {
    if (me.shortest !== null && facts.months < me.shortest) no.push(`About ${facts.months} months, shorter than you want.`);
    else if (me.longest !== null && facts.months > me.longest) no.push(`About ${facts.months} months, longer than you want.`);
  }

  // ---- how well does it fit?
  const role = me.roles.length || me.projects.length ? roleFor(f.title, f.text, me.roles, me.projects) : null;
  const skills = fit(f, me);
  const why: string[] = [];
  const missing: string[] = [];
  let score = skills.score;
  if (me.roles.length || me.projects.length) {
    // half of it is the role you named, half your skills
    const base = role ? { same: 50, close: 35, text: 25 }[role.how] : 0;
    score = Math.min(100, Math.round(base + (skills.score ?? 0) * 0.5));
    if (role) why.push(role.how === "same" ? `it's what you look for (${role.name})` : role.how === "close" ? `close to what you look for (${role.name})` : `the post mentions what you look for (${role.name})`);
    else why.push("none of the roles you look for");
  }
  if (skills.score !== null || !why.length) why.push(...skills.why);
  why.push(...good);
  if (facts.years !== null && me.years !== null) {
    if (facts.years <= me.years) why.push(`asks for ${facts.years}+ years, you have ${me.years}`);
    else {
      missing.push(`${facts.years}+ years (you have ${me.years})`);
      if (score !== null) score = Math.max(0, score - Math.min(20, Math.round((facts.years - me.years) * 5)));
    }
  }
  if (me.skills.length) missing.push(...missingSkills(f, [...me.skills, ...me.services]));

  // ---- how much is there to judge by?
  const told = [f.text.length > 400, f.tags.length > 0 || missing.length > 0, facts.mode !== null || facts.only.length > 0, facts.pay !== null, cls !== "uncertain"].filter(Boolean).length;
  const sure = score === null ? "low" : told >= 4 ? "high" : told >= 2 ? "medium" : "low";
  return { can: no.length ? "no" : check.length ? "check" : "yes", canWhy: no.length ? no : check, score, why, missing: missing.slice(0, 8), sure };
}

/** What's kept of its facts with the listing: they and what the filters compare. */
export function keptFacts(facts: Facts, me: Pick<Me, "offset">): KeptFacts {
  const top = facts.pay ? (facts.pay.max ?? facts.pay.min) : null;
  const hr = hourly(top, facts.pay?.per ?? null);
  return { ...facts, hr: hr === null ? null : Math.round(hr * 100) / 100, apart: facts.zone && me.offset !== null ? hoursApart(me.offset, facts.zone) : null };
}
