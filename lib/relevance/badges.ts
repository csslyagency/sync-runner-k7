import { countryName } from "../places";
import { TAGS, type OpenTo, type Tag, type Where } from "./open";
import type { Reason, Verdict } from "./judge";
import type { PartScore } from "./weights";

/**
 * The short labels on a listing's card. Each is there only because the listing says so, and carries
 * the words that do; "High technical match" carries what matched. Nothing is shown on a guess.
 * Browser-safe.
 */
export interface Badge {
  label: string;
  /** the listing's own words, or what it was worked out from */
  said: string;
  tone: "good" | "plain" | "ask";
}

const SHOWN: Tag[] = ["employee", "contractor", "freelancer", "agency", "eor", "visa"];

export function badgesOf(open: OpenTo, me: Pick<Where, "home" | "allowed">, d: { verdict: Verdict | null; code: Reason | null; why: string[]; parts: PartScore[] }): Badge[] {
  const out: Badge[] = [];
  const mine = [...new Set([...me.home, ...me.allowed])];
  const here = open.only.filter((c) => mine.includes(c));
  if (open.anywhere) out.push({ label: TAGS.worldwide, said: open.said.worldwide ?? "", tone: "good" });
  else if (here.length) out.push({ label: `Open to ${here.slice(0, 2).map(countryName).join(" and ")}`, said: open.said.countries ?? open.said.restricted ?? open.onlySaid, tone: "good" });
  for (const t of SHOWN) if (open.tags.includes(t)) out.push({ label: TAGS[t], said: open.said[t] ?? "", tone: "plain" });
  const work = d.parts.find((p) => p.id === "work");
  if (d.verdict === "fit" && work && work.part >= 0.9) out.push({ label: "High technical match", said: work.say, tone: "good" });
  if (d.verdict === "review" && d.code === "unsaid") out.push({ label: "Eligibility unverified", said: d.why[0] ?? "", tone: "ask" });
  return out;
}
