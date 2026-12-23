# Release report: Regular Jobs, Contractor and Freelance

**Released on 23 December 2026** (merge `d5d65f5`), after the owner's yes. Everything below was built,
measured and tested before that on the branch `feat/three-workflows`, without touching the live site, its
databases or an outside service. No real email, application or message was sent for it, and nothing was
paid.

On this page: [in short](#in-short) · [how it's built](#how-its-built) ·
[where each part stands](#where-each-part-stands) · [before and after](#before-and-after) ·
[about 50 emails a day](#why-about-50-emails-a-day) · [sources and costs](#sources-costs-and-commercial-use) ·
[extension](#the-browser-extension) · [security](#security) · [tests](#tests) ·
[what only the owner can do](#what-only-the-owner-can-do) · [what people will notice](#what-people-will-notice) ·
[release and way back](#release-and-the-way-back) · [the first evening](#the-first-evening) ·
[settings and commits](#setting-names-and-commits)

## In short

| | Before (`main`, 22 December) | This version |
|---|---|---|
| Products | Regular Jobs, and one kind of workspace for all client work | Regular Jobs, Contractor and Freelance, each with its own database, profile, keys, sender, limits and answers |
| Looking for client work, five workspaces | 32 minutes; after a dropped connection a workspace waited up to 12 hours for the rest | 56 seconds with the same delay per question; one workspace's trouble stops no other |
| A look for new jobs every 20 minutes | Set to hourly; a run that broke off could lose its jobs for an account | Runs may overlap, stop and repeat; each account goes on where it stopped; the Health page shows what really happened. The outside clock still has to be set |
| Why about 50 emails go out a day | Not known | Found, and shown in Settings: 30 new ones a day is the setting that ends the day |
| The answer from the mail server gets lost | The email could go out twice | "Not sure it went out": looked up in Sent mail, never sent again by itself |
| An application counts as sent | On anything that looks like a thank-you page | Only when the site says so |
| What the AI writes about you | It's asked not to invent | Compared with your profile afterwards; anything not backed up waits for you |
| Answers to client letters | Not read | Read where you allow it, matched to the letter, kept short |
| Tests in the repository | None | 541 |

## How it's built

What was there: Next.js 16.5 on Vercel (Mumbai), one Turso database per account, a shared catalogue of
jobs, scheduled work on GitHub Actions, Gemini with Claude as a paid backup, sending through Gmail
(Google's own script) or Brevo, and a browser extension (1.3.0). Before any change its types and
build were clean, and 507 checks in 21 private suites passed. It was extended, not rewritten.

```
  cron-job.org                 GitHub's own clock      Vercel's daily clock     another clock (optional)
  (minutes 5, 25, 45)          (a spare)               07:00 India              minutes 15, 35, 55
        └──────────┬────────────────┘                        │                        │
                   ▼                                         ▼                        ▼
  GitHub Actions: refresh.yml                         /api/cron/daily        /api/cron/freelance
    1 refresh-all     jobs → catalogue → every account       │                        │
    2 freelance-pass  listings → pool → every workspace ◄────┼────────────────────────┘
        └ work-pass   planned letters, automation            │
    3 autopilot-all   every account's emails ◄───────────────┘
                   │   one at a time each (leases), a checkpoint per account and workspace
                   ▼
  Turso    accounts database      people, workspaces, leases, health, one count per mailbox
           shared catalogue       jobs, and the pool of freelance and contract listings
           one per account        Regular Jobs
           one per workspace      Contractor, or Freelance
                   ▲
                   │   every request works in exactly one of them (runAs), decided on the server
                   │
  Vercel   the website: pages, buttons, /api/ext for the extension, /api/print for PDFs
                   ▲                                  ▲
             a person's browser              the extension (1.4.0)

  Outside: Gemini, Claude (backup) · Gmail, Google's script or Brevo · Telegram · the job sources
```

**Workspaces.** Regular Jobs is the account's own database, untouched. A Contractor or Freelance
workspace is a separate database and a row in the accounts database; up to three per person. Which
one a page works in follows from its address (`/c…`, `/f…`, everything else), is checked against the
person's memberships on every request, and every button carries the workspace it was drawn for. A
workspace from before keeps its database, address, listings, letters and clients, and both kinds in
one list; making it one kind, or setting up a second one, is the person's choice and moves nothing.
[workspaces.md](workspaces.md)

**Old data.** All database changes add something: tables, and columns that may be empty. They run by
themselves the first time a database is opened, can be repeated, and the live version runs on the
result (tested both ways with databases made by the live version: 12 of 12 checks).

## Where each part stands

"Stand-in" means a local program that behaves like the real service.

| Part | State | Tried with |
|---|---|---|
| Three separate products, switching, several tabs, no way from one to the other | Done | real browser |
| Client-work search in under a minute; pool, checkpoints, retries | Done | as many made-up listings as on 22 December, 250 ms per question |
| 20-minute runs: leases, catching up, Health page | Done; **the owner sets the clock** | stand-ins; not on GitHub itself |
| Latest first across sources; what you look for; reading pay, hours, places, kind | Done | 70 fresh posts, see [matching.md](matching.md) |
| Sources: what each of 54 platforms allows, in the app and in [sources.md](sources.md) | Done | their own pages, 22 and 23 December |
| Google for Jobs (JSearch) | Built; **needs a free key** | stand-in |
| Upwork, Freelancer.com, Discord, X, Product Hunt | Not built: each needs an account, a paid plan or permission first | – |
| Sending once, unknown outcomes, one count per mailbox, stop for everything | Done | stand-ins for Gmail, Google's script, Brevo |
| Client work: sending, planning, automation (off until switched on) | Done | stand-ins |
| Client work: reading answers (off until allowed; Gmail and Google Workspace only) | Done | stand-in mail server |
| Clients, numbers, charts | Done | real browser |
| AI: plans, hard limits, kept answers, truth checks | Done | stand-ins; not with paid Gemini or Claude 5.6 themselves |
| Extension 1.4.0 | Done | Chrome and Brave, made-up career pages; no employer's form |
| Phone, tablet, desktop, dark, keyboard, contrast on all 57 pages | Done | real browser |
| Signing in with Google (now stricter), PDFs, Telegram's notices | Done | stand-ins; not on Vercel |

No code style checker is set up in this repository, so there was none to run.

## Before and after

One laptop (8 cores, 8 GB, Node 22), both versions as finished builds, the same made-up data. Good for
comparing the two; not a promise about anybody's phone or network.

**Looking for client work**, five workspaces, 250 ms per question to the database (GitHub to Mumbai).
"Before" is the old version's number of questions × 0.25 s, which gives 33.1 minutes where the real
run took 31.9:

| Run | Before | Now |
|---|---|---|
| 507 new listings each | 7,936 questions, 33.1 min | 206 questions, 56 s |
| All ten sources, 691 new each | 10,701 questions, 44.6 min | 214 questions, 58 s |
| Nothing new | 3,618 questions, 15.1 min | 72 questions, 20 s |
| Rows written when nothing is new | 1,767 | 29 |

Fifteen workspaces take 554 questions to fill: time grows in a straight line. The very first run after the
upgrade takes longer, once ([what it took](#the-first-evening)). An outage of the database, a source or the AI, and a run
stopped half-way, were played through: nothing was lost, nothing sent twice.
[freelance-pipeline.md](freelance-pipeline.md)

**Pages on the server**, middle and slowest-but-one of 20 requests, 5 ms per question to the database:

| Page | Before | Now | Questions to the database | Size |
|---|---|---|---|---|
| Matches | 77 / 81 ms | 63 / 83 ms | 7 → 5 | 450 → 456 KB |
| Dashboard | 182 / 196 ms | 161 / 177 ms | 20 → 17 | 180 → 130 KB |
| Jobs | 53 / 54 ms | 56 / 58 ms | 4 → 4 | 277 → 283 KB |
| Outbox (1,800 emails) | 164 / 177 ms | 99 / 109 ms | 8 → 7 | 2,219 → 353 KB |
| Client work: overview | 83 / 89 ms | 56 / 58 ms | 8 → 5 | 49 → 54 KB |
| Client work: opportunities | 81 / 119 ms | 62 / 68 ms | 7 → 4 | 222 → 214 KB |
| Client work: settings | 44 / 51 ms | 84 / 93 ms | 4 → 9 | 66 → 97 KB |

Of 18 pages, three got clearly slower because they do more: client-work Settings and profile, and Replies
(69 → 82 ms).

**Several people at once** (16 pages in turn, no pause): ten people got 19.6 pages a second, 16.4 before;
the middle page took 562 ms, 622 before; none failed; at most 222 MB of memory (225).

**A phone** (390 pixels wide, processor slowed four times, 9 Mbit/s): the Outbox shows its text after 0.72 s
(1.34 before) and answers a press within 80 ms (200). The others take 0.5 to 0.7 s, about as before,
although each brings 19 to 32 KB more script. Nothing moves while a page loads.
[interface.md](interface.md#fast) has every page.

**The schedule.** GitHub's own clock started about 6 of 72 runs a day in December, which is why the
20 minutes depend on the outside clock. With it, the usual run for client work, in which no source is due,
takes about 8 seconds. When nothing has been looked for in three hours, every page says so.
[scheduling.md](scheduling.md)

## Why about 50 emails a day

Worked out from a week of real runs (16 to 22 December, 163 of them):

- **30 new emails a day** is the setting that ends a normal weekday. With 22 to 24 follow-ups that
  makes about 50. The 100-a-day limit was never reached.
- On two days the AI's free quota refused; on three days there were too few companies with a trusted
  address; at weekends next to nothing goes out. No bounces were reported.
- About 55 new emails a day would fill the 100. Raise it in steps (30, 40, 50), and only while bounces stay
  near zero. Nothing changes this by itself.
- A paid AI plan doesn't send more. It writes on the days the free one is used up.
- Google's own limits stay: 100 in 24 hours for a personal account through its script, and Gmail blocks
  sending for up to a day after more than 500. Nobody can promise that an email lands in the inbox; "sent"
  means the mail service took it. [sending.md](sending.md)

## Sources, costs and commercial use

Each platform's own terms were read on 22 or 23 December 2026. The list with links, dates, limits
and what ColdDoor does is in [sources.md](sources.md), and the same in the app under *Job sources*.

- **Read automatically (15):** company job boards, Hacker News, Himalayas, Jobicy, Remote OK, We Work
  Remotely, Working Nomads, Workable's search, Arbeitnow, 4 Day Week, OpenTrain AI, AI Trainer,
  RemoteJobs.org, venture firms' boards, funding news.
- **With a key or account of your own:** Google for Jobs (JSearch), Jooble, LinkedIn's alert emails.
- **Stopped because their terms don't allow it:** Remotive; Google News, Inc42 and Crunchbase News for
  funding; Y Combinator's own pages, until it agrees in writing.
- **Never read by a program:** LinkedIn, Indeed, Naukri, Wellfound, Glassdoor and others. ColdDoor writes
  the search, you open it.

| Service | Plan | Costs | Limit that matters |
|---|---|---|---|
| Vercel | Hobby | free | **Personal, non-commercial use only.** Once other people pay for ColdDoor, or it wins paid work for a business, it needs Pro |
| GitHub Actions | public repository | free | Works, but GitHub may object to an app's daily work there ([the way out](scheduling.md#which-schedulers-are-free-and-their-rules-read-22-december-2026)) |
| cron-job.org | free | free | 30 seconds a call |
| Turso | free | free | 500 million rows read a month (the app slows itself at 300), 100 databases |
| Gemini | free or paid | free, or about 0.75 cents an email | the free quota; your own daily and monthly limits |
| Claude (backup) | API, billed apart from a claude.ai plan | about 2 to 3 cents an email with Opus, 1 with Sonnet, 0.1 with Haiku | $1 a day and $10 a month unless changed |
| JSearch | Basic | free | 200 requests a month |
| Arbeitnow | – | free for now | Asks a commercial product to agree a monthly fee |
| Adzuna | – | – | Not read: it would need its commercial licence |

## The browser extension

Version **1.4.0** for Chrome and Brave. [extension.md](extension.md),
[what it does on which site](extension-sites.md)

- Fills forms for all three products from that workspace's own profile, says where each answer came
  from, counts years from your dates, and goes through forms with several steps.
- **Submits by itself** only when you've switched it on, only on sites whose terms leave room for it
  (Greenhouse boards, Lever, Recruitee, SmartRecruiters, Teamtailor, Personio, Jobvite, Pinpoint, JOIN,
  JazzHR, Keka, Zoho Recruit), and only when every answer is certain.
- **Waits for you** on a CAPTCHA, a sign-in, an unsure answer, right-to-work and legal questions, an ID
  or bank number, and when an earlier press may have arrived. CAPTCHAs are never solved or got around.
- **To update:** download it in Settings, put the new folder in the old one's place, press the round
  arrow on its card in `chrome://extensions` or `brave://extensions`, reload open career pages.

## Security

What the version before had, and what this one does:

| Before | Now |
|---|---|
| "Continue with Google" joined any account with that address, also one somebody else had made with it | Only when the address was proved |
| After signing in, a prepared link could lead to another website | Only to pages of ColdDoor |
| Sign-in and password forms could be sent from other websites | Refused |
| "Forgot password" told whether an account exists | The same answer for everyone |
| The last seat, wrong passwords, tries at a code: asked for in the same moment, more got through | Counted and decided in one step |
| Few security headers; formulas in downloaded CSV files | Added; kept as text |
| Next.js of early December, with known holes | 16.5.3, `npm audit`: 0 |

Every page, every address and each of the 156 buttons was tried without signing in, as a member, and with
somebody else's numbers: nothing opened. Every line of every commit was searched for keys, addresses,
names and employers: nothing private is in them.

**Known and left:** between checking an address and opening it, a hostile name server could answer
differently (little to reach there; [security.md](security.md)). Scripts inside pages still need
`unsafe-inline`, as Next.js does without a per-page key. The checks of the AI's texts are rules: they can
miss a false claim worded in a new way.

## Tests

All on the final code, on 23 December 2026, with made-up people and companies. They refuse to start when a
setting points at the live service, and stop every connection that would leave the computer. (Five of
the private checks look up mail servers in the public name service. They failed once that day, while the
connection was away, and passed when repeated.)

| What | Command | Result |
|---|---|---|
| Types, build, extension's file | `npm run typecheck`, `npm run build`, `npm run pack-extension` | clean; 18 files, 94,656 bytes |
| In this repository: rules, databases, tenancy, time zones and clock changes, sending, AI, sign-in, every button | `npm test` | **541 of 541** |
| Known holes in packages | `npm audit` | 0 |
| Older suites, kept private | 25 suites | **616 of 616** |
| Upgrade of the live version's databases, and back | private | **12 of 12** |
| In Chrome, on the finished app: 16 runs | private | **490 of 490**, and 33 of 33 groups over 57 pages |
| For one person without accounts, as on a Mac: every page opens | private | **18 of 18** |
| Extension: form reader, then the whole way with the app | private | **179 of 179** in Chrome, and in Brave |

The private ones need an installed browser or hold older test data; they stay outside this public
repository. Chrome was version 159. In Brave (1.99, engine 157) everything about the extension and 94 of the
490 were repeated, with the same result. Safari and Firefox weren't tried.

**Not tried in reality**, and to be watched after a release: the runs on GitHub, the second starter on
Vercel, a real Gmail being read, Google's script version 2, paid Gemini, Claude 5.6, a real
Google sign-in, PDFs on Vercel, real career sites, Telegram's daily notice. (The runs and the Google sign-in
have been seen working [since](#the-first-evening).)

## What only the owner can do

Before or right after a release:

1. **cron-job.org**: minutes 5, 25 and 45 of every hour. [Steps](scheduling.md#set-cron-joborg-to-every-20-minutes)
2. **Extension**: reload it as 1.4.0. [Steps](extension.md#updating-to-140)
3. **Google's sender script**: paste version 2. [Steps](sending.md#googles-own-sender-apps-script)
4. **Applications whose outcome isn't known** wait on the Dashboard for "It arrived" or "It didn't
   arrive".
5. **Client work**: choose the sender, then allow reading answers and automation where wanted. All off
   until then.

Optional: a free JSearch key per client-work workspace (Settings, *Google for Jobs*); a Telegram bot
for notices; paid Gemini or a Claude key with your own limits; the second starter
([steps](scheduling.md#the-website-as-a-second-starter-for-freelance-work-optional)); a second lock for stored
keys ([rules](security.md#keys-you-connect), best a week after the release, see the way back).

To decide:

- **Vercel Pro**, once ColdDoor earns money or other people pay for it.
- **GitHub Actions**: carry on, or move the three scripts to a small computer of your own.
- **Written permission** from Y Combinator, a fee for Arbeitnow, a licence for Adzuna: only if wanted.
- **New emails a day**: stay at 30, or go up in steps.

## What people will notice

- After signing in you choose between the products; Settings can open the last one straight away.
- The Jobs page opens with the newest posted first (Settings, *Latest jobs first*, changes it).
- Emails with something your profile doesn't back up wait in To review with the reason: figures, more
  years than your own answer or dates give, a degree, a language, an employer, a skill. Adding it to the
  profile settles it.
- "To review" also counts emails that came back or may not have gone out; "Interviews" counts emails
  and marked jobs together. The numbers are the same on every page now, so some differ from before.
- A few bounces from Gmail pause the autopilot. An automatic "no" stops the follow-up. Nobody gets
  a second email from a mailbox that two workspaces share.
- An email approved for one Gmail comes back for review when another one is connected.
- The paid Gemini plan and a first Claude key need a tick of their own.
- Until the extension is reloaded, the old one no longer submits by itself. The new one no longer does
  on Ashby, Workable, Breezy, BambooHR or a company's own page.
- The first password reset by email disconnects a Google account with a different address.
- The Outbox shows 40 emails at a time and has a search. `?` lists the keyboard shortcuts.
- Resume PDFs may have at most 4 MB on the live site.
- *Numbers* counts what comes in from the day of the release on.

## Release and the way back

Only after the owner's yes.

**1. A copy of the databases.** Nothing here removes data, but a copy costs nothing. With Turso's own
program (`brew install tursodatabase/tap/turso`, then sign in), for the accounts database, the
catalogue, and each account's and workspace's own:

```bash
turso db create NAME-before --from-db NAME
```

Copies count towards the free plan's 100 databases and 5 GB; delete them after a week. Turso's free plan can also bring back
any minute of the last 24 hours, as a new database with a new address:
`turso db create NEW --from-db NAME --timestamp 2026-12-24T09:00:00Z`
([branching](https://docs.turso.tech/features/branching),
[point in time](https://docs.turso.tech/features/point-in-time-recovery)). To use such a copy, write its
address into `db_url` of that account (`users`) or workspace (`workspaces`) in the accounts database,
and leave `db_name` and `secret_material` alone: the stored keys are locked with those. This part was
read in Turso's documentation, not tried.

**2. Settings.** None is required. The GitHub secrets and Vercel variables stay as they are.

**3. Merge, deploy, publish.** In this order: the site has every fix before the commits that describe them
are public, and if the deployment fails, nothing else has changed. Both versions can work on the
databases at the same time.

1. `git switch main`, `git merge --no-ff feat/three-workflows`
2. `npm run typecheck`, `npm test`, `npm run build`
3. Search every new commit for keys and private details; all of them become public.
4. Deploy to production on Vercel, and look at the first five lines of the table below.
5. Push **only `main`** to the public repository. GitHub's runs use the new code from then on.
6. Reload ColdDoor in every open tab. (From this version on, a page that's too old says so itself.)

**4. Look whether it works.**

| Look at | Should be |
|---|---|
| The deployment on Vercel | Ready |
| `/login` | 200 |
| `/dashboard`, `/c`, `/f` without signing in | sent to `/login` |
| `/api/ext/daily` without a key | 401 |
| `/api/cron/freelance` without a key | 401 |
| The next *Refresh and autopilot* run on GitHub | green; only counts and account numbers in the log |
| Health in ColdDoor | the check from a moment ago, sources *Working* |
| The first email that goes out | once in Gmail's *Sent*, and *Sent* in the Outbox |

The first run brings each client-work database up to date and writes every open listing once more: about
three minutes for five workspaces, once.

**5. The way back.**

1. Vercel: *Deployments* → the one from before → *Promote to Production*.
2. On `main`: `git log --merges --oneline b25062a..main` lists this release (`d5d65f5`) and what followed
   it. `git revert -m 1 <merge>` for each, the newest first, then push, so that GitHub's runs go back too.
3. The databases stay as they are. The old version ignores what it doesn't know: a Contractor
   workspace shows as Freelance & Contractor again, letters planned in client work stay and aren't
   sent, and emails whose outcome isn't known aren't sent again.
4. Put the old extension folder back.

One thing the old version can't read: keys saved after `COLDDOOR_KEY_SECRET` was set. They'd have to be
connected again, so set it only once the release has settled.

## The first evening

On GitHub, 23 December 2026, from 18:35 India time. "Before" is the old version's last three runs that day:

| | Before | First run | The next two hourly ones |
|---|---|---|---|
| The whole run | 20 to 29 min | 8 min | 7 and 8 min |
| Client work, five workspaces | 14 to 23 min; in the last run two of the five failed on a dropped connection | 3 min 11 s, with the upgrade in it | 44 and 47 s |
| Accounts brought up to date | 3 of 3; in the last run 2 of 3 | 3 of 3 | 3 of 3 |

One that GitHub's own clock started in between found nothing due and was over after 84 seconds, 8 of them for
client work. The public log had counts and account numbers only. Signing in with Google worked on the live site.

What the runs showed, and what was changed for it the same evening (merge `3a72bb1`):

- **A database that didn't answer for some seconds** left one workspace to the next run. It's asked once more
  after the others now, in the same run, and so is a person's own database.
- **Workable's job search** answers GitHub's machines about ten times and refuses the rest. It had done so
  before, unnoticed. Asking more slowly, the first thing tried, didn't help. Now it takes half of its searches
  each time, nine requests at most. And a source that refuses rests at least as long as when it works.
- **Himalayas:** a short look kept only what was posted since the last one. A role that turns up in its search
  later than its date would have waited for the full read in the morning. All of a page that was read is kept now.

## Setting names and commits

Every setting is named and explained in [`.env.example`](../.env.example). New, and all optional:
`COLDDOOR_TRIGGER_KEY` (Vercel), `COLDDOOR_KEY_SECRET` (Vercel and GitHub, the same value),
`COLDDOOR_YC_PERMISSION` (GitHub variable), `FREELANCE_BUDGET_MIN` and `FREELANCE_WORK_MIN`
(GitHub), and `FOUNDERLINE_CATALOG_DB_URL` on Vercel too, for the second starter.

The branch starts at `b25062a` and has 59 commits. They change 435 files (236 new, 199 changed, none
deleted): 162 in `lib`, 93 in `app`, 89 in `components`, 46 in `tests`, 17 in `extension`, 15 in `docs`,
7 in `scripts`, the workflow and five at the top. `git diff --stat main...feat/three-workflows` lists
them, `git log main..feat/three-workflows` has the reason for each commit.

| Part | Commits |
|---|---|
| Database, schedule, client-work search | `fa9647c` `3124ffd` `2a2b926` `fe8fa30` `b9dd29c` `a68a316` `27b7f2b` |
| Tests, Next.js | `720e9cc` `2493d9c` `9efc2a1` |
| Three products | `c19a72e` `77ef425` `ade5004` |
| Sources, matching, latest first | `8712707` `4de1e17` `577f675` `3290f1a` `4c4beb6` |
| Sending, automation, stop | `3881dd0` `95ad1a6` `344edf0` |
| AI, truth checks | `6a21275` `77ab94e` `83ed586` `fd8fa29` |
| Answers | `02cce21` `7c09fba` `0dd3c0a` `3fab4b3` `c3c7451` |
| Extension | `e8da96c` `88ddf77` `04a9a48` `0b88b33` |
| Security | `c435211` `e264a58` `efaa15f` `282ce1d` |
| Interface, speed, plain answers | `eaab93a` `4c8bdcd` `e685c2d` `e272e0b` `6025aac` `8323da3` `696cd4d` `1ee5cac` `f5ba77b` `f9f8f4d` `ab7f159` `4340b0b` `35ae01a` `32e2914` `fb39f4a` `6371e8c` `c04a21e` `db05ffd` `f20dce9` `f16954b`, and this page |
