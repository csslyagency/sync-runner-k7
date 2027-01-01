# What runs when, and what starts it

ColdDoor looks for new work every 20 minutes, at best. This page says what does the looking, what
starts it, what it costs, and what happens when a part is late. The **Health** page (in the menu)
shows how it really went: times between checks, failures, sources, queues.

## The four pieces of work

| Work | Code | Meant | One at a time | Time limit |
|---|---|---|---|---|
| Find jobs: shared catalogue, then every account | `scripts/refresh-all.ts` → `lib/refresh.ts` | every 20 min (60 min for board directory and funding, once a day for everything) | lease `jobs-refresh` | 45 min |
| Find freelance and contract work: shared pool, then every workspace | `scripts/freelance-pass.ts` → `lib/freelance/pass.ts` | every 20 min; each source at its own pace | lease `freelance-pass` | 10 min |
| What client-work workspaces do by themselves: send planned letters, settle unsure ones, write and check where that's switched on | the same script, then `lib/freelance/work-pass.ts` | right after the listings, for workspaces whose time has come | lease `freelance-work`, and each workspace's own lock | 6 min |
| Everyone's email autopilot | `scripts/autopilot-all.ts` → `lib/autopilot-all.ts` | when new jobs arrived, else once an hour | lease `autopilots`, and each account's own lock | 25 min |

The job search goes on from the catalogue's copy the last run left (sealed, in the Actions cache; lib/kept-copy.ts), so a
run that finds little reads little. Everything is copied again once a day, and whenever the catalogue says the copy isn't
the same. How often accounts are updated follows the day's share of database reads (lib/db-usage.ts): at the usual pace
while today is within it, every 3 or 6 hours once it isn't, and not at all past 97% of the month.

They are independent: each has its own lease, its own record and its own checkpoint per account or
workspace (`account_feeds`, `workspace_feeds`). A run that is killed, or an account whose database
doesn't answer, loses nothing: the next run carries on from the checkpoint. A lease that isn't
renewed runs out after 5 minutes.

The job search's emails leave at their planned minute from Google (the sender script) or Brevo, not
from these runs. Client-work letters leave with the first run after their time (docs/sending.md).

The daily run reads companies' own boards for 18 minutes at most, the ones with roles for somebody here first,
then whichever wasn't read for longest. The rest waits for the next day: the whole search has 45 minutes and is
saved at its end, so one that's cut off keeps nothing (it happened on 25 December 2026, with 8,055 boards due).

## How often a company's own board is read

| A board that… | is read again after |
|---|---|
| put up a job for somebody here in the last week | 3 hours |
| has jobs for somebody here, none of them new | 8 hours |
| hires, but for other work | 3 days |
| lists nothing | 7 days |

At most 1,500 directory boards a run, 150 of one hiring system (Lever 50), and five minutes for the tracked companies.
Health shows how soon new jobs are really seen.

**Large companies' hiring systems** (Workday, Oracle, Phenom, Eightfold, Darwinbox, TalentBrew, Avature) come from a
list Stapply makes anew each day (`lib/ingest/open-list.ts`, docs/sources.md). The hourly run looks whether a
system's file has changed and reads only those: about a gigabyte on a day when all have, a few minutes. At most
6,000 openings are read and 1,500 added in a run, and no file is begun after ten minutes; the rest follow an hour
later, so the first day takes three or four runs. Of one role at one employer two copies are kept. A file with fewer
than 60% of its usual rows closes nothing. Workday boards are no longer tried one by one: Workday soon asks a
program to slow down, and none of them was ever read that way. Those already being read go on.

## What the owner is told

`lib/owner-watch.ts`, asked by every run and by the website's clocks: when this month's database reads pass 50% and 80%
of the plan (`FOUNDERLINE_USAGE_ALERTS`), and when no good run was made for two hours, with the reason. Each once, on
Telegram when it's connected, and on the Dashboard. If the database itself is blocked nothing can be read or sent from
it: then GitHub's own email about a failed run is the sign.

## What starts them

1. **cron-job.org** (free) asks GitHub to start the workflow *Refresh and autopilot*. This is what
   keeps the 20 minutes.
   The day's **full** refresh needs no clock of its own: the first run after 00:37 UTC (06:07 in India) does it, whoever
   started it, and the full run GitHub starts hours later finds nothing left to do. It's tried three times at most.
2. **GitHub's own schedule** is a spare. GitHub says it may delay runs and drop them under load; in
   December 2026 about 6 of 72 a day really started.
3. **Someone opening a freelance page** starts the freelance pass on the website, after the page is
   sent, when the last one began more than 80 minutes ago.
4. **`/api/cron/freelance`** on the website does the same for an outside clock (optional, below).
5. **Vercel's daily cron** (07:00 India time) runs the autopilot of anyone it hasn't run for in 2
   hours, and tells people with Telegram connected when no jobs have been looked for in 2 hours.

Whatever starts a run, an extra one does no harm: it leaves when another holds the lease or began a
moment ago, and reads only sources that are due.

## Set cron-job.org to every 20 minutes

The job already exists; it was set to once an hour.

1. Sign in at <https://console.cron-job.org> and open the job that starts ColdDoor's refresh.
2. *Execution schedule* → *Custom*: minutes **5, 25, 45**; every hour, day, month and weekday.
3. Save. The Health page's columns turn short and even within the hour.

If the job has to be made again:

| Field | Value |
|---|---|
| URL | `https://api.github.com/repos/<owner>/<repository>/actions/workflows/refresh.yml/dispatches` |
| Method | POST |
| Headers | `Accept: application/vnd.github+json`, `Content-Type: application/json`, `Authorization: Bearer <token>` |
| Body | `{"ref":"main","inputs":{"mode":"quick"}}` |

The token: GitHub → Settings → Developer settings → Fine-grained tokens → *only this repository*,
repository permission **Actions: Read and write**, nothing else, with an end date. Paste it into
cron-job.org only. When it runs out the job's history shows 401 or 403; make a new one.
cron-job.org gives up after 30 seconds (GitHub answers in one) and switches a job off after more
than 25 failures in a row.

## The website as a second starter for freelance work (optional)

For a clock that doesn't depend on GitHub. It covers freelance and contract work only: the job
refresh needs a local copy of the catalogue and more time than a function has.

1. In Vercel → Settings → Environment Variables add `FOUNDERLINE_CATALOG_DB_URL` (the same value as
   the GitHub secret) and `COLDDOOR_TRIGGER_KEY` (a long random text; at least 16 characters).
   Redeploy.
2. In cron-job.org add a job: `https://<your site>/api/cron/freelance`, POST, header
   `Authorization: Bearer <COLDDOOR_TRIGGER_KEY>`, minutes 15, 35, 55.

It answers at once and works afterwards, for at most 3 minutes. Its key can start this and nothing
else. A pass uses about one second of processor time (measured on a Mac, ten sources and five
workspaces), so 72 a day is about 0.6 hours a month there, a few times that on a slower server; the
Hobby plan includes 4. Company job boards are left to GitHub: they come from the catalogue's copy.

Without `FOUNDERLINE_CATALOG_DB_URL` on Vercel, points 3 and 4 above do nothing.

## Which schedulers are free, and their rules (read 22 December 2026)

| Service | Shortest interval | Limits | Rules that matter here |
|---|---|---|---|
| [GitHub Actions](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule), public repository | 5 min on its own schedule; any time by API | free on standard runners; own schedule can be late or dropped, and stops after 60 days without activity | The [terms for Actions](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features) say it's not for activity unrelated to the repository's software project, nor part of a serverless application, and heavy use may be restricted. Running an app's daily work there is a grey area: see below |
| [cron-job.org](https://cron-job.org/en/faq/) | 1 min | 30 s per call; off after more than 25 failures | Only addresses you own or may call |
| [Vercel Cron, Hobby](https://vercel.com/docs/cron-jobs/usage-and-pricing) | once a day, somewhere in the hour | 300 s per function; 4 h processor time a month | [Hobby is for personal, non-commercial use](https://vercel.com/legal/terms) |
| Vercel Cron, Pro (paid) | 1 min | longer functions | commercial use allowed |
| [Turso](https://turso.tech/pricing), free | no scheduler | 500M rows read, 10M written a month, 100 databases | every database stops past a limit |

**Two things for the owner to decide**

- *Vercel Hobby* is for personal, non-commercial use. ColdDoor for your own job search fits. Once
  other people pay for it, or it wins paid work for a business, it needs Pro.
- *GitHub Actions* carries the job search today, as it has from the start. It works and costs
  nothing, but GitHub may object to an app's production work there. The way out, should it come to
  that, is any small always-on computer or paid runner: the three scripts run anywhere Node runs,
  with the same settings, and nothing else changes.

## When something is late or broken

| What | What happens by itself | What you see |
|---|---|---|
| No good check for 3 hours | Every page shows a notice; Telegram gets one message a day | Health: "No new jobs looked for in a while" |
| A source fails | It rests 15 minutes, doubling up to 6 hours; one that says "too many requests" at least its usual interval. The others go on | Health → Sources: "Resting", with the reason and the next try |
| An account's or workspace's database doesn't answer | It's asked once more after the others. If that fails too, its checkpoint stays and the next run after 10 minutes or more catches up | Health → Your account |
| A run is stopped half-way | Its lease runs out after 5 minutes; the next run carries on | Health: "Cut off half-way" |
| The month's database reads head past 300 million | The refresh slows to hourly by itself | Health (owner): the Turso meters |
| An autopilot fails | The others go on; it's tried again next time | Health → Your account → Email autopilot |

The record holds times, counts and short codes. Names, titles and addresses never go into it, nor
into the public run log.
