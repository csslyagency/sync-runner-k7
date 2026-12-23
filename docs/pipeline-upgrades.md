# Pipeline upgrades (branch `feat/pipeline-upgrades`, 17 Dec 2026)

*Kept as history: all of this was merged and is live. What came after it is in the other files here.*

Additive changes to ColdDoor's job pipeline: latest jobs first, address checks before sending,
two more sending modes, configurable LinkedIn searches and a pipeline view on the Dashboard.
Nothing existing was removed; no database schema changed.

## 1. The existing system (audit)

- **Stack:** Next.js 16.5 (App Router, server actions) on Vercel; libsql/Turso (one database per
  account plus a shared job catalogue and an accounts database); Gemini for writing; Gmail (app
  password, plus a Google Apps Script that sends at planned times) or Brevo for sending.
- **Jobs:** `scripts/refresh-all.ts` runs hourly on GitHub Actions (triggered by cron-job.org):
  sources are read once into the catalogue (`lib/ingest/*`: Hacker News, YC, remote boards, job
  APIs, funding news, ~1,500 company careers boards on Greenhouse/Lever/Ashby/Workday/…), then
  copied into each account, scored (`lib/score.ts`) and the account's autopilot runs.
- **Emails:** `lib/autopilot.ts` → `lib/drafts.ts` (who to write to, Gemini drafts, automatic
  approval) → `lib/mailer.ts` (send times in each founder's working hours, daily caps, warm-up)
  → `lib/gas.ts` (hands emails to the Google sender; cancels repeats). Replies and bounces come
  from Gmail (`lib/gmail.ts`); bounced addresses are never used again.
- **Already in place before this branch (this week):** Google sign-in (`lib/google-auth.ts`),
  job alerts for watched companies (`lib/alerts.ts`, adapted from the idea of
  `akhilsiraswal/job-monitor`, which has no licence, so no code was copied), a recent-roles rule
  with re-checks before sending (`lib/freshness.ts`), the repeat-email guard, password reset.

## 2. What this branch adds

| Area | What | Where |
|---|---|---|
| Latest jobs first | One order for writing and for sending: freshness bands by hours since the role was **posted** (≤1, ≤6, ≤24, ≤48, ≤72 h, configurable), then day by day; a role without a posting time is "unknown" and goes last (the time ColdDoor found it is never used as a posting time). Within a band, the better match goes first. Only roles at or above your minimum match score (existing setting) qualify. | `lib/pipeline.ts`, `lib/drafts.ts` (`nextCompaniesToDraft`, `bestJob`), `lib/mailer.ts` (`scheduleApproved`) |
| Re-checked before planning | Emails planned but not yet handed to Google go back in the queue each time, so a role posted since can take an earlier slot. | `lib/mailer.ts` |
| Optional hour limit | "Only roles posted within N hours" (0 = the standard rule: 3 weeks for Hacker News/YC/aggregators, 45 days for company boards). With a limit, roles without a posting time count from when first seen, at the lowest priority. | `lib/freshness.ts`, Settings |
| Address checks | Normalisation and syntax; throwaway-inbox domains; the domain must take email (MX, or an A record; null MX refused); results cached 7 days per domain; a DNS hiccup never blocks. Confidence: confirmed by you 95, published in the post 90, on the company site 85, guessed 35; a personal mailbox the person didn't publish is capped at 40. | `lib/email-check.ts` |
| Automatic mode | Approves only deliverable addresses at or above a confidence threshold (default 80): guessed addresses are never sent unread, even when guesses are allowed. The rest stay in To review with the reason. | `lib/drafts.ts` (`autoApprove`) |
| Planning | Refuses malformed, throwaway or no-mail-server addresses even after you approve (back to To review with the reason). | `lib/mailer.ts` |
| Sending modes | Existing: review, automatic. New: **Drafts only** (never sends anything) and **Dry run** (does everything automatic mode would, lists what it would send in order, approves and sends nothing). | `lib/autopilot.ts`, `lib/mailer.ts` (`sendBlockers`), `lib/gas.ts`, Settings |
| LinkedIn | Configurable role groups and hiring phrases (defaults: the software, frontend, AI, full-stack and backend lists), plus location, posted-within, workplace and experience filters, turned into one-click LinkedIn **post** searches (`"Role" AND ("hiring" OR "we're hiring" OR …)`) and **job** searches, newest first. They open in your own LinkedIn; ColdDoor never reads LinkedIn. | `lib/linkedin-searches.ts`, Daily searches page |
| Dashboard | Job pipeline panel: open roles, found today, posted in the last hour / 24 h, matched, no posting time, sent today, approved or planned, held for review, failed, 30-day bounce rate, trusted contact emails, per-source open/new/newest, last and next refresh. | `lib/pipeline-stats.ts`, Dashboard |

## 3. Files

New: `lib/pipeline.ts`, `lib/email-check.ts`, `lib/linkedin-searches.ts`, `lib/pipeline-stats.ts`,
`components/PipelineForm.tsx`, `components/LinkedInSearchForm.tsx`, `docs/pipeline-upgrades.md`.

Changed: `lib/drafts.ts`, `lib/mailer.ts`, `lib/autopilot.ts`, `lib/gas.ts`, `lib/freshness.ts`,
`lib/types.ts` (two more `send_mode` values), `lib/actions-impl.ts`, `app/actions.ts`,
`app/(app)/settings/page.tsx`, `app/(app)/daily/page.tsx`, `app/(app)/dashboard/page.tsx`.

## 4. Data and configuration

- **No schema change, no migration.** New per-account settings rows (JSON): `pipeline`
  (bands, hour limit, address checks, confidence), `linkedin_searches`, `mx_cache` (last 500
  domains). `send_mode` may now also be `draft` or `dryrun`.
- **No new environment variables.** Google sign-in (already live) uses the owner's client saved
  in Admin, or `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` if set.

## 5. Sources and integrations

As of 17 December 2026. The list as it is now, with what each platform allows, is
[sources.md](sources.md): since 22 December YC's pages, Remotive, Google News, Inc42 and Crunchbase
News are no longer read.

Supported (unchanged): Hacker News "Who is hiring?", YC, Himalayas, RemoteOK, Remotive, We Work
Remotely, Jobicy, Working Nomads, Arbeitnow, 4 Day Week, Workable search, Adzuna/Jooble (with
keys), funding news, and company boards on Greenhouse, Lever, Ashby, Workable, Recruitee, Breezy,
Keka, Zoho Recruit, Workday, Teamtailor, BambooHR, Rippling, Gem, Jobvite, Pinpoint, Comeet,
JOIN, Manatal, JazzHR, VC portfolio boards and schema.org careers pages.

Not integrated, and why:

- **LinkedIn (automated):** its terms forbid automated collection and there is no API for
  searching posts or jobs on someone's behalf. ColdDoor builds the searches; you open them.
- **Monid "Free People API":** its people and email endpoints return LinkedIn profile data
  gathered through third-party providers, the endpoint shapes aren't documented, and its terms
  pass the providers' terms on to the user. Emails found this way aren't ones the person
  published, which is below this app's bar for sending (published, on the company site, or
  confirmed by you).
- **Mindcase "AI jobs in India":** a daily dataset taken from LinkedIn; its terms require
  following the source platform's terms, which don't allow this reuse. The same companies' own
  careers boards (Greenhouse, Lever, …) are read directly where they allow it.
- **SmartRecruiters, Personio, Darwinbox:** robots.txt or bot checks forbid it (unchanged).

## 6. Costs

No paid service added. The address check uses DNS (free); results are cached. Gemini, Turso,
Vercel, GitHub Actions and cron-job.org usage is unchanged.

## 7. Tests (throwaway local databases, stand-in Gmail/Google/Telegram servers; no real email sent)

- Baseline before changes: typecheck OK, production build OK. No lint script or test suite exists
  in the repo.
- New `pipeline` checks, 29/29: bands and labels; drafting order newest-first across sources
  (unknown and funded-only last, weak matches left out); role choice at a company; the 72-hour
  limit; **a role posted 30 minutes ago is planned before an older pending email approved
  earlier**; a no-mail-server domain is refused; drafts-only blocks sending; dry run approves
  nothing; automatic mode approves a published address but holds a throwaway inbox and a guess;
  LinkedIn URLs; dashboard numbers. Address checks ran against real DNS (gmail.com, example.com
  null MX, a made-up domain).
- Regression, all passing: recent roles and send-time holds 18/18, repeat-email guard 6/6, job
  alerts 37/37.
- Browser: Settings (new modes, Latest jobs first card, saving), Daily searches (LinkedIn
  section), Dashboard (Job pipeline panel); no server errors.
- Final typecheck and production build OK.

## 8. Known limitations

- The address check confirms the domain takes email, not that the mailbox exists (no SMTP
  probing: unreliable and often treated as abuse).
- Emails already handed to the Google sender keep their send time; newer roles get the next free
  slots (an old one that ages past your limit is held back before it goes out).
- Duplicates: one first email per company already prevents several emails for one opening across
  sources; there is no separate "duplicates prevented" counter.
- With an hour limit of 72, far fewer emails go out: on 15 Dec about 1.5% of open roles had been
  posted in the last 72 hours.

## 9. Deploy and roll back

Deploy (after approval): merge `feat/pipeline-upgrades` into `main`, push, then
`npx vercel deploy --prod --yes -Q ~/.vercel-founderline`. The hourly GitHub run picks up `main`
on its next start.

Roll back: `git revert` the merge commit on `main`, push, deploy again. The new settings rows are
ignored by the older code, and the older code treats `draft`/`dryrun` as review mode.
