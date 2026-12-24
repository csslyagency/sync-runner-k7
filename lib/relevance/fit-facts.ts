import { aiReadingOf, sayAi, withAi } from "./ai-reading";
import type { Fact } from "@/components/Fit";
import type { JobListRow } from "../jobs";
import { sayFacts, sayPay } from "../freelance/say";
import type { Opportunity } from "../freelance/store";
import { CLASS_LABEL } from "../freelance/classify";
import { channelFor } from "../freelance/channel";
import { COMPANY_BOARDS } from "../freshness";
import { parseJson } from "../db";
import { countryName, hoursApart } from "../places";
import { sourceLabel } from "../sources";
import { JOB_TYPES } from "../wishes";
import { badgesOf, type Badge } from "./badges";
import { isReason } from "./judge";
import type { OpenTo } from "./open";
import { LEVELS, unpackReading, type Reading } from "./read";
import { hqOf } from "./regular";
import type { Seeker } from "./seeker";
import { unpackParts, type PartScore } from "./weights";

/** What the High-fit pages show of a listing beside its card: the facts that decide, in the listing's own terms. */

export interface FitView {
  badges: Badge[];
  parts: PartScore[];
  why: string[];
  verdict: "fit" | "review" | "out" | null;
  facts: Fact[];
}

const MODE = { remote: "Remote", hybrid: "Partly at an office", onsite: "On site" } as const;
const NOT_SAID = "Not said";
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function openWords(o: OpenTo): string {
  if (o.anywhere) return "People anywhere";
  if (o.only.length) return `People in ${o.onlySaid || o.only.slice(0, 3).map(countryName).join(", ")}`;
  return o.town ? `Names only ${o.town}` : NOT_SAID;
}
function hoursWords(o: OpenTo, me: Seeker): string {
  if (!o.zone) return NOT_SAID;
  const far = me.where.offset === null ? null : hoursApart(me.where.offset, o.zone);
  return `${o.zone.name}${o.zone.overlap ? `, ${o.zone.overlap} hours shared` : ""}${far === null ? "" : far < 1 ? " (your hours)" : ` (${Math.round(far)} ${Math.round(far) === 1 ? "hour" : "hours"} from yours)`}`;
}
const skillWords = (r: Reading, me: Seeker) => {
  if (!r.skills.length) return NOT_SAID;
  const mine = r.skills.filter((s) => me.skills.has(s));
  const rest = r.skills.filter((s) => !me.skills.has(s));
  return [mine.slice(0, 8).join(", "), rest.length ? `${mine.length ? "also " : ""}${rest.slice(0, 5).join(", ")}` : ""].filter(Boolean).join("; ");
};
const experienceWords = (r: Reading) => [r.level ? LEVELS[r.level] : "", r.years === 0 ? "any experience" : r.years ? `${r.years}+ years` : ""].filter(Boolean).join(", ") || NOT_SAID;

const MARKS: Record<string, string> = { saved: "Saved", applied: "Applied", interview: "Interview", offer: "Offer", rejected: "Answered no", hidden: "Hidden" };

/** What your AI read where the rules couldn't tell, with the listing's words. */
const byAi = (said: { label: string; said: string }[]) => (said.length ? [{ label: "Read by your AI", value: said.map((s) => `${s.label}: “${s.said}”`).join("; ") }] : []);

export function viewOfJob(j: JobListRow, me: Seeker): FitView {
  const ai = aiReadingOf(j.ai_reading);
  const own = unpackReading(j.reading);
  const r = own && withAi(own, ai);
  const parts = unpackParts(j.fit_parts);
  const why = parseJson<string[]>(j.verdict_why ?? null, []);
  const verdict = j.verdict ?? null;
  if (!r) return { badges: [], parts, why, verdict, facts: [] };
  const badges = badgesOf(r.open, me.where, { verdict, code: isReason(j.verdict_code) ? j.verdict_code : null, why, parts });
  const hq = hqOf(j.company_country, j.company_place);
  return {
    badges,
    parts,
    why,
    verdict,
    facts: [
      { label: "The company is from", value: hq.length ? hq.slice(0, 3).map(countryName).join(", ") : "Not known" },
      { label: "Employment", value: r.kinds.length ? r.kinds.map((k) => JOB_TYPES[k]).join(" or ") : NOT_SAID },
      { label: "Pay", value: j.salary || NOT_SAID },
      { label: "Open to", value: openWords(r.open) },
      { label: "Where the work is done", value: r.open.mode ? MODE[r.open.mode] : NOT_SAID },
      { label: "Working hours", value: hoursWords(r.open, me) },
      { label: "Experience asked for", value: experienceWords(r) },
      { label: "Skills it names", value: skillWords(r, me) },
      { label: "How to apply", value: j.has_contact ? "Email the founder, or its own form" : (COMPANY_BOARDS as readonly string[]).includes(j.source) ? "The company's own form, which ColdDoor can fill" : j.apply_url || j.url ? "On its own page" : NOT_SAID },
      { label: "Found on", value: sourceLabel(j.source) },
      { label: "Where you are with it", value: j.mark ? MARKS[j.mark] : "Nothing done yet" },
      ...byAi(sayAi(ai)),
    ],
  };
}

export function viewOfWork(o: Opportunity, me: Seeker): FitView {
  const r = o.facts?.reading ?? null;
  const verdict = o.can === "yes" ? "fit" : o.can === "check" ? "review" : o.can === "no" ? "out" : null;
  if (!r || !o.facts) return { badges: [], parts: o.parts, why: o.canWhy, verdict, facts: [] };
  const badges = badgesOf(r.open, me.where, { verdict, code: o.whyCode, why: o.canWhy, parts: o.parts });
  const terms = sayFacts({ ...o.facts, mode: null, pay: null, years: null, anywhere: false, onlySaid: "", zone: null });
  return {
    badges,
    parts: o.parts,
    why: o.canWhy,
    verdict,
    facts: [
      { label: "Kind of work", value: CLASS_LABEL[o.cls] },
      { label: "Pay", value: sayPay(o.facts.pay) ?? NOT_SAID },
      { label: "Open to", value: openWords(r.open) },
      { label: "Where the work is done", value: r.open.mode ? MODE[r.open.mode] : NOT_SAID },
      { label: "Working hours", value: hoursWords(r.open, me) },
      { label: "Experience asked for", value: experienceWords(r) },
      { label: "Skills it names", value: skillWords(r, me) },
      { label: "Terms", value: terms.length ? cap(terms.join(", ")) : NOT_SAID },
      { label: "How to apply", value: channelFor(o).how },
      { label: "Where you are with it", value: o.status === "applied" ? "Applied" : o.status === "saved" ? "Saved" : "Nothing done yet" },
      ...byAi(o.aiSaid ?? []),
    ],
  };
}
