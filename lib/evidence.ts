import { skillsAsked } from "./fit";
import { getAnswers } from "./jobs";
import { profileBrief } from "./profile";
import { loadResume } from "./resume";
import { yearsInAll } from "./skill-facts";
import { aboutFigures, textChecks, unbackedFigures, yearsUpTo, type Backing } from "./text-checks";
import type { CompanyRow, JobRow, PersonRow, Profile, Settings } from "./types";

/**
 * Is what the AI wrote true? For the job search's emails: what your own profile, resume and answers
 * say, against what the email says. No AI is asked, so the same email always gets the same answer.
 * What isn't backed up is written again once without it, and if it's still there the email waits for
 * you (To review) and never goes by itself.
 */

/**
 * Who you are, as everything that writes in your name is told, and as it's checked by afterwards. Your
 * read-out is an AI's reading of your resume: it doesn't give you more years than your own answer on
 * the Profile page, or the dates of your roles, do.
 */
export function aboutMe(p: Profile): string {
  const years = yearsInAll();
  if (years === null) return profileBrief(p);
  const a = p.analysis;
  const brief = profileBrief({ ...p, analysis: a && { ...a, summary: yearsUpTo(a.summary ?? "", years), strengths: (a.strengths ?? []).map((s) => yearsUpTo(s, years)) } });
  const full = Math.floor(years);
  return `${brief}\nExperience in all: ${years < 1 ? "less than a year" : `${years} ${years === 1 ? "year" : "years"}${full < years ? `, or ${full} full ${full === 1 ? "year" : "years"}` : ""}`}`;
}

/** Everything that's true about you, in one text. Read once for a run, not once an email. */
export interface MyFacts {
  text: string;
  starts: boolean;
}

export function myFacts(p: Profile, s: Pick<Settings, "signature">): MyFacts {
  const answers = getAnswers();
  const r = loadResume();
  const said = answers.years_experience.trim(); // in your words, so "3+" counts too
  const read = !said && yearsInAll() === null && p.analysis?.years_experience;
  return {
    text: [
      aboutMe(p),
      said || read ? `${said || read} years of experience` : "",
      p.raw_text,
      p.resume_text,
      p.linkedin_text,
      r ? JSON.stringify(r) : "",
      s.signature,
      p.email,
      answers.notice_period && `Notice period: ${answers.notice_period}`,
      answers.work_authorization && `Where I may work: ${answers.work_authorization}`,
    ]
      .filter(Boolean)
      .join("\n"),
    starts: Boolean(answers.notice_period.trim()) || /\bnotice period\b|\bavailable (?:from|immediately|now)\b|\bcan (?:start|join)\b/i.test(`${p.raw_text}\n${p.proof_points}`),
  };
}

export interface About {
  company: Pick<CompanyRow, "name"> & Partial<Pick<CompanyRow, "one_liner" | "description" | "location" | "website" | "batch" | "team_size" | "funding" | "funded_at">>;
  job?: Partial<Pick<JobRow, "title" | "location" | "remote" | "visa" | "experience" | "salary" | "text">> | null;
  person?: Partial<Pick<PersonRow, "full_name" | "title" | "bio">> | null;
  /** the first email, for a follow-up: you sent that one, so what it says stands */
  before?: string;
}

const host = (url: string | null | undefined) => (url ?? "").replace(/^https?:\/\/(www\.)?/i, "").replace(/\/.*$/, "");

function backing(me: MyFacts, a: About): Backing {
  const { company: c, job, person } = a;
  const post = [c.name, c.one_liner, c.description, c.location, c.website, c.batch, c.team_size && `${c.team_size} people`, c.funding, c.funded_at, job?.title, job?.location, job?.remote, job?.visa, job?.experience, job?.salary, job?.text, person?.full_name, person?.title, person?.bio]
    .filter(Boolean)
    .join("\n");
  // the company's own name can be an address (Cal.com): naming it isn't a link to worry about
  const profile = [me.text, a.before, c.name, host(c.website)].filter(Boolean).join("\n");
  return { profile, post, missing: skillsAsked(`${job?.title ?? ""}\n${job?.text ?? ""}`, me.text), starts: me.starts };
}

/** What in this email isn't backed up by anything, one sentence each. Empty: all of it is. */
export function concerns(mail: { subject: string; body: string }, me: MyFacts, a: About): string[] {
  const k = backing(me, a);
  // a note about what the post asks of applicants has its own place in the text, and its own rule
  const body = mail.body.replace(/\[ADD:[^\]\n]*\]?/g, "").trim();
  const figures = unbackedFigures(`${mail.subject}\n${body}`, `${k.profile}\n${k.post}`);
  return [...(figures.length ? [aboutFigures(figures)] : []), ...textChecks({ subject: mail.subject, body }, k)];
}
