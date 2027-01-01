import { skillsIn } from "../skills";
import { hasWord } from "../text";

/**
 * "Must have skills : Node.js Good to have skills : NA Minimum 3 year(s) of experience…": some very large
 * employers give thousands of openings one title ("Custom Software Engineer") and say only there which job
 * each of them is. Only this labelled form counts; a list of wishes in sentences is no single must-have.
 */
const LABEL = /\bmust[- ]have skills?\s*:\s*([\s\S]{2,90}?)\s*(?:[.;|]\s*)?(?:good[- ]to[- ]have skills?\b|minimum \d+)/i;

/** What the listing says somebody must have, in its own words; "" when it has no such line. */
export function mustHave(text: string): string {
  const said = (LABEL.exec(text.slice(0, 4000))?.[1] ?? "").replace(/\s*\(programming language\)/i, "").replace(/\s+/g, " ").trim();
  return /^(?:n\/?a|nil|none|nothing|-+)$/i.test(said) ? "" : said.slice(0, 60).trim();
}

/** The title with the must-have beside it, so two different jobs aren't called the same. */
export function titled(title: string, text: string): string {
  const must = mustHave(text);
  return must && !title.toLowerCase().includes(must.toLowerCase()) ? `${title} (${must})` : title;
}

/** "Full Stack Development", "Web Application Engineering": what a developer does, no skill of its own. */
const GENERAL = /^(?:(?:full[- ]?stack|front[- ]?end|back[- ]?end|web|software|applications?|custom|modern|cloud[- ]native|responsive|user interface|ui|rest(?:ful)?|apis?|and|development|developer|engineering|engineer|design|programming)[\s/&,-]*)+$/i;

/** Is the must-have something they never named? Nobody without any skills in their profile is held to it. */
export function lacksMust(must: string, skills: ReadonlySet<string>, own: readonly string[]): boolean {
  if (!must || (!skills.size && !own.length)) return false;
  const named = skillsIn(must);
  if (named.some((s) => skills.has(s)) || own.some((w) => hasWord(must, w))) return false;
  return named.length > 0 || !GENERAL.test(must);
}
