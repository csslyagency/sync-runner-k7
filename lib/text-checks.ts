/**
 * What to look at before a text goes out under someone's name: figures, links and skills that nothing
 * backs up, claims about people you know or have spoken to, promises you never made, a job post
 * copied back at its author, and notes that were left in it. Rules only, so the same text always gets
 * the same answer. For a text you send yourself they're a warning; one of them is enough to keep a
 * text from ever going by itself. Used by the job search's emails (lib/evidence.ts) and by client
 * work's applications and proposals (lib/freelance/proposals.ts).
 */

// ---------------------------------------------------------------- figures

const WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, fifty: 50 };
const WORD = Object.keys(WORDS).join("|");
const TIMES: Record<string, number> = { k: 1e3, m: 1e6, mn: 1e6, million: 1e6, bn: 1e9, billion: 1e9, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, crore: 1e7, crores: 1e7, cr: 1e7 };
const UNIT =
  "years?|yrs?|months?|weeks?|days?|hours?|hrs?|minutes?|mins?|projects?|clients?|customers?|users?|apps?|sites?|websites?|products?|people|engineers|developers|teams?|companies|startups|countries|usd|eur|gbp|inr|dollars?|euros?|pounds?|rupees|lpa|per hour|an hour|/h(?:ou)?r";
/** A number as people write it, with what stands before and after it. Not one inside a name (k8s, GPT-4, S3). */
const FIGURE = new RegExp(
  `(?<![\\p{L}\\p{N}_.,:/-])(?:(?:[$€£₹]|US\\$|Rs\\.?)\\s?)?(\\d{1,3}(?:,\\d{2,3}){1,4}|\\d{1,12})(\\.\\d{1,3})?(?:\\s?(k|mn?|bn|million|billion|lakhs?|lacs?|crores?|cr|%|percent|x|ms|[mgt]b|rps|fps|\\+)(?![\\p{L}\\p{N}]))?(?![\\p{L}\\p{N}]|[:/]\\d)(?:\\s?\\+)?(?:[\\s-]{0,2}(${UNIT})(?![\\p{L}\\p{N}]))?`,
  "giu",
);
const IN_WORDS = new RegExp(`(?<![\\p{L}\\p{N}])(${WORD})[\\s-]+(?:or more |plus |full |solid )?(${UNIT})(?![\\p{L}\\p{N}])`, "giu");
/** Any number in what's known, however it's written: more is let through than flagged wrongly. */
const KNOWN = /(\d[\d,]{0,15}(?:\.\d{1,3})?)\s?(k|mn?|bn|million|billion|lakhs?|lacs?|crores?|cr)?(?![\p{L}])/giu;
/** A version, not a claim: "React 18", "Python 3.12". */
const VERSION = /(?:^|[^\p{L}])(?:react|next(?:\.js)?|node(?:\.js)?|angular|vue|java|php|python|rails|ruby|laravel|django|ios|android|swift|kotlin|postgres(?:ql)?|mysql|es|html|css|tailwind(?: css)?|typescript|\.net|go|claude(?: \w+)?|gemini|gpt|llama|v|version)[\s-]?$/iu;
const MONEY = /[$€£₹]|\brs\b|usd|eur|gbp|inr|dollar|euro|pound|rupee|lpa|lakh|lac\b|crore|\bcr\b|per hour|an hour|\/h/i;
const num = (s: string) => Number(s.replace(/,/g, ""));

const ANY_WORD = new RegExp(`(?<![\\p{L}])(${WORD})(?![\\p{L}])`, "giu");

/** The numbers in what's known: all of them, the ones said as a percentage, and the ones said of years. */
function knownNumbers(sources: string): { all: Set<number>; percent: Set<number>; years: Set<number> } {
  const out = { all: new Set<number>(), percent: new Set<number>(), years: new Set<number>() };
  const add = (n: number, end: number) => {
    out.all.add(n);
    const next = sources.slice(end, end + 28);
    if (/^\s?(?:%|per ?cent)/i.test(next)) out.percent.add(n);
    if (/^(?:\s?\+|\s(?:or more|plus|full))?[\s-]{0,2}(?:years?|yrs?)\b/i.test(next)) out.years.add(n);
  };
  for (const m of sources.matchAll(KNOWN)) {
    const n = num(m[1].replace(/,+$/, ""));
    if (!Number.isFinite(n)) continue;
    add(n, m.index + m[1].length);
    const times = TIMES[(m[2] ?? "").toLowerCase()];
    if (times) out.all.add(n * times);
  }
  for (const m of sources.matchAll(ANY_WORD)) add(WORDS[m[1].toLowerCase()], m.index + m[1].length);
  return out;
}

/**
 * Figures in the text that appear in neither the profile nor the post: years, amounts, percentages,
 * counts. Numbers are compared by what they're worth, so "1.2k" is backed by "1,200", and "40" isn't
 * backed by "1400". A percentage needs a percentage behind it, and years need years. Ordinary small
 * ones (a 15-minute call, 2 weeks) are left alone.
 */
export function unbackedFigures(body: string, sources: string): string[] {
  const known = knownNumbers(sources);
  const thisYear = new Date().getUTCFullYear();
  const out: string[] = [];
  for (const m of body.matchAll(FIGURE)) {
    const n = num(`${m[1]}${m[2] ?? ""}`);
    const said = m[0].trim();
    const suffix = (m[3] ?? "").toLowerCase();
    const unit = (m[4] ?? "").toLowerCase();
    const percent = suffix === "%" || suffix === "percent";
    const years = /^(years?|yrs?)$/.test(unit);
    const strong = MONEY.test(said) || percent || suffix === "x" || Boolean(TIMES[suffix]) || years;
    if (n <= 3 && !strong) continue; // "2 weeks", "1 call", "3 steps": ordinary
    if (/^min/.test(unit) && n <= 60) continue; // "a 15-minute call"
    if (!strong && !unit && VERSION.test(body.slice(Math.max(0, m.index - 14), m.index))) continue;
    if (Number.isInteger(n) && (n === thisYear || n === thisYear + 1) && !suffix && !unit) continue; // "in January 2027"
    const behind = percent ? known.percent : years ? known.years : known.all;
    if (!behind.has(n) && !behind.has(n * (TIMES[suffix] ?? 1))) out.push(said);
  }
  for (const m of body.matchAll(IN_WORDS)) {
    const n = WORDS[m[1].toLowerCase()];
    const years = /^(years?|yrs?)$/i.test(m[2]);
    if (/^(min|day|week|month|hour|hr)/i.test(m[2]) || (n <= 3 && !years)) continue;
    if (!(years ? known.years : known.all).has(n)) out.push(m[0].trim());
  }
  return [...new Set(out)].slice(0, 8);
}

// ---------------------------------------------------------------- links and addresses

const LINK = /(?:https?:\/\/|www\.)[^\s<>()"']{3,200}|(?<![\p{L}\p{N}@._-])[a-z0-9][a-z0-9-]{0,62}(?:\.[a-z0-9-]{1,40}){0,3}\.(?:com|org|net|io|dev|ai|co|app|me|in|uk|de|eu|studio|agency|design|tech|xyz|site|info|biz|link|page|cloud|sh|gg|ly|to)(?:\/[^\s<>()"']{0,160})?(?![\p{L}\p{N}])/giu;
const ADDRESS = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}][\p{L}\p{N}._%+-]{0,63}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,5}/giu;
/** Names with a dot in them that aren't addresses of anything. */
const NOT_A_LINK = /^(?:node|next|vue|nuxt|express|react|three|d3|chart|socket|ember|backbone|asp|e|i|vs|p)\.(?:js|net|io|e|g|s)$/i;
const bare = (s: string) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[.,;:!?/]+$/, "");

/** Links and addresses in the text that aren't in the profile. `post`: they're from the post, which may have planted them. */
export function strangeLinks(body: string, profile: string, post: string): { link: string; post: boolean }[] {
  const mine = profile.toLowerCase();
  const theirs = post.toLowerCase();
  const seen = new Map<string, { link: string; post: boolean }>();
  for (const m of [...(body.match(ADDRESS) ?? []), ...(body.match(LINK) ?? [])]) {
    const key = bare(m);
    if (!key || seen.has(key) || NOT_A_LINK.test(key) || mine.includes(key)) continue;
    seen.set(key, { link: m.replace(/[.,;:!?]+$/, ""), post: theirs.includes(key) });
  }
  return [...seen.values()].slice(0, 6);
}

// ---------------------------------------------------------------- notes, skills

const NOTE = /\[(?:ADD|TODO|YOUR|INSERT|NAME|COMPANY|CLIENT|LINK|X)\b[^\]\n]{0,300}\]?|\{\{[^}\n]{0,80}\}\}|<(?:your|insert|add|name|link)[^>\n]{0,80}>|\blorem ipsum\b/i;
/** A note to yourself, or a gap that was never filled in. */
export const leftNote = (text: string): string | null => NOTE.exec(text)?.[0].slice(0, 160) ?? null;

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** "I haven't used Go yet": plainly said, so there's nothing to check. */
const SAID_PLAINLY = /\b(?:haven't|have not|hasn't|don't have|do not have|didn't|never|not yet|new to (?:me|us)|no (?:production |commercial |real )?experience|less familiar|not familiar|yet to|still learning|learning|pick(?:ing)? (?:it |that |them )?up|ramp(?:ing)? up|instead of|rather than)\b/i;
const FIRST_PERSON = /\b(?:I|I'm|I've|I'd|I'll|me|my|mine|we|we're|we've|we'd|we'll|our|us)\b/i;
/** Where a sentence turns from them to you: "You run on Go, and what I'd bring is payments". */
const TURN = /(?:;\s?|\s[–—-]\s|,?\s(?:and|but|while|so|yet)\s)(?=(?:what |where )?(?:I|we|my|our|you|your|they|their|the)\b)/i;
/** "… and I know it well": that part speaks of what came before it, so the two belong together. */
const OF_THAT = /\b(?:know|knows?|knew|use|used|using|worked (?:with|on|in)|work (?:with|in)|built (?:with|on|in)|comfortable (?:with|in)|familiar with|experienced? (?:with|in)|skilled in|good (?:at|with)) (?:it|them|both|all|that|those|these)\b/i;

/** A text's sentences, cut again where the subject changes. */
function clauses(text: string): string[] {
  const out: string[] = [];
  for (const s of text.split(/(?<=[.!?])\s+|\n+/)) {
    const parts = s.split(TURN);
    for (const [i, p] of parts.entries()) out.push(i > 0 && OF_THAT.test(p) ? `${parts[i - 1]} ${p}` : p);
  }
  return out;
}

/**
 * Skills the post asks for, that aren't in the profile, and that the text claims all the same. One
 * said to be missing ("I haven't used Go yet"), or that's only about them ("you run on Go"), is fine.
 */
export function unbackedSkills(body: string, missing: (string | { name: string; re: RegExp })[]): string[] {
  const claims = clauses(body).filter((s) => FIRST_PERSON.test(s) && !SAID_PLAINLY.test(s));
  const out: string[] = [];
  for (const m of missing) {
    const name = typeof m === "string" ? m : m.name;
    if (name.length < 2 || /\d+\+? years?/.test(name)) continue;
    const re = typeof m === "string" ? new RegExp(`(?<![\\p{L}\\p{N}])${escaped(m)}(?![\\p{L}\\p{N}])`, "iu") : m.re;
    if (claims.some((s) => re.test(s))) out.push(name);
  }
  return out.slice(0, 5);
}

const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DAYS = "mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|satur|sun";
const STARTS = new RegExp(
  `\\b(?:can|could|able to|ready to|available to|free to) (?:start|join|begin)(?: \\w+){0,3}? (?:immediately|right away|straight away|today|tomorrow|now|asap|within (?:an?|one|two|three|four|\\d+)|in (?:an?|one|two|three|four|\\d+|${MONTHS})|(?:from|on|by|after) (?:the )?(?:next|\\d|${MONTHS}|(?:${DAYS})day)|next (?:week|month)|this (?:week|month))\\b|\\bavailable (?:immediately|right away|from (?:next|${MONTHS}|\\d))|\\bimmediate (?:joiner|start)\\b|\\bnotice period\\b`,
  "i",
);
/** It says when you could start. */
export const saysWhen = (body: string): string | null => STARTS.exec(body)?.[0] ?? null;

// ---------------------------------------------------------------- people you know, promises, copying

const KNOWS_THEM = [
  /\b(?:was |been |got |were )?referred (?:to you |here |me )?by\b/i,
  /\b(?:suggested|recommended|told me|mentioned|advised) (?:that )?(?:I |me |to )(?:should |could )?(?:reach out|get in touch|contact|write to|talk to|speak to|apply|connect)\b/i,
  /\b(?:our|a) mutual (?:friend|contact|connection|acquaintance)\b/i,
  /\b(?:when|since|as|after) we (?:met|spoke|talked|chatted|discussed|worked together)\b/i,
  /\bit was (?:so |really |very )?(?:great|good|nice|lovely|a pleasure) (?:to )?(?:meet|speak|talk|chat)/i,
  /\b(?:great|good|nice|lovely) (?:meeting|speaking (?:to|with)|talking (?:to|with)|chatting with) you\b/i,
  /\b(?:thanks?|thank you) for (?:the|your) (?:call|chat|time (?:today|yesterday|last week)|conversation|meeting|interview)\b/i,
  /\bas (?:we )?(?:discussed|promised)\b/i,
];
const PROMISES = [
  /\bmoney[- ]back\b/i,
  /\b(?:I|we)(?:'ll| will| can)? guarantee\b|\bguaranteed (?:results?|ranking|satisfaction|outcome|delivery date)|\bsatisfaction guaranteed\b/i,
  /\bunlimited (?:revisions?|changes|edits|support)\b/i,
  /\b(?:I|we)(?:'ll|'d| will| would| can| could|'m happy to|'re happy to| am happy to| are happy to)\b[^.!?\n]{0,80}\b(?:for free|free of charge|at no (?:extra |additional )?(?:cost|charge)|without charge)\b/i,
  /\b(?:a|one|first|some) free (?:sample|mock-?up|prototype|audit|consultation|trial week|trial task|test task|week)\b/i,
  /\bavailable (?:24\/7|round the clock|around the clock|day and night)\b|\b(?:24\/7|round-the-clock) (?:support|availability)\b/i,
];

const firstOf = (text: string, all: RegExp[], sources: string): string | null => {
  for (const re of all) {
    const hit = re.exec(text)?.[0];
    if (hit && !sources.includes(hit.toLowerCase())) return hit;
  }
  return null;
};

/** It says someone sent you, or that you've met or spoken before, and nothing says so. */
export const claimsToKnow = (body: string, sources: string): string | null => firstOf(body, KNOWS_THEM, sources.toLowerCase());

/** It promises something that isn't in your profile: free work, guarantees, being there day and night. */
export const promisesMore = (body: string, sources: string): string | null => firstOf(body, PROMISES, sources.toLowerCase());

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const RUN = 14;
/** The start of a passage of the post that the text repeats word for word (14 words or more in a row). */
export function copiedFrom(body: string, post: string): string | null {
  const theirs = words(post.slice(0, 20_000));
  const mine = words(body);
  if (theirs.length < RUN || mine.length < RUN) return null;
  const runs = new Set<string>();
  for (let i = 0; i + RUN <= theirs.length; i++) runs.add(theirs.slice(i, i + RUN).join(" "));
  for (let i = 0; i + RUN <= mine.length; i++) if (runs.has(mine.slice(i, i + RUN).join(" "))) return mine.slice(i, i + 8).join(" ");
  return null;
}

// ---------------------------------------------------------------- all of it

/** Figures nothing backs up, as one sentence for a list of things to check. */
export const aboutFigures = (figures: string[]): string => `It says ${figures.map((f) => `“${f}”`).join(", ")}, which ${figures.length === 1 ? "is" : "are"} in neither your profile nor the post.`;

export interface Backing {
  /** what's true about you: the profile, and what goes with it */
  profile: string;
  /** what you're answering: their post, and who they are */
  post: string;
  /** what the post asks for that your profile doesn't have */
  missing: (string | { name: string; re: RegExp })[];
  /** your profile says when you can start */
  starts: boolean;
}

/** All of it, as sentences. Figures are kept apart (they have their own line on the page). */
export function textChecks(t: { subject: string; body: string }, k: Backing): string[] {
  const all = `${t.subject}\n${t.body}`;
  const out: string[] = [];
  const note = leftNote(all);
  if (note) out.push(`There's a note left in it: ${note}`);
  for (const l of strangeLinks(all, k.profile, k.post)) out.push(l.post ? `It has a link from the post: ${l.link}. Keep it only if it belongs there.` : `It has a link that's in neither your profile nor the post: ${l.link}`);
  const skills = unbackedSkills(all, k.missing);
  if (skills.length) out.push(`It names ${skills.join(", ")} as yours: the post asks for that and your profile doesn't have it.`);
  const when = k.starts ? null : saysWhen(all);
  if (when) out.push(`It says when you could start (“${when}”), and your profile doesn't.`);
  const knows = claimsToKnow(all, k.profile);
  if (knows) out.push(`It sounds as if someone sent you or you've spoken before (“${knows}”). Nothing here says so.`);
  const promise = promisesMore(all, `${k.profile}\n${k.post}`);
  if (promise) out.push(`It promises something your profile doesn't: “${promise}”.`);
  const copied = copiedFrom(t.body, k.post);
  if (copied) out.push(`It repeats a passage of their post word for word (“${copied} …”).`);
  return out;
}

// ---------------------------------------------------------------- a waiting email's note

/** Starts a draft's note when something in it isn't backed up. An email with this note is never approved by itself. */
export const CHECK_FIRST = "Check this first:";
export const checkNote = (concerns: string[]): string | null => (concerns.length ? `${CHECK_FIRST} ${concerns.join(" ")}`.slice(0, 900) : null);
export const needsCheck = (error: string | null | undefined): boolean => Boolean(error?.startsWith(CHECK_FIRST));
