import { yearsRead, type YearsRead } from "../freelance/facts";
import { skillsIn } from "../skills";
import { mustHave } from "./must";
import { typesSaid, type JobType } from "../wishes";
import { workOf, type Work } from "./fields";
import { industriesIn, type Industry } from "./industries";
import { openOf, type OpenTo } from "./open";

/**
 * What a listing says about itself, read once for everybody: its profession, who may take it, the
 * skills, years and kind of employment it asks for. Nothing in it depends on who is looking, so the
 * job catalogue keeps it beside the listing and every account gets it with the job; how it suits one
 * person is worked out from it (lib/relevance/judge.ts), without opening the listing's text again.
 */

/** Bump when any of the rules read here change: every listing is then read again, once. */
export const READING = 6;

export const LEVELS = { intern: "Internship", junior: "Junior", mid: "Mid-level", senior: "Senior", lead: "Lead or staff", head: "Head or director" } as const;
export type Level = keyof typeof LEVELS;
export const isLevel = (x: unknown): x is Level => typeof x === "string" && Object.hasOwn(LEVELS, x);

export interface Reading {
  work: Work;
  open: OpenTo;
  /** known skills it names */
  skills: string[];
  /** years of experience it requires at least */
  years: number | null;
  /** the most it names beside that ("3 to 5 years", "up to 2 years") */
  yearsTo: number | null;
  /** more years it would like, without requiring them */
  yearsSoft: number | null;
  level: Level | null;
  /** full-time, contract…: every kind it offers; empty when it doesn't say */
  kinds: JobType[];
  /** words that show a recruiter or a staffing firm between you and the employer */
  middleman: string;
  industries: Industry[];
  /** the one skill it says somebody must have, when it has a line for that (must.ts) */
  must?: string;
}

export interface ReadPost {
  title: string;
  text: string;
  location: string;
  remote?: string | null;
  places?: string[];
  client?: string;
  employment?: string;
  tags?: string[];
  /** the job search's own column: "3+ years", "Any (new grads ok)" */
  experience?: string | null;
}

/** The level a title names, the highest first ("Senior lead engineer" leads). */
export function levelIn(title: string): Level | null {
  const t = title.toLowerCase();
  // French: "Stage - Software Engineer", "Stagiaire développeur", "Alternance"; "Stage manager" and "early-stage" are something else
  if (/^\W*stage\b(?=\s*[-–:(]|\s+(?:en|de|d['’]|pfe|ing[ée]nieur|d[ée]veloppeu))|\b(?:stagiaires?|alternance|alternante?s?)\b/.test(t)) return "intern";
  if (/\b(?:intern(?:ship)?s?|working student|werkstudent\w*|co-?op|trainee|apprentice\w*)\b/.test(t)) return "intern";
  if (/\b(?:chief|c[etpi]o|vp|vice president|head|director)\b/.test(t)) return "head";
  if (/\b(?:staff|principal|distinguished|lead|(?:engineering|development|team|software|technical) manager|manager,? (?:software|engineering|development)|architect)\b/.test(t)) return "lead";
  if (/\b(?:senior|sr\.?|snr|experienced)(?![\w])/.test(t)) return "senior";
  if (/\b(?:junior|jr\.?|entry[- ]level|new grad(?:uate)?s?|graduate|fresher|associate)(?![\w])/.test(t)) return "junior";
  if (/\b(?:mid(?:[- ]level|[- ]senior)?|intermediate|regular|(?:engineer|developer|sde|swe)[ -]*(?:ii|2))\b/.test(t)) return "mid";
  return null;
}

/** The board's own field first; what the words say beside it is kept only as a wish. Never from the title's level. */
function yearsAsked(p: ReadPost): YearsRead {
  const col = p.experience ?? "";
  // "Senior engineer (C++) 5-10 years": what the title itself says counts before a number further down
  const named = /(?<![\d.])(\d{1,2})\s*(?:(?:-|–|to)\s*(\d{1,2})\s*\+?|\+)\s*(?:years?|yrs?)\b/i.exec(p.title);
  if (named && Number(named[1]) <= 25) return { years: Number(named[1]), to: Number(named[2]) > Number(named[1]) ? Number(named[2]) : null, soft: null };
  if (/any|new grad/i.test(col)) return { years: 0, to: null, soft: null };
  const m = /(\d{1,2})(?:\s*(?:-|–|to)\s*(\d{1,2}))?\s*\+?/.exec(col);
  if (!m) return yearsRead(`${p.title}\n${p.text}`);
  const years = Number(m[1]);
  return { years, to: m[2] && Number(m[2]) > years ? Number(m[2]) : null, soft: null };
}

const MIDDLEMAN = /\b(?:our client\b|on behalf of (?:a|our|the) client|recruit(?:ment|ing) (?:agency|firm|partner)|staffing (?:agency|firm|company)|talent (?:agency|partner)|we place\b|placement fee|for a client\b|(?:one of )?our (?:clients|partner companies) (?:is|are) (?:looking|hiring|seeking))/i;

export function readPost(p: ReadPost): Reading {
  const text = p.text ?? "";
  const all = `${p.title}\n${text}`;
  const asked = yearsAsked(p);
  const must = mustHave(text);
  return {
    work: workOf({ title: p.title, text, tags: p.tags, client: p.client }),
    open: openOf(p),
    skills: skillsIn(p.tags?.length ? `${all}\n${p.tags.join(", ")}` : all),
    years: asked.years,
    yearsTo: asked.to,
    yearsSoft: asked.soft,
    level: levelIn(p.title),
    kinds: [...typesSaid(`${p.title}${p.employment ? ` (${p.employment})` : ""}`, text)],
    middleman: MIDDLEMAN.exec(text)?.[0].slice(0, 60) ?? "",
    industries: industriesIn(p.title, text),
    ...(must && { must }),
  };
}

// ---------------------------------------------------------------- kept with the listing, small

/** Without what's empty: most of a reading is "it doesn't say". */
function lean(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(lean);
  if (x && typeof x === "object")
    return Object.fromEntries(
      Object.entries(x)
        .filter(([, v]) => v !== null && v !== "" && v !== false && !(Array.isArray(v) && !v.length))
        .map(([k, v]) => [k, lean(v)]),
    );
  return x;
}
export const packReading = (r: Reading): string => JSON.stringify(lean({ ...r, work: { ...r.work, roles: r.work.roles.length > 1 ? r.work.roles : [] } }));

const NO_WORK: Work = { field: "operations", areas: [], roles: [], sure: 0, said: "", by: "nothing", training: false, builds: 0, thin: false };
const NO_OPEN: OpenTo = { mode: null, anywhere: false, only: [], onlySaid: "", except: [], town: "", townIn: [], doubt: null, homeToo: "", permit: null, permitIn: [], citizens: false, visa: null, moving: false, zone: null, who: null, tags: [], said: {} };

export function unpackReading(json: string | null | undefined): Reading | null {
  if (!json) return null;
  try {
    const r = JSON.parse(json) as Partial<Reading>;
    if (!r.work || !r.open) return null;
    const work = { ...NO_WORK, ...r.work };
    work.roles = (work.roles.length ? work.roles : [{ field: work.field, areas: work.areas }]).map((x) => ({ field: x.field, areas: x.areas ?? [] }));
    const open = { ...NO_OPEN, ...r.open };
    if (open.zone) open.zone = { ...open.zone, overlap: open.zone.overlap ?? null };
    return { work, open, skills: r.skills ?? [], years: r.years ?? null, yearsTo: r.yearsTo ?? null, yearsSoft: r.yearsSoft ?? null, level: r.level ?? null, kinds: r.kinds ?? [], middleman: r.middleman ?? "", industries: r.industries ?? [] };
  } catch {
    return null;
  }
}
