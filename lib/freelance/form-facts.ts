import type { FormAsk } from "../ai";
import { savedForAi } from "../saved-answers";
import { profileVersion } from "../skill-facts";
import { getBusinessProfile } from "./profile";
import { getOpportunity } from "./store";

/**
 * What a client-work workspace can truthfully put into a form: its own business profile, numbered
 * the way the job search's facts are (lib/form-answers.ts). Nothing of the job search is read here.
 */
export function businessFacts(opportunityId: number | null): { id: number | null; job: FormAsk["job"]; facts: Map<string, string>; contact: string; version: string; pay: string; start: string } {
  const p = getBusinessProfile();
  const o = opportunityId ? getOpportunity(opportunityId) : null;
  const version = profileVersion();
  const facts = new Map<string, string>();
  const put = (id: string, line: string | false | null | undefined) => void (line && line.trim() && facts.set(id, line.trim()));
  put("H1", p.description && `About: ${p.description.slice(0, 1500)}`);
  put("K1", p.services.length > 0 && `Services: ${p.services.join(", ")}`);
  put("K2", p.skills.length > 0 && `Skills: ${p.skills.join(", ")}`);
  put("R0", p.experience && `Experience: ${p.experience.slice(0, 3000)}`);
  put("G1", p.team && `Team: ${p.team.slice(0, 600)}`);
  p.portfolio.slice(0, 8).forEach((x, i) => put(`P${i + 1}`, `Portfolio: ${x.title}${x.url ? ` (${x.url})` : ""}${x.summary ? `: ${x.summary}` : ""}`.slice(0, 500)));
  p.caseStudies.slice(0, 6).forEach((x, i) => put(`C${i + 1}`, `Case study: ${x.title}${x.url ? ` (${x.url})` : ""}${x.summary ? `: ${x.summary}` : ""}`.slice(0, 600)));
  put("E1", p.certifications.length > 0 && `Certifications: ${p.certifications.join(", ")}`);
  put("L1", [p.website && `Website: ${p.website}`, p.github && `GitHub: ${p.github}`, p.linkedin && `LinkedIn: ${p.linkedin}`].filter(Boolean).join(", "));
  const rate = p.hourlyRate ? `${p.hourlyRate} ${p.currency} per ${p.ratePer}` : "";
  put("S1", rate && `Rate: ${rate}`);
  put("S2", p.minimumBudget && `Smallest project taken: ${p.minimumBudget} ${p.currency}`);
  put("S3", p.availability && `Availability: ${p.availability}`);
  put("S4", p.countries.length > 0 && `Works with clients in: ${p.countries.join(", ")}`);
  let n = 0;
  for (const [question, value] of Object.entries(savedForAi(o?.client ?? null, version))) put(`A${++n}`, `Asked "${question}", answered: ${value}`);
  return {
    id: o ? opportunityId : null,
    job: o ? { title: o.title, company: o.client || "the client", one_liner: null, location: o.location || null, remote: null, experience: null, text: o.description, source: o.source } as FormAsk["job"] : null,
    facts,
    contact: [`Name: ${p.displayName}`, p.email && `Email: ${p.email}`, p.website && `Website: ${p.website}`].filter(Boolean).join("\n"),
    version,
    pay: [rate, p.minimumBudget && `${p.minimumBudget} ${p.currency}`].filter(Boolean).join(" · "),
    start: p.availability,
  };
}
