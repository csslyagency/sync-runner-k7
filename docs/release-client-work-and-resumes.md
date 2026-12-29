# Contract and freelance coverage, years of experience, tailored resumes

On the branch `feat/client-work-and-resumes`. Not released.

## Why so little was found

Measured on 29 December 2026 on live feeds, judged by the same rules before and after, for somebody in India looking for software work.

| Cause | What was changed |
|---|---|
| Himalayas has most of the supply (150 to 180 contracts for one word), and only the first 20 of each search were read | Read page by page, newest first, until the listings are over 30 days old: 48 requests a read at most, one a second (60 a minute are allowed) |
| No client-work workspace had named a country, so only "worldwide" was searched | Until a workspace names one, the country of its owner's own Regular Jobs profile is used, and the page says so. Only the country code is kept for it |
| RemoteJobs.org gave its newest 150 of every profession | Searched by title, three pages a search |
| Contracts on company boards counted only when the board labelled them | Also when the listing's own words name no other kind of employment |
| Everything labelled "contractor" stayed there, whatever the post said | "Freelance to start", "project-based" and the like count as freelance; a contractor workspace keeps those its board calls a contract |

What was removed on purpose: AI-training gigs titled as engineering ("AI Task Creation"), part-time employment, and listings that require more years than the limit. Posts that don't say on what terms the work is wait under "Unclear" and aren't counted.

## Sources

Added: WordPress Jobs and the Python Job Board (their public feeds), DigitalOcean (its official board). Not added: Peerlist (refuses programs), JobsWithGPT and Remote.co (didn't answer), Remote Rocketship (paid key, forbids scraping), LaraJobs and Django Jobs (no working feed), Golang Projects (no contracts), Freelancer.com (documentation gone). The Sources page of a client-work workspace shows for each source what its last read gave and where the rest went.

## Years of experience

- Chips in all three workspaces: 0–1, 1–2, 2–3, 3–5, 5+, not said. Several at once.
- The most years a listing may require is 4 unless Preferences says otherwise (more for somebody with more than 4 years). It's a filter, not what anybody has.
- Preferred years aren't required years. When a post names several, the strictest counts.
- Nothing goes by itself when a listing requires more than your known years, when your years aren't known, or when it doesn't say, unless you allow the last in Preferences.

## Tailored resumes

Settings → AI → Claude: paste the key, then "Tailored resumes" below it. Each workspace has its own key, resume, limits and files.

1. It starts from the resume you uploaded, which is never changed.
2. Claude gets the work in it and the listing, without your name, contact details or links, and answers with edits.
3. Each edit is compared with your own lines. New skills, numbers, seniority and the listing's own claims are turned down and your words stay.
4. The PDF is printed, read back, and kept for that listing, that text of it, that resume and that model.
5. The email, the proposal and the extension use that same file. Automatic sending waits without it, unless you chose your own resume as the fallback.

`lib/tailored.ts` (service), `lib/tailor-check.ts` (what an edit may say), table `tailored` (added, nothing changed).

## Measured

| 29 December 2026, India, software work, limit of 4 years | Before | After |
|---|---|---|
| Himalayas | 11 | 59 |
| RemoteJobs.org | 0 | 3 |
| Hacker News, Jobicy, Python Job Board | 2 | 3 |
| All (contractor / freelance) | 13 (12 / 1) | 65 (58 / 7) |

Contracts on company boards come from the online catalogue and aren't in these numbers. No request was made to the real Claude: the tailoring was tested with a stand-in.

## Way back

Additive only: one new table. The version before it opens the same databases and shows the same pages (upgrade suite, 12 of 12).
