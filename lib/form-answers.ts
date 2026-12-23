import crypto from "node:crypto";
import { aiReady, askForm, type AnswerBasis, type FormAsk, type FormQuestion } from "./ai";
import { claudeConnected } from "./claude";
import { parseJson } from "./db";
import { inWords, roleName, skillMatrix, type Known } from "./experience";
import { skillsAsked } from "./fit";
import { businessFacts } from "./freelance/form-facts";
import { isEmpty, judged, leave, saidAbout, timeAnswer, timeLine, yoursToSay, type FieldAnswer, type FormBacking } from "./form-rules";
import { ANSWER_LABELS, cachedAi, getAnswers, jobDetail, saveAi } from "./jobs";
import { postAsks } from "./post-asks";
import { getProfile } from "./profile";
import { loadResume } from "./resume";
import { savedForAi } from "./saved-answers";
import { getSettings } from "./settings";
import { aboutProfile, askSkill, isCurrent, known, profileVersion, timeFor } from "./skill-facts";
import { currentTenant, tenantBag } from "./tenant";
import { Told } from "./told";

/**
 * The answers to a form's own questions. In this order: the sums ("how many years of Java?"), from your
 * own word or your roles' dates; what was already answered for this job with today's profile; and the AI
 * for what's left, in one call, with numbered facts. Each answer comes with where it's from, and whether
 * it may be filled in or waits for your yes (lib/form-rules.ts decides, not the AI).
 */

/** Who's applying and for what: a job in Regular Jobs, or a listing in a client-work workspace. */
export interface FormFor {
  /** the job (or the listing) in this workspace; null when the page isn't one of them */
  id: number | null;
  job: FormAsk["job"];
  facts: Map<string, string>;
  /** given to the AI only when a question asks for it */
  contact: string;
  known: Known;
  version: string;
  /** what you've said about pay and about when you can start */
  pay: string;
  start: string;
  as: FormAsk["as"];
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s).replace(/\s*\n\s*/g, " / ").trim();

/** How long in all, and with each skill, as facts the AI may use but never works out itself. */
function timeLines(k: Known): string[] {
  const total = timeFor("Total years of experience", undefined, k)?.a;
  return [...(total?.months ? [timeLine("Experience in all", total.months)] : []), ...skillMatrix(k).flatMap((r) => (r.months ? [timeLine(r.skill, r.months)] : []))].slice(0, 40);
}

/** Everything true about you that a form may ask for, one line each. */
export function candidateFacts(company: string | null, k: Known = known(), version = profileVersion()): Map<string, string> {
  const p = getProfile();
  const a = getAnswers();
  const r = loadResume();
  const out = new Map<string, string>();
  const put = (id: string, line: string | null | undefined | false) => void (line && line.trim() && out.set(id, line.trim()));
  put("H1", p.headline);
  if (r?.experience?.length) {
    for (const x of k.roles) put(x.id, `${roleName(x)}${x.dates ? ` (${x.dates})` : ""}\n${cut(x.text, x.kind === "work" ? 700 : 350)}`);
    (r.education ?? []).forEach((e, i) => put(`E${i + 1}`, `Education: ${[e.degree, e.school, e.dates].filter(Boolean).join(", ")}`));
    put("K1", `Skills: ${(r.skills ?? []).map((x) => `${x.label}: ${x.items.join(", ")}`).join("; ")}`.slice(0, 1500));
  } else put("CV", `Resume\n${(p.resume_text || p.raw_text || "").slice(0, 6000)}`);
  put("H2", p.proof_points && `Proof points: ${cut(p.proof_points, 1500)}`);
  put("L1", [p.linkedin_url && `LinkedIn: ${p.linkedin_url}`, p.github && `GitHub: ${p.github}`, p.website && `Website: ${p.website}`].filter(Boolean).join(", "));
  timeLines(k).forEach((line, i) => put(`T${i + 1}`, line));
  let s = 0;
  for (const key of Object.keys(ANSWER_LABELS) as (keyof typeof ANSWER_LABELS)[]) if (key !== "phone" && a[key].trim()) put(`S${++s}`, `${ANSWER_LABELS[key]}: ${a[key].trim()}`);
  // answers you typed on other forms count as facts too (personal ones never go to the AI)
  let n = 0;
  for (const [question, value] of Object.entries(savedForAi(company, version))) put(`A${++n}`, `Asked "${question}", answered: ${value}`);
  return out;
}

const ASKS_WHO = /\b(name|e-?mail|phone|mobile|contact|whatsapp|address|city|town|state|country|locat\w*|live|living|based|reside|relocat\w*|where|time ?zone|postcode|zip|pin ?code)\b/i;

function contactLines(): string {
  const p = getProfile();
  const a = getAnswers();
  return [`Name: ${p.name}`, `Email: ${p.email || getSettings().sender_email || currentTenant()?.email || ""}`, a.phone && `Phone: ${a.phone}`, p.location && `Lives in: ${p.location}`].filter((l) => l && !/: $/.test(l)).join("\n");
}

/** A job in Regular Jobs (or none), and you as its candidate. */
export function forJob(jobId: number | null): FormFor {
  const j = jobId ? jobDetail(jobId) : null;
  const k = known();
  const version = profileVersion();
  const a = getAnswers();
  return {
    id: j ? jobId : null,
    job: j,
    facts: candidateFacts(j?.company ?? null, k, version),
    contact: contactLines(),
    known: k,
    version,
    pay: [a.current_ctc, a.expected_ctc].filter(Boolean).join(" · "),
    start: [a.notice_period, a.earliest_start].filter(Boolean).join(" · "),
    as: "candidate",
  };
}

/** A listing in a client-work workspace (or none), and its business profile. */
export function forWork(opportunityId: number | null): FormFor {
  const w = businessFacts(opportunityId);
  const k = known();
  timeLines(k).forEach((line, i) => w.facts.set(`T${i + 1}`, line));
  return { ...w, known: k, as: "business" };
}

// ---------------------------------------------------------------- the engine

/** The cache key of a question for a job: the same wording and options get the same answer. */
export function answerKey(q: FormQuestion): string {
  const text = `${q.type}|${q.label.toLowerCase()}|${(q.options ?? []).join("|").toLowerCase()}`;
  return `qa:${crypto.createHash("sha1").update(text).digest("hex").slice(0, 20)}`;
}

/**
 * What the AI is writing for this person right now. A form filled again before it's done waits for
 * the same answer: it isn't written (or paid for) twice.
 */
export function writing<T>(what: string, write: () => Promise<T>): Promise<T> {
  const now = (tenantBag<{ __flWriting?: Map<string, Promise<unknown>> }>().__flWriting ??= new Map());
  const same = now.get(what) as Promise<T> | undefined;
  if (same) return same;
  const work = write().finally(() => now.delete(what));
  now.set(what, work);
  return work;
}

export interface FormAnswers {
  answers: Record<string, string | string[]>;
  /** "unsure": likely, but yours to confirm */
  basis: Record<string, AnswerBasis>;
  fields: Record<string, Omit<FieldAnswer, "answer" | "basis">>;
  by: string | null;
  /** how many needed no writing */
  saved: number;
}

/** Who wrote something, for the extension: "Gemini" or "Claude". */
export const writerName = (model: string | null | undefined) => (!model ? null : model.startsWith("claude") ? "Claude" : "Gemini");

export const canAsk = () => aiReady() || (getSettings().forms_by_claude && claudeConnected());

/** `ai` off (your setting, or this browser may not): only the sums and what was already answered. */
export async function answerForm(f: FormFor, questions: FormQuestion[], { fresh = false, ai = true }: { fresh?: boolean; ai?: boolean } = {}): Promise<FormAnswers> {
  const out: FormAnswers = { answers: {}, basis: {}, fields: {}, by: null, saved: 0 };
  const put = (q: FormQuestion, a: FieldAnswer) => {
    out.answers[q.id] = a.answer;
    out.basis[q.id] = a.basis;
    out.fields[q.id] = { confidence: a.confidence, why: f.as === "business" ? aboutProfile(a.why) : a.why, evidence: a.evidence, from: a.from, ...(a.yours && { yours: true as const }) };
  };
  const names = (id: string) => (id === "you" ? "Your own answer" : (f.known.roles.filter((r) => r.id === id).map((r) => `${roleName(r)} (${r.dates})`)[0] ?? id));
  const todo: FormQuestion[] = [];
  const extra: string[] = [];
  for (const q of questions) {
    // 1. how long: worked out, never written
    const t = timeFor(q.label, q.help, f.known);
    const timed = t && timeAnswer(q, t.q, t.a, names);
    if (timed) {
      put(q, timed);
      out.saved++;
      if (t.q.about.kind === "skills" && t.a?.unknown && isEmpty(timed.answer)) for (const s of t.q.about.names) askSkill(s, q.label);
      continue;
    }
    if (t?.a?.months) extra.push(`"${q.label.slice(0, 80)}": ${inWords(t.a.months)}`);
    // 2. only yours to say. The AI is asked only to find it among your own answers, so not when none is about it
    const yours = yoursToSay(q);
    if (yours && (!ai || !canAsk() || !saidAbout(q, f.facts).length)) {
      put(q, yours);
      out.saved++;
      continue;
    }
    // 3. answered before for this one, with today's profile
    const row = f.id && !fresh ? cachedAi(f.id, answerKey(q)) : null;
    const was = row && isCurrent(row, f.version) ? parseJson<Partial<FieldAnswer> | null>(row.content, null) : null;
    if (was && (!yours || was.yours)) {
      put(q, { answer: was.answer ?? "", basis: yours ? "unsure" : (was.basis ?? "known"), confidence: was.confidence ?? "medium", why: was.why ?? "", evidence: was.evidence ?? [], from: was.from ?? "ai", ...(yours && { yours: true as const }) });
      out.saved++;
    } else todo.push(q);
  }
  if (!todo.length) return out;
  if (!ai) {
    for (const q of todo) put(q, leave(""));
    return out;
  }
  if (!canAsk()) {
    if (out.saved) {
      for (const q of todo) put(q, leave("Connect Gemini (or Claude) in ColdDoor's Settings to have this one answered."));
      return out;
    }
    throw new Told("Connect Gemini (or Claude) in ColdDoor → Settings to have these answered.");
  }
  // 4. the rest in one call. By question, not by the page's field ids: those can differ when the form is filled again
  const written = await writing(`answers:${f.as}:${f.id}:${todo.map(answerKey).sort().join()}`, async () => {
    const facts = new Map(f.facts);
    if (extra.length) facts.set("T0", `Worked out for these questions: ${extra.join("; ")}`);
    const profile = [...facts.values(), f.contact].join("\n");
    const { replies, model } = await askForm({ facts, contact: todo.some((q) => ASKS_WHO.test(`${q.label} ${q.help ?? ""}`)) ? f.contact : "", job: f.job, questions: todo, as: f.as });
    const post = f.job ? `${f.job.title ?? ""} ${f.job.company}\n${f.job.one_liner ?? ""}\n${f.job.text ?? ""}` : "";
    const k: FormBacking = { facts, pay: f.pay, start: f.start, backing: { profile, post, missing: f.job ? skillsAsked(`${f.job.title ?? ""}\n${f.job.text ?? ""}`, profile) : [], starts: Boolean(f.start.trim()) } };
    const traps = postAsks(f.job?.text);
    const byQuestion = new Map<string, FieldAnswer>();
    for (const q of todo) {
      const reply = replies.find((r) => r.id === q.id);
      const a = reply ? judged(q, reply, traps, k) : (yoursToSay(q) ?? leave("The AI left this one out."));
      byQuestion.set(answerKey(q), a);
      if (f.id && reply) saveAi(f.id, answerKey(q), JSON.stringify({ ...a, question: q.label }), model, f.version);
    }
    return { byQuestion, model };
  });
  for (const q of todo) put(q, written.byQuestion.get(answerKey(q)) ?? yoursToSay(q) ?? leave("The AI left this one out."));
  out.by = writerName(written.model);
  return out;
}
