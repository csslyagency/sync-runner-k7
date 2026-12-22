import type { Found } from "./fetch";
import type { BusinessProfile } from "./profile";

/**
 * What kind of work a listing is, how fresh, how risky and how well it fits, by rules a person can
 * read (the reason is stored with it). Nothing here calls an AI; the AI can be asked later for the
 * ones left "uncertain".
 */

export type OpportunityClass =
  | "freelance"
  | "contract"
  | "b2b"
  | "part_time"
  | "fixed_term"
  | "consulting"
  | "agency"
  | "retainer"
  | "staff_augmentation"
  | "full_time"
  | "internship"
  | "irrelevant"
  | "uncertain";

export const CLASS_LABEL: Record<OpportunityClass, string> = {
  freelance: "Freelance",
  contract: "Contract",
  b2b: "B2B contract",
  part_time: "Part-time",
  fixed_term: "Fixed-term",
  consulting: "Consulting",
  agency: "Agency project",
  retainer: "Retainer",
  staff_augmentation: "Staff augmentation",
  full_time: "Full-time",
  internship: "Internship",
  irrelevant: "Not work",
  uncertain: "Unclear",
};

/** The kinds this workspace collects; full-time roles and internships belong to Regular Jobs. */
export const FREELANCE_CLASSES: OpportunityClass[] = ["freelance", "contract", "b2b", "part_time", "fixed_term", "consulting", "agency", "retainer", "staff_augmentation", "uncertain"];

export interface Classified {
  cls: OpportunityClass;
  confidence: number;
  reason: string;
}

const RULES: { cls: OpportunityClass; re: RegExp; what: string }[] = [
  { cls: "staff_augmentation", re: /\bstaff(ing)? augmentation\b/i, what: "staff augmentation" },
  { cls: "retainer", re: /\bon (a )?retainer\b|\bmonthly retainer\b/i, what: "a retainer" },
  { cls: "agency", re: /\b(looking for|seeking|need|hiring) (an? )?(dev(elopment)?|software|web|design|digital) (agency|studio|shop|partner)\b|\bdevelopment partner\b|\boutsourc(e|ing)\b/i, what: "an agency or development partner" },
  { cls: "b2b", re: /\bb2b (contract|basis)\b|\bon a b2b\b/i, what: "a B2B contract" },
  { cls: "freelance", re: /\bfreelanc(e|er|ing)\b/i, what: "freelance" },
  { cls: "contract", re: /\b(contract(or)?|c2c|corp[- ]to[- ]corp|1099)\b/i, what: "contract" },
  { cls: "fixed_term", re: /\b(fixed[- ]term|temporary|temp role|\d+[- ](month|week)s?[- ]contract)\b/i, what: "a fixed term" },
  { cls: "part_time", re: /\bpart[- ]time\b|\b\d{1,2}\s*(h|hrs|hours)\s*(\/|per|a)\s*week\b/i, what: "part-time" },
  { cls: "consulting", re: /\b(consultant|consulting|fractional|advisor)\b/i, what: "consulting" },
];

const label = (s: string) => s.trim().toLowerCase();

/** General job boards whose listings are full-time unless they say otherwise (Remote OK tags the rest). */
const FULL_TIME_BY_DEFAULT = new Set(["remoteok", "boards"]);
/** In a post's text (not its title or label), only these say what kind of work it is; "consulting" may be the company's business. */
const TEXT_KINDS = new Set<OpportunityClass>(["contract", "freelance", "part_time", "fixed_term", "b2b"]);

/** The source's own label first (it's what the client chose), then the words of the post. */
export function classify(f: Pick<Found, "title" | "text" | "employment" | "tags" | "source">): Classified {
  const kind = label(f.employment);
  const fromLabel: [RegExp, OpportunityClass][] = [
    [/^(contractor|contract)$/, "contract"],
    [/^freelance$/, "freelance"],
    [/^part[- ]time$/, "part_time"],
    [/^(temporary|temp)$/, "fixed_term"],
    [/^intern(ship)?$/, "internship"],
    [/^full[- ]time$/, "full_time"],
  ];
  const labelled = kind.split(/\s*,\s*/).map((k) => fromLabel.find(([re]) => re.test(k))?.[1]).filter(Boolean) as OpportunityClass[];
  const head = `${f.title}\n${f.text.slice(0, 700)}`;
  // a more specific kind in the post beats a plain "Contract" label (an agency project, a retainer…)
  const special = RULES.slice(0, 4).find((r) => r.re.test(head));
  if (special && labelled.some((c) => c !== "full_time")) return { cls: special.cls, confidence: 0.75, reason: `The post asks for ${special.what}.` };
  const work = labelled.find((c) => c !== "full_time" && c !== "internship");
  if (work) return { cls: work, confidence: 0.92, reason: `The listing says "${f.employment.trim()}".` };
  if (labelled.includes("internship")) return { cls: "internship", confidence: 0.9, reason: "The listing says it's an internship." };
  // full-time by its label (or by the board's habit): only a clear "contract", "freelance" or
  // "part-time" says otherwise; "Consultant" in a title is the role's name, not the kind of work
  const fullTime = labelled.includes("full_time");
  if (fullTime || (!labelled.length && FULL_TIME_BY_DEFAULT.has(f.source))) {
    const clear = RULES.find((r) => TEXT_KINDS.has(r.cls) && r.re.test(head));
    if (clear && fullTime) return { cls: "uncertain", confidence: 0.4, reason: `Listed as full-time, but the post mentions ${clear.what}.` };
    if (clear) return { cls: clear.cls, confidence: 0.6, reason: `Listed without a tag, but the post mentions ${clear.what}.` };
    return fullTime
      ? { cls: "full_time", confidence: 0.9, reason: "The listing says full-time." }
      : { cls: "full_time", confidence: 0.6, reason: "Listed without a contract or part-time tag, so most likely full-time." };
  }
  if (/^\s*intern(ship)?\b|\bintern(ship)?\s*$/i.test(f.title)) return { cls: "internship", confidence: 0.85, reason: "The title says internship." };
  const inTitle = RULES.find((r) => r.re.test(f.title));
  if (inTitle) {
    const both = /\bfull[- ]time\b/i.test(f.title);
    return { cls: inTitle.cls, confidence: both ? 0.6 : 0.85, reason: `The title says ${inTitle.what}${both ? " (and full-time: it may be either)" : ""}.` };
  }
  const inText = RULES.find((r) => r.re.test(head));
  if (inText) return { cls: inText.cls, confidence: 0.65, reason: `The post mentions ${inText.what}.` };
  return { cls: "uncertain", confidence: 0.3, reason: "Neither the listing nor the post says what kind of work it is." };
}

/** Warning signs: these are shown, and never applied to by themselves. */
export function riskFlags(f: Pick<Found, "title" | "text">): string[] {
  const t = `${f.title}\n${f.text}`;
  const flags: string[] = [];
  if (/\b(registration|application|training|onboarding|starter kit|processing) fee\b|\bpay (a |an )?(small )?(fee|deposit)\b|\bupfront payment\b/i.test(t)) flags.push("asks for a payment from you");
  if (/\b(paid|payment|salary) (only )?in (crypto|bitcoin|usdt|btc|eth)\b|\busdt\b/i.test(t)) flags.push("pays in crypto");
  if (/\b(telegram|whatsapp|signal)\b/i.test(t) && !/https?:\/\//.test(t)) flags.push("contact only by a chat app");
  if (/\b(passport|ssn|social security|aadhaar|bank account (number|details)|credit card)\b/i.test(t)) flags.push("asks for personal documents or bank details");
  if (/\$\s?\d{3,}\s*(\/|per|an?)\s*(hour|hr)\b/i.test(t) && /\b(no experience|easy|from home)\b/i.test(t)) flags.push("pay that sounds too good");
  return flags;
}

/** The same role found twice (another source, a repost): client and title, tidied. */
export function fingerprint(f: Pick<Found, "title" | "client">): string {
  const tidy = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/\b(remote|contract(or)?|freelance|part[- ]time|full[- ]time|hybrid|urgent|hiring)\b/g, " ")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  return `${tidy(f.client)}|${tidy(f.title)}`;
}

/** How fresh, from when it was posted (not when it was found). */
export type Freshness = "critical" | "very_high" | "high" | "normal" | "low" | "optional" | "old" | "unknown";
export const FRESHNESS_LABEL: Record<Freshness, string> = {
  critical: "Just posted",
  very_high: "Within the hour",
  high: "Today, recent",
  normal: "Today",
  low: "Yesterday",
  optional: "2–3 days ago",
  old: "Older",
  unknown: "Posting time unknown",
};
export function freshness(postedAt: string | null, at = Date.now()): Freshness {
  const t = Date.parse(postedAt ?? "");
  if (!Number.isFinite(t)) return "unknown";
  const min = Math.max(0, (at - t) / 60_000);
  if (min <= 20) return "critical";
  if (min <= 60) return "very_high";
  if (min <= 6 * 60) return "high";
  if (min <= 24 * 60) return "normal";
  if (min <= 48 * 60) return "low";
  if (min <= 72 * 60) return "optional";
  return "old";
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRes = new Map<string, RegExp>();
/** A skill as a whole word ("Go" isn't "good", "C++" and "Node.js" work). Kept: a pass asks for the same few thousands of times. */
function wordRe(w: string): RegExp {
  let re = wordRes.get(w);
  if (!re) {
    if (wordRes.size > 5000) wordRes.clear();
    wordRes.set(w, (re = new RegExp(`(^|[^a-z0-9+#.])${escape(w.toLowerCase())}($|[^a-z0-9+#])`, "i")));
  }
  return re;
}

/** How well it fits the business profile: points a person can follow, and why. */
export function fit(f: Pick<Found, "title" | "text" | "tags">, p: Pick<BusinessProfile, "skills" | "services">): { score: number | null; why: string[] } {
  const skills = [...new Set(p.skills.map((s) => s.trim()).filter((s) => s.length > 1))].slice(0, 60);
  if (!skills.length) return { score: null, why: ["Add your skills to the business profile to rank these."] };
  const title = f.title.toLowerCase();
  const tags = f.tags.join(" | ").toLowerCase();
  const text = f.text.toLowerCase();
  const inTitle = skills.filter((s) => wordRe(s).test(title));
  const inTags = skills.filter((s) => !inTitle.includes(s) && wordRe(s).test(tags));
  const inText = skills.filter((s) => !inTitle.includes(s) && !inTags.includes(s) && wordRe(s).test(text));
  const services = p.services.filter((s) => s.length > 3 && text.includes(s.toLowerCase()));
  const score = Math.min(100, Math.min(45, inTitle.length * 25) + Math.min(25, inTags.length * 10) + Math.min(25, inText.length * 6) + Math.min(10, services.length * 10));
  const why: string[] = [];
  if (inTitle.length) why.push(`${inTitle.slice(0, 4).join(", ")} in the title`);
  if (inTags.length) why.push(`${inTags.slice(0, 4).join(", ")} in its tags`);
  if (inText.length) why.push(`${inText.slice(0, 5).join(", ")} in the description`);
  if (services.length) why.push(`mentions ${services.slice(0, 2).join(", ")}`);
  if (!why.length) why.push("none of your skills are mentioned");
  return { score, why };
}
