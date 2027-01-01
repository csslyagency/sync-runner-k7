/**
 * What to look at before a text goes out under someone's name: figures, links and skills that nothing
 * backs up, claims about people you know or have spoken to, promises you never made, a job post
 * copied back at its author, and notes that were left in it. Rules only, so the same text always gets
 * the same answer. For a text you send yourself they're a warning; one of them is enough to keep a
 * text from ever going by itself. Used by the job search's emails (lib/evidence.ts) and by client
 * work's applications and proposals (lib/freelance/proposals.ts).
 */
import { countryCode, placesIn } from "./places";
import { builtOn, isField, namesSkill, skillsSaid } from "./skills";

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

/** After a number: it's one of years. */
const OF_YEARS = /^(?:\s?\+|\s(?:or more|plus|full|solid))?[\s-]{0,2}(?:years?|yrs?)\b/i;

/** Every number of years in a text: what it's worth, how it's said, and where. */
function yearsIn(text: string): { n: number; said: string; at: number }[] {
  const out: { n: number; said: string; at: number }[] = [];
  const add = (figure: string, n: number, at: number) => {
    const unit = OF_YEARS.exec(text.slice(at + figure.length, at + figure.length + 28));
    if (unit && Number.isFinite(n)) out.push({ n, said: figure + unit[0], at });
  };
  for (const m of text.matchAll(KNOWN)) add(m[1], num(m[1].replace(/,+$/, "")), m.index);
  for (const m of text.matchAll(ANY_WORD)) add(m[1], WORDS[m[1].toLowerCase()], m.index);
  return out;
}

const UNDER = /\b(?:(?:just|a little|slightly) under|under|almost|nearly|close to|less than)\s$/i;
const OVER = /\b(?:(?:just|a little|slightly) over|over|more than)\s$/i;
const ABOUT = /\b(?:about|around|roughly|some)\s$/i;
/** "Almost two years" is true of 1.8, "about three" of 2.9, "over three" of 3.4. */
function roundedYears(n: number, before: string, known: Iterable<number>): boolean {
  const [low, high] = UNDER.test(before) ? [0.5, 0] : OVER.test(before) ? [0, 0.99] : ABOUT.test(before) ? [0.5, 0.5] : [0, 0];
  return [...known].some((y) => y >= n - low && y <= n + high);
}
const justBefore = (text: string, at: number) => text.slice(Math.max(0, at - 24), at);

/** The numbers in what's known: all of them, the ones said as a percentage, and the ones said of years. */
function knownNumbers(sources: string): { all: Set<number>; percent: Set<number>; years: Set<number> } {
  const out = { all: new Set<number>(), percent: new Set<number>(), years: new Set(yearsIn(sources).map((y) => y.n)) };
  const add = (n: number, end: number) => {
    out.all.add(n);
    if (/^\s?(?:%|per ?cent)/i.test(sources.slice(end, end + 28))) out.percent.add(n);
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
    if (!behind.has(n) && !behind.has(n * (TIMES[suffix] ?? 1)) && !(years && roundedYears(n, justBefore(body, m.index), known.years))) out.push(said);
  }
  for (const m of body.matchAll(IN_WORDS)) {
    const n = WORDS[m[1].toLowerCase()];
    const years = /^(years?|yrs?)$/i.test(m[2]);
    if (/^(min|day|week|month|hour|hr)/i.test(m[2]) || (n <= 3 && !years)) continue;
    if (!(years ? roundedYears(n, justBefore(body, m.index), known.years) : known.all.has(n))) out.push(m[0].trim());
  }
  return [...new Set(out)].slice(0, 8);
}

/** A text without the numbers of years above `most`: for what an AI made of a resume, when it's known how long somebody has worked. */
export function yearsUpTo(text: string, most: number): string {
  let out = text;
  for (const y of yearsIn(text).sort((a, b) => b.at - a.at)) if (y.n > most) out = `${out.slice(0, y.at)}some years${out.slice(y.at + y.said.length)}`;
  return out;
}

const ME = /\b(?:I|me|my|mine|we|our|ours|us)\b/gi;
const POST = "post|posting|ad|advert|listing|description|brief";
/** "you ask", "they've built": not "you'd get", which is about what they'd have in you. */
const THEY = `(?:you|they)(?:['’](?:ve|re))?\\s(?!(?:for|with|in|on|at|over|since|and|or|to|about|by|through|will|would|can|could|might|may|should|get|getting|gain)\\b)[a-z]+`;
/** They're the ones it's said of: "you ask for", "the role needs", "I saw", "your (5 years)". Not "your stack" in what you did with it. */
const THEM = new RegExp(
  [
    `\\b${THEY}`,
    `\\b(?:your|their)\\s*$`,
    `\\b(?:your|the|this|that) (?:${POST}|role|job|position|project|team|company)(?:['’]s| (?:asks?|says?|wants?|needs?|requires?|mentions?|lists?|calls?|has|have|is|was))\\b`,
    `\\b(?:asks for|asking for|calls for|looking for|requires|wants|needs|says|mentions|lists)\\b`,
    `\\bI(?:['’]ve| have)? (?:saw|see|seen|noticed|read|know|understand|realise|realize)\\b`,
    `\\bcongrat\\w*\\b`,
  ].join("|"),
  "gi",
);
/** "The 5+ years requirement", "5+ years is what you ask for", "Having worked at Acme, you know …": said right after it. */
const ASKED = new RegExp(`^[^,.;:]{0,40}\\b(?:requirements?|required|asked|minimum|bar|you(?:['’]re)? (?:ask|want|need|require|list|mention|look|expect)\\w*|in (?:your|the|this) (?:${POST}))\\b|^[^.;]{0,60}?,\\s${THEY}`, "i");

/** A thing is said of whoever comes last before it. With nobody before it it's yours ("Full-stack developer, 5 years of React."), unless it's what they ask for. */
function ofYours(part: string, y: { at: number; said: string }): boolean {
  const before = part.slice(0, y.at);
  const last = (re: RegExp) => Math.max(-1, ...[...before.matchAll(re)].map((m) => m.index));
  const me = last(ME);
  const them = last(THEM);
  return me < 0 && them < 0 ? !ASKED.test(part.slice(y.at + y.said.length)) : me > them;
}

/**
 * Years it gives you that are only in the post: "5+ years" asked for, and "I have 5 years" written.
 * The number is known, so it doesn't count as made up; whose it is makes the difference. More than
 * your profile says is what's looked for: "5+ years" is true of somebody with six.
 */
export function borrowedYears(body: string, profile: string, post: string): string[] {
  const asked = new Set(yearsIn(post).map((y) => y.n));
  const mine = yearsIn(profile).map((y) => y.n);
  const most = Math.max(0, ...mine);
  const out = clauses(body).flatMap((part) =>
    yearsIn(part)
      .filter((y) => y.n > most && asked.has(y.n) && ofYours(part, y) && !roundedYears(y.n, justBefore(part, y.at), mine))
      .map((y) => y.said),
  );
  return [...new Set(out)].slice(0, 3);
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
const SAID_PLAINLY = /\b(?:haven't|have not|hasn't|don't have|do not have|didn't|never|not yet|new(?:er)? to (?:me|us)|no (?:production |commercial |real )?experience|less familiar|not familiar|yet to|still learning|(?<!(?:machine|deep|reinforcement|e)[\s-])learning(?! (?:platform|system|management|app|product|tool)s?\b)|pick(?:ing)? (?:it |that |them )?up|ramp(?:ing)? up|instead of|rather than)\b/i;
/** "I'd love to help with your move to AWS": what you'd like isn't what you've done, unless it's with something of your own. */
const WISH = /\b(?:love|like|enjoy|glad|happy|keen|curious|excited|interested|eager|hop(?:e|ing)|want|looking forward|help(?:ing)?|learn)\b(?![^.;]*\b(?:I|we|my|our)\b)/i;
/** "React or WordPress, not Webflow". */
const DENIED = /\b(?:not|no|nor|never|without)\s(?:(?:in|with|on|used|touched|an?|any|much|real)\s)*$/i;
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

/** Named here as something you know, going by what comes right before it. */
const claimed = (part: string, at: number): boolean => at >= 0 && !WISH.test(part.slice(0, at)) && !DENIED.test(part.slice(0, at));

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
    if (claims.some((s) => claimed(s, s.search(re)))) out.push(name);
  }
  return out.slice(0, 5);
}

const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DAYS = "mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|satur|sun";
const STARTS = new RegExp(
  `\\b(?:can|could|able to|ready to|available to|free to) (?:start|join|begin)(?: \\w+){0,3}? (?:immediately|right away|straight away|today|tomorrow|now|asap|within (?:an?|one|two|three|four|\\d+)|in (?:an?|one|two|three|four|\\d+|${MONTHS})|(?:from|on|by|after) (?:the )?(?:next|\\d|${MONTHS}|(?:${DAYS})day)|next (?:week|month|${MONTHS}|(?:${DAYS})day)|this (?:week|month|(?:${DAYS})day)|(?:${DAYS})day)\\b|\\bavailable (?:immediately|right away|from (?:next|${MONTHS}|\\d))|\\bimmediate (?:joiner|start)\\b|\\bnotice period\\b`,
  "i",
);
/** It says when you could start. */
export const saysWhen = (body: string): string | null => STARTS.exec(body)?.[0] ?? null;

// ---------------------------------------------------------------- what's said about you

/** The part speaks of them: what it counts may well be theirs. */
const THEIRS = /\b(?:you|your|yours|you['’](?:re|ve|d|ll)|their|they)\b/i;
/** Something counted, said to be the writer's own: "my platform serves…", "I've built … for". */
const MINE = /\b(?:my|our)\s(?:[\w-]+\s){0,3}?(?:platform|app|apps|product|site|website|service|system|tool|api|software|project|code|work|startup|company|team|dashboard|store|shop|library|package)\b|\b(?:I|we)(?:['’]ve| have)?\s(?:\w+ly\s)?(?:built|scaled|served|shipped|handled|ran|run|grew|launched|designed|developed|created|maintained|wrote|processed|supported|managed|led|delivered|made)\b/i;
/**
 * A figure of theirs said as yours: "my platform serves 2 million patients", where the post says that
 * of itself and the profile has no such number. Small numbers are left alone, as everywhere here.
 */
export function borrowedFigures(body: string, profile: string, post: string): string[] {
  const [mine, theirs] = [knownNumbers(profile).all, knownNumbers(post).all];
  const out: string[] = [];
  for (const part of clauses(body)) {
    if (!MINE.test(part) || THEIRS.test(part) || WISH.test(part) || SAID_PLAINLY.test(part)) continue;
    for (const m of part.matchAll(KNOWN)) {
      const n = num(m[1].replace(/,+$/, "")) * (TIMES[(m[2] ?? "").toLowerCase()] ?? 1);
      if (!Number.isFinite(n) || n < 20 || (n >= 1900 && n <= 2100 && !m[2]) || VERSION.test(part.slice(0, m.index)) || mine.has(n) || !theirs.has(n)) continue;
      out.push(part.slice(m.index).match(/^\S+(?:\s\S+){0,2}/)![0].replace(/[\s.,;:]+$/, ""));
    }
  }
  return [...new Set(out)].slice(0, 5);
}

const NAME = "((?!I\\b)[A-Z][\\w&.'’-]*(?:\\s(?!I\\b)[A-Z][\\w&.'’-]*){0,3})";
const TONGUE =
  "(?:hindi|urdu|bengali|tamil|telugu|marathi|gujarati|punjabi|kannada|malayalam|german|french|spanish|portuguese|italian|dutch|arabic|mandarin|chinese|cantonese|japanese|korean|russian|ukrainian|polish|turkish|swedish|danish|norwegian|finnish|czech|slovak|greek|hebrew|hungarian|romanian|bulgarian|croatian|serbian|persian|farsi|vietnamese|thai|indonesian|malay|tagalog|swahili)";
const SPEAKS = new RegExp(
  `\\b(?:fluent(?:ly)?|native|bilingual|speaks?|proficient|conversational)\\b(?:\\s(?:in|and|both|some|good|business|english)|,)*\\s${TONGUE}\\b(?:(?:,\\s?|\\s(?:and|or|&)\\s)(?:\\w+\\s)?${TONGUE}\\b)*|\\b${TONGUE}\\b (?:speaker|is (?:fluent|native|good|strong|my))`,
  "i",
);
const BACHELOR = "bachelor|\\bb\\.?\\s?tech\\b|\\bb\\.?sc\\b|\\bb\\.?eng?\\b|\\bb\\.?s\\.? in\\b|\\bbca\\b|\\bb\\.?com\\b";
const MASTER = "\\bmaster['’]?s\\b|\\bmaster of\\b|\\bm\\.?\\s?tech\\b|\\bm\\.?sc\\b|\\bm\\.?eng\\b|\\bm\\.?s\\.? in\\b|\\bmba\\b|\\bmca\\b";
const DOCTOR = "\\bph\\.?\\s?d\\b|\\bdoctorate\\b";
/** First words that name nothing by themselves: "New York", "The Browser Company". */
const NO_NAME = /^(?:the|new|san|los|las|saint|st|fort|port|north|south|east|west|great|royal|first|united|bank|university|institute)$/i;
const joined = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** What a text says about you that only your profile can back up: the words themselves, or null when it doesn't say it, or your profile does too. */
type Claim = (part: string, profile: string) => { said: string; at: number } | null;
const hit = (m: RegExpExecArray | null) => (m ? { said: m[0], at: m.index } : null);
/** Said in the text, and nothing of the kind on the profile. */
const unless = (says: string | RegExp, backs: string | RegExp): Claim => {
  const [said, known] = [new RegExp(says, "i"), new RegExp(backs, "i")];
  return (part, profile) => (known.test(profile) ? null : hit(said.exec(part)));
};
/** A name in the text that isn't on the profile. */
const named = (says: RegExp, also: (name: string, profile: string) => boolean = () => false): Claim => {
  return (part, profile) => {
    const m = says.exec(part);
    if (!m) return null;
    const first = m[1].split(/[\s-]/)[0];
    const known = joined(profile);
    const there = known.includes(joined(m[1])) || (first.length > 2 && !NO_NAME.test(first) && known.includes(joined(first)));
    return there || also(m[1], profile) ? null : hit(m);
  };
};

const MANY: Record<string, number> = { dozens: 24, hundreds: 100, thousands: 1000, "tens of thousands": 10_000, "hundreds of thousands": 100_000, millions: 1e6, "tens of millions": 1e7, "hundreds of millions": 1e8, billions: 1e9 };
const OF_MANY = new RegExp(`\\b(${Object.keys(MANY).sort((a, b) => b.length - a.length).join("|")}) of (?:\\w+ ){0,3}?(?:users?|customers?|clients?|people|downloads?|visitors?|patients?|students?|companies|businesses|stores?|orders?|requests?|transactions?|stars|subscribers?|members?|developers?|teams?|records?|installs?)\\b`, "i");
/** "2025" is when, not how many. */
const A_YEAR = /(?<![\d,.])(?:19|20)\d\d(?![\d,+]|\s?(?:k\b|m\b|users?|customers?|clients?|people|requests?|orders?|downloads?|stars))/gi;
/** "Thousands of users": true only when the profile says so, or has a number that large. */
const ofMany: Claim = (part, profile) => {
  const m = OF_MANY.exec(part);
  if (!m || THEIRS.test(part)) return null;
  const size = MANY[m[1].toLowerCase()];
  return new RegExp(`\\b${m[1]}\\b`, "i").test(profile) || [...knownNumbers(profile.replace(A_YEAR, " ")).all].some((n) => n >= size) ? null : hit(m);
};

const CLAIMS: Claim[] = [
  // what you studied, and papers that prove something
  unless(DOCTOR, DOCTOR),
  unless(MASTER, `${MASTER}|${DOCTOR}`),
  unless(`${BACHELOR}|\\bdegree in\\b|\\b(?:engineering|science|cs) degree\\b|\\bI graduated\\b`, `${BACHELOR}|${MASTER}|${DOCTOR}|degree|graduat|universit|college|institute`),
  unless(
    /\bcertified\b|\b(?:hold|have|earned|got|completed|passed)(?: \w+){0,5} (?<!\b(?:ssl|tls|https|wildcard|client|server|root) )certificat(?:e|ion)s?\b(?! (?:renew|rotat|manage|authorit|chain|pinning|expir|handling|error|issue|flow|process|system|platform|service))/,
    /certif/,
  ),
  // languages: each one has to be there
  (part, profile) => {
    const m = SPEAKS.exec(part);
    const all = m?.[0].match(new RegExp(TONGUE, "gi")) ?? [];
    return all.every((t) => profile.toLowerCase().includes(t.toLowerCase())) ? null : hit(m);
  },
  // where you may work, and where you live
  unless(
    /\bright to work\b|\b(?:authori[sz]ed|eligible|permitted) to work\b|\bwork (?:permit|authori[sz]ation)\b|\b(?:US|U\.S\.|EU|UK|British|American|Canadian|German|European|Australian) citizen\b|\bgreen card\b|\bpermanent residen(?:t|ce|cy)\b|\bsecurity clearance\b/,
    /right to work|(?:authori[sz]ed|eligible|permitted) to work|work permit|citizen|green card|permanent residen|clearance/,
  ),
  unless(
    /\b(?:don['’]?t|do not|won['’]?t|will not|wouldn['’]?t) (?:need|require)(?: \w+){0,3} (?:visa|sponsorship|sponsor|work permit)\b|\bno (?:visa|sponsorship)(?: \w+){0,2} (?:needed|required)\b|\bwithout (?:any |visa )?sponsorship\b/,
    /\b(?:no|not|don['’]?t|won['’]?t|without)\b[^.\n]{0,24}\b(?:visa|sponsor)|citizen|permanent residen|right to work/,
  ),
  named(
    new RegExp(`\\b(?:I['’]m|I am|I live|I reside|we['’]re|we are|we live)(?: (?:currently|now|also|both))?(?: (?:based|living|located|settled|working))? (?:in|near|out of) (?!(?:[ICEP]?S?T|[CE]EST|GMT|UTC|[EPB]ST|SGT|GST|AE[SD]T)\\b)${NAME}`),
    (place, profile) => {
      const country = countryCode(place);
      return country !== null && placesIn(profile).countries.includes(country);
    },
  ),
  // where you worked, whom you led, what you were called
  named(new RegExp(`\\b(?:worked|interned|employed|contracted|freelanced|engineer|developer|designer|manager|lead|intern|consultant|time|years?|months?|stint|role|job|internship|while|I was) (?:at|for) ${NAME}`)),
  named(new RegExp(`^(?:\\W|(?:[Bb]efore th(?:at|is)|[Ee]arlier|[Pp]reviously|[Mm]ost recently|[Ll]ast year|[Aa]nd|[Ww]hile),? )*[Aa]t ${NAME}(?=,? (?:I|we|my)\\b(?!['’](?:d|ll)\\b| (?:would|could|can|will|might|may)\\b))`)),
  unless(
    /\b(?:I|we)(?:['’]ve| have)?(?: also| then| once)? (?:managed|led|headed|supervised|mentored|hired|coached)\b[^.;,]{0,30}\b(?:teams?|engineers?|developers?|designers?|people|juniors?|interns?|squads?)\b/,
    /\b(?:led|leads?|leading|managed|managing|manager|headed|head of|mentor\w*|supervis\w*|hired|coach\w*|founder|co-?founder)\b/,
  ),
  (part, profile) => {
    const m = /\b(?:I(?:['’]m| am| was|['’]ve been| have been)|(?:worked|working|work|served|experience|background|years?|time) as)(?: an?| the)? (senior|lead|principal|staff|founding|chief|head|director|manager|architect|cto|ceo|vp|founder|co-?founder)\b(?! (?:you|for|of your)\b)(?: [\w-]+)?/i.exec(part);
    return m && !new RegExp(`\\b${m[1]}`, "i").test(profile) ? hit(m) : null;
  },
  // what others said of it
  unless(/\baward[- ]winning\b|\bwon (?:an?|the|first|second|third) \w+/, /award|\bwon\b|winner|prize/),
  unless(/\bpatent(?:s|ed)?\b/, /patent/),
  unless(/\b(?:(?:core|main|lead|top|active|regular|major|key) )?(?:contributor|maintainer|committer) (?:to|of|for|on|at)\b|\b(?:core|open[- ]source) (?:contributor|maintainer|committer)\b/, /contribut|maintain|committer|open[- ]source/),
  ofMany,
  unless(/\bpublished (?:an? |the |two |three |several |my )?(?:papers?|articles?|books?|research)\b/, /publish|\bpapers?\b|author/),
  unless(/\bfeatured (?:in|on) \w+|\b(?:spoke|spoken|speaker|keynote) at\b/, /featured|\bspoke|speaker|keynote|\btalks?\b/),
];
/** Anyone who builds software uses these: naming one says little about you. */
const EVERYDAY = new Set(["HTML", "CSS", "Git", "Linux", "REST APIs", "Jira", "CI/CD", "Microservices", "Excel", "Figma"]);
/** Skills of the list in this part, that you'd need and your profile doesn't show: React is behind Next.js, and not the other way round. */
const strangeSkills = (part: string, profile: string) =>
  skillsSaid(part).filter((s) => !isField(s.name) && !EVERYDAY.has(s.name) && claimed(part, s.at) && ![s.name, ...builtOn(s.name)].some((n) => namesSkill(profile, n)));

const NOT = /\b(?:don['’]?t|do not|doesn['’]?t|didn['’]?t|can['’]?t|cannot|not|no|never|without|isn['’]?t|aren['’]?t|wasn['’]?t|haven['’]?t)\b[^.;,]{0,40}$/i;

/**
 * What it says about you that your profile doesn't: a degree, a language, where you live, the right
 * to work, somewhere you worked, people you led, a title, a prize, a skill. A form's answer is about
 * you from its first word (`inForm`); in a letter, the part it's in has to speak of you.
 */
export function saidOfYou(body: string, profile: string, inForm = false): string[] {
  const out: string[] = [];
  for (const part of clauses(body)) {
    if (!inForm && !FIRST_PERSON.test(part)) continue;
    for (const claim of CLAIMS) {
      const c = claim(part, profile);
      if (c && ofYours(part, c) && !NOT.test(part.slice(0, c.at))) out.push(c.said.replace(/^\W+|[\s.,;:'’-]+$/g, ""));
    }
    if (!SAID_PLAINLY.test(part)) out.push(...strangeSkills(part, profile).filter((s) => ofYours(part, s)).map((s) => s.name));
  }
  return [...new Set(out)].slice(0, 5);
}

// ---------------------------------------------------------------- people you know, promises, copying

const KNOWS_THEM = [
  /\b(?:was |been |got |were )?referred (?:to you |here |me )?by\b/i,
  /\b(?:suggested|recommended|told me|mentioned|advised) (?:that )?(?:I |me |to )(?:should |could )?(?:reach out|get in touch|contact|write to|talk to|speak to|apply|connect)\b/i,
  /\b(?:suggested|recommended|told me|mentioned|advised|said|thought|encouraged me|asked me) (?:that )?(?:I |me |to )(?:should |could |might |to )?(?:write|email|message|ping|send|drop you|introduce myself)\b/i,
  /\b[A-Z][\p{L}'’-]+,? (?:who (?:is|works) )?(?:on|from|in|at) your (?:\w+ )?(?:team|company|side|office)\b[^.!?\n]{0,40}\b(?:suggested|recommended|told|mentioned|advised|said|thought|encouraged|pointed|sent|passed|shared|gave)\b/u,
  /\b(?:one of your|your) (?:colleagues?|engineers?|developers?|recruiters?|teammates?|cto|ceo|co-?founder)\b[^.!?\n]{0,30}\b(?:suggested|recommended|told me|mentioned|advised|encouraged|pointed me|sent me|passed)\b/i,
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
  /** a form's own question, when it's an answer to one */
  question?: string;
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
  const years = borrowedYears(all, k.profile, `${k.post}\n${k.question ?? ""}`);
  if (years.length) out.push(`It says ${years.map((y) => `“${y}”`).join(", ")} of you: that's what they ask for, and your profile doesn't say that many.`);
  const theirs = borrowedFigures(t.body, k.profile, k.post);
  if (theirs.length) out.push(`It says ${theirs.map((f) => `“${f}”`).join(", ")} as if it were yours: that's in their post, and your profile doesn't say it.`);
  const skills = unbackedSkills(all, k.missing);
  const you = saidOfYou(t.body, k.profile, k.question !== undefined).filter((x) => !skills.includes(x));
  if (you.length) out.push(`It says ${you.map((x) => `“${x}”`).join(", ")} about you, and your profile doesn't.`);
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
