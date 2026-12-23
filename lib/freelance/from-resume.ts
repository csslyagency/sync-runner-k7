import { getUser, tenantOf } from "../accounts";
import { getProfile } from "../profile";
import { loadResume, type Resume } from "../resume";
import { currentTenant, runAs } from "../tenant";
import type { Profile } from "../types";
import type { BusinessProfile } from "./profile";

/**
 * A contractor's profile filled in from their own résumé: only when they press the button, only from
 * the signed-in person's own Regular Jobs workspace, and nothing is saved by it. The form is filled
 * in for them to check, change and save. Every word is copied as it stands there; no figure, year or
 * skill is worked out or added (their search words aren't used either: those are wishes, not skills).
 */

type Person = Pick<Profile, "name" | "email" | "website" | "github" | "linkedin_url" | "headline" | "analysis">;

const EXPERIENCE_MAX = 3000; // what the profile form takes

function experienceOf(r: Resume): string {
  const role = (e: Resume["experience"][number], bullets: number) => {
    const what = [e.title, e.org].filter(Boolean).join(", ");
    const when = [e.dates, e.where].filter(Boolean).join(", ");
    return `${what}${when ? ` (${when})` : ""}${bullets && e.bullets?.length ? `: ${e.bullets.slice(0, bullets).join(" ")}` : ""}`;
  };
  // as much as fits: fewer lines per role before fewer roles
  for (const bullets of [3, 2, 1, 0]) {
    const all = r.experience.map((e) => role(e, bullets)).join("\n");
    if (all.length <= EXPERIENCE_MAX) return all;
  }
  return r.experience.map((e) => role(e, 0)).join("\n").slice(0, EXPERIENCE_MAX);
}

export function profileFromResume(p: Person, r: Resume | null): Partial<BusinessProfile> {
  const out: Partial<BusinessProfile> = {
    displayName: r?.name || p.name,
    email: p.email,
    website: p.website,
    github: p.github,
    linkedin: p.linkedin_url,
    description: r?.summaries.fullstack || p.analysis?.summary || p.headline,
    skills: r?.skills?.length ? [...new Set(r.skills.flatMap((g) => g.items))] : (p.analysis?.skills ?? []),
    experience: r?.experience?.length ? experienceOf(r) : "",
    portfolio: (r?.projects ?? []).flatMap((x) => {
      const title = x.title || x.link?.text;
      return title ? [{ title, url: x.link?.url ?? "", summary: x.text.replace(/\s*\|\s*/g, ", ") }] : [];
    }),
  };
  for (const k of Object.keys(out) as (keyof BusinessProfile)[]) if (!out[k] || (Array.isArray(out[k]) && !(out[k] as unknown[]).length)) delete out[k];
  return out;
}

/** The signed-in person's own résumé and profile, as this form's fields. Null: nothing there yet. */
export function myResumeProfile(): Partial<BusinessProfile> | null {
  const t = currentTenant();
  const u = t ? getUser(t.userId) : undefined;
  if (!u) return null;
  const [p, r] = runAs(tenantOf(u), () => [getProfile(), loadResume()] as const);
  const found = profileFromResume(p, r);
  return found.skills || found.experience || found.description ? found : null;
}
