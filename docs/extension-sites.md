# What the extension does on which site, and why

The rule for each site is one line in `extension/sites.js`. The extension and ColdDoor's server both
read it, and the server checks it again before Submit may be pressed. This page keeps what each rule
rests on, so it can be checked again when terms change.

What was read: each site's own published terms, in December 2026, put here in our own words. Not
read: anything shown only inside an employer's form, or behind a sign-in. No application was sent to
find any of this out.

| Rule | What the extension does |
| --- | --- |
| submit | Fills, for the list too. Presses Submit when you press it in ColdDoor, or by itself if you switched that on |
| fill | Fills, for the list too. Never presses Submit by itself |
| press | Fills only on a page you have open, when you press Fill |
| hand | Reads and fills nothing. The popup has your details, to copy |

"submit" means that nothing in the terms was found to speak against it. It isn't the site's
permission. Where terms are unclear, or a site says it turns down what bots send, the rule is "fill",
and a company's own careers site has that rule too. With every rule, a CAPTCHA is yours to solve, and
so is a sign-in.

## Hosted application forms

| Site | Rule | What its terms say about it | Where (date on the page) |
| --- | --- | --- | --- |
| Greenhouse job boards | submit | Terms are for its customers, the employers. A post of 11 Dec 2026 about AI tools for applicants doesn't call them forbidden | greenhouse.com/legal; master subscription agreement (1 Feb 2026) |
| Lever | submit | Terms are for its customers. Its robots.txt is about collecting pages | lever.co/legal/terms-of-service (25 Aug 2023); employinc.com/terms-of-service (19 Feb 2025) |
| Ashby | fill | Terms are for its customers, but its help page says that forms are checked for bots and applications can be turned down for it | ashbyhq.com/resources/terms (29 Sep 2025); product-specific terms (8 Dec 2026); help page on spam protection |
| Workable | fill | Unclear: the terms for candidates are about its own job board, and name scripts next to viruses | workable.com/terms (24 Nov 2026); jobs.workable.com/terms (21 Sep 2023) |
| Recruitee (Tellent) | submit | Terms are for its subscribers. An employer can add an agreement of its own to a form | recruitee.com/terms (15 June 2026) |
| SmartRecruiters | submit | The candidate terms rule out taking other people's data, spam and overloading, and say nothing about help with filling in | smartrecruiters.com/legal/terms-of-use (14 May 2019) |
| Breezy | fill | Unclear: parts of the general terms could be read either way | breezy.hr/terms (10 Aug 2026) |
| Teamtailor | submit | Terms are for its customers | teamtailor.com/en/terms-and-conditions (2 May 2026) |
| BambooHR | fill | Unclear: linked from careers pages, about robots that copy, and whoever uses one answers for it | bamboohr.com/legal/terms-of-service (18 Sep 2026) |
| Personio | submit | Terms are for its customers. Only an older copy (July 2024) could be read | personio.com/terms |
| Jobvite | submit | Says nothing about it | jobvite.com/terms-of-use (23 Feb 2021); terms-and-conditions (18 Nov 2022) |
| Pinpoint | submit | Says nothing about it. An employer can add terms of its own | pinpointhq.com acceptable use policy (no date) |
| JOIN | submit | The candidate terms only rule out overloading. The ban on automation is in the terms for companies | join.com/en/candidate-terms (31 Aug 2021) |
| JazzHR | submit | Terms are for its customers | jazzhr.com/terms-of-service (27 Nov 2024) |
| Keka | submit | Terms are for its customers | keka.com/terms-of-services (9 Nov 2026) |
| Zoho Recruit | submit | Terms are for its customers | zoho.com/recruit/terms.html (no date); zoho.com/terms.html (2 Mar 2022) |
| Comeet (Spark Hire Recruit) | fill | Its own page couldn't be read; the job seeker terms of its owner don't name it | sparkhire.com/terms/job-seeker (29 May 2025) |
| Rippling | press | Unclear, and closer to no than to yes | app.rippling.com/legal/user (4 Dec 2026) |
| Workday | press | Unclear. Most employers want an account there too | workday.com site terms (13 Aug 2026); acceptable use policy (5 Nov 2026) |
| Manatal careers pages | hand | Bind candidates, and rule out automated access | manatal.com/careerspage-terms-privacy (24 Mar 2026) |

## Sites with accounts of their own

| Site | Rule | Why | Where (date on the page) |
| --- | --- | --- | --- |
| My Greenhouse | hand | The agreement you accept rules out automated means | my.greenhouse.io/users/agreement (29 Jan 2025) |
| LinkedIn | hand | Rules out bots and browser extensions that act for you | linkedin.com/legal/user-agreement (3 Nov 2025) and its help pages |
| Indeed | hand | Rules out automation | indeed.com/legal (29 Sep 2026) |
| Glassdoor | hand | Rules out automation; read from an excerpt, the page itself refused | glassdoor.com terms (1 July 2026) |
| SEEK, Jobstreet, JobsDB | hand | For use by people only; read from an excerpt | seek.com.au terms |
| Upwork | hand | Counts extensions that act for you as bots; read from excerpts | upwork.com legal pages |
| Freelancer.com | hand | Rules out automated access | freelancer.com/about/terms (5 June 2025) |
| Himalayas | hand | "Apply now" leads to its own sign-up page, and the terms rule out robots and browser plug-ins | himalayas.app/terms (read 1 Jan 2027) |
| Naukri, Foundit, Monster | hand | Couldn't be read in full: out of caution | |
| Wellfound | hand | Says nothing clear, and it's an account site: out of caution | wellfound.com/terms (5 June 2020), /terms/jobs (14 Mar 2019) |

## Changing a rule

1. Read the site's current terms, and the ones its application form links to.
2. Change the line in `extension/sites.js` (and its `why`, which people see), and this page with the date.
3. `npm test` (tests/extension-rules.test.ts, tests/extension-api.test.ts), then `npm run pack-extension`.

A site's address also has to be under `host_permissions` in `extension/manifest.json` if forms there
should fill in background tabs. A new address there makes Chrome ask people for permission when they
update, so add one only when it's worth that.
