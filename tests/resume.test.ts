import assert from "node:assert/strict";
import { before, test } from "node:test";
import { madeUpPerson, throwawayAccounts } from "./helpers";

/** The résumé data tailored pages are made from: checked when it's saved, and never the reason a letter stops halfway. */

throwawayAccounts();
const load = async () => ({ resume: await import("../lib/resume"), settings: await import("../lib/settings"), tenant: await import("../lib/tenant"), accounts: await import("../lib/accounts") });
let m: Awaited<ReturnType<typeof load>>;
let as: <T>(fn: () => T) => T;
const WHOLE = {
  name: "Asha Iyer",
  headlines: { fullstack: "Full-stack developer", ai: "AI engineer" },
  summaries: { fullstack: "Builds web apps for made-up companies." },
  contact: [{ text: "Pune" }, { text: "asha@example.test", url: "mailto:asha@example.test" }],
  links: [{ text: "GitHub", url: "https://github.example/asha" }],
  skills: [{ label: "Web", items: ["React", "Node.js"] }],
  experience: [{ org: "Acme <b>&</b> Co", dates: "2022 – 2026", title: "Developer", where: "Remote", bullets: ["Built a shop with Stripe checkout", "Wrote a React dashboard"] }],
  projects: [{ title: "Fern", link: { text: "fern.example", url: "https://fern.example" }, text: "A garden planner." }],
  education: [{ school: "Example University", dates: "2018 – 2022", degree: "B.Tech" }],
  mine: "a part this app doesn't know",
};
const JOB = { title: "React Engineer", text: "We sell online and need React, checkout and dashboards. ".repeat(12) };

before(async () => {
  m = await load();
  const u = await madeUpPerson("asha@example.test");
  as = (fn) => m.tenant.runAs(m.accounts.tenantOf(u), fn);
});

test("whole data is kept as it is, and makes a page with every word made safe", () =>
  as(() => {
    m.resume.saveResume(JSON.stringify(WHOLE));
    const r = m.resume.loadResume()!;
    assert.equal((r as unknown as typeof WHOLE).mine, WHOLE.mine);
    const { resume, variant } = m.resume.tailor(r, JOB);
    const html = m.resume.renderHtml(resume, variant);
    assert.match(html, /Acme &lt;b&gt;&amp;&lt;\/b&gt; Co/);
    assert.equal(new Set(resume.experience[0].bullets).size, 2, "nothing is added or lost");
  }));

test("something missing or of the wrong kind is said, with where it is, and nothing is saved", () =>
  as(() => {
    const was = m.settings.setting("resume_json");
    const no = (change: object, says: RegExp) => assert.throws(() => m.resume.saveResume(JSON.stringify({ ...WHOLE, ...change })), says);
    no({ skills: {} }, /^Error: skills: this has to be a list, in \[ \]\.$/);
    no({ experience: [WHOLE.experience[0], { ...WHOLE.experience[0], bullets: "Built things" }] }, /experience, number 2, bullets: this has to be a list/);
    no({ headlines: { ai: "AI engineer" } }, /headlines, fullstack: this has to be text, in quotes/);
    no({ name: "" }, /name: this can't be empty/);
    no({ summaries: null }, /summaries: this has to be a group, in \{ \}/);
    assert.throws(() => m.resume.saveResume("{ name: Asha }"), /isn't valid JSON/);
    assert.throws(() => m.resume.saveResume("[]"), /the data: this has to be a group/);
    assert.equal(m.settings.setting("resume_json"), was);
  }));

test("incomplete data from before the check still makes a page", () =>
  as(() => {
    for (const old of [
      { name: "Asha", headlines: { fullstack: "Dev" }, summaries: { fullstack: "Builds." }, experience: [] },
      { ...WHOLE, skills: {}, contact: undefined, links: null, projects: "none", education: undefined, experience: [{ org: "Acme", dates: "2024", title: "Dev", where: "" }] },
    ]) {
      m.settings.putSetting("resume_json", JSON.stringify(old));
      const { resume, variant } = m.resume.tailor(m.resume.loadResume()!, JOB);
      assert.match(m.resume.renderHtml(resume, variant), /<h1>Asha/);
    }
  }));
