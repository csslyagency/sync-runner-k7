import { asRole } from "../freelance/as-role";
import { PROJECT_PRESETS, roleFor, titleFit } from "../roles";
import { namesSkill, skillCalled } from "../skills";
import { FIELDS, NEAR, sayWork, titleRole, type Area, type Field, type Role, type Work } from "./fields";

/**
 * What somebody works as, and whether a listing's work is that. It comes from what they said (their
 * field, the titles and projects they look for). Until they have, it's software work: ColdDoor finds
 * software jobs, contracts and projects unless somebody chooses another profession themselves. (Until
 * 25 Dec 2026 nothing was ruled out for whoever hadn't said, so their lists were full of everybody's work.)
 */

export type MatchMode = "strict" | "balanced" | "broad";
export const MATCH_MODES: Record<MatchMode, { label: string; says: string }> = {
  strict: { label: "Strict", says: "Only work of your own kind: your field, and the corners of it your titles name." },
  balanced: { label: "Balanced", says: "Also the closely related corners of your field, such as testing or data engineering for a developer." },
  broad: { label: "Broad", says: "Also the fields next to yours. What you leave out, and places closed to you, stay out." },
};
export const isMatchMode = (x: unknown): x is MatchMode => typeof x === "string" && Object.hasOwn(MATCH_MODES, x);

export interface Aim {
  /** where it comes from: "usual" means they haven't said and their profile doesn't tell, so it's software work */
  from: "chosen" | "titles" | "profile" | "usual";
  primary: Field | null;
  /** every field they want: the primary one, those of their titles, and any they added */
  fields: Field[];
  /** …of which they switched on themselves */
  also: Field[];
  /** the corners of software work that are theirs, with the ones right next to them */
  areas: Area[];
  titles: string[];
  projects: string[];
  mode: MatchMode;
  /** AI-training work for people who code, when they said they want it */
  training: boolean;
  /** what they build with, by their profile: a title that names one is close to theirs also when it's another corner */
  skills: string[];
}

/** A corner of software work and what naturally goes with it: a full-stack developer does frontend work. */
const WITH: Record<Area, Area[]> = {
  general: ["general", "fullstack", "frontend", "backend", "ai", "platform", "solutions"],
  fullstack: ["fullstack", "frontend", "backend", "general", "web"],
  frontend: ["frontend", "fullstack", "general", "web"],
  backend: ["backend", "fullstack", "general", "platform"],
  ai: ["ai", "general"],
  platform: ["platform", "backend", "general", "devops"],
  solutions: ["solutions", "general"],
  web: ["web", "frontend", "fullstack", "general"],
  mobile: ["mobile", "general"],
  devops: ["devops", "platform"],
  data_eng: ["data_eng", "platform"],
  qa: ["qa"],
  security: ["security"],
  embedded: ["embedded"],
  game: ["game"],
  enterprise: ["enterprise"],
  blockchain: ["blockchain", "backend"],
  lead: ["lead", "general"],
};
/** Corners that aren't building software by themselves: somebody who wants them names them. */
const BESIDE = new Set<Area>(["qa", "lead"]);
/** Corners that make a role somebody else's even when it also names yours ("Full-stack engineer, Salesforce"). */
const APART = new Set<Area>(["mobile", "devops", "data_eng", "qa", "security", "embedded", "game", "enterprise", "blockchain", "lead", "web"]);

/** What a project preset is, as work: they're all things somebody who builds software is asked for. */
const PROJECT_AREAS: Record<string, Area[]> = {
  "paid-project": ["general", "fullstack", "frontend", "backend", "ai", "web", "platform"],
  mvp: ["fullstack", "general", "frontend", "backend"],
  "website-saas": ["web", "fullstack", "frontend", "general"],
  chatbot: ["ai", "general"],
  "ai-automation": ["ai", "general"],
  dashboard: ["fullstack", "frontend", "general"],
  "app-development": ["mobile", "general"],
  subcontracting: ["general", "fullstack", "frontend", "backend", "ai", "web", "platform"],
};

/** Skills that tell which corners somebody works in, when they named no titles. */
const SKILL_AREAS: [Area, RegExp][] = [
  ["frontend", /^(?:react|next\.js|vue|angular|svelte|javascript|typescript|html|css|tailwind css|redux)$/i],
  ["backend", /^(?:node\.js|express|nestjs|python|django|fastapi|flask|java|spring boot|go|php|laravel|ruby|ruby on rails|c#|\.net|scala|kotlin|rust|graphql|rest apis|postgresql|mongodb|mysql|microservices)$/i],
  ["ai", /^(?:llms|rag|langchain|openai api|claude api|prompt engineering|machine learning|deep learning|nlp|pytorch|tensorflow)$/i],
  ["mobile", /^(?:react native|flutter|swift|ios development|android development|kotlin|dart)$/i],
  ["devops", /^(?:kubernetes|terraform|ansible|jenkins)$/i],
  ["web", /^(?:wordpress|shopify)$/i],
  ["enterprise", /^(?:salesforce|sap)$/i],
  ["data_eng", /^(?:spark|airflow|snowflake|data engineering)$/i],
];
/** Languages and frameworks: "Node.js Engineer" is close to somebody who has Node.js, whatever corner their titles name. */
const BUILT_WITH = SKILL_AREAS.filter(([x]) => x === "frontend" || x === "backend").map(([, re]) => re);
/** …and those that say another field altogether. */
const SKILL_FIELDS: [Field, RegExp][] = [
  ["design", /^(?:figma|photoshop|illustrator|ui\/ux design)$/i],
  ["data", /^(?:tableau|power bi|data analysis|excel)$/i],
  ["marketing", /^(?:seo|google ads|meta ads|google analytics|email marketing|social media marketing|hubspot)$/i],
  ["writing", /^(?:content writing)$/i],
  ["sales", /^(?:sales)$/i],
  ["support", /^(?:customer support)$/i],
  ["people", /^(?:recruitment)$/i],
  ["finance", /^(?:accounting)$/i],
  ["product", /^(?:project management|product management|agile|jira)$/i],
  ["engineering", /^(?:autocad)$/i],
];

export interface AimFrom {
  mode?: MatchMode;
  /** the field they chose themselves; "" when they didn't */
  field?: Field | "";
  also?: Field[];
  titles: string[];
  related?: string[];
  projects?: string[];
  /** what their own profile says of them, for when they named nothing: titles held or offered, and skills */
  held?: string[];
  skills?: string[];
}

export function aimOf(a: AimFrom): Aim {
  const mode = a.mode ?? "strict";
  const also = a.also ?? [];
  const projects = a.projects ?? [];
  const titles = [...new Set([...a.titles, ...(a.related ?? [])])];
  const read = (names: string[]): Role[] => names.map((t) => titleRole(t) ?? titleRole(asRole(t))).filter((r): r is Role => r !== null);
  let roles = read(titles);
  let from: Aim["from"] = a.field ? "chosen" : roles.length || projects.length ? "titles" : "usual";
  let areas = [...roles.flatMap((r) => r.areas.flatMap((x) => WITH[x])), ...projects.flatMap((p) => PROJECT_AREAS[p] ?? [])];
  let fields: Field[] = [...new Set([...roles.map((r) => r.field), ...(projects.length ? (["software"] as Field[]) : [])])];
  if (!fields.length || (a.field === "software" && !areas.length)) {
    // nothing looked for yet: what they have done, then what they know
    roles = read(a.held ?? []);
    const skills = (a.skills ?? []).map((s) => skillCalled(s) ?? s);
    const bySkill = SKILL_AREAS.filter(([, re]) => skills.some((s) => re.test(s))).map(([x]) => x);
    const others = SKILL_FIELDS.map(([f, re]) => ({ f, n: skills.filter((s) => re.test(s)).length })).sort((x, y) => y.n - x.n)[0];
    const held = roles.map((r) => r.field);
    const most = held.length ? [...new Set(held)].sort((x, y) => held.filter((f) => f === y).length - held.filter((f) => f === x).length)[0] : bySkill.length >= 2 ? ("software" as Field) : others?.n >= 2 ? others.f : bySkill.length ? "software" : others?.n ? others.f : null;
    // a profile that speaks of another profession isn't a wish for it: that takes their own word
    if (!a.field) {
      fields = ["software"];
      if (most === "software") from = "profile";
    }
    if ((a.field || most) === "software") areas = [...roles.flatMap((r) => r.areas), ...bySkill].flatMap((x) => WITH[x]);
  }
  const primary = a.field || (fields.length ? [...fields].sort((x, y) => read(titles).filter((r) => r.field === y).length - read(titles).filter((r) => r.field === x).length)[0] : null);
  const all = [...new Set([...(primary ? [primary] : []), ...fields, ...also])];
  return { from, primary, also, fields: all, areas: [...new Set(all.includes("software") && !areas.length ? WITH.general : areas)], titles, projects, mode, training: also.includes("ai_training") || primary === "ai_training", skills: [...new Set((a.skills ?? []).map((s) => skillCalled(s) ?? s))].filter((s) => BUILT_WITH.some((re) => re.test(s))) };
}

export interface Suits {
  can: "yes" | "check" | "no";
  /** how close to what they look for, 0 to 1 */
  part: number;
  /** the title or project it answers to, as they named it */
  name: string | null;
  how: "same" | "close" | "related" | "near" | "unclear" | "other";
  why: string;
  /** what kind of reason that is (lib/relevance/judge.ts, REASONS) */
  code: "profession" | "corner" | "training" | "unclear";
}

/** "…, and you look for design": what it's measured by. */
const against = (aim: Aim): string => (aim.from === "usual" ? ", not software work" : `, and you look for ${looksFor(aim)}`);
const looksFor = (aim: Aim): string => {
  const all = aim.fields.slice(0, 3).map((field) => sayWork({ field, areas: [] }));
  return all.length > 1 ? `${all.slice(0, -1).join(", ")} or ${all.at(-1)}` : (all[0] ?? "another kind of work");
};

/** Is this listing's work theirs? Another profession is "no" whatever else speaks for it. */
export function suits(post: { title: string; text?: string }, work: Work, aim: Aim): Suits {
  const named = aim.titles.length || aim.projects.length ? roleFor(post.title, post.text ?? "", aim.titles, aim.projects) : null;
  const software = aim.fields.includes("software");
  const wants = new Set(aim.areas);
  const quote = work.said ? ` (“${work.said}”)` : "";

  // paid to teach an AI: nothing is built, so only for whoever asked for it (a tick in Preferences)
  if (work.field === "ai_training" && !aim.fields.includes("ai_training")) return { can: "no", part: 0, name: null, how: "other", why: `It's AI training or data labelling work${quote}${against(aim)}.`, code: "training" };

  // nothing says what the work is
  if (work.sure < 0.5) {
    if (software && work.field === "software") return { can: "check", part: 0.45, name: null, how: "unclear", why: "It doesn't say which roles are open: look at the post.", code: "unclear" };
    if (software && work.builds < 3 && !work.thin) return { can: "no", part: 0, name: null, how: "other", why: "Nothing in it says it's software work.", code: "profession" };
    if (named && named.how !== "text") return { can: "yes", part: named.how === "same" ? 0.95 : 0.8, name: named.name, how: named.how, why: "", code: "unclear" };
    return { can: "check", part: 0.35, name: named?.name ?? null, how: "unclear", why: "It isn't clear what kind of work it is.", code: "unclear" };
  }

  let best: Suits = { can: "no", part: 0, name: null, how: "other", why: `It's ${sayWork(work)}${quote}${against(aim)}.`, code: "profession" };
  let nearer = false; // another corner of their own field says more than another field does
  const better = (x: Omit<Suits, "code"> & { code?: Suits["code"] }) => {
    const s: Suits = { code: "corner", ...x };
    const rank = { no: 0, check: 1, yes: 2 };
    if (rank[s.can] > rank[best.can] || (rank[s.can] === rank[best.can] && (s.part > best.part || (s.can === "no" && !nearer)))) best = s;
    if (s.can === "no") nearer = true;
  };
  for (const r of work.roles.length ? work.roles : [work]) {
    if (!aim.fields.includes(r.field)) {
      // one of their own titles names it all the same ("Physiotherapist", "Arabic translator")
      const own = named && named.how === "same" && aim.titles.includes(named.name) && titleRole(named.name)?.field === r.field;
      if (own) better({ can: "yes", part: 1, name: named.name, how: "same", why: "" });
      else if (aim.mode === "broad" && NEAR[aim.primary!].includes(r.field)) better({ can: "yes", part: 0.35, name: null, how: "near", why: `${FIELDS[r.field]} is next to what you do.` });
      continue;
    }
    if (r.field !== "software") {
      // another kind of design or teaching than the titles name is still their field, a little further off
      const fit = aim.titles.map((t) => titleFit(post.title, t));
      const same = fit.includes("same");
      if (same || fit.includes("close")) better({ can: "yes", part: same ? 1 : 0.85, name: named?.name ?? null, how: same ? "same" : "close", why: "" });
      // one odd title among a software person's ("Product designer") doesn't open the whole of that field: a look first, never by itself
      else if (aim.primary === "software" && !aim.also.includes(r.field)) better({ can: "check", part: 0.4, name: null, how: "near", why: `It's ${sayWork(r)}${quote}, and you look for software work first.` });
      else better({ can: "yes", part: aim.titles.length ? 0.6 : 0.75, name: null, how: "related", why: "" });
      continue;
    }
    const mine = r.areas.filter((x) => wants.has(x));
    const apart = r.areas.filter((x) => APART.has(x) && !wants.has(x));
    if (mine.length && !apart.length) better({ can: "yes", part: named?.how === "same" ? 1 : named?.how === "close" ? 0.88 : 0.8, name: named?.name ?? null, how: named?.how === "same" ? "same" : "close", why: "" });
    else if (mine.length) better({ can: "yes", part: named?.how === "same" ? 0.8 : 0.62, name: named?.name ?? null, how: "related", why: "" });
    else if (aim.mode === "strict" && !apart.length && aim.skills.some((x) => namesSkill(post.title, x))) better({ can: "yes", part: 0.6, name: aim.skills.find((x) => namesSkill(post.title, x))!, how: "related", why: "" });
    // strict holds to the corners their titles name; whoever named none looks for all software work, their own corners first
    else if (aim.mode === "strict" && (aim.titles.length || aim.projects.length || r.areas.includes("lead") || r.areas.every((x) => BESIDE.has(x)))) better({ can: "no", part: 0, name: null, how: "other", why: `It's ${sayWork(r)}${quote}: another corner of software than you look for.` });
    else better({ can: "yes", part: 0.5, name: null, how: "related", why: "" });
  }
  // told from the text alone, or from a category: worth a look before anything is written
  if (best.can === "yes" && work.sure < 0.65 && best.how !== "same") return { ...best, can: "check", part: Math.min(best.part, 0.55), why: "It isn't clear from the title what kind of work it is.", code: "unclear" };
  return best;
}

export const projectNamed = (id: string): string => PROJECT_PRESETS.find((p) => p.id === id)?.label ?? id;
