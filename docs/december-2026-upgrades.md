# December 2026 upgrades

*Kept as history: all of this was merged and is live. What came after it is in the other files here.*

Branch `feat/claude-backup-apply-answers`, seven commits on top of the live version (main `0c27cf8`).
Nothing here is live until it's merged, pushed and deployed (see *Release* below).

## What changed, in short

- **Claude as a paid backup writer.** Gemini still writes everything; Claude (your own Anthropic key) steps in only when Gemini can't (no key, free quota used up, Google refusing the key, errors), within a spending limit per 24 hours and a monthly budget. Never for match scores or funding news.
- **Gemini free or paid.** Pick the plan in Settings: the paid plan runs without the free tier's spacing, every call's cost is estimated from Google's list prices, and Gemini stops for the month at your budget. Every AI call (Gemini and Claude) is logged with its tokens and cost; Settings shows usage, the latest good answer or error, and a Test button. A notice shows on every page when Gemini keeps failing and nothing covers for it.
- **Browser extension 1.1.0.** Answers an application form's own questions in your voice (one AI call per form, saved per job, marked blue), never protected, legal, consent or referral questions; fills a job by itself when you open it from ColdDoor (Dashboard → Apply, or *Next job*); says when you already emailed the company or applied to another role there. Submit always stays your click.
- **Why sending stopped near 50.** Settings and the Dashboard now show the day's limits side by side and which one holds the day back (see *The 50-email question*).
- **Website finder.** Good matches with no known website (about 1,000 on the 15 Dec copy) get one, from their job links, their careers-service page, or a strict name guess, 40 a run, so their founders can be looked up.
- **Replies page.** Every reply with its kind (interview, positive, wants more info, rejection, automatic, out of office), a short preview, read/unread, search, filters, and the outcome numbers.
- **Jobs every 20 minutes.** Fresh posts every 20 minutes (the owner can pick 30 or 60); accounts are updated when new jobs arrive and fully once an hour, under a monthly database-read budget.
- **Send timing.** *Smart*: the founder's working hours when their location is known, otherwise right away (no more guessing US hours). *Send right away*: as soon as the limits allow.
- **LinkedIn job-alert emails.** Off until you switch it on: the jobs in LinkedIn's own alert emails in your Gmail are listed on Daily searches. LinkedIn itself is never read.
- **One copy of each role** in the Jobs list (the same role from two sources shows once, and not at all once you applied to either).
- **Dark theme** (Account → Look: light, dark, or the computer's setting).

## Audit against the brief

| Brief section | Before | Now |
|---|---|---|
| 1 Audit | — | Done; baseline typecheck and build passed before any change |
| 2 Job discovery | HN, YC, remote boards, ~47,000 company boards (Greenhouse, Lever, Ashby, Workday…), Adzuna/Jooble, funding news, watched companies | + LinkedIn alert emails (opt-in), + website finder. **Not integrated:** Monid and Mindcase (LinkedIn-derived data; their terms put LinkedIn compliance on the user), automated LinkedIn reading (forbidden by LinkedIn's terms) |
| 3 Every 20 minutes | Hourly | 20 minutes for new posts, accounts on new jobs or hourly; read budget; interval in Settings |
| 4 Matching | Explainable rule score + AI score, minimum score, latest-first | Unchanged (already met) |
| 5 Free/paid AI | Gemini free only | Free/paid plan, prices, usage, budgets, tests, health; Claude backup with its own limits |
| 6 Emails | Gemini emails, house style, send modes (review, auto, drafts only, dry run) | + Claude backup when Gemini can't |
| 7 Deliverability | MX checks, throwaway domains, bounce pause, warm-up, spacing, repeat guard | Unchanged; capacity panel explains the limits |
| 8 The 50 limit | — | Diagnosed (below); panel in Settings and Dashboard |
| 9 Replies | Matched in Gmail, counted | Replies page: kinds, previews, read/unread, search, numbers |
| 10 Scheduling | Recipient working hours, unknown = US Central | Smart (known zones only) or immediate |
| 11 Google sign-in | Done in December (Gmail access stays separate) | Unchanged |
| 12 Extension | Fill, résumé, apply kit, mark applied | + form questions by AI, fills by itself, Next job, history warnings |
| 13 UI | Light only | + dark theme. No full redesign |
| 14 Reliability | Lock, skip window, concurrency group | + read budget, fast path, accounts pass marker |
| 15 Dedup | One first email per company, repeat guard | + one copy per role in Jobs, applied-to-either hides both, website finder never takes another company's site |
| 16 Security | Keys encrypted per account, prompt-injection guards | New keys the same way; form questions filtered on both sides; Claude key never in the extension |
| 17 Cost | Free tier only | Budgets, usage log, low effort and cached prefix for Claude, no Claude for background work |
| 18 Tests | — | See *Tests* |

## The 50-email question

From the public run logs (counts only), 14–20 Dec:

- Until 17 Dec the autopilot reached its own limit almost every day: **30 new emails a day** ("New emails a day (autopilot)" in Settings). With follow-ups that's 31–40 sent a day; the Settings label also suggested "Gmail: 50 is safe".
- 16 Dec: nothing written, because Google switched the Gemini project off the free tier (the Claude backup now covers that).
- From 18 Dec the limit is **matches**: most runs said "No new matches to write to". A first email needs a recent role scoring at least the minimum, a trusted founder address, and no email yet; about 1,000 good matches had no known website, so their founders were never looked up. The website finder addresses that.
- Gmail's own limit: about 100 emails a day from a personal Gmail (Google Workspace about 1,500). ColdDoor never goes past it, and no setting can.

## Database changes (all additive)

Schema version 10 → 13, applied by `migrate()` when a database is opened:

- `ai_usage` (one row per AI call: provider, model, purpose, reason, tokens, estimated US dollars), rows older than 120 days pruned daily.
- `inbox_jobs` (LinkedIn alert jobs).
- `drafts`: `reply_snippet`, `reply_kind`, `reply_seen_at`, `reply_message_id`.
- The shared catalogue's `settings` gets `rows_read:YYYY-MM` (database rows the refresh read that month) and `runs` gets `accounts` rows.

Nothing is dropped or rewritten, so the previous code runs fine on the new schema (rollback is safe).

## New settings (in the app)

`gemini_tier`, `gemini_monthly_usd`, `claude_backup`, `claude_model`, `claude_daily_usd`, `claude_monthly_usd`, `ai_form_answers`, `ai_classify_replies`, `fetch_minutes` (owner), `send_timing`, `linkedin_alert_emails`. Defaults keep today's behaviour except: unknown recipient locations now get *smart* timing (right away instead of US Central hours).

## New environment variables (all optional)

- `COLDDOOR_ANTHROPIC_API_KEY`: a Claude key for a single-user setup (accounts paste theirs in Settings). Deliberately not `ANTHROPIC_API_KEY`, so a developer's own key is never picked up and billed.
- `FOUNDERLINE_READ_BUDGET`: monthly row-read budget for the 20-minute runs (default 300,000,000).
- `FOUNDERLINE_SKIP_IF_RECENT_MIN`: overrides the skip window (default: the owner's interval minus 5 minutes).
- Tests only: `COLDDOOR_ANTHROPIC_BASE_URL`, `GEMINI_API_BASE`.

## Your steps

1. **Claude key** (optional, paid by use): console.anthropic.com → API keys → create a key, add credit under Billing, paste it in Settings → Claude (backup). A Claude.ai Pro or Max subscription doesn't cover the API. Starts at $1 per 24 hours and $10 a month; Opus 5.5 is the default model, Haiku 5.5 is about 40× cheaper.
2. **Gemini plan**: if billing is on for your Gemini key's project, pick *Paid* and a monthly budget.
3. **LinkedIn alerts** (optional): set job alerts on LinkedIn, then Settings → Gmail → *List the jobs in my LinkedIn job-alert emails*.
4. **Extension**: after the release, download it again from Settings → Browser extension, unzip it over the old folder, and press reload on the extensions page (the connection is kept). For company sites outside the usual careers services, the extension's settings have *Allow on every site* so jobs opened from ColdDoor fill themselves there too.
5. **cron-job.org** can stay as it is (hourly); GitHub's own schedule now adds runs at :01, :21 and :41.
6. **cron-job.org every 20 minutes** (22 Dec): GitHub's schedule turned out to fire only about 6 times a day, so the 20 minutes need the outside trigger. In cron-job.org, open the job that starts *Refresh and autopilot*, set its schedule to every 20 minutes (minutes 5, 25 and 45), and save. Keep the daily full refresh as it is.

## Limits and costs

As they were that month; `docs/ai.md` and `docs/sending.md` have today's.

- Gmail: about 100 a day (personal), the autopilot writes 30 a day unless you raise it.
- Gemini paid (per million tokens): Hydrogen $1.50 in / $7.50 out (about 1 cent an email), 3.5 Flash-Lite $0.30 / $2.50.
- Claude (per million tokens): Opus 5.5 $4 / $20 (2–3 cents an email), Sonnet 5.5 $2 / $10, Haiku 5.5 $0.10 / $0.50.
- Turso free plan: about 500 million rows read a month and the databases are blocked past it. One account at 20 minutes reads roughly 200 million a month (hourly: about 70 million); past 300 million the in-between runs stop updating accounts.
- GitHub Actions: free for this public repository.

## Tests (throwaway local accounts, stand-in Gemini, Claude, Google and Telegram servers; no real AI, email or application)

| Suite | Checks |
|---|---|
| Claude backup (request shape, caching, limits, failures, form answers, run summary) | 54/54 |
| AI settings (free/paid, usage, budgets, health, notice, tests) | 23/23 |
| Replies (kinds, previews, list, filters, numbers) | 29/29 |
| Send timing (known zone, unknown, immediate) | 6/6 |
| LinkedIn alerts and duplicate roles | 12/12 |
| Company history for the extension | 3/3 |
| Website finder rules + four real samples of 30 (public pages) | 14/14; found 70–85%, wrong-company rules tightened after the first samples |
| Extension background (fill flow, Next job, filling by itself, Dashboard Apply, permissions) | 32/32 |
| Extension form script on a sample application (browser) | 9/9 |
| Runner trials (`--fast`: first run, skip, no new jobs, read budget, new jobs) | 5/5 |
| Earlier suites: pipeline, recent roles, repeat guard, job alerts, forgot password | 29, 18, 6, 37, 13 — all pass |

Typecheck and `npm run build` pass. Also checked in the browser: Settings (Claude connect, model and limit saved), the extension API on the running app, Dashboard, Replies, Jobs and Account, light and dark.

**Not tested against the real services:** reading a reply's preview from Gmail and LinkedIn alert emails (both need your mailbox; parsing is tested on samples), and real Claude or Gemini calls (stand-ins only, by design).

## Known limitations

- The dark theme was checked on the main pages (Dashboard, Replies, Settings, Jobs, Account); less-used pages may show a light patch.
- No full redesign or general performance overhaul; the new queries were measured (the duplicate filter: no slower on the 15 Dec copy).
- GitHub runs its schedule on a best-effort basis (often minutes late); cron-job.org stays the reliable hourly trigger.
- Answers to a form's questions are only as good as your profile and résumé; read the blue ones before you submit.

## One email per person (21 Dec)

Before a first email is written, planned, handed to Google or sent, ColdDoor checks that its address never got an email from you:

- for any company, at any time, and for the same mailbox in any spelling (case, spaces, "+tags", dots in Gmail addresses);
- in your Gmail's Sent mail too, when Gmail is connected, so people you wrote to yourself are left alone (asked right before an email is handed to Google or sent; with Brevo, when it's planned);
- two companies sharing a founder get one email between them, and a company where you emailed everyone already is passed over;
- a follow-up goes only after exactly one email to that person (the one it follows), never after they wrote back.

A repeat is marked *Skipped* with the reason ("Not sent: you already emailed this address on …"), and run summaries count them. When Google reports an email as sent, ColdDoor records it whatever state it had here, so it can't be approved and sent a second time.

**Google sender script, version 2.** Right before each email, the script looks in your Sent mail: by its Message-ID (a send Google reported as failed that went out after all isn't sent again) and by address (an address that already has an email from you, two for a follow-up, is skipped as a repeat). Settings → Gmail shows a note with three steps until the new script is pasted; the web app address stays the same. Until then, ColdDoor's own checks still apply.

Tests only: `GMAIL_IMAP_HOST`, `GMAIL_IMAP_PORT` point the Gmail reader at a local stand-in. Tests: 36 checks on the rule, writing, planning, Google uploads, direct sends and follow-ups (stand-in Gmail, Google sender and mail transport), 10 on the script with mock Google services, and every earlier suite again.

## Applying: the whole list filled, and answers typed once (21 Dec, extension 1.2.0)

**Fields it missed before** (reported on a Keka form): "Middle Name" no longer gets the full name; a résumé box that says it fills the form from the file (Keka, Ashby-style) gets the résumé first, then the rest is filled once the site has read it; country codes in styled lists (Select2, Chosen), experience split into years and months, notice period in days, currency next to salary, and cities under their other name (Bengaluru/Bangalore) are recognised; searchable lists (country, city) are typed and picked.

**Answers typed once.** What ColdDoor doesn't know shows in its box on the page and on the Dashboard; type it once and it goes into the form and is kept (Profile → Answers for application forms → *Answers saved from application forms*, editable). Every later form with the same question gets it, and the AI uses it for similar questions. Gender, date of birth and the like fill only from what you typed and are never sent to the AI. Consent and legal boxes are never kept or ticked for you.

**The AI's answers come in time.** On the live site these requests ran into the server's 60-second limit: Google's library has no time limit of its own, and when Gemini said its limit per minute was used up, ColdDoor waited it out, up to 65 seconds. A browser also stops an extension that waits longer than 30 seconds for a reply. For the extension nothing is waited out now (`geminiSoon`, `lib/ai.ts`):

- Gemini busy or failing: the fallback model answers at once (Claude, when it's connected and Gemini asks to wait a minute).
- Gemini slow: after 13 seconds the fallback model starts alongside it. The main model's answer still wins if it comes within 23 seconds.
- The extension has a reply within 26 seconds (`inTime`, `app/api/ext/[op]/route.ts`). What isn't finished by then is written after the reply and saved, so *Fill again* on that page puts it in at once. The same form asked twice is written once.
- When it took long, the server's log says why: models, error codes and seconds, nothing of the form or the profile.

Cover letters and interview answers asked for on a job's page still wait for the main model. Every other AI request now gives up after two minutes instead of never.

**Fill these for me** (Dashboard → Apply today). The extension opens each job on the list in the background, two at a time, fills it (details, résumé, AI answers, saved answers) and shows each one on the Dashboard with everything that goes out. You type what's missing, tick any consent, and press *Submit* for that application (or let it submit by itself, below): the extension presses the form's own Submit, checks the site confirmed it, and marks the job applied. An error, another step, a sign-in or a CAPTCHA sends you to the page.

**Submit by itself** (Dashboard, off until switched on). A filled application is submitted without a click when nothing required is missing, the résumé went in and there's no CAPTCHA. Everything else waits on the Dashboard. It also waits when:

- a legal statement or a privacy box needs ticking (a second switch lets it tick plain privacy boxes; legal, arbitration and data-sharing statements always wait);
- it filled an ID or bank number, or the form opened on a page that doesn't look like the same job;
- the job was applied to already, the same role was sent through another listing, or Submit was pressed before without a confirmation.

A job is never sent twice by itself: ColdDoor writes it down before Submit is pressed (`claim`), and if ColdDoor can't be reached nothing is pressed. A CAPTCHA, an error or silence after pressing goes to the person, and is never pressed again. *Stop* ends a run. The job's page keeps *What was sent*: the AI's answers, boxes ticked, the time and the site's own confirmation.

Some careers services run a silent bot check. The extension does nothing to get around it: if the site objects, the application waits for the person.

Never opened: LinkedIn, Indeed, Naukri, Glassdoor, SEEK, JobStreet, Wellfound, Foundit, Monster, and My Greenhouse accounts (its user agreement forbids "automated means"; that agreement is about My Greenhouse accounts, and an earlier version of this note wrongly applied it to every Greenhouse-hosted form).

Company sites outside the usual careers services need *Allow on every site* once in the extension's settings.

Database: schema 13 → 14 adds `saved_answers` (additive). Server: `POST /api/ext/save-answers`, and the form context includes saved answers.

Tests: 22 checks of the form filler on a sample form built from a real Keka page's structure (résumé-first, code list, years/months, saved answers, consent, CAPTCHA, submit and confirmation), 28 of the background list (two at a time, blocked sites, typed answers, consent ticks, submit, errors, interrupted fills), 13 of saved answers and the API, a browser check of the Dashboard and Profile with a stand-in for the extension, and every earlier suite again. For submitting by itself: 19 more of the background list, 10 of the submit-once rule on the server, 9 of consent and CAPTCHA handling on a page, and 12 end to end with the real extension in a separate browser cut off from the internet, against local sample employers. Not tested on real employers' forms.

## Speed (21 Dec)

What made it slow, measured on real-size data (8,000 jobs, 700 emails) against a stand-in for Turso:

- **Background loading.** Every link on screen loaded its page in the background: 37 on the Dashboard. The server answers one at a time, so the page you tapped waited behind them: that was the "hang". Now none does. The six main pages are fetched one at a time, 0.7 s after a page opens and 2.5 s after your last tap (`useWarmPages`, `components/AppChrome.tsx`), never on data saver or 2G. Resting the mouse on a link fetches that page, but only when pages have been arriving quickly (`components/Link.tsx`): on a slow line it made the click slower.
- **The menu.** Each page had its own `loading.tsx`. React showed it, then kept the finished page back for 0.3 s so it wouldn't flicker, on every tap. Now one outline, already in the browser, shows after 0.15 s if the page isn't here (`outline.tsx` files, `components/PageLoading.tsx`), and the page appears the moment it's complete. **Don't add `loading.tsx` files under `app/(app)`: they bring the 0.3 s back.**
- **Two trips per question.** Every database question took two round trips (describe, then run). Prepared statements are kept with their connection: one trip. A page never asks the same thing twice (`readsThisRender`; each answer belongs to one person's database), and groups of counts are one question (Replies, Dashboard).
- **Idle connections.** After 30 seconds without a click both connections were reopened, about 0.1 s each. Now they're checked with one small question and replaced only if Turso dropped them.
- **Reading whole jobs.** When the database hadn't been used for a while, the Jobs list read 19,064 pages from disk, every job's full text included. New indexes (schema 15, additive) bring it to 732. Turso runs SQLite 3.45, which needs the plain `title` in `idx_jobs_same_role` for this; newer versions don't. The daily apply list and the pipeline counts read the index too, and long history lists come 40 at a time.
- **Nothing until all of it.** On a full load the menu and the page's outline now go first (`afterFrame`, `lib/tenant.ts`).
- **Small buttons sent the whole page back.** Save, Hide, Not for me and Mark read save quietly, and the page refreshes once, 1.5 s after the last tap.
- **Early taps.** On a first visit over slow internet, a tap before the scripts arrived was lost. It's remembered, shown, and carried out (`lib/early-taps.ts`).
- **Waking up.** Vercel puts a server function to sleep after a few quiet minutes, and the next visit waits while all of it is loaded. Every function carried Chromium for résumé PDFs: 80 MB for the pages, 66 MB for "not found". On the live site, functions that had been idle for about ten minutes took 1.6–2.6 s for their first answer (up to 4.6 s after some hours) and 0.1 s after that. Chromium now ships with `/api/print` alone (`next.config.ts`, `lib/print-hosted.ts`): the pages' function is 12 MB, and after 20 quiet minutes the first answer takes 0.8–1.1 s. **Only `app/api/print/route.ts` may import `lib/print-hosted.ts`, and its `maxDuration` must stay different from every other route's: Vercel packs routes with the same limit into one function.** After a change there, `npx vercel inspect <deployment>` shows the sizes.

Timed with real taps, from finger down to the finished page, both versions side by side. "Slow" is 400 kbit/s with 0.4 s delay.

| | Before | After |
|---|---|---|
| Main tab, broadband | 0.46 s | 0.12 s |
| Other tab, broadband | 0.39 s | 0.10 s |
| Main tab, phone on 4G, tapped at once | 0.43 s | 0.33 s |
| Main tab, slow internet, a few seconds after opening a page | 0.73 s | 0.12 s |
| Main tab, slow internet, tapped at once | 0.78 s | 0.72 s |
| Other tab, slow internet | 0.68 s | 0.62 s |
| Save / Hide / Not for me, slow internet | 1.4–2.2 s | 0.4–0.5 s |
| Approve / Skip in the Outbox, slow internet | 0.8–1.2 s | 0.6 s |
| First visit, slow internet: readable | 3.9 s | 1.8 s |
| First visit, slow internet: buttons work | 7.5 s | 5.8 s |
| Dashboard opened again, slow internet | 2.4 s | 0.9 s |
| Dashboard: database round trips | 66 | 21 |
| All 15 pages, server time together | 3.0 s | 1.1 s |

Limits: a tab that isn't kept ready still needs the internet, so on a very slow line it takes about as long as before, with its outline at once. The first visit after an update downloads about 170 KB of scripts; later visits don't. Pages kept ready can be up to 3 minutes old; anything done in the app refreshes them. The first page after this release builds the new indexes, once per account (1–2 s here).

Checked: 25 result sets identical between the old and new code on the same data (14 job filters, Outbox, Replies, Dashboard, pipeline, today's apply list), all 15 suites, 8 of them again over the Turso stand-in, dropped connections, two people on one server, and 16 flows in a browser (early tap, saved job on other pages, approvals, back and forward, two quick taps, search, offline, every page). The numbers are from this Mac, not from the live site.

**Résumé PDFs on Vercel** are made by `/api/print`. The app calls it with an HMAC of the HTML it sends (`lib/print-key.ts`, made with `FOUNDERLINE_SESSION_SECRET`, or `APP_PASSWORD` without accounts), good for two minutes; anything else gets a 401. The first PDF after a quiet spell takes a little longer than before, because that function has to wake up too. `COLDDOOR_URL` sets the address the app calls (default: the live site).

## Forms filled by the AI, and applying every day (22 Dec, extension 1.3.0)

**What was reported.** On a Greenhouse form the résumé failed with "Cannot read properties of undefined (reading 'uploadFile')", Country and Location (City) stayed empty, the lists weren't picked and "Java years" got the total experience. On a Keka form the phone code, the skills and the consent box stayed empty.

**A new form filler** (`extension/form.js`, replacing `fill.js`; the page box moved to `extension/panel.js`). It reads every field the way a person sees it, through shadow roots and frames, with its label, hint, options and whether it's required. It knows plain inputs and lists, and also the drawn ones careers sites use: react-select (Greenhouse, Workable, Ashby), Select2 and Chosen over a hidden list (Keka), Zoho's own components, downshift and Radix lists (Recruitee), Yes/No buttons, tick-box groups, phone boxes with a country list (intl-tel-input, react-phone-number-input), tag boxes for skills, places offered as you type (Lever, Zoho), dates, and boxes that take plain figures only.

- **Only clear facts are filled by rule:** names, email, phone and its country code (+91 from your number), links, country, city and location (Bengaluru also as Bangalore), notice period, current and expected pay (LPA, lakhs or plain figures, whatever the box takes), earliest start, total years and skills. A question that only looks like one of these ("Java years", "holding offer", "last working day") goes to the AI.
- **The AI answers the rest in one go,** lists and tick boxes included, from your résumé, Profile and standard answers. Years in a technology are counted from the résumé (0 when it isn't there), "Yes" only when the résumé shows it, "how did you hear" from where ColdDoor found the job. Each answer says how sure it is: *known* (your documents say it), *chosen* (a sensible pick) or *unsure* (a fact about you nothing settles, like a UAN or nationality). An unsure one is filled as a suggestion, marked amber, and the application waits until you confirm it once; it's then kept for every later form.
- **The résumé goes in once the page is ready for it.** Greenhouse fetches its upload settings only after the page has loaded; a file given earlier was ignored or hit that error. The filler waits for the page to settle, offers the file again if the page didn't take it (up to 30 seconds), and tells "shown in the box" from "the site complained".
- **Things the site says back are read.** A box that complains ("Please enter a valid amount") gets plain figures; a list that only takes known skills gets only those.
- **A page that shows its own pop-up** (Keka does when it can't read a résumé) holds everything until it's closed: after 100 seconds the job is given back to you with that reason, and the rest of the list goes on.

**Switches** (Dashboard → Apply today; all off until you switch them on):

- *Choose everything for me*: lists, tick boxes and Yes/No questions are answered, privacy boxes about the application are ticked, and "prefer not to say" is picked for personal questions you haven't answered. Statements that give rights away (arbitration, data sharing, marketing) always wait for you, and so does anything unsure. Gender only ever comes from what you typed.
- *Submit by itself*: as before, only when nothing is missing and there's no CAPTCHA.
- *Claude answers the forms* (shown when Claude is connected): Claude writes the form answers and the cover letter, on your Claude API credits (a few cents a form with Opus 5.5); Gemini steps in when Claude can't. A Claude.ai subscription doesn't cover the API.
- *Apply every day from [hour]*: the extension starts today's list by itself once a day, from that hour in your browser's time, while the browser is open, with the switches above. It asks ColdDoor every 20 minutes (`GET /api/ext/daily`) and starts once per day.

**Jobs older than a week are hidden** (Settings → Latest jobs first → *Hide jobs posted more than (days) ago*, 7 unless you change it; 0 shows every age). They leave the Jobs list, today's apply list and the daily start, and no new first email is written about them; an approved first email about one goes back to To review with the reason. Saved and applied jobs stay, follow-ups in a running thread still go, and nothing is deleted: raise the number and they come back.

**The 20-minute refresh wasn't happening.** Runs came hourly at :05 from cron-job.org; GitHub's own 20-minute schedule fired about 6 times a day instead of 72 (it drops scheduled runs under load). And a run skipped itself when the previous one had *finished* less than 15 minutes before, so a long hourly run pushed out the next one. Now the skip counts from when the previous run *started* (`scripts/refresh-all.ts`). What's left is your step 6 below.

**Tests.** The filler on ten real application forms (two Greenhouse, two Ashby, Lever, Keka, Zoho Recruit, Workable, Recruitee, Breezy) with a made-up person, in a separate browser where everything that could send anything was blocked and uploads answered by a stand-in: every field filled on all ten, except optional marketing boxes (left alone on purpose) and the Keka résumé (its upload was blocked). Nothing was submitted. Then: 51 checks of the background list (daily start included), the background fill, all 15 suites (the Claude, claim and freshness ones updated for the changes above), the answers request against the built app (8), and end to end with the real extension 1.3.0 against local sample employers (7): three jobs filled and sent by themselves, the slow one included, each employer once.

**Not done:** forms split over several pages with a *Next* button still come back to you after the first page (the filler fills each page when you press the ColdDoor icon there). Sign-in sites (Workday and the like) and CAPTCHAs stay yours.

**Your steps for this one:** update the extension (step 4 above), then switch on what you want on the Dashboard. For Claude to answer forms, connect it in Settings → Claude first.

## Gmail's sending limit (22 Dec)

**What happened:** Gmail bounced a follow-up with "You have reached a limit for sending mail. Your message was not sent." That's Gmail's own limit on the account: after too much mail in a rolling 24 hours (or fewer, when Google lowers the limit for an account with many bounces), Gmail stops sending for 1 to 24 hours ([Gmail Help](https://support.google.com/mail/answer/22839)). The Google script sends through the Gmail API, which accepts the email and then bounces it, so ColdDoor had recorded it as sent.

**What ColdDoor did wrong, now fixed:**
- **It read the notice as a bad address.** Gmail's notices name the recipient, so the email was marked Bounced and the address remembered as one never to email again, although it was fine. Now the start of each notice is read (`lib/gmail-limit.ts`, quoted-printable and base64 parts too): a limit notice marks its email *Not sent: your Gmail had reached its daily sending limit (the address is fine)*, back in To review; a first email's waiting follow-up is skipped, since it would follow up on an email that never arrived. Notices an earlier version misread are put right on the next check: the email says what really happened and the address can be emailed again.
- **It kept sending into the block.** Now nothing goes out from that Gmail for 24 hours after a limit notice: emails due meanwhile, including ones already waiting at Google, are planned again after it, and the Dashboard's sending panel says until when. (People report that trying during the block can make it last longer.)
- **It counted its cap per calendar day (UTC)** while Gmail counts any 24 hours, so a busy evening and the next morning could together go well past the cap. For Gmail the planner now never puts more than the cap into any 24 hours, and the Dashboard shows *Sent in the last 24 hours*. Brevo keeps its calendar day.

**Not automatic:** an email Gmail refused isn't sent again by itself. Gmail kept a copy in your Sent mail, and the one-email-per-person checks (ColdDoor's and the Google script's) count that copy, so it would be skipped as a repeat. Send it yourself from Gmail once the block lifts, if it still matters.

**Tests:** 22 checks (reading the notices, plain and encoded; limit versus real bounces; putting right earlier readings; follow-ups of unsent first emails; the pause; the planner never exceeding the cap in any 24 hours; the 24-hour count; the Google sender during the pause) and every earlier suite (19 in all).

## Release (needs your approval)

1. Merge the branch into `main` and push `main` to the public repository (the hourly runner uses it).
2. Deploy the website from the CLI: `npx vercel deploy --prod --yes -Q ~/.vercel-founderline` (pushing doesn't deploy).
3. Reload the extension as in *Your steps*.

**Rollback:** redeploy the previous Vercel deployment and push the previous `main` to the public repository (before the 22 Dec release: main `e3e0b97`, deployment `founderline-pz81ncrp3`); the database changes are additive, so the old code keeps working. The extension 1.2.0 keeps working with the new server; 1.3.0 needs the new server for *Apply every day*.
