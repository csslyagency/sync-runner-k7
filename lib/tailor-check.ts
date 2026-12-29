import { z } from "zod";
import type { Resume } from "./resume";
import { skillsIn } from "./skills";

/**
 * What an AI may change in somebody's résumé, and the check of every change against what the résumé
 * says. The AI never writes a résumé: it answers with edits that name the lines they come from, by the
 * ids given here, and the page is built from the person's own data. Name, contact, employers, titles,
 * dates and education aren't in what it may change, so they can't come back different. A line that says
 * anything its own source doesn't is dropped, and the person's own line stays.
 */

export const EDITS = z.object({
  summary: z.object({ text: z.string(), evidence: z.array(z.string()) }),
  skills: z.array(z.object({ id: z.string(), items: z.array(z.string()) })),
  experience: z.array(z.object({ id: z.string(), bullets: z.array(z.object({ text: z.string(), from: z.array(z.string()) })) })),
  projects: z.array(z.object({ id: z.string(), text: z.string() })),
  matched: z.array(z.object({ need: z.string(), evidence: z.array(z.string()) })),
  missing: z.array(z.object({ need: z.string(), required: z.boolean() })),
});
export type Edits = z.infer<typeof EDITS>;

export interface Change {
  where: string;
  before: string;
  after: string;
}
export interface Checked {
  resume: Resume;
  changes: Change[];
  /** what the AI wrote that the résumé doesn't bear out: your own words were kept */
  kept: { where: string; wrote: string; why: string }[];
  matched: { need: string; evidence: string[] }[];
  missing: { need: string; required: boolean }[];
}

export const baseSummary = (r: Resume): string => r.summaries.fullstack ?? "";

/** The résumé as the AI is shown it: ids and working content, and nothing that says whose it is or where they worked. */
export function forModel(r: Resume): string {
  return JSON.stringify(
    {
      summary: { id: "s", text: baseSummary(r) },
      skills: r.skills.map((g, i) => ({ id: `g${i}`, label: g.label, items: g.items.map((text, k) => ({ id: `g${i}.${k}`, text })) })),
      experience: r.experience.map((e, i) => ({ id: `e${i}`, title: e.title, dates: e.dates, bullets: e.bullets.map((text, k) => ({ id: `e${i}.${k}`, text })) })),
      projects: r.projects.map((p, i) => ({ id: `p${i}`, title: p.title, text: p.text })),
      degrees: r.education.map((e) => e.degree).filter(Boolean),
    },
    null,
    1,
  );
}

/** Every id and the words behind it. */
export function wordsBehind(r: Resume): Map<string, string> {
  const m = new Map<string, string>([["s", baseSummary(r)]]);
  r.skills.forEach((g, i) => (m.set(`g${i}`, `${g.label}: ${g.items.join(", ")}`), g.items.forEach((t, k) => m.set(`g${i}.${k}`, t))));
  r.experience.forEach((e, i) => (m.set(`e${i}`, `${e.title}. ${e.bullets.join(" ")}`), e.bullets.forEach((t, k) => m.set(`e${i}.${k}`, t))));
  r.projects.forEach((p, i) => m.set(`p${i}`, `${p.title ?? ""} ${p.text}`.trim()));
  return m;
}

const NUMBER = /\d[\d,.]*\d|\d/g;
const NUMBER_WORDS = /\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|fifty|hundreds?|thousands?|millions?|billions?|dozens?|double[ds]?|tripled?|halved?|half|twice|multiple|numerous|several|many)\b/gi;
/** Words that claim standing or depth. They need the same word in the source. */
const CLAIMS = /\b(?:led|lead(?:s|ing|er|ership)?|manag(?:e[ds]?|er|ing|ement)|mentor(?:ed|ing|s)?|architect(?:ed|ing|ure|s)?|spearhead(?:ed|ing)?|head(?:ed|ing)|direct(?:ed|ing)|own(?:ed|er|ership|ing)|founded|founder|expert(?:ise|s)?|specialist|speciali[sz](?:ed|es|ing)|senior|principal|staff|award(?:s|ed|-winning)?|certified|certification|extensive|proven|deep|advanced|master(?:y|ed)?|seasoned|professional(?:ly)?|enterprise|large-scale|world-class|years?|months?|decade)\b/gi;
/** Plain working words a rewording needs; they claim nothing a line of work didn't. */
const PLAIN = new Set(
  "the and for with from into onto that this these those their them they its his her your our who whom which where when while over under across within through between about after before during using used use uses via per each all any both more most other such than then also not only are was were been being has have had having can could will would may might did does done made make making build built building builds develop developed developing develops deliver delivered delivering create created creating implement implemented implementing write wrote written writing work worked working works ship shipped shipping add added adding improve improved improving support supported supporting maintain maintained maintaining including include includes included based focused focus end web app apps application applications software engineer engineering developer development product products project projects feature features user users team teams system systems code experience experienced new full stack".split(" "),
);
const stem = (w: string) => {
  const plain = w.toLowerCase().replace(/['’]s$/, "");
  const short = plain.replace(/(?:ations?|ings?|ed|es|ly|s|e)$/, "");
  return short.length < 3 ? plain : short; // "led" isn't "l"
};
const contentWords = (t: string) => (t.toLowerCase().match(/[\p{L}][\p{L}\p{N}+#./-]{2,}/gu) ?? []).flatMap((w) => w.replace(/[./-]+$/, "").split(/[/-]/)).filter((w) => w.length > 2 && !PLAIN.has(w));
const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

/** Why `text` says something `source` doesn't, or null. `post`: the listing, whose words may not slip in as claims. */
export function goesBeyond(text: string, source: string, post: string): string | null {
  const has = source.toLowerCase();
  const digits = new Set((source.match(NUMBER) ?? []).map((n) => n.replace(/,/g, "")));
  const number = (text.match(NUMBER) ?? []).find((n) => !digits.has(n.replace(/,/g, "")));
  if (number) return `the number ${number} isn't in your own line`;
  const count = (text.match(NUMBER_WORDS) ?? []).find((w) => !has.includes(w.toLowerCase()));
  if (count) return `“${count}” isn't in your own line`;
  const skills = new Set(skillsIn(source));
  const skill = skillsIn(text).find((s) => !skills.has(s));
  if (skill) return `${skill} isn't in your own line`;
  const claim = (text.match(CLAIMS) ?? []).find((w) => !new RegExp(`\\b${stem(w)}`, "i").test(source));
  if (claim) return `“${claim}” claims more than your own line`;
  // a name (a tool, a company, an acronym) that isn't at the start of a sentence
  const names = [...text.matchAll(/(?<![.!?]\s|^|•\s)(?<!\p{L})(\p{Lu}[\p{L}\p{N}+#.]*|\p{L}+[\p{Lu}\d][\p{L}\p{N}]*)/gu)].map((m) => m[1].replace(/\.$/, ""));
  const name = names.find((n) => n.length > 1 && !has.includes(n.toLowerCase()));
  if (name) return `“${name}” isn't in your own line`;
  const mine = new Set(contentWords(source).map(stem));
  const novel = [...new Set(contentWords(text))].filter((w) => !mine.has(stem(w)));
  const theirs = new Set(contentWords(post).map(stem));
  const taken = novel.find((w) => theirs.has(stem(w)));
  if (taken) return `“${taken}” comes from the listing, not from you`;
  if (novel.length > 2 && novel.length > contentWords(text).length * 0.3) return `it adds ${novel.slice(0, 3).map((w) => `“${w}”`).join(", ")}`;
  return null;
}

/** The person's résumé with the changes that hold, and an account of all of them. Throws when the answer isn't about this résumé. */
export function applyEdits(base: Resume, edits: Edits, post: string): Checked {
  const words = wordsBehind(base);
  const all = [...words.values()].join("\n");
  const resume = structuredClone(base);
  const changes: Change[] = [];
  const kept: Checked["kept"] = [];
  const index = (id: string, letter: string, size: number): number => {
    const n = new RegExp(`^${letter}(\\d+)$`).exec(id);
    return n && Number(n[1]) < size ? Number(n[1]) : -1;
  };
  for (const e of edits.experience) if (index(e.id, "e", base.experience.length) < 0) throw new Error("The answer names a job that isn't on this résumé.");

  // the summary may draw on everything you have
  const was = baseSummary(base);
  const summary = edits.summary.text.trim();
  if (was && summary && !same(summary, was)) {
    const why = summary.length > Math.max(420, was.length * 1.5) ? "it's much longer than yours" : goesBeyond(summary, all, post);
    if (why) kept.push({ where: "Summary", wrote: summary, why });
    else {
      resume.summaries = Object.fromEntries(Object.keys(resume.summaries).map((k) => [k, summary])) as unknown as Resume["summaries"];
      changes.push({ where: "Summary", before: was, after: summary });
    }
  }

  // skills: another order, never another skill
  const groups = [...new Set(edits.skills.map((g) => index(g.id, "g", base.skills.length)).filter((i) => i >= 0))];
  const order = [...groups, ...base.skills.map((_, i) => i).filter((i) => !groups.includes(i))];
  resume.skills = order.map((i) => {
    const g = base.skills[i];
    const named = edits.skills.find((x) => x.id === `g${i}`)?.items ?? [];
    const first = [...new Set(named.map((id) => (id.startsWith(`g${i}.`) ? Number(id.slice(`g${i}.`.length)) : -1)).filter((k) => Number.isInteger(k) && k >= 0 && k < g.items.length))];
    return { ...g, items: [...first, ...g.items.map((_, k) => k).filter((k) => !first.includes(k))].map((k) => g.items[k]) };
  });
  const said = (list: Resume["skills"]) => list.map((g) => `${g.label}: ${g.items.join(", ")}`).join("; ");
  if (said(resume.skills) !== said(base.skills)) changes.push({ where: "Skills, reordered", before: said(base.skills), after: said(resume.skills) });

  // each job keeps its place, title and dates; its lines are its own
  base.experience.forEach((e, i) => {
    const mine = edits.experience.find((x) => x.id === `e${i}`);
    if (!mine) return;
    const where = `${e.title}, ${e.org}`;
    const used = new Set<number>();
    const lines: string[] = [];
    for (const b of mine.bullets) {
      const from = [...new Set(b.from.map((id) => (id.startsWith(`e${i}.`) ? Number(id.slice(`e${i}.`.length)) : -1)))];
      const text = b.text.trim();
      if (!from.length || from.some((k) => !Number.isInteger(k) || k < 0 || k >= e.bullets.length)) {
        kept.push({ where, wrote: text, why: "it isn't tied to a line of this job" });
        continue;
      }
      const fresh = from.filter((k) => !used.has(k));
      if (!fresh.length) continue;
      const source = from.map((k) => e.bullets[k]).join(" ");
      const why = same(text, source) ? null : !text ? "it's empty" : text.length > source.length * 1.4 + 20 ? "it's much longer than your own line" : goesBeyond(text, source, post);
      if (why || from.length !== fresh.length) {
        if (why) kept.push({ where, wrote: text, why });
        lines.push(...fresh.map((k) => e.bullets[k]));
      } else {
        lines.push(text);
        if (!same(text, source)) changes.push({ where, before: source, after: text });
      }
      fresh.forEach((k) => used.add(k));
    }
    // a line it left out comes last: nothing you did disappears because an AI didn't mention it
    const rest = e.bullets.filter((_, k) => !used.has(k));
    resume.experience[i] = { ...e, bullets: [...lines, ...rest] };
    if (lines.length && lines[0] !== e.bullets[0] && !changes.some((c) => c.where === where)) changes.push({ where: `${where}: lines reordered`, before: e.bullets[0], after: lines[0] });
  });

  const firstProjects = [...new Set(edits.projects.map((p) => index(p.id, "p", base.projects.length)).filter((i) => i >= 0))];
  resume.projects = [...firstProjects, ...base.projects.map((_, i) => i).filter((i) => !firstProjects.includes(i))].map((i) => {
    const p = base.projects[i];
    const text = edits.projects.find((x) => x.id === `p${i}`)?.text.trim() ?? "";
    if (!text || same(text, p.text)) return p;
    const where = p.title ? `Project: ${p.title}` : "Project";
    const why = text.length > p.text.length * 1.4 + 20 ? "it's much longer than your own line" : goesBeyond(text, `${p.title ?? ""} ${p.text}`, post);
    if (why) {
      kept.push({ where, wrote: text, why });
      return p;
    }
    changes.push({ where, before: p.text, after: text });
    return { ...p, text };
  });

  const matched = edits.matched.map((m) => ({ need: m.need.slice(0, 120), evidence: [...new Set(m.evidence)].flatMap((id) => (words.has(id) ? [words.get(id)!] : [])).slice(0, 3) })).filter((m) => m.evidence.length);
  // what your own words name isn't missing, whatever the answer says
  const have = new Set(skillsIn(all));
  const missing = edits.missing.map((m) => ({ need: m.need.slice(0, 120), required: m.required })).filter((m) => !skillsIn(m.need).length || skillsIn(m.need).some((s) => !have.has(s)));
  return { resume, changes, kept, matched: matched.slice(0, 20), missing: missing.slice(0, 20) };
}

// ---------------------------------------------------------------- a résumé that's only a PDF

export const PARTS_OF = z.object({
  headline: z.string(),
  summary: z.string(),
  skills: z.array(z.object({ label: z.string(), items: z.array(z.string()) })),
  experience: z.array(z.object({ org: z.string(), title: z.string(), dates: z.string(), where: z.string(), bullets: z.array(z.string()) })),
  projects: z.array(z.object({ title: z.string(), text: z.string() })),
  education: z.array(z.object({ school: z.string(), degree: z.string(), dates: z.string() })),
  other: z.array(z.object({ title: z.string(), lines: z.array(z.string()) })),
});
export type PartsOf = z.infer<typeof PARTS_OF>;

const REACH = /[\w.+-]+@[\w-]+\.[\w.]+|(?:https?:\/\/|www\.)\S+|\b(?:linkedin|github)\.com\/\S*|(?<!\d)\+?\d[\d ().-]{7,}\d(?!\d)/gi;
/** The top of a résumé: whose it is and how to reach them. It stays here; only the rest is ever shown to an AI. */
export function splitTop(text: string): { name: string; contact: string[]; rest: string } {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const name = lines[0] ?? "";
  const contact: string[] = [];
  const rest = lines.slice(1).filter((l, i) => {
    if (i < 8 && new RegExp(REACH.source, "i").test(l)) return contact.push(l) < 0;
    return true;
  });
  const own = name.length > 2 ? new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi") : null;
  const hide = (l: string) => (own ? l.replace(own, "[name]") : l).replace(REACH, (m) => (/^\+?[\d ().-]+$/.test(m) && /(?:19|20)\d\d/.test(m) ? m : "[link]"));
  return { name, contact, rest: rest.map(hide).join("\n") };
}

const HEADING = /^\W*(?:professional |work |technical |key |core |career |relevant )?(?:summary|profile|about(?: me)?|objective|skills?|experience|employment(?: history)?|history|projects?(?: (?:and|&) achievements)?|achievements|education|qualifications|certifications?|languages|awards)\W*$/i;
const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
/** The parts the AI sorted a PDF's text into, when every word of them is in it and next to nothing of it was left out; else why not. */
export function resumeFrom(parts: PartsOf, top: { name: string; contact: string[]; rest: string }): Resume | string {
  const whole = bare(top.rest);
  const pieces = [
    parts.headline, parts.summary, ...parts.skills.flatMap((g) => [g.label, ...g.items]), ...parts.experience.flatMap((e) => [e.org, e.title, e.dates, e.where, ...e.bullets]),
    ...parts.projects.flatMap((p) => [p.title, p.text]), ...parts.education.flatMap((e) => [e.school, e.degree, e.dates]), ...parts.other.flatMap((o) => [o.title, ...o.lines]),
  ].filter((p) => bare(p));
  const strange = pieces.find((p) => !whole.includes(bare(p)));
  if (strange) return `“${strange.slice(0, 60)}” isn't in it as written`;
  // headings of sections and hidden links are nobody's work
  const counted = bare(top.rest.split("\n").filter((l) => !HEADING.test(l)).join("\n").replace(/\[(?:link|name)\]/g, ""));
  if (pieces.reduce((n, p) => n + bare(p).length, 0) < counted.length * 0.9) return "part of it couldn't be sorted";
  if (!parts.experience.length && !parts.projects.length) return "no work or projects were found in it";
  const one = (v: string) => ({ fullstack: v, ai: v, frontend: v, backend: v });
  return {
    name: top.name, headlines: one(parts.headline), summaries: one(parts.summary), contact: top.contact.map((text) => ({ text })), links: [],
    skills: parts.skills, experience: parts.experience, projects: parts.projects.map((p) => ({ title: p.title || null, link: null, text: p.text })),
    education: parts.education, other: parts.other,
  };
}
