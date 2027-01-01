# More openings, a better extension, and runs that read only what's new (January 2027)

## What changes for people
- **More openings.** Once a day a public list of large companies' jobs is read (2,459 of them on 1 January). Google for Jobs can be
  added with a key of your own.
- **Fewer wrong ones.** Titles in two halves ("Operation & Maintenance Engineer"), other trades with a software word in them,
  "Anywhere, USA", and years in a title.
- **The extension 1.6.0** closes an application's tabs once the site has confirmed it, never yours. It finds "Apply" in eleven
  languages, as a tab, and with the company's name. Sites that only take their own members are marked "Apply there yourself".
- **Emails** greet a person or a team, never "Ceo" or a company's register number. One that does is held back.
- **Saving Preferences** answers at once; the jobs are compared afterwards.

## What changes underneath
- The scheduled run keeps the job catalogue's copy from run to run (lib/kept-copy.ts) instead of copying 60,800 rows each time.
  It's sealed (AES-256-GCM), as a public repository's cache can be read by others; no account is in it. A token in the catalogue and
  the last run on record say whether it's still the same; if not, everything is copied as before. Once a day it is anyway.
- Database reads have a share for each day: what's left of 90% of the month, over the days that are left. A day past its share is
  slower until midnight UTC. Alerts at 50, 80 and 90%; at 97% background reads stop. Admin has a switch.

## The database
Version 25: one more index (`idx_jobs_same_kind`) and the columns `compared_as`'s settings and `jobs.kept_sum`. Nothing is removed or
rewritten. The version before this one runs on it (upgrade/run.mjs: 12 of 12, and every page word for word the same after a step back).

## After the release
1. Load the new extension folder in the browser (Settings → Browser extension).
2. At cron-job.org: minutes 5, 25 and 45 of every hour.
3. Look at Health after a day: today's share, and how many rows a run copied.
