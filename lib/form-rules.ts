import type { AnswerBasis, FormQuestion, FormReply } from "./ai";
import { fitTime, inWords, type YearsAnswer, type YearsQuestion } from "./experience";
import { humanize, scrubTraps } from "./post-asks";
import { textChecks, unbackedFigures, type Backing } from "./text-checks";

/**
 * What may go into a form's field by itself, and what waits for a yes. Rules only: the AI suggests,
 * these decide. Questions about the right to work, the law, who referred you or whether you've worked
 * there are yours to answer: nothing is put in, and something is offered only when you've said it
 * yourself before. Pay comes from your own words or not at all; and a text with a figure, skill or
 * link that nothing backs up is never filled in silently.
 */

export type Topic = "rights" | "legal" | "referral" | "before" | "pay" | "start" | "other";

const TOPICS: [Topic, RegExp][] = [
  ["rights", /\b(?:authori[sz]ed|authori[sz]ation|eligible|eligibility|legally|permitted|entitled|right|permission)\b.{0,40}\bwork\b|\bwork (?:permit|visa|authori[sz]ation|eligibility|status)|\bvisas?\b|\bsponsor\w*|\bcitizen\w*|\bimmigration\b|\bgreen card\b|\bpermanent resident\w*|\bnationality\b/i],
  ["legal", /\b(?:convict\w*|criminal|felon\w*|offen[cs]es?|background|non[- ]?compete|non[- ]?disclosure|restrictive covenants?|litigation|lawsuits?|bankrupt\w*|dismiss(?:ed|al)|terminated|fired|laid off|disciplin\w*|abscond\w*|blacklist\w*|debar\w*|sanction\w*|conflicts? of interest|government official|politically exposed|export control\w*|clearance|drug (?:test|screen)\w*|service bond|under oath|dual employment|moonlight\w*)\b/i],
  ["referral", /\brefer(?:red|ral|rals|rer|ring|ence|ences)\b|\bknow any(?:one|body)\b|\brelatives?\b|\bfamily members?\b|\brelated to (?:any|some)/i],
  ["before", /\b(?:worked|employed|applied|interviewed|been an? (?:employee|contractor|intern))\b.{0,30}\b(?:for|at|by|to|with) (?:us|our|this company|[A-Z])|\b(?:former|current|previous|ex)[- ]employee\b/],
  ["pay", /\b(?:salary|ctc|compensation|remuneration|wages?|package|pay|(?:hourly|daily|day|monthly|expected|desired|your) rates?|rate expectations?)\b/i],
  ["start", /\bnotice\b|\bstart date\b|\b(?:when|how soon|how quickly|earliest|date)\b.{0,40}\b(?:start|join|begin|available)\b|\bavailab(?:le|ility) (?:to|date|from)\b|\blast working day\b|\bjoining\b/i],
];

export const topicOf = (q: Pick<FormQuestion, "label" | "help">): Topic => TOPICS.find(([, re]) => re.test(q.label))?.[0] ?? "other";

export interface FieldAnswer {
  answer: string | string[];
  /** unsure: shown to you with its reason, filled only once you say yes */
  basis: AnswerBasis;
  confidence: "high" | "medium" | "low";
  why: string;
  /** what it rests on, in words ("Full stack developer, Acme (Jan 2022 – Dec 2023)") */
  evidence: string[];
  from: "you" | "dates" | "ai" | "none";
  /** only you can say it: never put into the form for you, and a form that asks it never goes out by itself */
  yours?: true;
}

const NOTHING: FieldAnswer = { answer: "", basis: "unsure", confidence: "low", why: "", evidence: [], from: "none" };
export const leave = (why: string): FieldAnswer => ({ ...NOTHING, why });
export const isEmpty = (a: string | string[]): boolean => (Array.isArray(a) ? a.length === 0 : !a.trim());

// ---------------------------------------------------------------- "how many years…"

/** The calculator's answer in the field's own shape. Null: this field wants words, so the AI writes them (with the sum given to it). */
export function timeAnswer(q: FormQuestion, asked: YearsQuestion, a: YearsAnswer | null, names: (id: string) => string): FieldAnswer | null {
  if (q.type === "long" || q.type === "tags" || q.type === "multi" || q.type === "date") return null;
  if (!a) return leave("Nothing on your résumé says how long. Tell ColdDoor once, and it's kept.");
  const evidence = a.evidence.map(names);
  const from = a.evidence[0] === "you" ? "you" : "dates";
  // "do you have experience with X?": your own résumé naming it is a yes, even without a date
  if (asked.atLeast === 0 && a.months === 0 && a.unknown && from === "dates") {
    const yes = fitTime(1, asked, q);
    return yes ? { answer: yes, basis: "known", confidence: "high", why: "Your résumé names it.", evidence, from } : null;
  }
  if (a.unknown) return leave(a.why);
  const value = fitTime(a.months, asked, q);
  if (value === null) return { ...leave(`${a.why} None of this field's choices says that.`), evidence };
  const sure = a.confidence === "high";
  return { answer: value, basis: sure ? "known" : "unsure", confidence: a.confidence, why: a.why, evidence, from };
}

// ---------------------------------------------------------------- pay

const MULT: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, lpa: 1e5, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, l: 1e5, crore: 1e7, crores: 1e7, cr: 1e7 };
const amounts = (s: string): number[] =>
  [...s.toLowerCase().matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(lpa|lakhs?|lacs?|crores?|cr|thousand|k|m|l)?(?![a-z])/g)].map((m) => Number(m[1].replace(/,/g, "")) * (MULT[m[2] ?? ""] ?? 1)).filter((n) => Number.isFinite(n) && n > 0);

/** Is every amount in the answer one you gave, as it is or by the month, the year or in lakhs? Another currency isn't. */
export function payBacked(answer: string, mine: string): boolean {
  const said = amounts(answer);
  if (!said.length) return true; // "negotiable": no figure to check
  const currency = (s: string) => (/₹|\binr\b|\brs\.?\b|\blpa\b|lakhs?|lacs?|crore/i.test(s) ? "inr" : (/\b(usd|eur|gbp|aed|sgd|aud|cad)\b/i.exec(s)?.[1].toLowerCase() ?? (/\$/.test(s) ? "usd" : /€/.test(s) ? "eur" : /£/.test(s) ? "gbp" : null)));
  const [a, b] = [currency(answer), currency(mine)];
  if (a && b && a !== b) return false;
  const known = amounts(mine).flatMap((n) => [n, n / 12, n * 12, n / 1e5, n / 1e3, n / 1e5 / 12]);
  return said.every((n) => known.some((k) => Math.abs(k - n) <= Math.max(0.01 * k, 0.005)));
}

// ---------------------------------------------------------------- what the AI said

/** Cuts text to a box's limit, at the end of a sentence when one fits. */
export function fitLimit(text: string, max?: number): string {
  if (!max || text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf(".\n"));
  return (end > max * 0.5 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "")).trim();
}

const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

/** What a post asks of applicants, to keep out of an answer ("start with the word banana"). */
type Traps = Parameters<typeof scrubTraps>[1];

/** The answer in the shape its field takes: an option word for word, a real number or date, text without traps. Empty when it isn't one. */
export function shaped(q: FormQuestion, r: Pick<FormReply, "answer" | "choices">, traps: Traps): string | string[] {
  const clean = (v: string) => (/\[(ADD|link|insert|your)\b/i.test(v) || /\{[a-z_ ]+\}/i.test(v) ? "" : v.trim());
  if (q.type === "multi" || q.type === "tags") {
    const picked = (r.choices?.length ? r.choices : r.answer.split(/\s*[,;\n]\s*/)).map(clean).filter(Boolean);
    return [...new Set(q.options?.length ? picked.map((v) => q.options!.find((o) => same(o, v))).filter((o): o is string => Boolean(o)) : picked.slice(0, 12))];
  }
  const v = clean(r.answer ?? "");
  if (!v) return "";
  if (q.type === "select" || q.type === "radio") return q.options?.find((o) => same(o, v)) ?? "";
  if (q.type === "number") {
    const n = /^-?\d[\d,]*(?:\.\d+)?$/.test(v) ? Number(v.replace(/,/g, "")) : NaN;
    if (!Number.isFinite(n) || (q.min !== undefined && n < q.min) || (q.most !== undefined && n > q.most)) return "";
    return String(q.step && q.step >= 1 ? Math.floor(n / q.step + 1e-9) * q.step : n);
  }
  if (q.type === "date") return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : "";
  if (q.type === "tick") return /^(yes|true|tick|checked)$/i.test(v) ? "yes" : "no";
  if (q.type === "combo") return v.slice(0, 200);
  const singleLine = q.type !== "long";
  return fitLimit(humanize(scrubTraps(v, traps, { singleLine }), { singleLine }), q.max);
}

export interface FormBacking {
  /** the facts the AI was given, by id */
  facts: Map<string, string>;
  backing: Backing;
  /** your own words on pay and on when you can start, "" when you haven't said */
  pay: string;
  start: string;
}

const YOURS: Partial<Record<Topic, string>> = {
  rights: "Only you can say this one.",
  legal: "A legal question: yours to answer.",
  referral: "Only you know this one.",
  before: "Only you know whether you've been in touch with them before.",
};
/** Which facts are your own words about the very thing it asks: a standard answer (S…), or one you gave on another form (A…). */
export function saidAbout(q: Pick<FormQuestion, "label" | "help">, facts: Map<string, string>): string[] {
  const topic = topicOf(q);
  const about = TOPICS.find(([t]) => t === topic)?.[1];
  return about ? [...facts].filter(([id, text]) => /^[SA]\d+$/.test(id) && about.test(text)).map(([id]) => id) : [];
}

/** A question only you can answer, with nothing offered for it. Null: it isn't one of those. */
export function yoursToSay(q: Pick<FormQuestion, "label" | "help">): FieldAnswer | null {
  const why = YOURS[topicOf(q)];
  return why ? { ...leave(why), yours: true } : null;
}

/** What the AI suggested, judged: filled in, offered for your yes, or left to you. */
export function judged(q: FormQuestion, r: FormReply, traps: Traps, k: FormBacking): FieldAnswer {
  const answer = shaped(q, r, traps);
  const why = (r.why ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const evidence = [...new Set(r.from ?? [])].map((id) => k.facts.get(id)).filter((x): x is string => Boolean(x)).map((x) => x.split("\n")[0].slice(0, 160));
  const yours = yoursToSay(q);
  // not what the AI makes of your profile: only what you've said in so many words, and then still yours to confirm
  if (yours) {
    const said = saidAbout(q, k.facts);
    return !isEmpty(answer) && r.from?.some((id) => said.includes(id)) ? { ...yours, answer, why: `${yours.why} This is from your own answers: check that it fits here.`, evidence, from: "ai" } : yours;
  }
  if (r.refused && isEmpty(answer)) return leave(r.refused.replace(/\s+/g, " ").slice(0, 200));
  if (isEmpty(answer)) return leave(!isEmpty(r.choices?.length ? r.choices : r.answer) ? "The AI's answer doesn't fit this field." : why || "Your profile doesn't say.");
  const topic = topicOf(q);
  const ask = (reason: string, confidence: FieldAnswer["confidence"] = "medium"): FieldAnswer => ({ answer, basis: "unsure", confidence, why: reason, evidence, from: "ai" });
  const words = Array.isArray(answer) ? answer.join(", ") : answer;
  // "to show you read this, mention pineapple": a check on you, so not something to pass without you
  const check = traps.checks.find((c) => c.tokens.some((t) => words.toLowerCase().includes(t.toLowerCase())));
  if (check) return ask(`The post asks people to write this (“${check.sentence.slice(0, 140)}”). Leave it in only if you want to.`);
  if (topic === "pay") {
    if (!k.pay.trim()) return leave("You haven't said what pay you want. Add it to your answers on the Profile page.");
    if (!payBacked(words, k.pay)) return ask(`Check the amount: you've said ${k.pay.trim().slice(0, 80)}.`);
  }
  if (topic === "start" && !k.start.trim()) return ask("You haven't said when you can start. Check it, and it's kept.", "low");
  if (q.type === "long" || q.type === "short" || q.type === "combo") {
    const figures = topic === "pay" ? [] : unbackedFigures(words, `${k.backing.profile}\n${k.backing.post}\n${q.label}`);
    const doubts = [...(figures.length ? [`${figures.map((f) => `“${f}”`).join(", ")} isn't on your profile or in the post.`] : []), ...textChecks({ subject: "", body: words }, { ...k.backing, question: q.label })];
    if (doubts.length) return ask(`Check this first: ${doubts.join(" ")}`.slice(0, 500));
  }
  if (r.basis === "unsure") return ask(why || "Nothing on your profile settles this one.", r.confidence ?? "low");
  if (r.confidence === "low") return ask(why || "The AI isn't sure about this one.", "low");
  // said to be a fact, with nothing named that says so
  if (r.basis === "known" && !evidence.length && r.from !== undefined) return ask(why ? `${why} Nothing on your profile was named for it.` : "Nothing on your profile was named for this one.");
  return { answer, basis: r.basis ?? "known", confidence: r.confidence ?? "high", why, evidence, from: "ai" };
}

/** What the calculator knows, for the AI to write with instead of adding up itself. */
export const timeLine = (what: string, months: number): string => `${what}: ${inWords(months)} (${Math.floor((months / 12) * 10) / 10} years)`;
