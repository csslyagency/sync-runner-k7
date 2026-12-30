# Fewer database reads, and a counter that's right (30 December 2026)

On 30 December Turso shut every ColdDoor database: the free plan's 500 million rows read a month were used up.
ColdDoor's own counter said 22.5 million, so nothing had slowed down. No table or column changed in this release.

## Rows read, measured on a full-size made-up copy (23,000 jobs, 4 accounts, 7 workspaces)

| | before | after |
|---|---|---|
| One hourly refresh | 184,553 | 61,976 (three of the four accounts unused) |
| One look for client work, nothing new | 55,061 | 427 (30,610 every six hours) |
| The autopilots | 11,984 | 11,978 |
| A month of these, with a look every 20 minutes | about 269 million | about 71 million |

Page visits come on top. How December's 500 million were spread isn't known: Turso's own page shows it by database.

## What changed

- **Client work** no longer goes through every listing with each look. A listing's age moves its fit every six hours;
  tidying goes by the dates' own index.
- **The refresh** doesn't ask each account for all its companies again before sending changes.
- **An account nobody has opened for three days**, whose autopilot has nothing to write with or is paused, and that has no
  Telegram alerts, is updated every six hours. It misses nothing, and the first run after somebody opens it includes it.
- **Pages**: the Jobs list and its tab share one count; the Dashboard's two company counts are kept for ten minutes.
- **The counter** (`lib/db-usage.ts`): the website asks Turso for the real number every half hour at most and writes it
  down; every run goes by it. At a pace past 90% of the limit, accounts and client work are updated every 3 hours; with
  90% used, every 12. The owner sees it on the Dashboard. Without Turso's number the refresh's own is counted threefold.
- **A page that can't be shown because the plan is used up** says so, with the day it's back.

`FOUNDERLINE_READ_LIMIT` (500000000) is the plan's limit; set it on Vercel and in the workflow after changing the plan.
