import crypto from "node:crypto";
import { db, now } from "./db";
import { answerYears, inWords, monthsSaid, rolesInText, rolesOf, skillMatrix, timeInAll, yearsQuestion, type Known, type Part, type SkillFact, type SkillRow, type YearsAnswer, type YearsQuestion } from "./experience";
import { getBusinessProfile } from "./freelance/profile";
import { getAnswers, saveAnswers } from "./jobs";
import { getProfile } from "./profile";
import { loadResume } from "./resume";
import { setting } from "./settings";
import { knownSkill, skillCalled } from "./skills";
import { currentTenant } from "./tenant";

/**
 * How long you've used each skill: your own word where you gave it, else the dated roles on your
 * résumé (lib/experience.ts does the sums). Shown and corrected on the Profile page, and used for
 * every form that asks "how many years of…". A client-work workspace has its own: from its own
 * profile, in its own database.
 */

const MAX_FACTS = 200;

export function listSkillFacts(): SkillFact[] {
  return db().prepare("SELECT skill, state, months, basis, confirmed_at FROM skill_facts ORDER BY updated_at DESC").all() as SkillFact[];
}

/** One name for a skill, as it's kept: "reactjs" → "React"; words the list doesn't know stay as typed. */
export function skillName(words: string): string | null {
  const name = skillCalled(words)?.slice(0, 60).trim();
  return name && /[\p{L}\p{N}]/u.test(name) ? name : null;
}

export interface Said {
  /** null: you don't have it */
  months: number | null;
  basis?: SkillFact["basis"];
  source: "profile" | "form";
  question?: string;
}

/** What you say about a skill. It goes before the résumé from now on. */
export function saySkill(words: string, said: Said): string | null {
  const skill = skillName(words);
  if (!skill || (said.months !== null && !(said.months >= 0 && said.months <= 720))) return null;
  const t = now();
  const state = said.months === null ? "none" : "said";
  db()
    .prepare(
      `INSERT INTO skill_facts (skill, state, months, basis, source, question, confirmed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(skill) DO UPDATE SET state = excluded.state, months = excluded.months, basis = COALESCE(excluded.basis, skill_facts.basis), source = excluded.source,
         question = COALESCE(excluded.question, skill_facts.question), confirmed_at = excluded.confirmed_at, updated_at = excluded.updated_at`,
    )
    .run(skill, state, said.months === null ? null : Math.round(said.months), said.basis ?? null, said.source, said.question?.slice(0, 300) ?? null, t, t, t);
  db().prepare("DELETE FROM skill_facts WHERE skill NOT IN (SELECT skill FROM skill_facts ORDER BY updated_at DESC LIMIT ?)").run(MAX_FACTS);
  return skill;
}

/** A form asked about a skill nobody has said anything about: kept as a question for you, never as an answer. */
export function askSkill(words: string, question: string): void {
  const skill = skillName(words);
  if (!skill) return;
  const t = now();
  db()
    .prepare("INSERT INTO skill_facts (skill, state, source, question, created_at, updated_at) VALUES (?, 'asked', 'form', ?, ?, ?) ON CONFLICT(skill) DO NOTHING")
    .run(skill, question.slice(0, 300), t, t);
}

/** Forgets what you said: the résumé's dates count again. */
export const forgetSkill = (skill: string): boolean => db().prepare("DELETE FROM skill_facts WHERE skill = ?").run(skill).changes > 0;

const inClientWork = () => Boolean(currentTenant()?.workspace);

/** The dated roles on your résumé, or in this workspace's own profile. */
function myRoles(): Known["roles"] {
  if (inClientWork()) return rolesInText(getBusinessProfile().experience).map((r, i) => ({ id: `R${i + 1}`, ...r }));
  const p = getProfile();
  return rolesOf(loadResume(), p.resume_text || p.raw_text || "");
}

/** Everything the calculator goes by: from your profile and résumé, or from this workspace's own profile. */
export function known(): Known {
  const facts = listSkillFacts();
  const total = monthsSaid(getAnswers().years_experience, "years");
  if (inClientWork()) {
    const b = getBusinessProfile();
    const work = [...b.portfolio, ...b.caseStudies].map((x) => `${x.title} ${x.summary}`);
    return { roles: myRoles(), facts, total, text: [b.description, b.services.join(", "), b.skills.join(", "), b.experience, ...work].join("\n") };
  }
  const p = getProfile();
  const text = p.resume_text || p.raw_text || "";
  const resume = loadResume();
  return {
    roles: myRoles(),
    facts,
    total,
    text: [text, p.headline, p.proof_points, (p.analysis?.skills ?? []).join(", "), resume ? JSON.stringify([resume.skills, resume.projects, resume.summaries]) : ""].join("\n"),
  };
}

export const mySkills = (): SkillRow[] => skillMatrix(known());

/** Client work has a profile where the job search has a résumé: the same sentences, about that. */
export const aboutProfile = (s: string): string => s.replace(/\bon your résumé/g, "in your profile").replace(/\bOn your résumé/g, "In your profile").replace(/résumé/g, "profile");

/** Your experience in all, for a form (years as text, and the exact months): your own word, or what your roles' dates add up to when that's certain. Never an AI's reading. */
export function experienceInAll(): { years_experience: string; experience_total: string } {
  const said = getAnswers().years_experience.trim();
  if (said) return { years_experience: said, experience_total: String(monthsSaid(said, "years") ?? "") };
  const t = timeInAll(myRoles());
  return t.confidence === "high" ? { years_experience: inYears(t.months), experience_total: String(t.months) } : { years_experience: "", experience_total: "" };
}
const inYears = (months: number) => String(Math.floor((months / 12) * 10) / 10);

/** The same as a number (2.5; 0: none yet), for what's written in your name. Null when nothing certain is known. */
export function yearsInAll(): number | null {
  const months = experienceInAll().experience_total;
  return months === "" ? null : Number(inYears(Number(months)));
}

/** Your experience in all, in your own word; null: back to what the dates say. */
export const sayTotal = (months: number | null) => saveAnswers({ ...getAnswers(), years_experience: months === null ? "" : inYears(months) });

export interface TimeRow {
  skill: string;
  /** in words; null: nobody says */
  time: string | null;
  months: number | null;
  from: SkillRow["from"];
  why: string;
  parts: Pick<Part, "what" | "dates" | "via">[];
  basis: SkillRow["basis"];
  /** your own word differs from the dates: what they say */
  dates: string | null;
  check: string | null;
}

/** Your experience in all and with each skill, as the Profile page shows it. */
export function myTimes(): { total: { time: string | null; months: number | null; said: boolean; why: string }; skills: TimeRow[] } {
  const k = known();
  const say = inClientWork() ? aboutProfile : (s: string) => s;
  const all = timeInAll(k.roles);
  return {
    total:
      k.total !== null
        ? { time: inWords(k.total), months: k.total, said: true, why: all.months ? `Your own answer. The dates add up to ${inWords(all.months)}.` : "Your own answer." }
        : { time: all.months ? inWords(all.months) : null, months: all.months || null, said: false, why: all.months ? say(all.why) : `${inClientWork() ? "Your profile gives" : "Your résumé gives"} no dates to add up. Say it here yourself.` },
    skills: skillMatrix(k).map((r) => ({
      skill: r.skill,
      time: r.from === "none" ? "You don't have it" : r.months ? inWords(r.months) : null,
      months: r.months,
      from: r.from,
      why: say(r.why),
      parts: r.from === "resume" ? r.parts.slice(0, 8).map(({ what, dates, via }) => ({ what, dates, via })) : [],
      basis: r.basis,
      dates: r.from === "you" && r.resume && r.resume !== r.months ? inWords(r.resume) : null,
      check: r.check && say(r.check),
    })),
  };
}

/** The answer to "how many years…", with where it comes from; null when the question is about something else. */
export function timeFor(label: string, help: string | undefined, k: Known): { q: YearsQuestion; a: YearsAnswer | null } | null {
  const q = yearsQuestion(label, help);
  return q ? { q, a: answerYears(q, k) } : null;
}

/**
 * What you typed on a form for a "how many years" question becomes a fact about that skill, so the
 * next form gets it however it's worded. Only an exact time counts: "3-5 years" says too little.
 */
export function learnTime(question: string, value: string): boolean {
  const q = yearsQuestion(question);
  if (!q) return false;
  const months = monthsSaid(value, q.unit);
  if (q.about.kind === "total") {
    const a = getAnswers();
    if (months === null || q.counts.noInterns || a.years_experience.trim()) return false;
    sayTotal(months);
    return true;
  }
  if (q.about.kind !== "skills" || q.about.names.length !== 1) return false;
  const basis = q.counts.paid ? "work" : undefined;
  const [skill] = q.about.names;
  if (q.atLeast === null && months !== null) return Boolean(saySkill(skill, { months: months || null, basis, source: "form", question }));
  if (q.atLeast === 0 && knownSkill(skill) && /^no\b/i.test(value.trim())) return Boolean(saySkill(skill, { months: null, basis, source: "form", question }));
  return false;
}

/** What your answers rest on, as a short code: when it changes, answers written before are out of date. */
export function profileVersion(): string {
  const facts = listSkillFacts()
    .filter((f) => f.state !== "asked")
    .map((f) => [f.skill, f.state, f.months, f.basis])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const p = getProfile();
  const all = inClientWork() ? [getBusinessProfile(), getAnswers(), facts] : [p.name, p.location, p.headline, p.resume_text || p.raw_text, p.proof_points, p.github, p.website, p.linkedin_url, setting("resume_json"), getAnswers(), facts];
  return crypto.createHash("sha1").update(JSON.stringify(all)).digest("hex").slice(0, 12);
}

/** Was this written with what your profile says now? (Older rows have no code: then the dates decide.) */
export function isCurrent(row: { version: string | null; created_at: string } | null, version = profileVersion()): boolean {
  if (!row) return false;
  return row.version ? row.version === version : row.created_at >= (getProfile().updated_at ?? "");
}
