# The freelance pipeline

How listings get from public sources into every contractor and freelance workspace, and why it's fast.

## What was slow

The first version read each source once, then gave every listing to every workspace one at a time:
two or three requests to the database per listing, per workspace, whether or not anything had
changed. Each request takes about a quarter of a second from GitHub's servers to the databases in
Mumbai, so on 22 December 2026 one run with 507 new listings and five workspaces took **31.9
minutes**, and a run that found nothing new still took 15.8. A connection dropped midway made the
rest of a workspace's listings wait for each source's next read, up to 12 hours later.

## How it works now

`scripts/freelance-pass.ts` → `lib/freelance/pass.ts`, in two halves:

1. **Sources → pool.** Each source that's due is asked for what the workspaces look for, put together:
   their titles, professions and countries, with the source's own filters where it has any
   (`lib/relevance/asking.ts`). What comes back that's nobody's kind of work, or closed to everybody
   here, isn't kept. It's read once, four at a time, and compared with the
   *shared pool* (`lib/freelance/pool.ts`, table `freelance_pool` next to the job catalogue). Only
   listings that are new, changed, extended or taken down get a new sequence number (`seq`).
2. **Pool → workspaces.** Each workspace remembers the last `seq` it was given
   (`workspace_feeds.cursor` in the accounts database) and takes only what changed since. The
   checkpoint moves *after* the listings are in, so a run that dies is simply repeated.

Inside a workspace (`takePrepared` in `lib/freelance/store.ts`) a delivery of any size takes about
ten requests: one question finds everything it already has (by source and id, by client and title,
by application page), the differences are worked out in memory, and each write is one statement that
carries up to 250 rows as JSON (`lib/batch.ts`). Every text goes through `safeText` first: half an
emoji makes the libsql driver stop the whole process.

Whom a listing is for is decided when it arrives in a workspace, by that workspace's own preferences
([matching.md](matching.md)). What the listing says of itself was read once, for the pool.

What stays true:

- A listing is **dated when its source posted it**. A renewed date doesn't make it new; one whose
  source gives no date is "time unknown", never "just found".
- What you saved, applied to or dismissed is yours: only the listing's own text, pay and dates are
  updated, and not at all once you've applied.
- The same opening on two sources is one entry (same client and title, or the same application
  page). The same title in two cities is two.
- A listing counts as taken down only when its source says so, not when it's missing from a read.
- Results of a workspace's own Google for Jobs key stay in that workspace and never enter the pool.

## When something goes wrong

| What | What happens |
|---|---|
| A source fails | One more try after a second or two; then it rests 15 minutes, doubling up to 6 hours. `Retry-After` is respected; without one, a source that refuses rests at least its usual interval. The others go on. |
| A database connection drops | Reads are asked once more on a new connection; a delivery, which is safe to repeat, up to three times. |
| A workspace doesn't answer when it's asked what it looks for | The sources are asked for what everybody last looked for, so nothing of its is dropped and the others aren't sent everything there is. |
| A workspace can't be reached | It's asked once more after the others. Then it keeps its checkpoint, rests 10 minutes or more, and catches up later. |
| Two runs at once | The second leaves: `leases` allows one at a time. A killed run's lease runs out after five minutes. |
| Out of time (10 minutes) | No new workspace is started; those left go first next time. |
| Something was missed anyway | Once a day each workspace is offered everything that's open. |

Everything the Health page shows comes from `source_health`, `workspace_feeds` and `pipeline_runs`
(accounts database). They hold counts, times and short codes, never a title, client or address.

## Measured

Five workspaces, made-up listings in the numbers of the 22 December run, databases behind a
stand-in for Turso's HTTP API that waits 250 ms per request. The old version's times are its
request count × 0.25 s; that gives 33.1 and 15.1 minutes where production took 31.9 and 15.8. The
new version's times were measured with the delay in place, on its final code (23 December).

| Run | Requests before | Time before | Requests now | Time now |
|---|---|---|---|---|
| 507 new listings each | 7,936 | 33.1 min | 206 | 56 s |
| All ten sources, 691 new each | 10,701 | 44.6 min | 214 | 58 s |
| All sources again, nothing new | 3,618 | 15.1 min | 72 | 20 s |
| Nothing due (the usual 20-minute run) | – | – | 28 | 8 s |

Since the shared matching rules (measured again on 24 December, the same way), each workspace is also asked
what it looks for and what it watches, and its listings' fit follows their age:

| Run, five workspaces | 23 December | With the shared rules |
|---|---|---|
| All ten sources, everything new | 214 requests, 58 s, 691 listings each | 319 requests, 91 s, 236 listings each: the rest is nobody's work |
| All sources again, nothing new | 72 requests, 20 s | 103 requests, 31 s |
| Nothing due (the usual 20-minute run) | 28 requests, 8 s | 28 requests, 8 s |

- Rows written when nothing is new: 1,767 before, 29 now. The free plan allows 10 million a month;
  hourly runs of the old version were heading for about 1.3 million.
- Three times the workspaces (15) takes 554 requests to fill and 142 when nothing is new, about
  33 and 6 per workspace, so time grows in a straight line. Workspaces are done one after another
  because the database driver blocks while it waits; at today's most (ten seats, three workspaces
  each) filling all of them would take about five minutes, once.
- The first run after the upgrade takes longer, once: each workspace's database gets its new tables and
  columns, and every open listing is written once more (it notes what each said, to compare with
  later). For five workspaces 529 requests, about two and a half minutes here; 3 min 11 s for the real
  ones on 23 December 2026. Were the ten minutes to run out, the ones left over go first in the next run.

## Going back

All schema changes are additive: new tables, and nullable columns on `opportunities`. The old
version runs on the new databases, and the pass keeps writing `freelance_read:<source>` so it would
know what was read when.
