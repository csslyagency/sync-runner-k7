import assert from "node:assert/strict";
import { test } from "node:test";
import { profileFromResume } from "../lib/freelance/from-resume";
import { EMPTY_PROFILE, profileFromForm, profileGaps } from "../lib/freelance/profile";
import { businessBrief } from "../lib/freelance/proposals";
import type { Resume } from "../lib/resume";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const was = { ...EMPTY_PROFILE, displayName: "Studio", team: "Two of us", caseStudies: [{ title: "Shop", url: "", summary: "A shop" }], minimumBudget: "2000", ratePer: "day" as const, hourlyRate: "300" };

test("saving the contractor's shorter form keeps what it doesn't show", () => {
  const r = profileFromForm(form({ displayName: "Asha Test", hourlyRate: "40", ratePer: "hour", currency: "eur", skills: "Go\nReact, Go" }), was);
  assert.ok("profile" in r);
  assert.deepEqual([r.profile.displayName, r.profile.hourlyRate, r.profile.ratePer, r.profile.currency], ["Asha Test", "40", "hour", "EUR"]);
  assert.deepEqual(r.profile.skills, ["Go", "React"]);
  assert.deepEqual([r.profile.team, r.profile.minimumBudget, r.profile.caseStudies.length], ["Two of us", "2000", 1]);
});

test("emptied fields are emptied, and wrong ones are refused", () => {
  const r = profileFromForm(form({ team: "", displayName: "" }), was);
  assert.ok("profile" in r && r.profile.team === "" && r.profile.displayName === "");
  assert.deepEqual(profileFromForm(form({ email: "not-an-address" }), was), { error: "That email doesn't look right." });
  assert.ok("error" in profileFromForm(form({ hourlyRate: "a lot" }), was));
  assert.ok("error" in profileFromForm(form({ currency: "euros" }), was));
});

test("what's missing is asked for in the words of what the workspace is for", () => {
  assert.ok(profileGaps(EMPTY_PROFILE, "contractor").includes("your experience or a project"));
  assert.ok(profileGaps(EMPTY_PROFILE, "freelance").includes("at least one portfolio piece or case study"));
  const person = { ...EMPTY_PROFILE, displayName: "A", description: "B", services: ["C"], skills: ["D"], experience: "E" };
  assert.deepEqual(profileGaps(person, "contractor"), []);
  assert.equal(profileGaps(person, "freelance").length, 1, "a business shows its work; a contractor's experience is enough");
});

const person = { name: "Asha Test", email: "asha@example.test", website: "asha.example.test", github: "", linkedin_url: "", headline: "Engineer", analysis: null };
const resume = {
  name: "Asha Test",
  summaries: { fullstack: "Builds web apps." },
  skills: [{ label: "Languages", items: ["Go", "TypeScript"] }, { label: "Web", items: ["React", "Go"] }],
  experience: [
    { title: "Developer", org: "Example Ltd", dates: "Jan 2023 – Dec 2024", where: "Remote", bullets: ["Built the shop.", "Ran it."] },
    { title: "Intern", org: "Sample Co", dates: "2022", where: "", bullets: [] },
  ],
  projects: [{ title: "Notes app", text: "Next.js | Postgres", link: { text: "notes", url: "https://notes.example.test" } }],
} as unknown as Resume;

test("a profile from the résumé is copied word for word: nothing worked out, nothing added", () => {
  const p = profileFromResume(person as unknown as Parameters<typeof profileFromResume>[0], resume);
  assert.deepEqual(p.skills, ["Go", "TypeScript", "React"]);
  assert.equal(p.experience, "Developer, Example Ltd (Jan 2023 – Dec 2024, Remote): Built the shop. Ran it.\nIntern, Sample Co (2022)");
  assert.deepEqual(p.portfolio, [{ title: "Notes app", url: "https://notes.example.test", summary: "Next.js, Postgres" }]);
  assert.equal("github" in p, false, "what isn't known isn't there, so an empty field stays yours to fill");
  assert.equal("hourlyRate" in p || "availability" in p || "countries" in p, false, "a rate, dates and the right to work are never guessed");
  const text = JSON.stringify(p);
  assert.doesNotMatch(text, /\d+ years?/, "no years are added up");
  const long = { ...resume, experience: Array.from({ length: 40 }, (_, i) => ({ title: `Role ${i}`, org: "Example Ltd", dates: "2020", where: "", bullets: ["x".repeat(200)] })) } as unknown as Resume;
  assert.ok(profileFromResume(person as unknown as Parameters<typeof profileFromResume>[0], long).experience!.length <= 3000, "as much as the form takes");
});

test("the AI is told who it writes for: one contractor, or a business", () => {
  const p = { ...EMPTY_PROFILE, displayName: "Asha Test", skills: ["Go"], hourlyRate: "300", ratePer: "day" as const, currency: "EUR" };
  const contractor = businessBrief(p, "contract", "contractor");
  const freelance = businessBrief(p, "freelance", "freelance");
  assert.notEqual(contractor, freelance);
  assert.match(contractor, /300 EUR per day/, "the rate is said as it was given");
  const both = { ...p, team: "Two of us", caseStudies: [{ title: "Shop", url: "", summary: "" }], minimumBudget: "2000" };
  assert.doesNotMatch(businessBrief(both, "contract", "contractor"), /Two of us|Shop|2000/, "a business's team and case studies aren't one person's to claim");
  assert.match(businessBrief(both, "agency", "freelance"), /Two of us[\s\S]*Shop[\s\S]*2000/);
});
