import type { Work, WorkspaceMode } from "../workspace-types";
import { CLASS_LABEL, FREELANCE_CLASSES, type OpportunityClass } from "./classify";

/**
 * Which kinds of work belong to which workspace (words and rules only: used by the server and the
 * browser). Consulting work and posts that don't say what they are belong in both. Part-time employment is
 * a job, not client work: a workspace collects it only when its owner ticks it (a part-time post that takes
 * contractors or freelancers is read as that, classify.ts).
 */

/** What a workspace collects until its owner picks for themselves (Settings → What this workspace is for). */
export const KINDS_OF: Record<WorkspaceMode, OpportunityClass[]> = {
  contractor: ["contract", "b2b", "fixed_term", "consulting", "staff_augmentation", "uncertain"],
  freelance: ["freelance", "agency", "retainer", "consulting", "uncertain"],
  combined: FREELANCE_CLASSES.filter((c) => c !== "part_time"),
};

export const isKind = (x: unknown): x is OpportunityClass => typeof x === "string" && FREELANCE_CLASSES.includes(x as OpportunityClass);

/** Known kinds, each once, in the usual order. */
export const tidyKinds = (xs: unknown): OpportunityClass[] => (Array.isArray(xs) ? FREELANCE_CLASSES.filter((c) => xs.includes(c)) : []);

/** Where each kind goes when the two are told apart. */
const WORK_OF: Partial<Record<OpportunityClass, Work>> = {
  contract: "contractor",
  b2b: "contractor",
  fixed_term: "contractor",
  part_time: "contractor",
  consulting: "contractor",
  staff_augmentation: "contractor",
  freelance: "freelance",
  agency: "freelance",
  retainer: "freelance",
};

/**
 * A listing its board calls a contract and whose words call it freelance work is both. Where both kinds are
 * shown it's one card, under Freelance; a workspace for contractors only has it as the contract it's listed as.
 */
export function kindFor<K extends { cls: OpportunityClass }>(k: K, employment: string | null, collects: readonly OpportunityClass[]): K {
  return k.cls === "freelance" && !collects.includes("freelance") && collects.includes("contract") && /\bcontract/i.test(employment ?? "") ? { ...k, cls: "contract" } : k;
}

/** Which of the two a record is, who says so, and why. "unclear" is an honest answer: it's left for you. */
export interface Belongs {
  work: Work | "unclear";
  by: "you" | "rule" | "nobody";
  why: string;
}

export const WORK_LABEL: Record<Belongs["work"], string> = { contractor: "Contractor", freelance: "Freelance", unclear: "Unclear" };
export const WORK_CHIP: Record<Belongs["work"], string> = {
  contractor: "border-sky-200 bg-sky-50 text-sky-700",
  freelance: "border-brand-100 bg-brand-50 text-brand-700",
  unclear: "border-amber-200 bg-amber-50 text-amber-800",
};

/** Up to this sure, a rule's answer is still a guess (lib/freelance/classify.ts says how sure each is). */
const SURE = 0.6;

export function belongs(o: { cls: OpportunityClass; confidence: number; reason: string; kindSet?: OpportunityClass | null }): Belongs {
  if (o.kindSet) {
    const work = WORK_OF[o.kindSet];
    return { work: work ?? "unclear", by: "you", why: `You said it's ${CLASS_LABEL[o.kindSet].toLowerCase()} work.` };
  }
  const work = WORK_OF[o.cls];
  if (!work) return { work: "unclear", by: "nobody", why: o.reason };
  if (o.confidence <= SURE) return { work: "unclear", by: "nobody", why: `${o.reason} That isn't enough to be sure.` };
  return { work, by: "rule", why: o.reason };
}

/** A client card or a proposal: what you said, else what its listing is, else nobody knows. */
export function belongsWith(said: Work | null | undefined, listing: Belongs | null): Belongs {
  if (said) return { work: said, by: "you", why: `You said it's ${said} work.` };
  if (!listing) return { work: "unclear", by: "nobody", why: "Added by hand, so nothing says which kind it is." };
  return { ...listing, by: listing.work === "unclear" ? "nobody" : "rule", why: `By its listing: ${listing.why}` };
}

/** SQL for the same rule, over the opportunities table (or an alias of it): 'contractor', 'freelance' or 'unclear'. */
export function workSql(alias = ""): string {
  const col = (c: string) => (alias ? `${alias}.${c}` : c);
  const list = (w: Work) =>
    Object.entries(WORK_OF)
      .filter(([, v]) => v === w)
      .map(([k]) => `'${k}'`)
      .join(", ");
  const by = (c: string) => `CASE WHEN ${c} IN (${list("contractor")}) THEN 'contractor' WHEN ${c} IN (${list("freelance")}) THEN 'freelance' ELSE 'unclear' END`;
  return `CASE WHEN ${col("kind_set")} IS NOT NULL THEN ${by(col("kind_set"))} WHEN ${col("confidence")} <= ${SURE} THEN 'unclear' ELSE ${by(col("class"))} END`;
}
