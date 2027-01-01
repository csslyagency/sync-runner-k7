import { withAi, type AiReading } from "../relevance/ai-reading";
import { placesIn, type Country } from "../places";
import { readPost, type Reading } from "../relevance/read";
import { asked } from "../relevance/refusal";
import { ASKS_AGENCY, NO_CONTRACTORS, withoutRefusals } from "./classify";
import type { Budget, Found } from "./fetch";

/**
 * What a listing says about the deal, read from its words by rules a person can follow: pay, length,
 * hours, years asked, where you must be, whose working day, and who may apply. Only what's written:
 * a thing it doesn't say is null, never a guess. A post is somebody else's text: it's read here,
 * and nothing in it is ever followed.
 */

export type WorkMode = "remote" | "hybrid" | "onsite";
/** "piece": by the word, the article, the video. It says nothing about what the whole job comes to. */
export type Per = "hour" | "day" | "week" | "month" | "year" | "project" | "piece";

export interface Pay {
  min: number | null;
  max: number | null;
  /** as the post gives it; null when it names none. Never converted. */
  currency: string | null;
  per: Per | null;
  /** by the piece: of what ("word", "video") */
  of?: string;
}

export interface Facts {
  mode: WorkMode | null;
  pay: Pay | null;
  /** its length in months: the shortest it names */
  months: number | null;
  /** hours a week: the most it names */
  hours: number | null;
  /** years of experience it asks for */
  years: number | null;
  /** open to people anywhere, in so many words */
  anywhere: boolean;
  /** the countries you must be in (codes); empty when it doesn't say */
  only: Country[];
  /** those places as the post writes them */
  onlySaid: string;
  /** the working day it asks for, as hours from UTC */
  zone: { from: number; to: number; overlap: number | null; name: string } | null;
  /** individuals: no agencies. companies: an agency or studio is wanted. employees: US W-2, no contractors */
  who: "individuals" | "companies" | "employees" | null;
  /** it asks for a right to work, a citizenship or a clearance, as it says it */
  permit: string | null;
  permitIn: Country[];
  /** its profession, who may take it and the words that say so (lib/relevance/read.ts) */
  reading?: Reading;
}

/** As kept with a listing: also its pay by the hour in its own currency, and how many hours apart the working days are. */
export interface KeptFacts extends Facts {
  hr: number | null;
  apart: number | null;
}

export const NO_FACTS: Facts = { mode: null, pay: null, months: null, hours: null, years: null, anywhere: false, only: [], onlySaid: "", zone: null, who: null, permit: null, permitIn: [] };

const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, eighteen: 18, twenty: 20, thirty: 30, forty: 40 };
const NUM = "(?:\\d{1,3}(?:\\.\\d{1,2})?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|eighteen|twenty|thirty|forty)";
const toNumber = (s: string | undefined): number | null => {
  if (!s) return null;
  const w = NUMBER_WORDS[s.toLowerCase()];
  if (w !== undefined) return w;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

// ---------------------------------------------------------------- pay

const SYMBOLS: Record<string, string> = {
  "us$": "USD", "ca$": "CAD", "c$": "CAD", "cad$": "CAD", "a$": "AUD", "au$": "AUD", "aud$": "AUD", "nz$": "NZD", "s$": "SGD", "sg$": "SGD", "hk$": "HKD", "r$": "BRL", "mx$": "MXN", "nt$": "TWD",
  $: "USD", "€": "EUR", "£": "GBP", "₹": "INR", "rs.": "INR", rs: "INR", "₱": "PHP", "₦": "NGN", "₪": "ILS", "₺": "TRY", "₴": "UAH", "₩": "KRW", "¥": "JPY", "zł": "PLN", "kč": "CZK", "฿": "THB", "₫": "VND", r: "ZAR", rm: "MYR", rp: "IDR", ksh: "KES", tsh: "TZS", ush: "UGX", "gh₵": "GHS", "₵": "GHS", php: "PHP",
};
/** A plain "$" is the listing's own dollar when it says where the work is. */
const DOLLARS: Partial<Record<Country, string>> = { CA: "CAD", AU: "AUD", NZ: "NZD", SG: "SGD", HK: "HKD" };
const CODES = "USD|EUR|GBP|INR|AED|SAR|QAR|KWD|BHD|OMR|PLN|CZK|HUF|RON|BGN|CHF|SEK|NOK|DKK|ISK|CAD|AUD|NZD|SGD|HKD|MYR|THB|IDR|PHP|VND|JPY|KRW|TWD|CNY|BRL|MXN|ARS|CLP|COP|PEN|ZAR|NGN|KES|GHS|EGP|MAD|ILS|TRY|UAH|PKR|BDT|LKR|NPR";
const NAMES: Record<string, string> = { euro: "EUR", euros: "EUR", dollars: "USD", dollar: "USD", pounds: "GBP", rupees: "INR", dirhams: "AED", dirham: "AED", zloty: "PLN", zlotys: "PLN", reais: "BRL", rand: "ZAR", naira: "NGN", pesos: "PHP", francs: "CHF" };
const SYM = "(?:US\\$|CA\\$|CAD\\$|C\\$|AU\\$|AUD\\$|A\\$|NZ\\$|SG\\$|S\\$|HK\\$|R\\$|MX\\$|NT\\$|\\$|€|£|₹|Rs\\.?(?=\\s?\\d)|₱|₦|₪|₺|₴|₩|¥|฿|GH₵|₵|(?<![A-Za-z])(?:KSh|Ksh|TSh|USh|RM|Rp|Php)\\.?(?=\\s?\\d)|(?<![A-Za-z])R(?=\\s?\\d{1,3}[ ,]\\d{3}))";
/** the first form is how India groups digits: 1,50,000 */
const AMOUNT = "\\d{1,2}(?:,\\d{2}){1,3},\\d{3}(?!\\d)|\\d{1,3}(?:[ ,.'’ ]\\d{3})+(?:[.,]\\d{1,2})?|\\d{1,7}(?:[.,]\\d{1,2})?";
const TIMES = "(?:\\s?(?:k|K|lakhs?|lacs?|LPA|lpa)(?![a-zA-Z]))?";
const AFTER = `(?:${CODES}|zł|Kč|euros?|dollars?|pounds|rupees|dirhams?|zlotys?|reais|rand|naira|pesos|francs|€|£|\\$)`;
/** "$50-70", "EUR 85k", "180–220 PLN", "₹12-18 LPA", "£450", "from 40 USD" */
const MONEY = new RegExp(
  `(?:(?<sym>${SYM})\\s?|(?<code>\\b(?:${CODES}))\\s?)(?<a>${AMOUNT})(?<ak>${TIMES})\\+?(?:\\s?(?:-|–|—|to|and)\\s?(?:${SYM}|(?:${CODES}))?\\s?(?<b>${AMOUNT})(?<bk>${TIMES}))?` +
    `|(?<![\\d.,])(?<c>${AMOUNT})(?<ck>${TIMES})\\+?(?:\\s?(?:-|–|—|to)\\s?(?<d>${AMOUNT})(?<dk>${TIMES}))?\\s?(?<after>${AFTER})(?![a-zA-Z])` +
    `|(?<![\\d.,])(?<e>\\d{1,3}(?:\\.\\d{1,2})?)(?:\\s?(?:-|–|to)\\s?(?<f>\\d{1,3}(?:\\.\\d{1,2})?))?\\s?(?<lpa>LPA|lakhs?|lacs?)\\b`,
  "gu",
);

/** "1,250.50" → 1250.5; "85.000" → 85000; "1 200" → 1200 */
function amount(raw: string): number {
  let s = raw.replace(/[ '’ ]/g, "");
  if (/^\d{1,3}([.,]\d{3})+$/.test(s) || /^\d{1,2}(,\d{2})+,\d{3}$/.test(s)) s = s.replace(/[.,]/g, "");
  else if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  return Number(s);
}
const times = (k: string | undefined): number => (!k ? 1 : /k/i.test(k) && !/lakh|lac|lpa/i.test(k) ? 1000 : /lakh|lac|lpa/i.test(k) ? 100_000 : 1);

const PER: [RegExp, Per][] = [
  [/^\s?(?:\(?(?:net|gross|usd|eur|gbp|inr|pln|aed)?\)?\s?)?(?:\/|per|an?|each|every|p\/?)\s?(?:billable |working )?(?:hours?|hr|hrs|h)\b|^\s?(?:hourly|ph\b)/i, "hour"],
  [/^\s?(?:\(?(?:net|gross|usd|eur|gbp|inr|pln|aed)?\)?\s?)?(?:\/|per|an?|each|every|p\/?|for the(?: whole)?)\s?(?:working |man[- ]?|person[- ]?)?(?:days?|d|md)\b|^\s?(?:daily|per diem|pd\b|p\.d\.)/i, "day"],
  [/^\s?(?:\/|per|an?|each|every)\s?(?:weeks?|wk)\b|^\s?weekly/i, "week"],
  [/^\s?(?:\(?(?:net|gross|usd|eur|gbp|inr|pln|aed)?\)?\s?)?(?:\/|per|an?|each|every)\s?(?:months?|mo|mth|m)\b|^\s?(?:monthly|pcm\b|p\.m\.|pm\b)/i, "month"],
  [/^\s?(?:\(?(?:net|gross|usd|eur|gbp|inr|pln|aed)?\)?\s?)?(?:\/|per|an?|each|every)\s?(?:years?|yr|y|annum)\b|^\s?(?:annually|yearly|annual|p\.?a\.?(?![a-z])|base salary)|^\s?(?:plus|\+|and|incl\w{0,8}\.?|excl\w{0,8}\.?) super(?:annuation)?\b/i, "year"],
  [/^\s?(?:(?:for )?(?:\/|per|an?|each|every))\s?(?:(?:finished|new|source|edited|written|short|long|final) )?(?:words?|pages?|articles?|videos?|posts?|pieces?|images?|photos?|designs?|episodes?|assets?|reports?|visits?|events?|minutes?|characters?|slides?|tickets?|tasks?|leads?|sessions?|lessons?|illustrations?|reels?|chapters?|units?|items?|translations?|recordings?|bookings?|shoots?|gigs?|calls?|class(?:es)?|appointments?|contacts?|orders?|clips?|scripts?|returns?|surveys?|interviews?)\b/i, "piece"],
  [/^\s?(?:\(?\s?)?(?:fixed|flat|total|(?:for|per) (?:the |this |each )?(?:whole |entire |full |complete )?(?:project|job|build|work|thing|mvp|website|site|app|package|engagement|assignment|commission|campaign|event|finished \w+)|aside (?:for|to)|all[- ]in|budget|one[- ]off|lump sum)\b/i, "project"],
];
const BEFORE: [RegExp, Per][] = [
  [/\b(?:hourly(?: rate| fee)?|per hour|rate per hour)\W{0,12}(?:is |of |from |up to |approx\.? ?)?$/i, "hour"],
  [/\b(?:day rate|daily rate|daily fee)\b[^.\n\d]{0,20}$|\b(?:per day|daily)\W{0,12}(?:is |of |from |up to |approx\.? ?)?$/i, "day"],
  [/\b(?:monthly(?: (?:rate|pay|salary|budget|retainer|fee))?|per month)\W{0,12}(?:is |of |from |up to |approx\.? ?)?$/i, "month"],
  [/\b(?:annual(?: salary)?|yearly|per year|base(?: salary)?|salary(?: range)?|ote)\W{0,12}(?:is |of |from |up to |between |range |: )?$/i, "year"],
  [/\b(?:budget(?:ed)?(?: frame)?|fixed(?:[- ](?:price|fee))?|flat(?: fee| rate)?|(?:project|management|professional|consultancy|consulting|agency) fee|total(?: fee| budget)?|set aside|earmarked)\W{0,14}(?:is |of |at |for this is |around |about |approx\.? ?|up to |between |roughly |~ ?){0,4}$/i, "project"],
];
/** Money that isn't what you'd be paid: funding, sales, users, prizes, fees, insurance. */
const NOT_PAY_BEFORE = /\b(?:raised|raising|funding|funded|backed by|revenue|arr|mrr|valuation|valued at|worth|sales of|turnover|manag(?:e|ing) (?:a )?budgets? of|ad spend(?: of)?|spend(?:ing)?|processed|processing|over|saved|saving|grew|grow(?:n|ing)? (?:to|from)|customers? pay|clients? pay|(?:learning|wellness|equipment|travel|meals?|internet|education|training|home[- ]office|relocation|housing|transport(?:ation)?|phone|clothing|annual|yearly) (?:stipend|allowance)(?: of)?|(?:cloud|aws|energy|phone|monthly|electricity|hosting) (?:bill|costs?)[^.\n]{0,20}|bonus(?:es)?(?: of)?|referral|equipment|learning|(?:registration|application|admin\w{0,11}|joining|entry|course|service|platform|processing|tuition|membership|training) fees?(?: of)?|(?:pre[- ]placement offer|ppo)(?: of)?|deposit(?: of)?|you(?:'ll| will)? pay (?:a |an )?|pay (?:a |an )(?:small |one-time )?(?:fee |deposit )?(?:of )?|cost(?:s|ing)?|discount|prize|grant(?: of)?|insurance(?: of)?|series [a-e](?: of)?|budgets? (?:of|up to|between) [^.]{0,12})\W{0,6}(?:is |was |at |of )?(?:about |around |over |up to |of |a |roughly )?$/i;
const NOT_PAY_AFTER = /^\s?(?:\+)?\s?(?:m\b|mm\b|mn\b|million|billion|bn\b|b\b|in (?:funding|revenue|arr|sales|ad spend)|arr\b|mrr\b|of (?:funding|revenue|arr)|raised|(?:\w+ ){0,2}stipend\b(?!\W{0,3}(?:per|an?|each|every|\/)\s?(?:month|week))|(?:\w+ ){0,2}allowance\b(?!\W{0,3}(?:per|an?|each|every|\/)\s?(?:month|week))|bonus|signing|equipment|deposit|registration|fee\b|budget for (?:ads|training|learning)|(?:a|per|each) (?:year )?(?:learning|training) budget)/i;
const PAY_WORDS = /\b(?:pay(?:s|ing|ment|rate)?|paid|rates?|salary|compensation|comp|budget|offer(?:ing)?|remuneration|earn|fee|wage|ctc|package|range)\b/i;

/** Pays where a range like "$85,000 – $95,000" can only be a year's. */
const BY_THE_YEAR = /^(?:USD|EUR|GBP|CAD|AUD|NZD|CHF|SGD)$/;

/** `dollar`: which one a plain "$" is, when the listing says where the work is. */
export function payIn(text: string, dollar = "USD"): Pay | null {
  const t = text.slice(0, 6000);
  let best: { pay: Pay; points: number; at: number } | null = null;
  for (const m of t.matchAll(MONEY)) {
    const g = m.groups!;
    const before = t.slice(Math.max(0, m.index - 60), m.index);
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 60);
    if (NOT_PAY_AFTER.test(after) || NOT_PAY_BEFORE.test(before)) continue;
    let currency: string | null;
    let lo: number;
    let hi: number | null;
    let per: Per | null = null;
    if (g.lpa) {
      currency = "INR";
      lo = Number(g.e) * 100_000;
      hi = g.f ? Number(g.f) * 100_000 : null;
      per = "year";
    } else if (g.a) {
      currency = g.code ? g.code.toUpperCase() : g.sym === "$" ? dollar : (SYMBOLS[g.sym!.toLowerCase()] ?? SYMBOLS[g.sym!.toLowerCase().replace(/\.$/, "")] ?? null);
      // "₹12-18 LPA", "$90-110k": what multiplies the last number multiplies the first
      const kb = times(g.bk);
      const ka = g.ak?.trim() ? times(g.ak) : g.b && amount(g.a) < 1000 ? kb : 1;
      lo = amount(g.a) * ka;
      hi = g.b ? amount(g.b) * kb : null;
      if (/lpa/i.test(`${g.ak}${g.bk}`)) per = "year";
      // "$100 CAD", "$45 AUD/hour"
      const says = new RegExp(`^\\s?(${CODES})\\b`).exec(after);
      if (says && g.sym === "$") currency = says[1];
    } else {
      const u = g.after!.toLowerCase();
      currency = u === "$" ? dollar : (SYMBOLS[u] ?? NAMES[u] ?? g.after!.toUpperCase());
      const kd = times(g.dk);
      const kc = g.ck?.trim() ? times(g.ck) : g.d && amount(g.c!) < 1000 ? kd : 1;
      lo = amount(g.c!) * kc;
      hi = g.d ? amount(g.d) * kd : null;
    }
    if (!(lo > 0) || (hi !== null && !(hi > 0))) continue;
    if (hi !== null && hi < lo) hi = null; // "$50 - 3 days": not a range
    const rest = after.replace(/^\s?(?:(?:per|\/|each|for each) ?(?:resource|person|head|developer|consultant|engineer|profile|candidate|fte|position)),?(?=\s?(?:per|\/|an?|each|monthly|daily|hourly)\b)/i, "").replace(new RegExp(`^\\s?(?:${CODES})\\b`), "").replace(/^\s?\+/, "").replace(/^\s?(?:net|gross|b2b|stipend|salary|retainer)?(?:\s?\+\s?vat)?/i, "");
    per ??= PER.find(([re]) => re.test(rest))?.[1] ?? PER.find(([re]) => re.test(after))?.[1] ?? BEFORE.find(([re]) => re.test(before))?.[1] ?? null;
    const near = PAY_WORDS.test(before) || PAY_WORDS.test(after);
    if (!per && near) {
      // a plain amount after "salary" or "rate": what it can only be
      if (/\brate/i.test(before) && lo < 300) per = "hour";
      else if (/\bsalary|compensation|ctc|package/i.test(before + after) && lo >= 12_000) per = "year";
      else if (/\bbudget\b/i.test(before + after)) per = "project";
    }
    if (!per && !/\bbudget|project\b/i.test(before + after) && hi !== null && lo >= 20_000 && hi <= lo * 3 && BY_THE_YEAR.test(currency ?? "") && !/\baside\b/i.test(before + after)) per = "year";
    if (!per && !near && !/k$/i.test(m[0].trim())) continue;
    const min = /\b(?:up to|max(?:imum)?(?: of)?|not more than|until)\W{0,4}$/i.test(before) && hi === null ? null : lo;
    const max = hi ?? (min === null ? lo : /\b(?:from|starting at|at least|min(?:imum)?(?: of)?|start(?:s|ing) (?:at|from))\W{0,4}$/i.test(before) || /^\s?\+/.test(after) || /\+$/.test(m[0]) ? null : lo);
    const points = (per ? 4 : 0) + (near ? 2 : 0) + (hi !== null ? 1 : 0);
    const of = per === "piece" ? /(\w+?)s?$/.exec(PER.find(([, p]) => p === "piece")![0].exec(rest)?.[0] ?? PER.find(([, p]) => p === "piece")![0].exec(after)?.[0] ?? "")?.[1]?.toLowerCase() : undefined;
    if (!best || points > best.points) best = { pay: { min, max, currency, per, ...(of ? { of } : {}) }, points, at: m.index };
  }
  return best?.pay ?? null;
}

/** The source's own pay field, else what the post says. A field without a currency or a period is completed from the text when the amounts agree. */
export function payOf(b: Budget | null, text: string, dollar = "USD"): Pay | null {
  const said = payIn(text, dollar);
  if (!b || (b.min === null && b.max === null)) return said;
  const per = (b.period as Per | null) ?? null;
  if (b.currency && per) return { min: b.min, max: b.max, currency: b.currency, per };
  const same = said && [said.min, said.max].some((x) => x !== null && (x === b.min || x === b.max));
  return { min: b.min, max: b.max, currency: b.currency ?? (same ? said.currency : null), per: per ?? (same ? said.per : null) };
}

/** Hours in a unit of pay: a rough, stated rule (8-hour days, 40-hour weeks) for comparing within ONE currency. */
const HOURS: Partial<Record<Per, number>> = { hour: 1, day: 8, week: 40, month: 160, year: 1920 };
/** What an amount comes to an hour, or null for a project's price. */
export const hourly = (n: number | null, per: Per | null): number | null => (n === null || !per || !HOURS[per] ? null : n / HOURS[per]);

// ---------------------------------------------------------------- how long, how many hours, how many years

const SPAN = new RegExp(`(?<![\\w.])(${NUM})\\s?(?:(?:-|–|—|to|or)\\s?(${NUM}))?\\s?\\+?\\s?[- ]?(?:calendar )?(months?|mos?|mths?|weeks?|wks?|years?|yrs?)\\b`, "gi");
const LONG_BEFORE = /\b(?:contract(?: (?:length|duration|period|term))?|(?:duration|length|term|period)\W{0,3}(?:at least|min(?:imum)?\.?)|duration|length|term|for(?: (?:a|an|the|at least|about|approximately|around|up to|roughly|the next|an initial|a minimum of|a period of|the first)){0,4}|initial(?:ly)?|engagement|period of|lasting|lasts?|timeline|over(?: the next)?|takes?|runs?(?: for)?|running|assignment|approx(?:imately)?\.?|about|around|roughly|expected|estimated|minimum(?: of)?|project|within|cover(?: for)?|temporary|fixed[- ]term(?: of)?|ftc|contractor|role is|position is|pilot(?: of)?|commitment(?: of)?|deadline|spend|(?:hours|hrs|h)\W{0,3}(?:per |an? )?(?:week|wk)|(?:finish|done|deliver|complet|ready|launch|built|wrapped up)\w{0,4}(?: \w+){0,2} (?:in|within))\W{0,5}$/i;
const LONG_AFTER = /^\W{0,3}(?:(?:initial|rolling|fixed(?:[- ]term)?|minimum|renewable|extendable|remote|paid|temporary|b2b|freelance|full[- ]time|part[- ]time|maternity|parental|w-?2|c2c) ){0,3}(?:contract|engagement|project|assignment|fixed|term|ftc|duration|rolling|extension|maternity|parental|cover|gig|placement|mission|stint|job|role|position|minimum|commitment|pilot|of (?:build|work|development) (?:left|remaining|to go)|initially|long|build|sprint|trial|campaign|to start|with (?:a |the )?(?:possible|possibility|option|chance|view|potential|likely)|,? ?(?:extendable|renewable|extension|with extension|possible extension|\+ ext)|,? ?(?:initially|likely to|may be extended|then))/i;
const NOT_LONG = /\b(?:experience|probation|notice|vacation|leave|holiday|severance|runway|old|ago|warranty|guarantee|history|track record|in (?:business|operation|a row))\b/i;
const NOT_LONG_BEFORE = /\b(?:every|within the (?:last|past)|in the (?:last|past)|last|past|first|after|probation(?:ary)?(?: period)?(?: of)?|notice(?: period)?(?: of)?|once every|founded|over the (?:last|past)|experience(?: of)?|(?<!\b(?:for|length|duration|term|period|contract|engagement|project|commitment)\W{0,3})(?:at least|min(?:imum)?\.?)|(?:join|start|available|onboard|begin)\w{0,4}(?: \w+){0,3} (?:with)?in)\W{0,4}(?:the )?$/i;
const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** A length in years is the work's only when it's said of a contract: "5 years minimum" is experience. */
const YEARS_LONG = /^\W{0,3}(?:(?:initial|rolling|fixed|renewable|extendable|b2b|freelance|full[- ]time|part[- ]time) ){0,3}(?:contract|engagement|project|assignment|fixed|term|ftc|framework|agreement|duration)/i;
const MONTH = `(?:${MONTH_NAMES.join("|")}|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)`;
const ONE_DAY = `(?:(?<%d>\\d{1,2})(?:st|nd|rd|th)?\\.? )?(?:of )?(?<%m>${MONTH})\\.?(?: (?<%d2>\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\d))?(?:,? (?<%y>20\\d\\d))?`;
const day = (which: string) => ONE_DAY.replaceAll("%", which);
/** "from the beginning of March until the end of June", "1 February to 31 July" */
const FROM_TO = new RegExp(`\\b(?:from|between|starting|period:?|duration:?|dates?:?)\\s+(?:the )?(?<early>(?:start|beginning|end|middle) of |mid[- ]|early |late )?${day("a")}\\s*(?:-|–|—|to|until|till|through|and)\\s*(?:the )?(?<late>(?:start|beginning|end|middle) of |mid[- ]|early |late )?${day("b")}\\b`, "i");
/** "Period: 01.02. to 31.07.": days first, as most of the world writes them, and only with dots */
const DOTTED = /\b(?:from|period|duration|dates?|term|zeitraum)\b\W{0,4}(\d{1,2})\.(\d{1,2})\.(20\d\d|\d\d)?\s*(?:-|–|—|to|until|till|bis)\s*(\d{1,2})\.(\d{1,2})\.(20\d\d|\d\d)?/i;
const monthOf = (s: string) => MONTH_NAMES.findIndex((m) => m.startsWith(s.toLowerCase().slice(0, 3)));

interface End {
  m: number;
  d: number;
  y: number | null;
}

/** Both ends named: how many months lie between them, to the nearest half. */
function betweenDates(t: string): number | null {
  const m = FROM_TO.exec(t);
  let from: End;
  let to: End;
  if (m) {
    const g = m.groups!;
    const at = (how: string | undefined, d: string | undefined, usual: number) => (d ? Number(d) : /mid/i.test(how ?? "") ? 15 : /start|begin|early/i.test(how ?? "") ? 1 : /end|late/i.test(how ?? "") ? 30 : usual);
    from = { m: monthOf(g.am), d: at(g.early, g.ad ?? g.ad2, 1), y: g.ay ? Number(g.ay) : null };
    to = { m: monthOf(g.bm), d: at(g.late, g.bd ?? g.bd2, 30), y: g.by ? Number(g.by) : null };
  } else {
    const n = DOTTED.exec(t);
    if (!n) return null;
    from = { m: Number(n[2]) - 1, d: Number(n[1]), y: n[3] ? Number(n[3]) % 100 : null };
    to = { m: Number(n[5]) - 1, d: Number(n[4]), y: n[6] ? Number(n[6]) % 100 : null };
  }
  if (from.m < 0 || to.m < 0 || from.m > 11 || to.m > 11 || from.d > 31 || to.d > 31) return null;
  const years = from.y !== null && to.y !== null ? to.y - from.y : to.m < from.m ? 1 : 0;
  const months = Math.round((years * 12 + to.m - from.m + (to.d - from.d + 1) / 30) * 2) / 2;
  return months > 0 && months <= 36 ? months : null;
}

/** The shortest length it names, in months. `from`: when it was posted, for "until the end of June". */
export function monthsIn(text: string, from: number = Date.now()): number | null {
  const t = text.slice(0, 6000);
  for (const m of t.matchAll(SPAN)) {
    const before = t.slice(Math.max(0, m.index - 45), m.index);
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 45);
    if (NOT_LONG.test(after.slice(0, 26)) || /\b(?:experience|probation|notice|leave)\b[^.\n]{0,12}$/i.test(before)) continue;
    const sure = LONG_AFTER.test(after);
    if (!sure && (NOT_LONG_BEFORE.test(before) || !LONG_BEFORE.test(before))) continue;
    const n = toNumber(m[1]);
    if (n === null) continue;
    const unit = m[3].toLowerCase();
    // "a 5 year track record" is somebody's past; a contract of ten years isn't one
    if (/^y/.test(unit) && (n > 5 || !YEARS_LONG.test(after))) continue;
    const months = /^w/.test(unit) ? Math.round((n / 4.345) * 10) / 10 : /^y/.test(unit) ? n * 12 : n;
    if (months > 0 && months <= 60) return months;
  }
  const between = betweenDates(t);
  if (between) return between;
  const until = new RegExp(`\\b(?:until|till|through(?: to)?|ending|ends?(?: in| on)?|up to)\\s+(?:the )?(?:end of |mid[- ]|early |late )?(${MONTH_NAMES.join("|")})(?:\\s+(20\\d\\d))?`, "i").exec(t);
  if (until && Number.isFinite(from)) {
    const start = new Date(from);
    const month = MONTH_NAMES.indexOf(until[1].toLowerCase());
    let year = until[2] ? Number(until[2]) : start.getUTCFullYear();
    if (!until[2] && month < start.getUTCMonth()) year++;
    const months = (year - start.getUTCFullYear()) * 12 + month - start.getUTCMonth() + 1;
    if (months > 0 && months <= 36) return months;
  }
  return null;
}

export function hoursIn(text: string): number | null {
  const t = text.slice(0, 6000);
  const h = new RegExp(`(?<![\\w.])(${NUM})\\s?(?:(?:-|–|—|to)\\s?(${NUM}))?\\s?\\+?\\s?[- ]?(?:h|hrs?|hours?)\\.?\\)?\\s?(?:of work )?(?:\\/|per|in a|a|each|every|-)?\\s?(?:week|wk|weekly)\\b`, "i").exec(t) ?? new RegExp(`\\b(?:full|part)[- ]time \\(?(?:of |at |is |with |from )?(${NUM})(?:\\s?(?:-|–|—|to)\\s?(${NUM}))?\\s?(?:h|hrs?|hours?)\\b`, "i").exec(t);
  if (h) {
    const n = toNumber(h[2]) ?? toNumber(h[1]);
    if (n && n <= 80) return n;
  }
  const d = new RegExp(`(?<![\\w.])(${NUM})\\s?(?:(?:-|–|to|or)\\s?(${NUM}))?\\s?days?\\s?(?:\\/|per|a|each)\\s?week\\b(?!\\s*(?:in|at|from|on) (?:the |our |an? )?(?:office|site|studio|hub|home))`, "i").exec(t);
  if (d && !/\b(?:office|on[- ]?site|hybrid|in[- ]person|home)\b/i.test(t.slice(Math.max(0, d.index - 45), d.index + d[0].length + 30))) {
    const n = toNumber(d[2]) ?? toNumber(d[1]);
    // "14:00 to 18:00, five days a week": its own hours, not whole days
    const c = /(\d{1,2})(?:[:.](\d\d))?\s?([ap]\.?m\.?)?\s?(?:-|–|—|to|until|till)\s?(\d{1,2})(?:[:.](\d\d))?\s?([ap]\.?m\.?)?[^\n]{0,25}$/i.exec(t.slice(Math.max(0, d.index - 60), d.index));
    if (n && c && (c[2] || c[3] || c[5] || c[6])) {
      const clock = (h: string, m: string | undefined, half: string | undefined) => (Number(h) % (half ? 12 : 24)) + (/p/i.test(half ?? "") ? 12 : 0) + Number(m ?? 0) / 60;
      const long = (clock(c[4], c[5], c[6]) - clock(c[1], c[2], c[3] ?? (c[6] && Number(c[1]) <= Number(c[4]) ? c[6] : undefined)) + 24) % 24;
      if (long > 0 && long <= 12) return Math.round(long * n * 10) / 10;
    }
    if (n && n <= 7 && !(n >= 5 && /\bpart[- ]time\b/i.test(t))) return n * 8;
  }
  return null;
}

/** "Nice to have:", "Preferred qualifications": what follows is wished for, not required, until the next heading. */
const WISHED = /\b(?:nice[- ]to[- ]haves?|bonus(?: points)?|preferred|preferably|ideally|desirable|desired|good to have|(?:is|as|are|be) an? (?:strong |big |real |definite )?(?:plus|advantage|bonus)|a plus|would be (?:great|nice|a plus|an advantage))\b/i;
const NEEDED = /\b(?:require[ds]?|requirements?|must|minimum|at least|mandatory|essential|need(?:ed)?|basic qualifications|you have)\b/i;
/**
 * A wish said before the mention that covers it: "ideally 5+ years", "Preferred qualifications … 4+ years".
 * Not the end of the item before, where a page's line breaks were lost: "MBA a plus 7+ years of …".
 */
const WISHED_BEFORE = /\b(?:nice[- ]to[- ]haves?|bonus points|good to have|ideally|preferably)\b|\b(?:preferred|desired|desirable|bonus)\b(?=\s*(?::|(?:qualifications?|skills?|experience|requirements?|attributes?)\b))|^\W*(?:preferred|desired|desirable|bonus)\b/gi;
/** A heading after it that asks again. */
const ASKS_AGAIN = /\b(?:requirements|(?:required|basic|minimum) (?:qualifications|skills|experience)|what (?:you['’]ll|you will|we) need|must[- ]haves?)\b/i;
/** A word that wishes for what comes after it ("ideally in banking"), not for what was said before it. */
const WISHES_AHEAD = /^(?:preferably|ideally)\b/i;
/** The wish is for something else: "8+ years of experience, with software engineering experience preferred". */
const ANOTHER_THING = /\b(?:with|including|experience|knowledge|familiarity|background|degree|skills?|ability|exposure)\b/i;
/**
 * Is the mention at `from`..`to` only wished for? By its own sentence, else by the heading over it. A wish
 * in the same sentence counts only when it's about this mention, not about what stands beside it.
 */
function wished(t: string, from: number, to: number): boolean {
  const start = Math.max(t.lastIndexOf("\n", from - 1), t.lastIndexOf(". ", from - 1), t.lastIndexOf(";", from - 1)) + 1;
  const ends = [t.indexOf("\n", to), t.indexOf(". ", to), t.indexOf(";", to)].filter((n) => n >= 0);
  const end = ends.length ? Math.min(...ends) : t.length;
  const own = t.slice(Math.max(start, from - 300), Math.min(end, to + 200));
  const before = t.slice(Math.max(start, from - 300), from);
  const after = t.slice(to, Math.min(end, to + 200));
  if (!/\b(?:must|required|mandatory)\b/i.test(own)) {
    const said = [...before.matchAll(WISHED_BEFORE)].at(-1);
    if (said && !ASKS_AGAIN.test(before.slice(said.index + said[0].length + 16))) return true;
    const w = WISHED.exec(after);
    if (w) {
      const [lead, rest] = [after.slice(0, w.index), after.slice(w.index)];
      const ahead = WISHES_AHEAD.test(rest) && /[\p{L}\p{N}]/u.test(rest.replace(WISHES_AHEAD, ""));
      const cut = lead.indexOf(",");
      // "…, React is a plus": that part has a subject of its own
      const other = cut >= 0 && (ANOTHER_THING.test(lead.slice(cut)) || (/^(?:is|are|be|as)\b/i.test(rest) && /[\p{L}\p{N}]/u.test(lead.slice(lead.lastIndexOf(",")))));
      if (!ahead && !other) return true;
    }
  }
  if (WISHED.test(own) && /\b(?:must|required|mandatory|minimum|at least)\b/i.test(own)) return false;
  // "JD ● Minimum of 8 years": a new part that starts on this very line, so an older heading doesn't cover it
  if (/^\s*[\p{L}][\p{L} ]{1,30}\s*[●•▪]/u.test(t.slice(start, from))) return false;
  const heading = t.slice(0, start).split("\n").reverse().slice(0, 14).find((l) => l.trim().length > 2 && l.trim().length < 60 && (/:\s*$/.test(l) || WISHED.test(l) || NEEDED.test(l)) && !/^\s*[-•*·]/.test(l) && !(/[.!?]\s*$/.test(l) && l.trim().split(/\s+/).length > 3));
  return Boolean(heading && WISHED.test(heading) && !NEEDED.test(heading));
}

export interface YearsRead {
  /** the fewest it requires; the strictest when it names several (in all, and with one skill) */
  years: number | null;
  /** the most it names beside that: 5 in "3 to 5 years", 2 in "up to 2 years" */
  to: number | null;
  /** the most it would like without requiring it, when that's more */
  soft: number | null;
}

/** "5+ years", "3 to 5 yrs", "five (5) years", at the end of what's looked at. */
const YEARS_SAID = new RegExp(`(?<![\\w.$€£])(${NUM})(?:\\s?\\(\\d{1,2}\\+?\\))?\\s?(?:(?:-|–|—|to)\\s?(${NUM}))?\\s?\\+?\\s?(?:or more |plus )?(?:years?|yrs?)\\b['’]?$`, "i");
export function yearsRead(text: string): YearsRead {
  const t = text.slice(0, 20_000); // long posts ask for it near the end
  let years: number | null = null;
  let most: number | null = null;
  let soft = 0;
  const take = (n: number, to: number | null, at: number, end: number) => {
    if (wished(t, at, end)) soft = Math.max(soft, n);
    else if (years === null || n > years) (years = n), (most = to);
  };
  // the word first, then the number right before it: a long post has thousands of places a number could start
  for (const y of t.matchAll(/(?:years?|yrs?)\b['’]?/gi)) {
    const from = Math.max(0, y.index - 50);
    const m = YEARS_SAID.exec(t.slice(from, y.index + y[0].length));
    if (!m) continue;
    m.index += from;
    const n = toNumber(m[1]);
    if (n === null || n > 25) continue;
    const before = t.slice(Math.max(0, m.index - 60), m.index);
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 70);
    if (/^\W{0,3}(?:old|contract|fixed|term|ago|warranty|in business|engagement|visa|agreement|lease|programme|program|plan|of (?:\w+ )?(?:study|studies|college|university|school|age|funding|runway|operation|growth|history|age))\b/i.test(after)) continue;
    // "our company has 15 years of experience": theirs, whatever comes after it
    if (/\b(?:we(?:['’]ve| have| bring)|(?:our|the) (?:team|company|agency|studio|firm|founders?) (?:has|have|brings?))(?: (?:over|more than|nearly|almost|about))?\W{0,3}$/i.test(before)) continue;
    if (/\b(?:we(?:'ve| have)|our (?:team|company|agency|studio)|founded|(?<!\b(?:looking|searching|hiring|asking|need) )for (?:over|more than)?|over the (?:last|past)|last|past|celebrating|the company)\W{0,25}$/i.test(before) && !/\bexperience\b/i.test(after.slice(0, 30))) continue;
    const asked =
      (/\+|\bplus\b/i.test(m[0]) && !/(?<!\b(?:looking|searching|hiring|asking|need) )\b(?:for|over|than|our|we|the|last|past)\W{0,3}$/i.test(before)) ||
      /^ (?:behind you|under your belt)\b/i.test(after) ||
      /\b(?:exp(?:erience)?|background|practi[cs]e|track record|post[- ]qualif\w*|pqe|working|building|with|as an?|doing|writing|using|developing|designing|managing)\b/i.test(after) ||
      /^\W{0,3}(?:minimum|min\b|required|or more|plus\b|(?:of|in|as|with) [\p{L}])/iu.test(after) ||
      /\b(?:exp(?:erience)?|minimum(?: of)?|at least|min\.?|must have|require[sd]?|requirements?:?|need|you have|you've got|you bring)\W{0,14}$/i.test(before);
    if (!asked) continue;
    const to = toNumber(m[2]);
    // "up to 2 years", "no more than 3 years": the most, not the least
    if (to === null && !/\+/.test(m[0]) && /\b(?:up to|no more than|not more than|less than|under|max(?:imum)?(?: of)?)\W{0,2}$/i.test(before)) take(0, n, m.index, m.index + m[0].length);
    else take(n, to !== null && to > n && to <= 40 ? to : null, m.index, m.index + m[0].length);
  }
  if (years === null) {
    // "12 months post-registration experience"
    const m = new RegExp(`(?<![\\w.])(${NUM})\\s?\\+? months?['’]? (?:of )?(?:[\\w-]+ ){0,3}experience\\b`, "i").exec(t);
    const n = toNumber(m?.[1]);
    if (m && n && n >= 6) take(Math.round((n / 12) * 10) / 10, null, m.index, m.index + m[0].length);
  }
  return { years, to: most, soft: soft > (years ?? 0) ? soft : null };
}
/** The fewest years a listing requires, or null when it doesn't say. */
export const yearsIn = (text: string): number | null => yearsRead(text).years;

// ---------------------------------------------------------------- where, and who may apply

const OFFICE_DAYS = new RegExp(`\\b${NUM}(?:\\s?(?:-|–|to|or)\\s?${NUM})?\\s?days?\\s?(?:\\/|per|a|each)?\\s?(?:week|wk)?\\s?(?:in|at|from|on)[ -](?:the |our )?(?:office|site|studio|hub)`, "i");

const SOME_DAYS = "(?:(?:one|two|three|four|[1-4])(?:\\s?(?:-|–|to|or)\\s?(?:two|three|four|[2-4]))? (?:days?|times)|(?:once|twice) (?:a|per|each|every)|(?:mon|tues|wednes|thurs|fri)days?(?!\\s?(?:-|–|to|through|till|until)\\s?(?:thu|fri|sat|sun))(?<!(?:-|–|to|through|till|until)\\s?\\w{3,6}days?)|the (?:rest|other|remaining)|other days|some days|otherwise|the odd day)";
/** Some days at home and some not, however it's put: "Tuesdays in our office, from home the other two days". */
const HOME_DAYS = new RegExp(`\\b${SOME_DAYS}\\b[^.\\n]{0,40}\\b(?:from|at) home\\b|\\b(?:from|at) home\\b[^.\\n]{0,40}\\b${SOME_DAYS}\\b`, "i");
const PLACE_DAYS = new RegExp(`\\b(?:office|studio|site|hub)\\b[^.\\n]{0,30}\\b(?:${SOME_DAYS})\\b|\\b(?:office|studio|hub)\\b[^.\\n]{0,20}\\botherwise (?:online|remote|from home)\\b`, "i");

export function modeOf(location: string, text: string): WorkMode | null {
  const at = location.toLowerCase();
  if (/\bhybrid\b/.test(at)) return "hybrid";
  if (/\bremote\b|\banywhere\b|\bworldwide\b|\bonline\b|\bwork from home\b|\bwfh\b|\bhome[- ]based\b/.test(at)) return "remote";
  if (/\bon[- ]?site\b|\bin[- ](?:office|person)\b/.test(at)) return "onsite";
  const t = text.slice(0, 5000);
  if (/\b(?:not|no|isn't|is not) (?:a )?(?:remote|wfh)\b|\bno remote\b|\bremote (?:work )?(?:is )?not (?:possible|available|an option|offered)\b|\bon[- ]?site only\b|\b(?:100%|fully|must be) on[- ]?site\b/i.test(t)) return "onsite";
  if (OFFICE_DAYS.test(t) || /\bhybrid (?:work|role|working|position|setup|model|schedule|policy|arrangement|remote)\b|\b(?:is|this is|role is|work(?:ing)?:?|setup:?|location:?) (?:a )?hybrid\b|\bhybrid[,.(]/i.test(t) || HOME_DAYS.test(t) || PLACE_DAYS.test(t)) return "hybrid";
  if (/\bno (?:home[- ]?office|remote work|working from home|wfh)\b|\bwork(?:ing)? from (?:the |our )?office\b/i.test(t)) return "onsite";
  if (/\b(?:fully|100%|completely|entirely|permanently) remote\b|\bremote[- ](?:first|only|friendly|role|position|job|contract|work|ok|team|project|anywhere|within|from|in|across|\(|,|\.|·|\|)|\bwork(?:ing)? (?:from (?:home|anywhere)|remotely|online)\b|\bhome[- ]office (?:from anywhere|possible|100%|only)\b|\bor from home\b|\b(?:is|be|are|all) remote\b|\bremotely\b|^\s*remote\b|\n\s*remote\b|\bremote\s*$/im.test(t)) return "remote";
  if (/\bon[- ]?site\b|\bin[- ]person\b|\bin[- ]office\b|\b(?:office|studio|site|shop|clinic|campus|store|warehouse|ward|lab|laboratory)[- ]based\b|\bbased (?:full[- ]time )?(?:in|at|from|out of) our (?:[\w-]+ ){0,3}(?:office|studio|clinic|shop|store|showroom|warehouse|campus|school|site|lab)\b|\b(?:in|at|from) (?:our|the) (?:[\w-]+ ){0,3}(?:offices?|studios?|clinics?|shops?|stores?|schools?|campus|sites?|hospitals?|showrooms?|warehouses?|labs?|laborator(?:y|ies)|restaurants?|salons?|factory|plant)\b|\b(?:workplace|work location|place of work)\W{1,3}[^.\n]{0,40}\boffice\b|\bface[- ]to[- ]face in\b/i.test(t)) return "onsite";
  return null;
}

export function whoIn(text: string): Facts["who"] {
  const t = text.slice(0, 6000);
  if (NO_CONTRACTORS.test(t)) return "employees";
  if (/\bw-?2 (?:only|candidates only|employees only|basis only)\b|\b(?:only|must be|strictly) (?:on )?w-?2\b|\bno (?:c2c|corp[- ](?:to[- ])?corp|1099)\b|\b(?:c2c|corp[- ]to[- ]corp|1099)\b[^.\n]{0,25}\b(?:not (?:accepted|allowed|considered|possible|available)|won't be considered)\b|\bon (?:our )?w-?2\b(?![^.\n]{0,25}\b(?:or|\/)\b)/i.test(t)) return "employees";
  if (
    /\b(?:agencies|studios|companies|teams|(?:service )?providers|vendors|suppliers|consultancies|firms) (?:only|preferred)\b|\bno (?:individual |solo |single |lone )?freelancers\b|\bonly (?:from )?(?:agencies|studios|companies|registered companies|service providers|vendors|suppliers)\b|\b(?:individual|solo) \w+(?: \w+)? (?:won['’]?t|will not|can(?:no|['’])t) be (?:considered|accepted)\b|\bonly if you(?:['’]re| are) an? (?:registered |established )?(?:company|agency|studio|business)\b|\bfreelancers\b[^.\n]{0,40}\b(?:need|want) a (?:team|company|studio)\b/i.test(
      t,
    )
  )
    return "companies";
  if (/\b(?:hiring|need|want|looking for|talk to) (?:a|one|an individual|a single) person\b/i.test(t) && /\bno (?:agencies|agency)\b/i.test(t)) return "individuals";
  if (/\bif you(?:['’]re| are) an? (?:agency|studio|company),? (?:please )?(?:skip|pass|don['’]t|do not|move on|keep scrolling)|\brather (?:hire|work with|have|take) (?:an? )?(?:freelancer|person|individual)\b|\bone person,? (?:please|only)\b|\bindividual (?:(?!can|may|must|should|could)[\w-]+ ){1,3}only\b(?! (?:bid|apply|as|in|with|if|through|take)\b)/i.test(t)) return "individuals";
  // "no recruitment agencies" is about recruiters, not about who does the work
  const noAgency = /\b(?:no|not|without|don't want|do not want|not looking for|please,? no|isn't for|sorry,? no|rather than|instead of)\b[^.\n!?]{0,25}?\b(?:agenc(?:y|ies)|studios?|dev shops?|software houses?|companies|outsourcing firms?)\b/i.exec(t);
  if (noAgency && !/\b(?:recruit\w*|staffing|headhunt\w*|third[- ]part(?:y|ies)|search)\b/i.test(t.slice(Math.max(0, noAgency.index - 25), noAgency.index + noAgency[0].length + 25))) return "individuals";
  if (/\bindividuals? (?:freelancers? |contractors? |developers? |designers? )?only\b|\b(?:solo|individual|independent) (?:freelancers?|contractors?|developers?|designers?|people) (?:only|preferred)\b|\bonly (?:individual|solo|independent) (?:freelancers?|contractors?|developers?|designers?)\b|\bfreelancers only\b/i.test(t)) return "individuals";
  // it asks for an agency or a studio, and says nothing of one person
  if (ASKS_AGENCY.test(withoutRefusals(t)) && !/\b(?:freelancers?|individuals?|contractors?|solo developers?|independents?)\b[^.\n]{0,30}\b(?:welcome|too|also|or|fine|considered)\b|\b(?:or|and|also) (?:an? )?(?:\w+ )?(?:freelancers?|individuals?)\b/i.test(t)) return "companies";
  return null;
}

const PERMITS: RegExp[] = [
  /\b(?:must be |be |are |legally |currently |fully ){0,4}authori[sz]ed to work in (?:the )?([A-Z][\p{L}.]*(?: [A-Z][\p{L}.]*){0,2})(?: without (?:visa )?sponsorship)?/u,
  /\b(?:the |a |valid |existing |legal |full |current ){0,4}(?:right|permission|eligib(?:le|ility)|entitled|eligible) to work in (?:the )?([A-Z][\p{L}.]*(?: [A-Z][\p{L}.]*){0,2})/u,
  /\b(?:valid |existing )?(US|U\.S\.|UK|EU|UAE|Canadian|Australian|German|Swiss|British|American|Singapore|Indian|Irish|Dutch) (?:work (?:permit|visa|authori[sz]ation|rights)|citizens?(?:hip)?(?: only| required| or green card(?: holders?)?)?|residence visa)/u,
  /\b(US|U\.S\.|UK|EU|Canadian|Australian) (?:persons?|nationals?) only\b/u,
];
const CLEARANCE = /\b(?:active |current |valid |an? ){0,4}(?:security clearance|secret clearance|top secret|ts\/sci|sc clear(?:ed|ance)|dv clear(?:ed|ance)|baseline clearance|nv1|public trust(?= (?:clearance|required|requirements?|position|eligib)))\b/i;
const NO_SPONSOR = /\b(?:no|not|cannot|can't|unable to|won't|will not|don't|do not|without) (?:able to )?(?:offer |provide |currently ){0,4}(?:visa )?sponsor(?:ship|ing)?\b/i;
const ADJECTIVES: Record<string, string> = { canadian: "Canada", australian: "Australia", german: "Germany", swiss: "Switzerland", british: "UK", american: "US", indian: "India", irish: "Ireland", dutch: "Netherlands" };

export function permitIn(text: string): { said: string; in: Country[] } | null {
  const t = text.slice(0, 6000);
  for (const re of PERMITS) {
    const m = re.exec(t);
    if (!m || !asked(t, m.index, m[0].length)) continue;
    const p = placesIn(ADJECTIVES[m[1].toLowerCase()] ?? m[1]);
    if (p.countries.length) return { said: m[0].trim().replace(/\s+/g, " ").slice(0, 90), in: p.countries };
  }
  const c = CLEARANCE.exec(t);
  if (c && !/\bno (?:security )?clearance|clearance (?:is )?not\b/i.test(t)) return { said: c[0].trim().replace(/\s+/g, " ").slice(0, 90), in: [] };
  const s = NO_SPONSOR.exec(t);
  return s ? { said: s[0].trim().replace(/\s+/g, " ").slice(0, 90), in: [] } : null;
}

/** Everything above, for one listing. */
export function factsOf(f: Pick<Found, "title" | "text" | "location" | "budget" | "postedAt"> & Partial<Pick<Found, "tags" | "client" | "employment" | "places">>, ai: AiReading | null = null): Facts {
  const text = `${f.title}\n${f.text}`;
  const tag = f.tags?.find((x) => /^(?:remote|hybrid)$/i.test(x.trim()));
  const reading = withAi(readPost({ title: f.title, text: f.text, location: f.location, places: f.places, client: f.client, employment: f.employment, tags: f.tags }), ai);
  if (reading.open.mode === null && tag) reading.open.mode = tag.trim().toLowerCase() as WorkMode;
  const { open } = reading;
  const at = placesIn(f.location);
  const posted = Date.parse(f.postedAt ?? "");
  return {
    mode: open.mode,
    pay: payOf(f.budget, text, at.countries.length === 1 && !/\bUSD\b|\bUS\$/.test(text) ? DOLLARS[at.countries[0]] : undefined),
    months: monthsIn(text, Number.isFinite(posted) ? posted : Date.now()),
    hours: hoursIn(text),
    years: reading.years,
    anywhere: open.anywhere,
    only: open.only,
    onlySaid: open.onlySaid,
    zone: open.zone,
    who: open.who,
    permit: open.permit,
    permitIn: open.permitIn,
    reading,
  };
}
