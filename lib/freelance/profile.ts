import { parseJson } from "../db";
import { setting } from "../settings";
import type { WorkspaceMode } from "../workspace-types";
import { putWorkSetting } from "./schema";

/**
 * A workspace's profile: a freelancer's, a business's, or (in a contractor workspace) one person's.
 * What proposals and applications are written from. It lives in the workspace's own database
 * (lib/workspaces.ts), never next to the personal résumé; a contractor can copy theirs in, checking
 * it on the way (lib/freelance/from-resume.ts).
 *
 * Only what the person typed is kept and used. Nothing is made up: no projects, clients,
 * testimonials, certifications, rates or availability that aren't written here.
 */

export interface PortfolioItem {
  title: string;
  url: string;
  summary: string;
}

export const RATE_PER = ["hour", "day", "month"] as const;
export type RatePer = (typeof RATE_PER)[number];

export interface BusinessProfile {
  /** shown to clients: a person's name or the business's */
  displayName: string;
  description: string;
  website: string;
  email: string;
  services: string[];
  skills: string[];
  experience: string;
  team: string;
  portfolio: PortfolioItem[];
  caseStudies: PortfolioItem[];
  certifications: string[];
  github: string;
  linkedin: string;
  /** what you charge: an amount and a currency, as you wrote it (never converted for clients) */
  hourlyRate: string;
  /** what that amount is for */
  ratePer: RatePer;
  minimumBudget: string;
  currency: string;
  availability: string;
  industries: string[];
  countries: string[];
  signature: string;
}

export const EMPTY_PROFILE: BusinessProfile = {
  displayName: "",
  description: "",
  website: "",
  email: "",
  services: [],
  skills: [],
  experience: "",
  team: "",
  portfolio: [],
  caseStudies: [],
  certifications: [],
  github: "",
  linkedin: "",
  hourlyRate: "",
  ratePer: "hour",
  minimumBudget: "",
  currency: "USD",
  availability: "",
  industries: [],
  countries: [],
  signature: "",
};

const KEY = "business_profile";

export function getBusinessProfile(): BusinessProfile {
  return { ...EMPTY_PROFILE, ...parseJson<Partial<BusinessProfile>>(setting(KEY), {}) };
}

export function saveBusinessProfile(p: BusinessProfile): void {
  putWorkSetting(KEY, JSON.stringify(p));
}

const text = (v: unknown, max: number) => String(v ?? "").replace(/\r/g, "").trim().slice(0, max);
const lines = (v: unknown, maxItems: number, maxEach = 120) =>
  [...new Set(text(v, 20_000).split(/\n|,(?![^(]*\))/).map((x) => x.trim().slice(0, maxEach)).filter(Boolean))].slice(0, maxItems);
const url = (v: unknown) => {
  const s = text(v, 500);
  if (!s) return "";
  const withScheme = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withScheme);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : "";
  } catch {
    return "";
  }
};
/** "Title | https://link | what it was" per line */
const items = (v: unknown, max: number): PortfolioItem[] =>
  text(v, 20_000)
    .split("\n")
    .map((l) => l.split("|").map((x) => x.trim()))
    .filter((p) => p[0])
    .slice(0, max)
    .map(([title, link = "", summary = ""]) => ({ title: title.slice(0, 120), url: url(link), summary: summary.slice(0, 600) }));

/**
 * The profile form, checked: lengths, links and lists. A field the form doesn't have (a contractor's
 * has no Team, say) keeps what was there.
 */
export function profileFromForm(form: FormData, was: BusinessProfile = EMPTY_PROFILE): { profile: BusinessProfile } | { error: string } {
  const email = text(form.get("email"), 200);
  if (email && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) return { error: "That email doesn't look right." };
  const currency = text(form.get("currency"), 12).toUpperCase() || "USD";
  if (!/^[A-Z]{3}$/.test(currency)) return { error: "Currency is a three-letter code, like USD, EUR or INR." };
  const money = (k: string) => {
    const raw = text(form.get(k), 40);
    return raw && !/^\d[\d,.]*\s*(k)?$/i.test(raw) ? null : raw;
  };
  const hourlyRate = money("hourlyRate");
  const minimumBudget = money("minimumBudget");
  if (hourlyRate === null || minimumBudget === null) return { error: "Rates and budgets are numbers (like 40 or 5000); the currency is set beside them." };
  const per = text(form.get("ratePer"), 10) as RatePer;
  const typed: BusinessProfile = {
    displayName: text(form.get("displayName"), 100),
    description: text(form.get("description"), 2000),
    website: url(form.get("website")),
    email,
    services: lines(form.get("services"), 30),
    skills: lines(form.get("skills"), 60, 60),
    experience: text(form.get("experience"), 3000),
    team: text(form.get("team"), 2000),
    portfolio: items(form.get("portfolio"), 20),
    caseStudies: items(form.get("caseStudies"), 12),
    certifications: lines(form.get("certifications"), 20),
    github: url(form.get("github")),
    linkedin: url(form.get("linkedin")),
    hourlyRate,
    ratePer: RATE_PER.includes(per) ? per : "hour",
    minimumBudget,
    currency,
    availability: text(form.get("availability"), 300),
    industries: lines(form.get("industries"), 20),
    countries: lines(form.get("countries"), 30, 60),
    signature: text(form.get("signature"), 600),
  };
  const kept = Object.fromEntries(Object.keys(typed).filter((k) => !form.has(k)).map((k) => [k, was[k as keyof BusinessProfile]]));
  return { profile: { ...typed, ...kept } };
}

/** What's still missing before anything can be written from it (and for the Overview's checklist). */
export function profileGaps(p: BusinessProfile, mode: WorkspaceMode = "combined"): string[] {
  const one = mode === "contractor";
  const gaps: string[] = [];
  if (!p.displayName) gaps.push(one ? "your name" : "a name clients see");
  if (!p.description) gaps.push(one ? "a few lines about you" : "a short description");
  if (!p.services.length) gaps.push(one ? "the work you take on" : "the services you offer");
  if (!p.skills.length) gaps.push("your skills");
  if (one ? !p.experience && !p.portfolio.length : !p.portfolio.length && !p.caseStudies.length) gaps.push(one ? "your experience or a project" : "at least one portfolio piece or case study");
  return gaps;
}
