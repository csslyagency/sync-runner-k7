# Required years, first posting days, and five more claims

**Required years are read one way everywhere.** Two readers disagreed: the one that fills the list's
"experience" column took the largest number near the word "experience" (so "3 to 6 years" became 6),
and the one behind the fit let a wish in the same sentence soften a firm number. Now `yearsRead`
(`lib/freelance/facts.ts`) does both. A wish ("ideally", "preferred", "a plus") counts only when it is
about the years themselves. Also read: "5 plus years", "looking for 5+ years", "five (5) years",
"Experience Required: 8 Years", and the end of long posts. A company's own years don't count as asked.
`READING` is 5 and client work's `RULES` 7: every open listing is read again once after the release,
and nothing goes by itself about a listing until that is done.

**Breezy: the first posting day.** Its feed gives the day an opening was last put up. The opening's own
page gives schema.org's `datePosted`, which employers hand to search engines; when that is earlier, it
counts (`firstPosted` in `lib/ingest/ats.ts`). Each page is opened once in 30 days, 15 a read at most,
only where robots.txt allows it. Breezy doesn't document the two days, so an opening written long before
it went public may look older than it is. It stays in the list; it just isn't called new.

**Five claims an AI might add are stopped before an email goes** (`lib/text-checks.ts`): a start day,
somebody at the company who sent you, their figures as yours, "thousands of users" nobody counted, and
contributor or maintainer titles.

No change to the database's tables. Tests: `tests/years.test.ts`, `tests/first-posted.test.ts`,
`tests/text-checks.test.ts`.
