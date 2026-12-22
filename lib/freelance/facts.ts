import { limitsIn, placesIn, zoneIn, type Country } from "../places";
import type { Budget, Found } from "./fetch";

/**
 * What a listing says about the deal, read from its words by rules a person can follow: pay, length,
 * hours, years asked, where you must be, whose working day, and who may apply. Only what's written:
 * a thing it doesn't say is null, never a guess. A post is somebody else's text: it's read here,
 * and nothing in it is ever followed.
 */

export type WorkMode = "remote" | "hybrid" | "onsite";
export type Per = "hour" | "day" | "week" | "month" | "year" | "project";

export interface Pay {
  min: number | null;
  max: number | null;
  /** as the post gives it; null when it names none. Never converted. */
  currency: string | null;
  per: Per | null;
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
}

/** As kept with a listing: also its pay by the hour in its own currency, and how many hours apart the working days are. */
export interface KeptFacts extends Facts {
  hr: number | null;
  apart: number | null;
}

export const NO_FACTS: Facts = { mode: null, pay: null, months: null, hours: null, years: null, anywhere: false, only: [], onlySaid: "", zone: null, who: null, permit: null, permitIn: [] };

const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, eighteen: 18, twenty: 20, thirty: 30, forty: 40 };
const NUM = "(?:\\d{1,3}(?:\\.\\d)?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|eighteen|twenty|thirty|forty)";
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
  $: "USD", "€": "EUR", "£": "GBP", "₹": "INR", "rs.": "INR", rs: "INR", "₱": "PHP", "₦": "NGN", "₪": "ILS", "₺": "TRY", "₴": "UAH", "₩": "KRW", "¥": "JPY", "zł": "PLN", "kč": "CZK", "฿": "THB", "₫": "VND",
};
const CODES = "USD|EUR|GBP|INR|AED|SAR|QAR|KWD|BHD|OMR|PLN|CZK|HUF|RON|BGN|CHF|SEK|NOK|DKK|ISK|CAD|AUD|NZD|SGD|HKD|MYR|THB|IDR|PHP|VND|JPY|KRW|TWD|CNY|BRL|MXN|ARS|CLP|COP|PEN|ZAR|NGN|KES|GHS|EGP|MAD|ILS|TRY|UAH|PKR|BDT|LKR|NPR";
const NAMES: Record<string, string> = { euro: "EUR", euros: "EUR", dollars: "USD", dollar: "USD", pounds: "GBP", rupees: "INR", dirhams: "AED", dirham: "AED", zloty: "PLN", zlotys: "PLN", reais: "BRL", rand: "ZAR", naira: "NGN", pesos: "PHP", francs: "CHF" };
const SYM = "(?:US\\$|CA\\$|CAD\\$|C\\$|AU\\$|AUD\\$|A\\$|NZ\\$|SG\\$|S\\$|HK\\$|R\\$|MX\\$|NT\\$|\\$|€|£|₹|Rs\\.?(?=\\s?\\d)|₱|₦|₪|₺|₴|₩|¥|฿)";
const AMOUNT = "\\d{1,3}(?:[ ,.'’ ]\\d{3})+(?:[.,]\\d{1,2})?|\\d{1,7}(?:[.,]\\d{1,2})?";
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
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, "");
  else if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  return Number(s);
}
const times = (k: string | undefined): number => (!k ? 1 : /k/i.test(k) && !/lakh|lac|lpa/i.test(k) ? 1000 : /lakh|lac|lpa/i.test(k) ? 100_000 : 1);

const PER: [RegExp, Per][] = [
  [/^\s?(?:\(?(?:net|gross|usd|eur|gbp|inr|pln|aed)?\)?\s?)?(?:\/|per|an?|each|every|p\/?)\s?(?:billable |working )?(?:hours?|hr|hrs|h)\b|^\s?(?:hourly|ph\b)/i, "hour"],
  [/^\s?(?:\(?(?:net|gross|usd|eur|gbp|inr|pln|aed)?\)?\s?)?(?:\/|per|an?|each|every|p\/?)\s?(?:working )?(?:days?|d)\b|^\s?(?:daily|per diem|pd\b|p\.d\.)/i, "day"],
  [/^\s?(?:\/|per|an?|each|every)\s?(?:weeks?|wk)\b|^\s?weekly/i, "week"],
  [/^\s?(?:\(?(?:net|gross|usd|eur|gbp|inr|pln|aed)?\)?\s?)?(?:\/|per|an?|each|every)\s?(?:months?|mo|mth|m)\b|^\s?(?:monthly|pcm\b|p\.m\.|pm\b)/i, "month"],
  [/^\s?(?:\(?(?:net|gross|usd|eur|gbp|inr|pln|aed)?\)?\s?)?(?:\/|per|an?|each|every)\s?(?:years?|yr|y|annum)\b|^\s?(?:annually|yearly|annual|p\.?a\.?(?![a-z])|base salary)/i, "year"],
  [/^\s?(?:\(?\s?)?(?:fixed|flat|total|for the (?:whole |entire |full )?(?:project|job|build|work|thing)|per (?:project|video|article|post|piece|word|page|design|episode|image|asset|report|visit|event)|all[- ]in|budget|one[- ]off|lump sum)\b/i, "project"],
];
const BEFORE: [RegExp, Per][] = [
  [/\b(?:hourly(?: rate)?|per hour|rate per hour)\W{0,12}(?:is |of |from |up to |approx\.? ?)?$/i, "hour"],
  [/\b(?:day rate|daily rate|per day|daily)\W{0,12}(?:is |of |from |up to |approx\.? ?)?$/i, "day"],
  [/\b(?:monthly(?: (?:rate|pay|salary|budget|retainer|fee))?|per month)\W{0,12}(?:is |of |from |up to |approx\.? ?)?$/i, "month"],
  [/\b(?:annual(?: salary)?|yearly|per year|base(?: salary)?|salary(?: range)?|ote)\W{0,12}(?:is |of |from |up to |between |range |: )?$/i, "year"],
  [/\b(?:budget|fixed(?:[- ](?:price|fee))?|flat fee|project fee|total)\W{0,14}(?:is |of |for this is |around |about |approx\.? ?|up to |between |roughly |~ ?){0,4}$/i, "project"],
];
/** Money that isn't what you'd be paid: funding, sales, users, prizes, fees, insurance. */
const NOT_PAY_BEFORE = /\b(?:raised|raising|funding|funded|backed by|revenue|arr|mrr|valuation|valued at|worth|sales of|turnover|manag(?:e|ing) (?:a )?budgets? of|ad spend(?: of)?|spend(?:ing)?|processed|processing|over|saved|saving|grew|grow(?:n|ing)? (?:to|from)|customers? pay|clients? pay|stipend|allowance|bonus(?:es)?(?: of)?|referral|equipment|learning|fee of|deposit(?: of)?|you(?:'ll| will)? pay (?:a |an )?|pay (?:a |an )(?:small |one-time )?(?:fee |deposit )?(?:of )?|cost(?:s|ing)?|discount|prize|grant(?: of)?|insurance(?: of)?|series [a-e](?: of)?|budgets? (?:of|up to|between) [^.]{0,12})\W{0,6}(?:about |around |over |up to |of |a )?$/i;
const NOT_PAY_AFTER = /^\s?(?:\+)?\s?(?:m\b|mm\b|mn\b|million|billion|bn\b|b\b|in (?:funding|revenue|arr|sales|ad spend)|arr\b|mrr\b|of (?:funding|revenue|arr)|raised|stipend|allowance|bonus|signing|equipment|deposit|registration|fee\b|budget for (?:ads|training|learning)|(?:a|per|each) (?:year )?(?:learning|training) budget)/i;
const PAY_WORDS = /\b(?:pay(?:s|ing|ment|rate)?|paid|rates?|salary|compensation|comp|budget|offer(?:ing)?|remuneration|earn|fee|wage|ctc|package|range)\b/i;

export function payIn(text: string): Pay | null {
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
      currency = g.code ? g.code.toUpperCase() : (SYMBOLS[g.sym!.toLowerCase()] ?? null);
      // "₹12-18 LPA", "$90-110k": what multiplies the last number multiplies the first
      const kb = times(g.bk);
      const ka = g.ak?.trim() ? times(g.ak) : g.b && amount(g.a) < 1000 ? kb : 1;
      lo = amount(g.a) * ka;
      hi = g.b ? amount(g.b) * kb : null;
      if (/lpa/i.test(`${g.ak}${g.bk}`)) per = "year";
      // "$100 CAD", "$45 AUD/hour"
      const says = new RegExp(`^\\s?(${CODES})\\b`).exec(after);
      if (says && currency === "USD") currency = says[1];
    } else {
      const u = g.after!.toLowerCase();
      currency = SYMBOLS[u] ?? NAMES[u] ?? g.after!.toUpperCase();
      const kd = times(g.dk);
      const kc = g.ck?.trim() ? times(g.ck) : g.d && amount(g.c!) < 1000 ? kd : 1;
      lo = amount(g.c!) * kc;
      hi = g.d ? amount(g.d) * kd : null;
    }
    if (!(lo > 0) || (hi !== null && !(hi > 0))) continue;
    if (hi !== null && hi < lo) hi = null; // "$50 - 3 days": not a range
    const rest = after.replace(new RegExp(`^\\s?(?:${CODES})\\b`), "").replace(/^\s?\+/, "").replace(/^\s?(?:net|gross|b2b)?(?:\s?\+\s?vat)?/i, "");
    per ??= PER.find(([re]) => re.test(rest))?.[1] ?? PER.find(([re]) => re.test(after))?.[1] ?? BEFORE.find(([re]) => re.test(before))?.[1] ?? null;
    const near = PAY_WORDS.test(before) || PAY_WORDS.test(after);
    if (!per && near) {
      // a plain amount after "salary" or "rate": what it can only be
      if (/\brate/i.test(before) && lo < 300) per = "hour";
      else if (/\bsalary|compensation|ctc|package/i.test(before + after) && lo >= 12_000) per = "year";
      else if (/\bbudget\b/i.test(before + after)) per = "project";
    }
    if (!per && !near && !/k$/i.test(m[0].trim())) continue;
    const min = /\b(?:up to|max(?:imum)?(?: of)?|not more than|until)\W{0,4}$/i.test(before) && hi === null ? null : lo;
    const max = hi ?? (min === null ? lo : /\b(?:from|starting at|at least|min(?:imum)?(?: of)?|start(?:s|ing) (?:at|from))\W{0,4}$/i.test(before) || /^\s?\+/.test(after) || /\+$/.test(m[0]) ? null : lo);
    const points = (per ? 4 : 0) + (near ? 2 : 0) + (hi !== null ? 1 : 0);
    if (!best || points > best.points) best = { pay: { min, max, currency, per }, points, at: m.index };
  }
  return best?.pay ?? null;
}

/** The source's own pay field, else what the post says. A field without a currency or a period is completed from the text when the amounts agree. */
export function payOf(b: Budget | null, text: string): Pay | null {
  const said = payIn(text);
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
const LONG_BEFORE = /\b(?:contract(?: (?:length|duration|period|term))?|duration|length|term|for(?: (?:a|an|the|at least|about|approximately|around|up to|roughly|the next|an initial|a minimum of|a period of|the first)){0,4}|initial(?:ly)?|engagement|period of|lasting|lasts?|timeline|over(?: the next)?|takes?|runs?(?: for)?|running|assignment|approx(?:imately)?\.?|about|around|roughly|expected|estimated|minimum(?: of)?|project|within|cover(?: for)?|temporary|fixed[- ]term(?: of)?|ftc|is an?|an?|role is|position is)\W{0,5}$/i;
const LONG_AFTER = /^\W{0,3}(?:(?:initial|rolling|fixed(?:[- ]term)?|minimum|renewable|extendable|remote|paid|temporary|b2b|freelance|full[- ]time|part[- ]time|maternity|parental|w-?2|c2c) ){0,3}(?:contract|engagement|project|assignment|fixed|term|ftc|duration|rolling|extension|maternity|parental|cover|gig|placement|mission|stint|job|role|position|minimum|initially|long|build|sprint|trial|campaign|to start|with (?:a |the )?(?:possible|possibility|option|chance|view|potential|likely)|,? ?(?:extendable|renewable|extension|with extension|possible extension|\+ ext)|,? ?(?:initially|likely to|may be extended|then))/i;
const NOT_LONG = /\b(?:experience|probation|notice|vacation|leave|holiday|severance|runway|old|ago|warranty|guarantee|history|track record|in (?:business|operation|a row))\b/i;
const NOT_LONG_BEFORE = /\b(?:every|within the (?:last|past)|in the (?:last|past)|last|past|first|after|probation(?:ary)?(?: period)?(?: of)?|notice(?: period)?(?: of)?|once every|founded|over the (?:last|past)|experience(?: of)?|at least|min(?:imum)?\.?)\W{0,4}(?:the )?$/i;
const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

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
    if (/^y/.test(unit) && (n > 5 || !sure)) continue;
    const months = /^w/.test(unit) ? Math.round((n / 4.345) * 10) / 10 : /^y/.test(unit) ? n * 12 : n;
    if (months > 0 && months <= 60) return months;
  }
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
  const h = new RegExp(`(?<![\\w.])(${NUM})\\s?(?:(?:-|–|—|to)\\s?(${NUM}))?\\s?\\+?\\s?[- ]?(?:h|hrs?|hours?)\\.?\\s?(?:of work )?(?:\\/|per|a|each|every|-)?\\s?(?:week|wk|weekly)\\b`, "i").exec(t);
  if (h) {
    const n = toNumber(h[2]) ?? toNumber(h[1]);
    if (n && n <= 80) return n;
  }
  const d = new RegExp(`(?<![\\w.])(${NUM})\\s?(?:(?:-|–|to|or)\\s?(${NUM}))?\\s?days?\\s?(?:\\/|per|a|each)\\s?week\\b(?!\\s*(?:in|at|from|on) (?:the |our |an? )?(?:office|site|studio|hub|home))`, "i").exec(t);
  if (d && !/\b(?:office|on[- ]?site|hybrid|in[- ]person|home)\b/i.test(t.slice(Math.max(0, d.index - 45), d.index + d[0].length + 30))) {
    const n = toNumber(d[2]) ?? toNumber(d[1]);
    if (n && n <= 7) return n * 8;
  }
  return null;
}

export function yearsIn(text: string): number | null {
  const t = text.slice(0, 6000);
  for (const m of t.matchAll(new RegExp(`(?<![\\w.$€£])(${NUM})\\s?(?:(?:-|–|—|to)\\s?(${NUM}))?\\s?\\+?\\s?(?:or more )?(?:years?|yrs?)\\b['’]?`, "gi"))) {
    const n = toNumber(m[1]);
    if (n === null || n > 25) continue;
    const before = t.slice(Math.max(0, m.index - 60), m.index);
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 70);
    if (/^\W{0,3}(?:old|contract|fixed|term|ago|warranty|in business|engagement|visa|agreement|lease|programme|program|plan)\b/i.test(after)) continue;
    if (/\b(?:we(?:'ve| have)|our (?:team|company|agency|studio)|founded|for (?:over|more than)?|over the (?:last|past)|last|past|celebrating|the company)\W{0,25}$/i.test(before) && !/\bexperience\b/i.test(after.slice(0, 30))) continue;
    if (/\b(?:exp(?:erience)?|background|practi[cs]e|track record|post[- ]qualif\w*|pqe|in (?:a |an )?(?:similar|the|this|\w+ing)|of (?:hands|professional|relevant|commercial|working|solid|proven|industry)|working|building|with|as an?|doing|writing|using|developing|designing|managing)\b/i.test(after) || /\b(?:exp(?:erience)?|minimum(?: of)?|at least|min\.?|must have|requires?|requirements?:?|need|you have|you've got|you bring)\W{0,14}$/i.test(before)) return n;
  }
  return null;
}

// ---------------------------------------------------------------- where, and who may apply

const OFFICE_DAYS = new RegExp(`\\b${NUM}(?:\\s?(?:-|–|to|or)\\s?${NUM})?\\s?days?\\s?(?:\\/|per|a|each)?\\s?(?:week|wk)?\\s?(?:in|at|from|on)[ -](?:the |our )?(?:office|site|studio|hub)`, "i");

export function modeOf(location: string, text: string): WorkMode | null {
  const at = location.toLowerCase();
  if (/\bhybrid\b/.test(at)) return "hybrid";
  if (/\bremote\b|\banywhere\b|\bworldwide\b|\bwork from home\b|\bwfh\b|\bhome[- ]based\b/.test(at)) return "remote";
  if (/\bon[- ]?site\b|\bin[- ](?:office|person)\b/.test(at)) return "onsite";
  const t = text.slice(0, 5000);
  if (/\b(?:not|no|isn't|is not) (?:a )?(?:remote|wfh)\b|\bno remote\b|\bremote (?:work )?(?:is )?not (?:possible|available|an option|offered)\b|\bon[- ]?site only\b|\b(?:100%|fully|must be) on[- ]?site\b/i.test(t)) return "onsite";
  if (OFFICE_DAYS.test(t) || /\bhybrid (?:work|role|working|position|setup|model|schedule|policy|arrangement|remote)\b|\b(?:is|this is|role is|work(?:ing)?:?|setup:?|location:?) (?:a )?hybrid\b|\bhybrid[,.(]/i.test(t)) return "hybrid";
  if (/\b(?:fully|100%|completely|entirely|permanently) remote\b|\bremote[- ](?:first|only|friendly|role|position|job|contract|work|ok|team|project|anywhere|within|from|in|across|\(|,|\.|·|\|)|\bwork(?:ing)? (?:from (?:home|anywhere)|remotely)\b|\b(?:is|be|are|all) remote\b|\bremotely\b|^\s*remote\b|\n\s*remote\b|\bremote\s*$/im.test(t)) return "remote";
  if (/\bon[- ]?site\b|\bin[- ]person\b|\bin our (?:\w+ )?(?:office|studio|clinic|shop|store|showroom|warehouse)\b|\bat our (?:\w+ )?(?:office|studio|clinic|shop|store|school|site|hospital|showroom|warehouse)\b/i.test(t)) return "onsite";
  return null;
}

export function whoIn(text: string): Facts["who"] {
  const t = text.slice(0, 6000);
  if (/\bw-?2 (?:only|candidates only|employees only|basis only)\b|\b(?:only|must be|strictly) (?:on )?w-?2\b|\bno (?:c2c|corp[- ](?:to[- ])?corp|1099)\b|\b(?:c2c|corp[- ]to[- ]corp|1099)\b[^.\n]{0,25}\b(?:not (?:accepted|allowed|considered|possible|available)|won't be considered)\b|\bon (?:our )?w-?2\b(?![^.\n]{0,25}\b(?:or|\/)\b)/i.test(t)) return "employees";
  if (/\b(?:agencies|studios|companies|teams) (?:only|preferred)\b|\bno (?:individual )?freelancers\b|\bonly (?:agencies|studios|companies)\b/i.test(t)) return "companies";
  // "no recruitment agencies" is about recruiters, not about who does the work
  const noAgency = /\b(?:no|not|without|don't want|do not want|not looking for|please,? no|isn't for|sorry,? no|rather than|instead of)\b[^.\n!?]{0,25}?\b(?:agenc(?:y|ies)|studios?|dev shops?|software houses?|companies|outsourcing firms?)\b/i.exec(t);
  if (noAgency && !/\b(?:recruit\w*|staffing|headhunt\w*|third[- ]part(?:y|ies)|search)\b/i.test(t.slice(Math.max(0, noAgency.index - 25), noAgency.index + noAgency[0].length + 25))) return "individuals";
  if (/\bindividuals? (?:freelancers? |contractors? |developers? |designers? )?only\b|\b(?:solo|individual|independent) (?:freelancers?|contractors?|developers?|designers?|people) (?:only|preferred)\b|\bonly (?:individual|solo|independent) (?:freelancers?|contractors?|developers?|designers?)\b|\bfreelancers only\b/i.test(t)) return "individuals";
  return null;
}

const PERMITS: RegExp[] = [
  /\b(?:must be |be |are |legally |currently |fully ){0,4}authori[sz]ed to work in (?:the )?([A-Z][\p{L}.]*(?: [A-Z][\p{L}.]*){0,2})(?: without (?:visa )?sponsorship)?/u,
  /\b(?:the |a |valid |existing |legal |full |current ){0,4}(?:right|permission|eligib(?:le|ility)|entitled|eligible) to work in (?:the )?([A-Z][\p{L}.]*(?: [A-Z][\p{L}.]*){0,2})/u,
  /\b(?:valid |existing )?(US|U\.S\.|UK|EU|UAE|Canadian|Australian|German|Swiss|British|American|Singapore|Indian|Irish|Dutch) (?:work (?:permit|visa|authori[sz]ation|rights)|citizens?(?:hip)?(?: only| required| or green card(?: holders?)?)?|residence visa)/u,
  /\b(US|U\.S\.|UK|EU|Canadian|Australian) (?:persons?|nationals?) only\b/u,
];
const CLEARANCE = /\b(?:active |current |valid |an? ){0,4}(?:security clearance|secret clearance|top secret|ts\/sci|sc clear(?:ed|ance)|dv clear(?:ed|ance)|baseline clearance|nv1|public trust)\b/i;
const NO_SPONSOR = /\b(?:no|not|cannot|can't|unable to|won't|will not|don't|do not|without) (?:able to )?(?:offer |provide |currently ){0,4}(?:visa )?sponsor(?:ship|ing)?\b/i;
const ADJECTIVES: Record<string, string> = { canadian: "Canada", australian: "Australia", german: "Germany", swiss: "Switzerland", british: "UK", american: "US", indian: "India", irish: "Ireland", dutch: "Netherlands" };

export function permitIn(text: string): { said: string; in: Country[] } | null {
  const t = text.slice(0, 6000);
  for (const re of PERMITS) {
    const m = re.exec(t);
    if (!m) continue;
    const p = placesIn(ADJECTIVES[m[1].toLowerCase()] ?? m[1]);
    if (p.countries.length) return { said: m[0].trim().replace(/\s+/g, " ").slice(0, 90), in: p.countries };
  }
  const c = CLEARANCE.exec(t);
  if (c && !/\bno (?:security )?clearance|clearance (?:is )?not\b/i.test(t)) return { said: c[0].trim().replace(/\s+/g, " ").slice(0, 90), in: [] };
  const s = NO_SPONSOR.exec(t);
  return s ? { said: s[0].trim().replace(/\s+/g, " ").slice(0, 90), in: [] } : null;
}

/** Everything above, for one listing. */
export function factsOf(f: Pick<Found, "title" | "text" | "location" | "budget" | "postedAt">): Facts {
  const text = `${f.title}\n${f.text}`;
  const mode = modeOf(f.location, text);
  const at = placesIn(f.location);
  const limit = limitsIn(text);
  const permit = permitIn(text);
  // a location line is where you must be for on-site and hybrid work, and what a remote one is open to;
  // the words of the post say more when they name a place too
  const only = limit?.countries.length ? limit : at.countries.length && !at.anywhere ? at : null;
  const zone = zoneIn(`${f.location}\n${text}`);
  const posted = Date.parse(f.postedAt ?? "");
  return {
    mode,
    pay: payOf(f.budget, text),
    months: monthsIn(text, Number.isFinite(posted) ? posted : Date.now()),
    hours: hoursIn(text),
    years: yearsIn(text),
    anywhere: !only && (at.anywhere || /\b(?:work from anywhere|anywhere in the world|worldwide|globally remote|open to (?:candidates|applicants|people) (?:from )?(?:anywhere|worldwide)|location does(?:n't| not) matter|from anywhere)\b/i.test(text)),
    only: only?.countries ?? [],
    onlySaid: only ? only.named.join(", ").slice(0, 80) : "",
    zone: zone ? { from: zone.from, to: zone.to, overlap: zone.overlap, name: zone.name } : null,
    who: whoIn(text),
    permit: permit?.said ?? null,
    permitIn: permit?.in ?? [],
  };
}
