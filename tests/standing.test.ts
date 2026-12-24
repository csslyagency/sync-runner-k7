import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Tenant } from "../lib/tenant";
import type { CompanyRow, JobRow } from "../lib/types";
import { GeminiStandIn } from "./gemini-standin";
import { HOUR, iso, listing, madeUpPerson, standInForNext, throwawayAccounts } from "./helpers";

/** What a letter may say about countries, hours and terms: by rules, from the post and the person's own settings. */

throwawayAccounts();
standInForNext();
const gemini = new GeminiStandIn();
let runAs: typeof import("../lib/tenant").runAs;
let me: Tenant;
let work: Tenant;
before(async () => {
  await gemini.start();
  ({ runAs } = await import("../lib/tenant"));
  const { tenantOf } = await import("../lib/accounts");
  const { createFreelanceWorkspace, tenantIn } = await import("../lib/workspaces");
  const { getProfile, saveProfile } = await import("../lib/profile");
  const { NO_WISHES } = await import("../lib/wishes");
  const { setSecret } = await import("../lib/secrets");
  const { saveWorkSearch, EMPTY_SEARCH } = await import("../lib/freelance/search");
  const { EMPTY_PROFILE, saveBusinessProfile } = await import("../lib/freelance/profile");
  const user = await madeUpPerson("letters@example.test");
  me = tenantOf(user);
  work = tenantIn(user, await createFreelanceWorkspace(user.id, { name: "Contracts", mode: "contractor" }));
  runAs(me, () => {
    const p = getProfile();
    saveProfile({ ...p, name: "Asha Test", location: "Pune, India", raw_text: "Built a billing API on Node.js at Alder Labs.", preferences: { ...p.preferences, skills: ["Node.js"], wishes: { ...NO_WISHES, titles: ["Backend developer"] } } });
    setSecret("gemini_api_key", "AIza-test-key-0123456789abcdef");
  });
  runAs(work, () => {
    saveWorkSearch({ ...EMPTY_SEARCH, titles: ["Backend developer"], places: ["India"], as: "individual" });
    saveBusinessProfile({ ...EMPTY_PROFILE, displayName: "Asha Test", description: "Builds APIs.", services: ["Backend APIs"], skills: ["Node.js"], experience: "A billing API on Node.js", signature: "Asha Test" });
    setSecret("gemini_api_key", "AIza-test-key-0123456789abcdef");
  });
});
after(() => gemini.stop());

const see = async (text: string, o: { location?: string; as?: "candidate" | "contractor" | "sender"; home?: string } = {}) => {
  const { standing } = await import("../lib/relevance/stand");
  const { readPost } = await import("../lib/relevance/read");
  const { regularSeeker } = await import("../lib/relevance/seeker");
  const { NO_PREFS } = await import("../lib/relevance/prefs");
  const { DEFAULT_PREFERENCES } = await import("../lib/profile");
  return standing(readPost({ title: "Backend Engineer", text, location: o.location ?? "" }), regularSeeker({ profile: { headline: "", location: o.home ?? "Pune, India", analysis: null, preferences: DEFAULT_PREFERENCES } as never, prefs: NO_PREFS }), o.as ?? "candidate");
};

test("each line is the post's own words, the person's own settings, or a sum; what isn't known is said to be unknown", async () => {
  const world = await see("Work from anywhere in the world. We work CET hours.");
  assert.deepEqual(world.tell.slice(0, 2), ["The candidate works from India.", "The post is open to people anywhere (“Work from anywhere in the world”)."]);
  assert.match(world.tell[2], /^The post's hours are Central European time; the candidate is at UTC\+5:30, (?:3\.5|4\.5) hours from it\. Two usual nine-hour days share about (?:5\.5|4\.5) hours\. Promise no working hours beyond that\.$/);
  assert.match((await see("Fully remote. Node.js.", { location: "Remote" })).tell.join("\n"), /doesn't say which countries it takes people from\. Don't say it's open to India/);
  assert.match((await see("Remote for people in India and Poland.", { location: "Remote, India or Poland" })).tell.join("\n"), /The post takes people in India \(“/);
  // no country known: nothing is made up about one
  assert.ok(!(await see("Work from anywhere in the world. We work CET hours.", { home: "" })).tell.some((l) => /works from|UTC/.test(l)));
  assert.match((await see("Work from anywhere in the world. We work CET hours.", { home: "" })).tell.join("\n"), /own hours aren't known here/);
  // a right to work nobody said they have: told to keep quiet, and never counted among their facts
  const permit = await see("Fully remote. You must be authorized to work in the United States.", { location: "Remote" });
  assert.match(permit.tell.join("\n"), /right to work that isn't known here\. Say nothing about it/);
  assert.ok(!permit.mine.some((l) => /right to work|authori[sz]ed|visa/i.test(l)));
  const terms = await see("We work with international contractors and employ people through an employer of record. Agencies welcome.", { as: "contractor", location: "Worldwide" });
  assert.match(terms.tell.join("\n"), /contractors in other countries[\s\S]*independent contractor, not as an employee/);
  assert.ok(!(await see("Agencies welcome. Remote, worldwide.", { as: "candidate" })).tell.some((l) => /agencies/.test(l)), "nothing for a permanent job");
});

test("a first email is told where they stand, and a claim beyond it is caught", async () => {
  const { draftEmail } = await import("../lib/ai");
  const { getProfile } = await import("../lib/profile");
  const { getSettings } = await import("../lib/settings");
  const company = { id: 1, name: "Birch", key: "birch" } as unknown as CompanyRow;
  const job = { title: "Backend Engineer", text: "Fully remote. You must be authorized to work in the United States. We work CET hours. Node.js.", location: "Remote", remote: "Remote", posted_at: iso(Date.now() - HOUR), source: "hn" } as unknown as JobRow;
  gemini.asked = [];
  gemini.answer = () => ({ subject: "Backend role at Birch", body: "Hi Birch team,\n\nI built a billing API on Node.js, which looks close to what you need.\n\nI work from India and I'm authorized to work in the United States.\n\nWould a short call next week work?\n\nAsha Test" });
  const mail = await runAs(me, () => draftEmail(getProfile(), getSettings(), { company, job, person: null } as never));
  assert.match(gemini.asked[0].text, /<where_they_stand>\s*- The candidate works from India\.[\s\S]*Say nothing about it\.[\s\S]*<\/where_they_stand>/);
  assert.match(gemini.asked[0].text, /say only what <where_they_stand> gives/);
  assert.ok(mail.concerns.some((c) => /authorized to work/i.test(c)), mail.concerns.join(" | "));
  assert.ok(!mail.concerns.some((c) => /India/.test(c)), "where they live is theirs to say");
});

test("a contractor's application gets the same, in its own words", async () => {
  const { takeFound, listOpportunities } = await import("../lib/freelance/store");
  const { writeProposal } = await import("../lib/freelance/proposals");
  gemini.asked = [];
  gemini.answer = () => ({ subject: "Backend contract", body: "Hi,\n\nI built a billing API on Node.js. I work with teams abroad from India as an independent contractor.\n\nWould a short call work?\n\nAsha Test", questions: [] });
  await runAs(work, async () => {
    takeFound([listing({ externalId: "s1", title: "Backend developer, 6 months", text: "Contract. Work from anywhere in the world. We work with international contractors. Node.js.", location: "Worldwide" })]);
    const [o] = listOpportunities({ view: "live", cls: "", source: "", age: "all", can: "all", page: 1 }).rows;
    const p = await writeProposal(o.id);
    assert.deepEqual(p.checks, []);
  });
  assert.match(gemini.asked[0].text, /<where_they_stand>\s*- The contractor works from India\.[\s\S]*works as an independent contractor, not as an employee/);
  assert.match(gemini.asked[0].text, /You write a short, honest application from an independent contractor/);
});
