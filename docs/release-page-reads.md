# Opening a page no longer reads the whole database (1 January 2027)

On 1 January 147 million of the month's 500 million row reads were gone by the evening, nearly all of them within two
hours. In December the plan ran out on the 30th.

## What it was

- **The Dashboard**, the first time in ten minutes, asked for every company with a good score whether it has an open job
  for you. Since the release of 25 December the engine Turso runs (SQLite 3.45) answered that with an index made for
  something else, one that begins with "still open": it went through other companies' jobs again for each company.
  15.9 million rows for one look by Turso's own list of queries, seven times that day. **All startups** and **Matches** had
  the same fault: about half a million each.
- **The menu loaded pages by itself.** Six pages, the Dashboard among them, after opening any page; and after every button
  press each page whose link the mouse had ever rested on.
- **Saving Preferences** counted each company's jobs again for each of its jobs.

The measurements of 30 December (docs/release-database-reads.md) missed it. They were made with the SQLite of macOS, which
picks another index; the tool left out every count of 10,000 rows and more, which SQLite writes as "12.0K"; and the
Dashboard was measured right after it had been opened, when its numbers are kept.

## Measured again, on SQLite 3.45.1, as steps of the engine (23,000 open jobs, 6,000 companies, some with 1,000 jobs)

| | before | after |
|---|---|---|
| Dashboard, first in ten minutes | 325,900,000 | 695,000 |
| Saving Preferences | 22,300,000 | 1,690,000 |
| Matches | 6,200,000 | 1,620,000 (405,000 the next half hour) |
| All startups | 5,910,000 | 173,000 |
| Jobs, its totals known | 1,890,000 | 46,000 |
| Pages loaded after one press in the Outbox | 7 | 0 |

## What changed

- A company's jobs are always looked up by the company (`ITS_JOBS`, lib/freshness.ts). `tests/plans.test.ts` asks the same
  engine how it would go about every such statement, and fails when one goes through everything again.
- The Jobs list walks an index from the newest (or best) job and stops after thirty. On 23,000 jobs it gives the same jobs
  and the same totals as before in 81 different views.
- Totals are kept in the database for half an hour, where every server finds them, and emptied by an update, a save or a mark.
- A page is loaded ahead only while the mouse rests on its link.

Two indexes are added (`idx_jobs_newest`, `idx_drafts_job`); nothing is removed or rewritten.

## What Turso counted afterwards (live since 1 January 2027, 17:49 UTC)

| | rows |
|---|---|
| One Dashboard look before, the company counts alone | 15,920,000 |
| The next 15 minutes: about 28 pages, one of them the Dashboard with nothing kept, and the two new indexes built | 459,516 |
| The first 33 minutes, every database together: about 70 pages and one scheduled update | 828,651 |
