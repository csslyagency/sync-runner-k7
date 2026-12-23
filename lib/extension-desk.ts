import type { ApplyKit } from "./ai";
import { claimApplication, companyHistory, extJob, fillValues, kitForJob, cachedKit, markApplied, matchPage, resumeFor, searchJobs, settleApplication, settleByHand, type Claim, type Claimed, type CompanyHistory, type ExtJob, type FillValues, type Outcome, type PageMatch, type ResumePick } from "./extension";
import { forJob, forWork, type FormFor } from "./form-answers";
import { claimWork, markWorkApplied, matchWork, searchWork, settleWork, settleWorkByHand, workJob, workLetter, workResume, workValues } from "./freelance/extension";
import { lastAttempt } from "./apply-attempts";
import { currentTenant } from "./tenant";
import { Told } from "./told";

/**
 * What the extension's calls do in the workspace they run in. Regular Jobs and client work each have
 * their own profile, listings, file and record of what was sent; neither can reach the other's.
 */
export interface Desk {
  kind: "jobs" | "work";
  values(): FillValues;
  match(urls: string[], title: string): PageMatch;
  job(id: number): ExtJob | null;
  search(q: string): ExtJob[];
  resume(id: number | null): ResumePick | null;
  history(id: number): CompanyHistory | null;
  /** the letter there is, and why there's none */
  letter(id: number): { kit: ApplyKit | null; note: string | null };
  write(id: number, fresh: boolean): Promise<ApplyKit & { by?: string | null }>;
  form(id: number | null): FormFor;
  claim(id: number, c: Claim): Claimed;
  settle(id: number, o: Outcome): "confirmed" | "failed" | "unknown";
  byHand(id: number, arrived: boolean): void;
  mark(id: number, applied: boolean): string | null;
}

const jobs: Desk = {
  kind: "jobs",
  values: fillValues,
  match: matchPage,
  job: extJob,
  search: searchJobs,
  resume: resumeFor,
  history: companyHistory,
  letter: (id) => ({ kit: cachedKit(id), note: null }),
  write: kitForJob,
  form: forJob,
  claim: claimApplication,
  settle: settleApplication,
  byHand: settleByHand,
  // "I submitted it": your word settles a press nobody confirmed
  mark: (id, applied) => {
    const last = lastAttempt(id);
    if (applied && last && last.state !== "confirmed" && last.state !== "failed") settleByHand(id, true);
    return markApplied(id, applied);
  },
};

const letterOf = (id: number) => {
  const l = workLetter(id);
  return { kit: l.letter ? { cover_letter: l.letter, why_company: "", pitch: "" } : null, note: l.note };
};

const work: Desk = {
  kind: "work",
  values: workValues,
  match: matchWork,
  job: workJob,
  search: searchWork,
  resume: workResume,
  history: () => null,
  letter: letterOf,
  // proposals are written and checked in ColdDoor, not from a form
  write: async (id) => {
    const l = letterOf(id);
    if (!l.kit) throw new Told(l.note ?? "No proposal for this one yet.");
    return l.kit;
  },
  form: forWork,
  claim: claimWork,
  settle: settleWork,
  byHand: settleWorkByHand,
  mark: (id, applied) => {
    const last = lastAttempt(id);
    if (applied && last && last.state !== "confirmed" && last.state !== "failed") settleWorkByHand(id, true);
    return markWorkApplied(id, applied);
  },
};

export const desk = (): Desk => (currentTenant()?.workspace ? work : jobs);
