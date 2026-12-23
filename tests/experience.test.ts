import assert from "node:assert/strict";
import { test } from "node:test";
import { answerYears, fitTime, inWords, inYears, monthsIn, monthsSaid, pickTime, rangeOf, rolesInText, rolesOf, skillMatrix, spanOf, timeAs, timeInAll, timeInField, timeWith, yearsQuestion, type Known, type Role, type SkillFact } from "../lib/experience";
import type { Resume } from "../lib/resume";
import { includes, namesSkill, skillCalled } from "../lib/skills";

const NOW = new Date("2026-12-23T10:00:00Z");
const months = (t: string) => {
  const s = spanOf(t, NOW);
  return s ? monthsIn([s]) : null;
};
const job = (id: string, title: string, dates: string, text = "", more: Partial<Role> = {}): Role => ({ id, title, org: `Co ${id}`, dates, span: spanOf(dates, NOW), kind: "work", intern: false, text: `${title}\n${text}`, sure: true, ...more });
const known = (roles: Role[], more: Partial<Known> = {}): Known => ({ roles, facts: [], total: null, text: roles.map((r) => r.text).join("\n"), ...more });
const said = (skill: string, n: number, more: Partial<SkillFact> = {}): SkillFact => ({ skill, state: "said", months: n, basis: "work", confirmed_at: new Date().toISOString(), ...more });

test("dates as résumés write them", () => {
  assert.equal(months("Jan 2022 – Dec 2023"), 24);
  assert.equal(months("January 2024 - June 2024"), 6);
  assert.equal(months("03/2022 to 02/2023"), 12);
  assert.equal(months("2022-03 – 2023-02"), 12);
  assert.equal(months("Jan '23 — Mar '23"), 3);
  assert.equal(months("Nov 2026 – Present"), 2);
  assert.equal(months("since Oct 2026"), 3);
  assert.equal(months("Jul 2025 till date"), 18);
  assert.equal(months("2021 - 2023"), 24);
  assert.equal(spanOf("2021 - 2023", NOW)!.exact, false);
  assert.equal(spanOf("Jan 2021 - Mar 2023", NOW)!.exact, true);
  assert.equal(months("2024 - 2024"), 6);
  // to a month still ahead counts up to now; one that hasn't begun, or runs backwards, not at all
  assert.equal(months("Dec 2026 – Jun 2027"), 1);
  assert.equal(months("Feb 2027 – Jun 2027"), null);
  assert.equal(months("Dec 2023 – Jan 2022"), null);
  assert.equal(months("Built 12 sites in 2023"), null);
  assert.equal(months("call 2021-2099-11"), null);
});

test("a month in two jobs counts once", () => {
  const s = (a: number, b: number) => ({ from: a, to: b });
  assert.equal(monthsIn([s(1, 24), s(25, 30)]), 30);
  assert.equal(monthsIn([s(1, 24), s(13, 30)]), 30);
  assert.equal(monthsIn([s(13, 30), s(1, 40), s(5, 6)]), 40);
  assert.equal(monthsIn([]), 0);
  assert.equal(inWords(30), "2 years 6 months");
  assert.equal(inWords(12), "1 year");
  assert.equal(inWords(1), "1 month");
  assert.equal(inYears(30), 2.5);
  assert.equal(inYears(35), 2.9);
});

test("one skill, however it's written; Java isn't JavaScript", () => {
  for (const w of ["React", "ReactJS", "React JS", "react.js", "React.js (required)", "react development"]) assert.equal(skillCalled(w), "React", w);
  assert.equal(skillCalled("Java"), "Java");
  assert.equal(skillCalled("Java Script"), "JavaScript");
  assert.equal(skillCalled("NodeJs"), "Node.js");
  assert.equal(skillCalled("Postgres"), "PostgreSQL");
  assert.equal(skillCalled("K8s"), "Kubernetes");
  assert.equal(skillCalled("Golang"), "Go");
  assert.equal(namesSkill("Wrote JavaScript for the shop", "Java"), false);
  assert.equal(namesSkill("Core Java and Spring Boot", "Java"), true);
  assert.equal(namesSkill("Built it in React Native", "React"), false);
  assert.equal(namesSkill("React, Redux", "React"), true);
  assert.equal(namesSkill("They excel at this", "Excel"), false);
  assert.equal(namesSkill("Reports in Excel", "Excel"), true);
  assert.equal(namesSkill("C++ and C# services", "C++"), true);
  assert.equal(namesSkill("C++ services", "C#"), false);
  assert.equal(namesSkill("ready to go live", "Go"), false);
  assert.equal(namesSkill("TS/SCI clearance", "TypeScript"), false);
  assert.equal(namesSkill("C, C++ and Java", "C"), true);
  assert.equal(namesSkill("C++ and Java", "C"), false);
  assert.equal(namesSkill("Raised a Series C", "C"), false);
  assert.deepEqual(includes("Next.js"), ["React", "JavaScript"]);
});

test("time with a skill: only the dated roles that name it, overlaps once", () => {
  const roles = [job("R1", "Full stack developer", "Jan 2022 – Dec 2023", "Java and React"), job("R2", "Developer", "Jan 2024 – Jun 2024", "Java services"), job("R3", "Designer", "Jan 2018 – Dec 2021", "Figma")];
  const t = timeWith("Java", roles);
  assert.equal(t.months, 30);
  assert.equal(t.confidence, "high");
  assert.deepEqual(t.parts.map((p) => [p.id, p.months]), [["R1", 24], ["R2", 6]]);
  assert.match(t.why, /^2 years 6 months: .*Co R1.*24|2 years\)/);
  assert.equal(timeWith("JavaScript", roles).months, 24); // through React, and said so
  assert.equal(timeWith("JavaScript", roles).confidence, "medium");
  assert.match(timeWith("JavaScript", roles).why, /names React, not JavaScript itself/);
  const both = [job("R1", "Dev", "Jan 2022 – Dec 2022", "Python"), job("R2", "Dev", "Jul 2022 – Jun 2023", "Python")];
  assert.equal(timeWith("Python", both).months, 18);
  assert.match(timeWith("Python", both).why, /count once/);
  assert.equal(timeInAll(roles).months, 78);
  assert.equal(timeAs("Full-stack Engineer", roles).months, 24);
  // a full-stack role is partly back-end work: a suggestion, not a fact
  assert.deepEqual([timeAs("backend developer", roles).months, timeAs("backend developer", roles).confidence], [24, "medium"]);
  assert.equal(timeAs("data analyst", roles).months, 0);
  assert.equal(timeInField("software development", roles).months, 30);
  assert.equal(timeInField("software development", [job("R1", "Sales Engineer", "Jan 2022 – Dec 2023"), job("R2", "Business Developer", "Jan 2024 – Dec 2024")]).months, 0);
});

test("a skill that's only on the list, or in an undated project, says nothing about how long", () => {
  const roles = [job("R1", "Developer", "Jun 2024 – Present", "TypeScript"), { ...job("P1", "Shop", "", "Kubernetes"), kind: "project" as const, span: null }];
  const k = known(roles, { text: "Skills: TypeScript, Terraform, Kubernetes" });
  const q = yearsQuestion("How many years of experience do you have with Terraform?")!;
  const a = answerYears(q, k)!;
  assert.deepEqual([a.months, a.confidence, a.unknown], [0, "low", true]);
  assert.match(a.why, /no dated role says how long/);
  const none = answerYears(yearsQuestion("Years of experience in Cobol")!, k)!;
  assert.deepEqual([none.months, none.confidence], [0, "low"]);
  assert.match(none.why, /doesn't name Cobol/);
});

test("your own word goes before the résumé, until it's old", () => {
  const roles = [job("R1", "Developer", "Jan 2022 – Dec 2023", "Go services in Golang")];
  const q = yearsQuestion("How many years of experience do you have in Go?")!;
  assert.equal(answerYears(q, known(roles))!.months, 24);
  const mine = answerYears(q, known(roles, { facts: [said("Go", 40)] }))!;
  assert.deepEqual([mine.months, mine.confidence, mine.evidence], [40, "high", ["you"]]);
  const old = answerYears(q, known(roles, { facts: [said("Go", 40, { confirmed_at: "2026-01-01T00:00:00.000Z" })] }))!;
  assert.equal(old.confidence, Date.now() > Date.parse("2026-07-01") ? "medium" : "high");
  const no = answerYears(q, known(roles, { facts: [said("Go", 0, { state: "none", months: null })] }))!;
  assert.deepEqual([no.months, no.confidence], [0, "high"]);
  // your own projects aren't paid work
  const paid = yearsQuestion("Years of professional experience in Go")!;
  assert.equal(paid.counts.paid, true);
  const own = answerYears(paid, known(roles, { facts: [said("Go", 40, { basis: "own" })] }))!;
  assert.deepEqual([own.months, own.confidence], [0, "medium"]);
});

test("professional or not, and without internships", () => {
  const roles = [job("R1", "Developer", "Jan 2024 – Dec 2024", "Vue"), job("R2", "Web intern", "Jul 2023 – Dec 2023", "Vue", { intern: true }), { ...job("P1", "Own app", "Jan 2021 – Dec 2021", "Vue"), kind: "project" as const }];
  assert.equal(timeWith("Vue", roles).months, 30);
  assert.equal(timeWith("Vue", roles, { paid: true }).months, 18);
  assert.equal(timeWith("Vue", roles, { paid: true, noInterns: true }).months, 12);
  assert.equal(timeWith("Vue", roles, { paid: true }).confidence, "medium"); // an internship is in it
  assert.equal(yearsQuestion("Years of experience in Vue (excluding internships)")!.counts.noInterns, true);
});

test("what a question is about", () => {
  const about = (t: string, help?: string) => {
    const q = yearsQuestion(t, help);
    if (!q) return null;
    return q.about.kind === "skills" ? q.about.names.join(q.about.all ? " & " : " | ") : q.about.kind === "role" ? `as ${q.about.title}` : q.about.kind === "field" ? `field ${q.about.name}` : "total";
  };
  for (const [t, want] of [
    ["How many years of experience do you have in Java?", "Java"],
    ["How many years of experience do you have with React.js?", "React"],
    ["Years of experience in Node Js", "Node.js"],
    ["How many years of React experience do you have?", "React"],
    ["React experience (in years)", "React"],
    ["Experience in AWS (in yrs)", "AWS"],
    ["How many years have you worked with PostgreSQL?", "PostgreSQL"],
    ["How long have you been working with Docker?", "Docker"],
    ["How many years of professional experience do you have using TypeScript?", "TypeScript"],
    ["Relevant experience in Python", null], // no time asked for
    ["Relevant experience in Python (years)", "Python"],
    ["Years of experience with React and Node.js", "React & Node.js"],
    ["Years of experience with React/Next.js", "React | Next.js"],
    ["How many years of experience do you have in CI/CD?", "CI/CD"],
    ["Do you have at least 3 years of experience with Kubernetes?", "Kubernetes"],
    ["Do you have experience with GraphQL?", "GraphQL"],
    ["How many years of experience do you have as a Backend Engineer?", "as Backend Engineer"],
    ["Total years of experience", "total"],
    ["How many years of work experience do you have?", "total"],
    ["Do you have at least 2 years of professional experience?", "total"],
    ["How many years of experience do you have in this field?", null],
    ["How many years of experience do you have leading cross-functional teams in a matrix organisation?", null],
    ["What is your notice period in months?", null],
    ["Tell us about your experience with React", null],
    ["What year did you graduate?", null],
    ["Why do you want to work here?", null],
    ["How many years of experience do you have with Zustand?", "Zustand"],
    // nothing in it says experience: only for what the lists know
    ["How many years of Java do you have?", "Java"],
    ["No. of years in Java", "Java"],
    ["React (years)", "React"],
    ["At least 3 years of React?", "React"],
    ["How many years of React and Node.js do you have?", "React & Node.js"],
    ["How many years of backend development do you have?", "field back-end development"],
    ["How many years of college do you have?", null],
    ["How many years of Hindi do you have?", null],
    ["How many years ago did you leave?", null],
    ["Where do you see yourself in 5 years?", null],
    ["Years at your current company", null],
    ["How many years of experience do you have with JavaScript (ES6+)?", "JavaScript"],
    ["How many years of hands-on experience do you have building production React applications?", "React"],
    ["Years of Experience in .NET Core", ".NET"],
    ["How many years of experience do you have in C?", "C"],
    ["Have you worked with Kafka before?", "Kafka"],
    ["Total Experience *", "total"],
    ["Experience (Years)", "total"],
    ["How many years of post-graduation work experience do you have?", "total"],
    ["How many years of experience do you have in software development?", "field software development"],
    ["How many years of professional experience do you have with backend development?", "field back-end development"],
    ["Years of relevant experience", null],
    ["How many months of internship experience do you have?", null],
    ["How many years of experience do you have managing people?", null],
    // a yes or no about anything that isn't a skill
    ["Have you previously worked at Acme?", null],
    ["Are you comfortable working in a hybrid setting?", null],
    ["Do you have experience working remotely?", null],
    ["Have you used our product?", null],
    ["Do you have at least a bachelor's degree and 2 years of experience?", null],
  ] as [string, string | null][])
    assert.equal(about(t), want, t);
  assert.equal(about("Java experience", "in years"), "Java");
  assert.equal(yearsQuestion("Do you have at least 3 years of experience with Kubernetes?")!.atLeast, 36);
  assert.equal(yearsQuestion("Do you have 5+ years of experience in Java?")!.atLeast, 60);
  assert.equal(yearsQuestion("Do you have experience with GraphQL?")!.atLeast, 0);
  assert.equal(yearsQuestion("How many years of experience do you have in Java?")!.atLeast, null);
  assert.equal(yearsQuestion("How many months of experience do you have in Java?")!.unit, "months");
});

test("into the field: never more than it is", () => {
  const years = { unit: "years" as const, atLeast: null };
  assert.equal(fitTime(30, years, { type: "number" }), "2");
  assert.equal(fitTime(30, years, { type: "number", step: 0.5 }), "2.5");
  assert.equal(fitTime(35, years, { type: "number", step: 0.5 }), "2.5");
  assert.equal(fitTime(35, years, { type: "number", step: null }), "2.9");
  assert.equal(fitTime(30, years, { type: "short" }), "2.5");
  assert.equal(fitTime(30, { unit: "months", atLeast: null }, { type: "number" }), "30");
  assert.equal(fitTime(700, years, { type: "number", max: 50 }), null);
  assert.equal(fitTime(6, years, { type: "number", min: 1 }), null);
  assert.equal(fitTime(30, { ...years, unitSaid: false }, { type: "short" }), "2 years 6 months"); // "How long have you used Docker?"
  assert.equal(fitTime(30, years, { type: "long" }), null);
  const pick = (n: number, ...o: string[]) => pickTime(o, n, "years");
  assert.equal(pick(30, "0-1 years", "1-2 years", "2-3 years", "3-5 years", "5+ years"), "2-3 years");
  assert.equal(pick(24, "0-1 years", "1-2 years", "2-3 years"), "2-3 years");
  assert.equal(pick(30, "1", "2", "3", "4"), "2");
  assert.equal(pick(35, "1 year", "2 years", "3 years"), "2 years");
  assert.equal(pick(18, "0-1", "2-3", "4-5"), "0-1");
  assert.equal(pick(0, "None", "Less than 1 year", "1-3 years"), "None");
  assert.equal(pick(4, "None", "Less than 1 year", "1-3 years"), "Less than 1 year");
  assert.equal(pick(8, "0-6 months", "6 months - 1 year", "1-2 years"), "6 months - 1 year");
  assert.equal(pick(150, "0-2", "3-5", "6-10"), "6-10");
  assert.equal(pick(70, "Less than 2 years", "2 to 4 years", "5 or more years"), "5 or more years");
  assert.equal(pick(30, "Beginner", "Expert"), null);
  assert.deepEqual(rangeOf("More than 5 years", "years"), { from: 60, to: Infinity });
  assert.deepEqual(rangeOf("3+ yrs", "years"), { from: 36, to: Infinity });
  const yesNo = { type: "radio", options: ["Yes", "No"] };
  assert.equal(fitTime(30, { unit: "years", atLeast: 36 }, yesNo), "No");
  assert.equal(fitTime(36, { unit: "years", atLeast: 36 }, yesNo), "Yes");
  assert.equal(fitTime(1, { unit: "years", atLeast: 0 }, yesNo), "Yes");
  assert.equal(fitTime(0, { unit: "years", atLeast: 0 }, yesNo), "No");
  assert.equal(fitTime(30, years, yesNo), null);
});

test("what you type for it, as months", () => {
  assert.equal(monthsSaid("2.5", "years"), 30);
  assert.equal(monthsSaid("2 years 6 months", "years"), 30);
  assert.equal(monthsSaid("18 months", "years"), 18);
  assert.equal(monthsSaid("18", "months"), 18);
  assert.equal(monthsSaid("0", "years"), 0);
  assert.equal(monthsSaid("2-3 years", "years"), null);
  assert.equal(monthsSaid("a while", "years"), null);
  assert.equal(monthsSaid("900", "years"), null);
});

test("two skills in one question: the months with both, or with either", () => {
  const roles = [job("R1", "Dev", "Jan 2022 – Dec 2022", "React"), job("R2", "Dev", "Jul 2022 – Dec 2023", "Python")];
  const ask = (t: string) => answerYears(yearsQuestion(t)!, known(roles))!;
  assert.equal(ask("Years of experience with React and Python").months, 6);
  assert.equal(ask("Years of experience with React or Python").months, 24);
  assert.equal(ask("Years of experience with React and Python").confidence, "medium");
});

test("jobs out of a résumé's plain text, not the studies", () => {
  const text = `Asha Iyer
Summary
Developer since 2019 who likes tidy code.
Work Experience
Senior React Developer
Acme Labs                                   Jan 2024 – Present
• Built the design system in TypeScript.
• Moved the shop to Next.js.
Java Developer, Beta Ltd (Mar 2021 - Dec 2023)
- Spring Boot services
- PostgreSQL reports
Education
B.Tech, City College 2016 - 2020
Skills
Kubernetes, Terraform`;
  const roles = rolesInText(text, NOW);
  assert.equal(roles.length, 2);
  assert.match(roles[0].text, /Senior React Developer/);
  assert.equal(roles[0].dates, "Jan 2024 – Present");
  assert.doesNotMatch(roles[0].text, /Java Developer/);
  assert.match(roles[1].text, /Java Developer, Beta Ltd/);
  const all = rolesOf(null, text, NOW);
  assert.deepEqual(all.map((r) => r.id), ["R1", "R2"]);
  assert.equal(timeWith("Java", all).months, 34);
  assert.equal(timeWith("Java", all).confidence, "medium"); // read from text: shown to you first
  assert.equal(timeInAll(all).months, 34 + 36);
  assert.equal(timeWith("Kubernetes", all).months, 0);
});

test("the résumé kept as data, and every skill with where its time comes from", () => {
  const resume = {
    name: "Asha Iyer",
    experience: [
      { org: "Acme", dates: "Jan 2024 – Dec 2025", title: "Full Stack Developer", where: "Remote", bullets: ["React and Node.js for the shop"] },
      { org: "Beta", dates: "Jul 2023 – Dec 2023", title: "Intern", where: "Pune", bullets: ["React pages"] },
    ],
    projects: [{ title: "Notes app", link: null, text: "Rust and Tauri" }],
    skills: [{ label: "Tools", items: ["Terraform"] }],
  } as unknown as Resume;
  const roles = rolesOf(resume, "", NOW);
  assert.deepEqual(roles.map((r) => [r.id, r.kind, r.intern]), [["R1", "work", false], ["R2", "work", true], ["P1", "project", false]]);
  const rows = skillMatrix(known(roles, { text: "React Node.js Terraform Rust", facts: [said("React", 12), said("Elm", 5, { state: "asked", months: null, confirmed_at: null })] }));
  const row = (s: string) => rows.find((r) => r.skill === s)!;
  assert.deepEqual([row("React").from, row("React").months, row("React").resume], ["you", 12, 30]);
  assert.match(row("React").check!, /2 years 6 months/);
  assert.equal(rows[0].skill, "React"); // what needs a look comes first
  assert.deepEqual([row("Node.js").from, row("Node.js").months, row("Node.js").confidence], ["resume", 24, "high"]);
  assert.deepEqual([row("Terraform").from, row("Terraform").months], ["unknown", null]);
  assert.deepEqual([row("Rust").from, row("Elm").from], ["unknown", "unknown"]);
});
