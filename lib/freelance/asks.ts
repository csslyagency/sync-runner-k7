import type { BusinessProfile } from "./profile";

/**
 * What a post asks people to put in their application. Some of it a profile can answer (a portfolio
 * link, a rate); the rest only the person can (a video, answers to its questions, a word in the
 * subject line). Anything of the second kind is left for you, whatever the automation is set to.
 */

export interface Have {
  /** a CV or another file goes along with it */
  file: boolean;
  links: boolean;
  rate: boolean;
  start: boolean;
}

export const haveFrom = (p: BusinessProfile, file: boolean): Have => ({
  file,
  links: Boolean(p.website || p.github || p.linkedin || p.portfolio.some((x) => x.url) || p.caseStudies.some((x) => x.url)),
  rate: Boolean(p.hourlyRate),
  start: Boolean(p.availability),
});

/** The sentence is about what to send, not about the work itself. */
const SENDS = /\b(?:apply|applying|application|send|e-?mail|include|including|attach|share|provide|submit|tell (?:us|me)|let (?:us|me) know|answer|reply|respond|reach out|dm|message (?:us|me)|with (?:your|a|some|links?)|please)\b/i;

const ASKS: [RegExp, string, (h: Have) => boolean][] = [
  [/\b(?:cvs?|r[ée]sum[ée]s?)\b/i, "a CV", (h) => h.file],
  [/\b(?:portfolios?|(?:work )?samples?|examples? of|(?:previous|past|recent|relevant) (?:work|projects?)|case stud(?:y|ies)|github|dribbble|behance)\b/i, "links to your work", (h) => h.links || h.file],
  [/\b(?:rates?|quot(?:e|es|ation)|pric(?:e|es|ing)|estimate|budget|salary expectations?|compensation expectations?)\b/i, "your rate or a quote", (h) => h.rate],
  [/\b(?:availab(?:le|ility)|start date|when you can start|notice period)\b/i, "when you can start", (h) => h.start],
  [/\b(?:videos?|loom|voice (?:note|message)|recording)\b/i, "a video or recording", () => false],
  [/\banswers? (?:to )?(?:the|these|this|our|all|following)\b|\bquestions? (?:below|above)\b|\bscreening questions?\b/i, "answers to its questions", () => false],
  [/\bsubject(?: line)?\b/i, "something in the subject line", () => false],
  [/\breferences?\b/i, "references", () => false],
  [/\b(?:test|sample|trial) (?:task|project|assignment|translation|article)\b|\bcoding (?:test|challenge)\b/i, "a test task", () => false],
  [/\b(?:passport|id card|government id|ssn|social security|bank (?:account|details)|tax id)\b/i, "identity or bank details", () => false],
  [/\b(?:nda|terms|agreement|contract) (?:signed|attached)\b|\bsign (?:the|an?|our) (?:nda|agreement|contract)\b/i, "a signature", () => false],
];

/** What it asks for that these don't cover: in words, each once. */
export function asksBeyond(text: string, have: Have): string[] {
  const out = new Set<string>();
  for (const raw of text.slice(0, 8000).split(/(?<=[.!?])\s+|\n+/)) {
    const s = raw.slice(0, 300);
    if (!SENDS.test(s)) continue;
    for (const [re, name, met] of ASKS) if (!met(have) && re.test(s)) out.add(name);
  }
  return [...out];
}
