import fs from "node:fs";
import path from "node:path";
import { db, now, parseJson } from "./db";
import { saveSettings } from "./settings";
import { multiUser } from "./tenant";
import type { Preferences, Profile, ProfileAnalysis, Settings } from "./types";

export const DEFAULT_PREFERENCES: Preferences = {
  roles: [
    "full stack",
    "full-stack",
    "fullstack",
    "frontend",
    "front-end",
    "front end",
    "backend",
    "back-end",
    "software engineer",
    "product engineer",
    "founding engineer",
    "ai engineer",
    "web developer",
    "developer",
  ],
  skills: [
    "typescript",
    "javascript",
    "react",
    "next.js",
    "nextjs",
    "node",
    "postgres",
    "supabase",
    "python",
    "llm",
    "ai",
    "claude",
    "openai",
    "stripe",
    "payments",
    "e-commerce",
    "ecommerce",
    "graphql",
    "tailwind",
    "docker",
  ],
  locations: ["remote", "worldwide", "anywhere", "global", "india", "bengaluru", "bangalore", "apac", "asia"],
  remote_ok: true,
  relocate_ok: true,
  avoid: ["security clearance", "clearance required", "us citizen", "u.s. citizen", "citizenship required", "ts/sci", "green card"],
  max_years_required: 4,
};

const EMPTY: Profile = {
  name: "",
  email: "",
  location: "",
  linkedin_url: "",
  github: "",
  website: "",
  headline: "",
  raw_text: "",
  linkedin_text: "",
  resume_text: "",
  analysis: null,
  proof_points: "",
  preferences: DEFAULT_PREFERENCES,
  updated_at: null,
};

type ProfileDbRow = {
  name: string | null;
  email: string | null;
  location: string | null;
  linkedin_url: string | null;
  github: string | null;
  website: string | null;
  headline: string | null;
  raw_text: string | null;
  linkedin_text: string | null;
  resume_text: string | null;
  analysis_json: string | null;
  proof_points: string | null;
  preferences_json: string | null;
  updated_at: string | null;
};

/**
 * Your details live only in the local database. On first run they can be seeded
 * from data/profile.seed.json (git-ignored), so nothing personal sits in the code.
 * Never with accounts: that file is one person's, and every new account starts empty.
 */
function seedIfEmpty() {
  if (multiUser()) return;
  const conn = db();
  const has = conn.prepare("SELECT 1 FROM profile WHERE id = 1").get();
  if (has) return;
  const seedPath = path.join(process.cwd(), "data", "profile.seed.json");
  if (!fs.existsSync(seedPath)) return;
  try {
    const seed = JSON.parse(fs.readFileSync(seedPath, "utf8")) as Partial<Profile> & { settings?: Partial<Settings> };
    const { settings, ...profile } = seed;
    saveProfile({ ...EMPTY, ...profile, preferences: { ...DEFAULT_PREFERENCES, ...(profile.preferences ?? {}) } });
    if (settings) saveSettings(settings);
  } catch {
    // A broken seed file should not stop the app; the profile page can be filled in by hand.
  }
}

export function getProfile(): Profile {
  seedIfEmpty();
  const row = db().prepare("SELECT * FROM profile WHERE id = 1").get() as ProfileDbRow | undefined;
  if (!row) return EMPTY;
  return {
    name: row.name ?? "",
    email: row.email ?? "",
    location: row.location ?? "",
    linkedin_url: row.linkedin_url ?? "",
    github: row.github ?? "",
    website: row.website ?? "",
    headline: row.headline ?? "",
    raw_text: row.raw_text ?? "",
    linkedin_text: row.linkedin_text ?? "",
    resume_text: row.resume_text ?? "",
    analysis: parseJson<ProfileAnalysis | null>(row.analysis_json, null),
    proof_points: row.proof_points ?? "",
    preferences: { ...DEFAULT_PREFERENCES, ...parseJson<Partial<Preferences>>(row.preferences_json, {}) },
    updated_at: row.updated_at,
  };
}

export function saveProfile(p: Profile): void {
  db()
    .prepare(
      `INSERT INTO profile (id, name, email, location, linkedin_url, github, website, headline, raw_text, linkedin_text, resume_text, analysis_json, proof_points, preferences_json, updated_at)
       VALUES (1, @name, @email, @location, @linkedin_url, @github, @website, @headline, @raw_text, @linkedin_text, @resume_text, @analysis_json, @proof_points, @preferences_json, @updated_at)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name, email = excluded.email, location = excluded.location,
         linkedin_url = excluded.linkedin_url, github = excluded.github, website = excluded.website,
         headline = excluded.headline, raw_text = excluded.raw_text, linkedin_text = excluded.linkedin_text,
         resume_text = excluded.resume_text, analysis_json = excluded.analysis_json,
         proof_points = excluded.proof_points, preferences_json = excluded.preferences_json, updated_at = excluded.updated_at`,
    )
    .run({
      name: p.name,
      email: p.email,
      location: p.location,
      linkedin_url: p.linkedin_url,
      github: p.github,
      website: p.website,
      headline: p.headline,
      raw_text: p.raw_text,
      linkedin_text: p.linkedin_text ?? "",
      resume_text: p.resume_text ?? "",
      analysis_json: p.analysis ? JSON.stringify(p.analysis) : null,
      proof_points: p.proof_points,
      preferences_json: JSON.stringify(p.preferences),
      updated_at: now(),
    });
}

/** Everything the AI needs to know about you, as one block of text. */
export function profileBrief(p: Profile): string {
  const lines = [
    `Name: ${p.name}`,
    p.headline && `Headline: ${p.headline}`,
    p.location && `Based in: ${p.location}`,
    p.linkedin_url && `LinkedIn: ${p.linkedin_url}`,
    p.github && `GitHub: ${p.github}`,
    p.website && `Portfolio: ${p.website}`,
    p.analysis?.summary && `\nSummary:\n${p.analysis.summary}`,
    p.analysis?.strengths?.length && `\nStrengths:\n- ${p.analysis.strengths.join("\n- ")}`,
    p.proof_points && `\nProof points the candidate is happy to cite (only use these facts):\n${p.proof_points}`,
    p.analysis?.skills?.length && `\nSkills: ${p.analysis.skills.join(", ")}`,
    `\nOpen to: ${p.preferences.remote_ok ? "remote roles" : ""}${p.preferences.relocate_ok ? ", relocating abroad with visa sponsorship" : ""}`,
  ];
  return lines.filter(Boolean).join("\n");
}
