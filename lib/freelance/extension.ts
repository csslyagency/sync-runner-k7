import { tailoredFor } from "../tailored";
import { lastAttempt, openPresses, settleAttempt, startAttempt, type AttemptState, type OpenPress } from "../apply-attempts";
import { corePath, dropClaim, jobTokens, takeClaim, titleLikeness, weighed, type Claim, type Claimed, type ExtJob, type FillValues, type Outcome, type PageMatch, type ResumePick } from "../extension";
import { getFile } from "../files";
import { experienceInAll } from "../skill-facts";
import { currentTenant } from "../tenant";
import { advanceTo, clientForOpportunity } from "./crm";
import { getBusinessProfile } from "./profile";
import { markProposalSent } from "./proposals";
import { freelanceDb } from "./schema";
import { getOpportunity, setOpportunityStatus } from "./store";
import { workFile } from "./work-file";

/**
 * The browser extension in a client-work workspace: the business profile's details, the listing the page
 * is about, this workspace's own PDF and the proposal you wrote. The job search's profile and résumé
 * are never used here. Forms for client work are never submitted by themselves: you press Submit.
 */

const BUSINESS = /\b(agency|studios?|labs?|llc|llp|ltd|limited|inc|gmbh|pvt|group|digital|media|technologies|solutions|consult\w*|partners|collective|co)\b/i;

export function workValues(): FillValues {
  const p = getBusinessProfile();
  const name = p.displayName.trim().replace(/\s+/g, " ");
  const parts = name.split(" ");
  // a person's name is split into first and last; a business's isn't anyone's first name
  const person = currentTenant()?.workspace?.mode === "contractor" || (parts.length >= 2 && parts.length <= 3 && !BUSINESS.test(name) && parts.every((w) => /^\p{Lu}[\p{L}'’.-]*$/u.test(w)));
  return {
    first_name: person ? (parts[0] ?? "") : "",
    last_name: person && parts.length > 1 ? parts.slice(1).join(" ") : "",
    full_name: name,
    email: p.email.trim(),
    phone: "",
    location: "",
    city: "",
    country: "",
    linkedin: p.linkedin.trim(),
    github: p.github.trim(),
    website: p.website.trim(),
    headline: p.services.slice(0, 3).join(", "),
    ...experienceInAll(),
    notice_period: "",
    current_ctc: "",
    expected_ctc: "", // a rate is per hour, day or month: which one a form means is for you (or the checked answer) to say
    earliest_start: p.availability.trim(),
    relocate: "",
    work_authorization: "",
    why_looking: "",
    middle_name: person && parts.length > 2 ? parts.slice(1, -1).join(" ") : "",
    last_only: person && parts.length > 1 ? parts[parts.length - 1] : "",
    dial_code: "",
    phone_national: "",
    currency: p.currency,
  };
}

interface Hit {
  id: number;
  title: string;
  client: string;
  score: number | null;
  location: string;
  status: string;
}
const HIT = "SELECT id, title, client, score, location, status FROM opportunities";
const toExt = (h: Hit): ExtJob => ({ id: h.id, title: h.title, company: h.client || "Client not named", score: h.score, where: h.location || null, mark: h.status === "applied" ? "applied" : h.status === "saved" ? "saved" : null, closed: false });

export function workJob(id: number): ExtJob | null {
  const h = freelanceDb().prepare(`${HIT} WHERE id = ?`).get(id) as Hit | undefined;
  return h ? toExt(h) : null;
}

/** The listing behind a page: by the number or code in its address, else the address itself. */
export function matchWork(urls: string[], title: string): PageMatch {
  const found = new Map<number, Hit>();
  const look = (needle: string) => {
    for (const h of freelanceDb().prepare(`${HIT} WHERE instr(lower(url), ?) > 0 OR instr(lower(COALESCE(apply_url, '')), ?) > 0 ORDER BY id DESC LIMIT 5`).all(needle, needle) as Hit[]) found.set(h.id, h);
  };
  for (const u of [...new Set(urls.filter((x) => /^https?:\/\//i.test(x)))].slice(0, 8)) {
    for (const t of jobTokens(u)) look(t);
    const core = corePath(u);
    if (core && !found.size) look(core);
  }
  const ranked = [...found.values()].sort((a, b) => titleLikeness(title, b.title).like - titleLikeness(title, a.title).like);
  return ranked.length ? { job: toExt(ranked[0]), candidates: ranked.slice(1, 6).map(toExt), how: "address" } : { job: null, candidates: [], how: "none" };
}

export function searchWork(q: string): ExtJob[] {
  const t = q.trim().toLowerCase().replace(/[%_]/g, "").slice(0, 80);
  if (t.length < 2) return [];
  return (freelanceDb().prepare(`${HIT} WHERE status != 'dismissed' AND (lower(client) LIKE ? OR lower(title) LIKE ?) ORDER BY COALESCE(score, 0) DESC, id DESC LIMIT 8`).all(`%${t}%`, `%${t}%`) as Hit[]).map(toExt);
}

/** This workspace's own PDF, or the version of it made for this listing. Never the job search's résumé. */
export function workResume(id: number | null = null): ResumePick | null {
  const f = workFile();
  const own = f && id !== null ? tailoredFor("work", id) : null;
  const made = own ? getFile(own.ref) : null;
  if (f && own && made) return { bytes: made.bytes, filename: f.name, label: own.label };
  const file = f ? getFile(f.ref) : null;
  return f && file ? { bytes: file.bytes, filename: f.name, label: "This workspace's PDF" } : null;
}

/** Your proposal as the form's letter. One with something still to check stays out until you've been through it. */
export function workLetter(id: number): { letter: string | null; note: string | null } {
  const r = freelanceDb().prepare("SELECT body, held, unchecked FROM proposals WHERE opportunity_id = ? AND status != 'archived' ORDER BY id DESC LIMIT 1").get(id) as { body: string; held: string | null; unchecked: string } | undefined;
  if (!r) return { letter: null, note: "No proposal for this one yet. Write it in ColdDoor, and it fills the letter here." };
  if (r.held || r.unchecked !== "[]" || /\[(ADD|link|insert|your)\b/i.test(r.body)) return { letter: null, note: "Your proposal for this one has something to check first. Open it in ColdDoor, then fill again." };
  return { letter: r.body, note: null };
}

export function claimWork(id: number, c: Claim): Claimed {
  if (c.auto) return { ok: false, code: "off", why: "Client work is never submitted by itself: check the form and press Submit." };
  const last = lastAttempt(id);
  if (last && (last.state === "unknown" || last.state === "pressed") && !c.again) return { ok: false, code: "unconfirmed", why: "Submit was already pressed for this one, and nothing says whether it arrived. Look for a confirmation email first." };
  takeClaim(id);
  return { ok: true, attempt: startAttempt(id, { auto: false, by: c.by, host: c.host ?? null, resume: c.resume ?? null, answers: c.answers }) };
}

/** You applied on their page: the listing, its proposal and the client's card say so. */
export function markWorkApplied(id: number, applied: boolean, confirmed = false): "applied" | null {
  const o = getOpportunity(id);
  if (!o) return null;
  if (!applied) {
    if (o.status === "applied") setOpportunityStatus(id, "saved");
    return null;
  }
  const p = freelanceDb().prepare("SELECT id, status FROM proposals WHERE opportunity_id = ? AND status != 'archived' ORDER BY id DESC LIMIT 1").get(id) as { id: number; status: string } | undefined;
  try {
    if (p) markProposalSent(p.id, { confirmed });
  } catch {
    // it's on its way by email as well: that record stands
  }
  setOpportunityStatus(id, "applied");
  advanceTo(clientForOpportunity(o).id, "submitted", confirmed ? "their page confirmed your application" : "you applied on their page");
  return "applied";
}

export function settleWork(id: number, o: Outcome): Exclude<AttemptState, "pressed"> {
  const w = weighed(o);
  const last = lastAttempt(id);
  const attempt = o.attempt ?? (last && last.state !== "failed" ? last.id : null) ?? startAttempt(id, { auto: false, by: null, host: null, resume: null, answers: [] });
  if (!settleAttempt(attempt, w.state, { by: w.state === "unknown" ? null : "site", proof: w.proof, evidence: w.evidence })) return "confirmed"; // it stays so, whatever a late report says
  if (w.state === "failed") dropClaim(id);
  if (w.state === "confirmed") markWorkApplied(id, true, true);
  return w.state;
}

/** Listings where Submit was pressed and nobody knows whether it arrived. */
export const openWorkPresses = (): OpenPress[] =>
  openPresses((ids) => freelanceDb().prepare(`SELECT id, title, client AS company, COALESCE(apply_url, url) AS url FROM opportunities WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids) as { id: number; title: string; company: string; url: string | null }[]);

export function settleWorkByHand(id: number, arrived: boolean): void {
  const last = lastAttempt(id);
  if (last && last.state !== "confirmed") settleAttempt(last.id, arrived ? "confirmed" : "failed", { by: "you" });
  if (arrived) markWorkApplied(id, true);
  else dropClaim(id);
}
