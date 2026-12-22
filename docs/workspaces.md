# Workspaces: Regular Jobs, Contractor and Freelance

One ColdDoor, three separate products. Any account can have all three; nothing passes between them.

| | Regular Jobs | Contractor | Freelance |
|---|---|---|---|
| For | A permanent job | Contract, fixed-term, part-time, B2B, consulting, staff augmentation | Projects, agency work, retainers |
| Who it writes as | You, from your résumé | You, from your *Contractor profile* | You, your team or your business, from the *Business profile* with its portfolio and rates |
| What it writes | Emails to founders, form answers | Applications | Proposals |
| Pages | `/dashboard`, `/jobs`, `/outbox`… | `/c`, `/c/opportunities`… | `/f`, `/f/opportunities`… |
| Data | The account's own database | A database of its own | A database of its own |

## How it works

- **Regular Jobs** is the account's own database, with no migration: id 0, no row anywhere. Its data, addresses, APIs, the extension and the scheduled runs are what they were before workspaces existed.
- **A Contractor or Freelance workspace** is a database of its own (`fl-w-…`, created empty through Turso's API, as accounts are) plus a row in `workspaces` and its people in `workspace_members` (accounts database). Up to 3 per account, in any mix (an agency and a contracting practice, say). Keys, sender, settings, budgets, history and caches are per database, so per workspace by construction; what's encrypted in one can't be read with another's key (`lib/secrets.ts`).
- Both are the same kind underneath (`kind = 'freelance'`: the same tables, pages and scheduled pass); the column `workspaces.mode` says which it is: `contractor`, `freelance`, or empty for a workspace that holds both.
- **Any email address** can have an account, by Google or by password. Which workspaces someone may open is decided by `workspace_members` alone: no address, name or business is written into the code. The address you sign in with and the one a workspace sends from are separate choices.

### Which workspace a page works in

1. **The page's address** says which product it is (`areaOfPath`, `lib/workspace-types.ts`): `/c…` Contractor, `/f…` Freelance and the ones that hold both, `/start`, `/account` and `/admin` whichever was opened last, everything else Regular Jobs. `proxy.ts` puts the address on every request as `x-cd-path`, overwriting anything a browser sends under that name. So three tabs can hold three products at the same time.
2. **When you have several of one product**, a cookie remembers which: `cd_ws_c` and `cd_ws_f` (the last contractor and the last freelance one opened), `cd_ws` (the last one opened at all). They hold only ids and need no signature: `openableWorkspace()` checks on every request that the signed-in person is a member and that it isn't archived. A changed cookie opens nothing new. Only *opening* a workspace sets them, never a visit: Next.js can't tell a visit from a page it loads in advance.
3. **Buttons carry the workspace their page was drawn for** (`components/workspace-here.tsx`; every action of client work takes it first, `app/actions.ts`). If a second tab has opened another workspace of the same product since, nothing runs: the browser goes to the workspace it's really in, which says so. The number a browser sends is only compared with the workspace the server picked; it never picks one.
4. **Client work refuses to run on a job search's data**, whatever calls it: `freelanceDb()` and `putWorkSetting()` (`lib/freelance/schema.ts`) check the workspace, below every page and action.

The menu's switch lists every workspace you may open. Because the menu stays on screen from page to page, it is drawn again when a page belongs to another workspace (Back, an old link).

## From one workspace to two

Until 22 December 2026 there was one client-work product, *Freelance & Contractor*, holding both kinds. Those workspaces are **not** migrated:

| Before | Now |
|---|---|
| A Freelance & Contractor workspace | The same workspace, same database, same address (`/f`), still both kinds in one list. The chooser and its Overview offer to look through it; *Keep both together* stops the offer. |
| Its listings | Unchanged. Each shows which kind of work it is and why; *Opportunities* can show only contractor, only freelance, or the unclear ones. |
| Its proposals, sent and draft | Unchanged. Never copied, moved or sent again. |
| Its client cards | Unchanged. A card follows its listing's kind; you can say otherwise. |
| Its profile, keys, mailbox, limits | Unchanged. |
| `/f/…` addresses | Work as before. If the workspace is made a contractor one, they lead to the same page under `/c/…`. |

**Telling the two apart** (`lib/freelance/kinds.ts`). A listing's kind comes from its source's own label first, then its words, with a confidence and a reason (`lib/freelance/classify.ts`). Contract, B2B, fixed-term, part-time, consulting and staff augmentation are contractor work; freelance, agency and retainer are freelance work. A kind the rules are 60% sure of or less, or that nobody states, is **unclear**: it's never guessed, and the review page asks. What you say is kept beside what the rules said (`opportunities.kind_set`, `clients.work`, with the time), so both can always be seen and yours can be undone. Consulting work and unclear posts belong in both products, so each is offered them; applying to one in one workspace never applies in the other.

**The review page** (`/f/review`) counts what's in the workspace by kind, lists the unclear ones you've worked on, and offers three ways on:

- *Keep both together*: nothing changes.
- *Make it Contractor*, or *Freelance*: `workspaces.mode` is set. From the next update it's offered the usual kinds of that product; everything it has stays, with the other kinds under *other kinds* on Opportunities (older than 30 days they go, as always, unless saved or applied). It can be changed back at any time.
- *Set up a separate one* for the other kind: a new, empty workspace. Its listings arrive from the shared pool with the next update; no proposal, client, key or history is copied.

**Database changes**, all additive: `workspaces.mode` (accounts database); `opportunities.kind_set`, `opportunities.kind_set_at`, `clients.work`, `clients.work_at` (each workspace's own, made the first time it's opened). The version before this one ignores them, so going back needs no database step; a workspace made a contractor one is then shown as Freelance & Contractor again, at `/f`.

## Tests

- In this repository (`npm test`): `workspaces`, `session`, `workspace-pages`, `freelance-kinds`, `freelance-profile`. Areas and cookies, forged ids, buttons from another workspace's page, old addresses, client work refused on a job search's data, 30 interleaved jobs in three workspaces, the kinds in SQL and in code giving the same answer, an older database gaining its columns, a résumé copied word for word.
- In a real browser against the built app (private harness, made-up people): the chooser, the review, splitting, three products in three tabs, a button of a workspace that isn't open any more, Back and Forward, a phone, forged cookies; then both products from sign-in to a won client.

---

# How it was built (22 December 2026)

The record of the first version, *Freelance & Contractor*, kept as it was written. Where it differs from the above, the above is right.

The brief then: *Regular Jobs* is today's personal job search. *Freelance & Contractor* finds projects, contracts, consulting and agency work, writes proposals from a business profile, sends from a business mailbox and tracks clients.

## Audit (22 Dec 2026, before this work)

What exists and is reused:

- **Accounts:** a home database (`FOUNDERLINE_HOME_DB_URL`) with users, Google sign-in links, extension keys and password resets. Every account has its **own database** in one Turso group (`fl-u-…`), opened with the group key; `lib/db.ts` refuses to run without a tenant, and every in-memory cache is keyed by database (`tenantBag`). That gives the strongest isolation available here, so workspaces build on it.
- **Discovery:** a shared job catalogue (`FOUNDERLINE_CATALOG_DB_URL`) filled every 20 minutes on GitHub Actions (`scripts/refresh-all.ts`) from Hacker News, YC, ~56,000 company boards (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, Teamtailor and others), job APIs and funding news; then each account's database gets the new jobs, scored against that account's profile. Freshness bands, deduplication of the same role across sources, and the one-email-per-person rule already exist.
- **AI:** Gemini (free or paid, per account) with Claude as an optional backup, budgets, structured outputs, a timeout ladder for the extension.
- **Email:** the account's own Gmail through a Google Apps Script sender (or Brevo), with checks before sending, freshness holds, daily caps, Telegram/Gmail reply tracking. The "about 50 emails" question was diagnosed in `docs/december-2026-upgrades.md` (Gmail's per-day limits and the sender script's quota, not a code cap).
- **Extension:** keys per account in the home database; fills forms, attaches the résumé, answers questions, submits when allowed (1.3.0).
- **Baseline:** 15 suites pass, `tsc` clean, production build passes, real-extension end-to-end passes (see `docs/december-2026-upgrades.md`). There's no ESLint config in the repository.

Risks found: everything assumed one product per database (pages, actions, scheduled runs, the extension); a freelance flow on the same database would have mixed history, senders and AI budgets. Hence one database per workspace.

## Built and tested (phases 1–4 of the brief)

- Chooser after sign-in (`/start`), with *Enter Regular Jobs* and *Set up / Enter Freelance & Contractor*; remembers the last one per browser, opens it straight away only when asked; the menu carries a switch and shows which workspace you're in.
- Freelance pages: Overview (an honest set-up checklist: what's done, what isn't running yet), Business profile (only what you type; links and amounts checked), Settings (its own Gemini/Claude keys, name and business type, archive).
- Tests: 29 checks of workspaces on throwaway local accounts (own database, settings and keys apart, strangers and archived workspaces refused, owners and members, limits, the profile form), all 15 earlier suites again, and 19 in a real browser against the built app (chooser, set-up, guards both ways, profile saved, switching back, a forged workspace id, sign-in).

## Next phases (in this order)

5. **Freelance discovery from the shared engine.** The catalogue already holds contract and part-time roles from company boards and Hacker News; add sources that are free and allow automated reading (see the capability matrix below), keep their raw posts in the shared catalogue, and give each freelance workspace its own matches.
6. **Classification:** rules first (contract, freelance, part-time, B2B, agency, consulting, retainer, staff augmentation, potential client, irrelevant), the AI only when the rules can't tell; confidence and the reason stored; uncertain ones flagged.
7. **Adapters** per source, behind one registry with each source's status, limits and terms; **8.** Reddit, Discord, X and LinkedIn only through their official, permitted access (see below: most need your credentials or a paid plan).
9. Profiles (done above, extended with documents). **10. Independent email:** the workspace connects its own mailbox (the same Apps Script sender, set up from the business account), checked again just before every send; nothing ever falls back to the Regular Jobs sender.
11. **Proposals:** a separate prompt pipeline from the business profile and the opportunity, draft only by default, never inventing experience, prices or dates. **12.** Channel routing: email when the post asks for it, the official link otherwise, marketplace proposals prepared for you to submit there.
13. **Automation control** per workspace: off until you switch it on, draft-only and dry-run modes, approval, caps, pause and emergency stop. **14.** Client CRM (kanban and table), replies with freelance classifications, analytics that separate estimates from confirmed revenue.
15. **Extension:** keys per workspace, a workspace selector, saving opportunities; personal résumés never offered in a freelance workspace. **16–18.** UI and speed, security and cost review, regression, docs, deployment notes.

## Decisions that need you

- **Credentials:** a Reddit app (client id and secret) for Reddit discovery; a Discord bot that server admins invite; an Upwork API key (Upwork reviews applications). None are needed for the free public sources.
- **Paid services:** X's search API is paid; nothing paid is switched on without your yes.
- **Release:** this branch isn't deployed. It needs the Turso platform token on Vercel (already there for sign-ups) and nothing else.

## Platform capability matrix (checked 22 Dec 2026)

Checked against each platform's own developer pages and terms, with a few read-only requests to the public feeds (no sign-ups, no credentials). The same list is in the app (*Job sources*, `lib/freelance/sources.ts`).

| Platform | What's there | Access | Status |
|---|---|---|---|
| Company job boards | Contract, freelance and part-time roles on companies' own careers pages | The ~56,000 Greenhouse, Lever, Ashby, Workable… boards ColdDoor already reads for Regular Jobs; the role must be labelled contract/freelance/part-time by its board, or say so in its title | **Read automatically** (hourly, from the run's own catalogue copy) |
| Himalayas | Remote contractor and part-time roles | Public jobs API; keep its application link, link to Himalayas, remove expired roles | **Read automatically** (hourly) |
| Jobicy | Remote contract roles | Public API, at most hourly; credit with a link, Apply goes to Jobicy's job page | **Read automatically** (hourly) |
| Remote OK | Remote roles, a few contract or part-time | Public API; link back (followed) and name Remote OK; no logo | **Read automatically** (hourly) |
| We Work Remotely | Remote roles, about a fifth contract | Public RSS; listings link back to WWR (its API is partner-only) | **Read automatically** (hourly) |
| Hacker News | Contract, freelance, part-time and consulting posts in *Who is hiring?*; *SEEKING FREELANCER* posts | Official Firebase and Algolia APIs | **Read automatically** (every 6 h) |
| OpenTrain AI | Paid AI-training and data work, remote, contract and part-time | Public jobs API (600 requests a minute); its terms let anyone repost listings; it asks for "via OpenTrain", its apply link kept and closed jobs removed | **Read automatically** (hourly, newest 100) |
| AI Trainer (aitrainer.work) | AI-training gigs gathered from 20+ platforms | Open data, CC BY 4.0: each listing linked to its page, credit with a link; read once or twice a day | **Read automatically** (twice a day, newest 200) |
| RemoteJobs.org | Remote contract, part-time and temporary roles | Free API (200 requests an hour); a visible link back and each application link kept; listings reach the API about 3 days after posting | **Read automatically** (every 3 h) |
| 4 Day Week | Contract, freelance and part-time roles at shorter-week companies | Free v2 API (60 a minute); link back to 4dayweek.io | **Read automatically** (every 3 h) |
| Google for Jobs (JSearch) | Contract and part-time roles posted on LinkedIn, Naukri, Indeed and company sites | The JSearch API on RapidAPI (vendor's own terms), with each workspace's own free key: 200 requests a month, hard-limited, no card | **Needs your key**, then read twice a day |
| Upwork | Projects | GraphQL API with a key Upwork approves after review; job RSS ended in 2024; personal use, no caching over 24 h; proposals cost Connects | Needs your credentials |
| Freelancer.com | Projects, contests | API with an app token, and its user agreement wants written permission for automated access; bids limited, extras paid | Needs credentials and permission |
| Discord | Job channels | A bot each server's admins add; message text needs a privileged setting | Needs credentials |
| X | Hiring posts | Search API paid per post read; commercial use needs the enterprise plan | Needs credentials, paid: not switched on |
| Product Hunt | Launches (possible clients), no jobs | Developer token, non-commercial by default | Needs credentials |
| Fiverr, Guru, Malt, Workana, Truelancer, Twine, Flexiple, Lemon.io, Gun.io, Indie Hackers, Instahyre | Projects, vetted roles, posts | No public feed (or a licence needed) | Manual only |
| Reddit | [Hiring] posts (r/forhire and others) | No new API access since late 2026, RSS ended, public API closing in 2027 | Not possible |
| LinkedIn, Toptal, Contra, PeoplePerHour, Arc.dev, Braintrust, Wellfound, Indeed, Naukri, Cutshort | Jobs, projects | Their terms forbid scrapers, robots or automated access (LinkedIn, Indeed and Naukri listings arrive through Google for Jobs instead; Wellfound startups' roles through their own boards) | Not allowed |
| Arbeitnow, Get on Board | European roles; Latin American tech roles | Free APIs, but Arbeitnow asks commercial users for a fee and Get on Board wants listings unchanged and taken down within 24 h; both had almost no remote contract work (3 in 600; 2 in 30 days) | Not read (listed as look-yourself) |
| Remotive | Remote roles | Its free API may not be shown behind a sign-in (ColdDoor needs one), and listed only 13 roles | Not used |
| GitHub issue job boards | Mostly Brazilian roles (PJ = contractor) | Public API | Possible later (narrow audience) |

Other findings:

- **Hacker News's freelancer thread** is posted by a regular member now and had no *SEEKING FREELANCER* posts in December 2026; the monthly *Who is hiring?* thread is the better source (20 of its 228 posts said contract, freelance, part-time or consulting in their first line).
- **Reference resources:** `akhilsiraswal/job-monitor` (a GitHub Actions bot reading ATS boards every 20 minutes) has no licence, so its code isn't reused; ColdDoor already reads the same boards. The mindcase.co list is gathered from LinkedIn and its terms make the reuser responsible for LinkedIn's rules, so it isn't used. monid.ai is a people-search and email-lookup API (a key, 30 free calls a day; its terms page wasn't reachable), not a jobs source; not used.
- **Polling:** the integrated sources are read hourly at most (Hacker News every 6 hours), each by itself: more often gains nothing (their feeds update hourly) and some ask for no more.

## Freelance discovery (built 22 Dec, phases 5–7 in part)

- `lib/freelance/fetch.ts`: one reader per integrated source, keeping the source's own link on every listing; their text is third-party content, kept as plain text and never followed as an instruction.
- `lib/freelance/classify.ts`: the kind of work by rules (the source's own label first, then the title, then clear words in the text), with a confidence and a reason; full-time roles and internships stay out; posts that contradict their label are kept as *Unclear* for you to judge. Warning signs (a fee from you, crypto pay, chat-app-only contact, requests for documents or bank details) are shown on the listing. Freshness from the posting time (just posted, within the hour, … older). Fit against the business profile's skills and services, with the reasons.
- `lib/freelance/store.ts`: each workspace's listings in its own database (`opportunities`, made only in freelance databases); the same role from another source is kept once with both links; expired ones and ones older than 30 days go unless saved or applied.
- `scripts/freelance-pass.ts`, its own step in the scheduled workflow (`continue-on-error`, so it can't fail the job refresh): reads the sources that are due once and gives every open freelance workspace the new listings; logs counts only.
- Pages: *Opportunities* (to look at, saved, applied, not for me; by kind and source; the last 3 days or up to 30), *Job sources* (this matrix), and the Overview's counts.
- Tests: 44 checks (classifier, the five readers against saved samples, the pass on two workspaces, a failing source, isolation, duplicates, retention, ranking), and the browser test (26 checks) now covers the Opportunities and Job sources pages.

## Proposals and the client CRM (built 22 Dec, phases 11, 12 and 14 in part)

- **Proposals** (`lib/freelance/proposals.ts`, *Proposals* pages): *Write a proposal* on an opportunity has the workspace's own AI (Gemini, Claude as its backup there) write one from the business profile and the project only. It won't write until the profile has a name, a description, services, skills and some proof of work, and says what's missing. The project post is treated as data: a code word it plants for AI writers is removed (now also unquoted ones like BANANA, which helps the job search's emails too), and checks it asks applicants to pass become a note for you. Figures in the draft that are in neither your profile nor the post ("12 years", "$95") are flagged before you send, and again after every edit. Every proposal ends with your full signature.
- **Where it goes:** by email when the post gives an address (*Open in your email app* fills in the subject and text, and you press send), otherwise on the project's own page (*Copy the text*, *Open the project's page*). ColdDoor never sends a proposal itself; *I sent it* records that you did.
- **Client CRM** (`lib/freelance/crm.ts`, *Clients* pages): one card per client or project, at New, Qualified, Proposal drafted, Awaiting approval, Submitted, Client replied, Meeting scheduled, Negotiation, Won, Lost or Archived. Cards appear when you write a proposal or press *I applied*, and move forward by themselves (never back: a meeting stays a meeting); you can add clients yourself. Board (drag a card, or pick its stage) and table views; each card has its contact, requirements, tags, the amount quoted and the amount confirmed, the next step, a reminder date, notes and a timeline of everything that happened.
- **Money:** quotes on open cards count as estimates; only amounts confirmed on cards marked Won count as confirmed. The Overview and the board show them apart, per currency, and nothing is converted or guessed.
- Tables `clients`, `client_events` and `proposals` exist only in freelance databases (`lib/freelance/schema.ts`), like `opportunities`.
- Tests: 31 checks (where proposals go, the profile gate, made-up figures flagged, planted code words removed, edits re-checked, signatures, sent proposals locked, stages never moving back, the CRM's checks, quotes apart from confirmed money, reminders, archiving, and nothing reaching Regular Jobs or another workspace), all 17 earlier suites, and the browser test (35 checks) now writes a proposal, sends it, moves its card to Won and confirms the amount.

Not built yet: the business mailbox (sending from the workspace's own email, and syncing client replies), automation, analytics charts, and the extension's workspace selector (phases 10, 13–15).

## Fixes and the mailbox (22 Dec, later)

- **Google sign-in and new workspaces failed** on the live site with "stream not found": Turso drops a connection that sits idle a few seconds, and the accounts database only checked after 30. Now any question on it that finds the connection dropped is asked again once on a new one (`retrying`, `lib/accounts.ts`), and the Google callback sends any failure back to the sign-in page with a message instead of a bare error page.
- **The business type is gone from setting up and Settings** (optional underneath; proposals describe the sender from the business profile).
- **Settings → Workspace** in both workspaces: switch to the other one, and choose whether sign-in opens the last one straight away.
- **Sending email** (Freelance Settings): proposals go from your **personal Gmail** (the one connected in Regular Jobs, read from there, sharing its daily limit) or a **business address** connected in this workspace only (Google Workspace or Gmail, with an app password). The proposal editor then has *Send from …*: one proposal at a time, only when you press it (after a confirmation), never while Gmail's limit pause is on for that address, never to an address that bounced, never past about 100 in 24 hours. Sent proposals record the address they went from (`sent_via`); the client card moves to Submitted. Without a chosen mailbox, proposals are copied into your own email as before.
- Not yet: replies to proposals sent from a business address aren't read yet (Regular Jobs' Gmail check reads only its own address).
- Tests: 13 more checks (`mailbox-test`: the retry, setting up without a type, both mailboxes through a local stand-in mail server, the pause, no double send, bounced addresses), all 20 suites, and the browser test (37 checks) now covers the switch and the mailbox section.

## More sources (22 Dec, later)

- **Company job boards** (`fromCompanyBoards`, `lib/freelance/fetch.ts`): the board readers now keep the board's own employment type as the first line of a role's text (`Employment type: Contract`: Lever's `commitment`, Ashby's `employmentType`, Recruitee's employment type; Workable and Breezy already kept theirs). The freelance step reads contract, freelance and part-time roles of the last 14 days from the scheduled run's local copy of the catalogue (`data/catalog-work.db`, made by the refresh step in the same job), so it costs no database reads; when the refresh skipped a run, the source waits for the next. Unlabelled board roles count as full-time unless their title or text says otherwise.
- **Google for Jobs through JSearch** (`lib/freelance/jsearch.ts`; format checked on its RapidAPI page, v5): each Freelance & Contractor workspace adds its own free RapidAPI key (Settings → *Google for Jobs*), stored encrypted in its own database; connecting runs the first search, and the key is saved only if RapidAPI accepts it. It searches one or two job titles (from the business profile, or your own words) in one country, for contract and part-time roles of the last three days: two requests twice a day, at most 6 a day and 200 a calendar month, and none once RapidAPI's own count (`x-ratelimit-requests-remaining`) says the plan is used up. The scheduled run searches each workspace with a key (`scripts/freelance-pass.ts`, counts only in the log). Listings link to Google's page; *Open and apply* goes where the job was posted, and the card says where (LinkedIn, Naukri…). JSearch gives no currency, so pay is shown exactly as given.
- **Four more free feeds** (`lib/freelance/more-sources.ts`, each a pure parser plus a reader, registered in `READERS` through a lazy import): OpenTrain AI (newest 100 hourly, `order=newest` is required or it answers oldest first), AI Trainer (newest 200 twice a day; never its referral apply link), RemoteJobs.org (one request each for contract, part-time and temporary every 3 hours) and 4 Day Week (contract or freelance `contract_type`, or a part-time schedule, every 3 hours; salaries come in cents). OpenTrain asks for closed jobs to be removed and AI Trainer lists only live gigs, so their listings are kept 26 hours (OpenTrain) or 72 hours (AI Trainer) past the read that saw them; each later read extends that, so a job they stop listing goes by itself. Pay is shown only where the listing states it (AI Trainer's own estimates are never used). Arbeitnow and Get on Board were checked too and aren't read (see the matrix).
- **LinkedIn and Wellfound** (research of 22 Dec): every open-source or hosted tool that pulls their jobs (JobSpy, linkedin-jobs-api, linkedin-jobs-scraper, linkedin_scraper, linkedin-api, Apify actors, Wellfound scrapers) scrapes them, which their terms forbid (LinkedIn User Agreement §8.2; Wellfound terms §III), and LinkedIn enforces it (Proxycurl closed in 2025, ProAPIs under a permanent injunction since September 2026). None is used. The permitted routes are the ones above plus the LinkedIn job-alert emails Regular Jobs already reads; Wellfound startups that use Greenhouse, Lever, Ashby or Workable have the same roles on those boards.
- Tests: `freelance-test` 62 checks (6 for the boards, 12 for the four feeds against their real answers saved on 22 Dec), the new `jsearch-test` 41 checks (what it searches, the reader against a stand-in with made-up listings in JSearch's format, the request limits, RapidAPI's refusals, the key kept encrypted in the workspace only, the scheduled pass and its log), and the browser test now connects a made-up key, searches again, filters Opportunities by Google for Jobs and removes the key.

## Release notes (22 Dec)

- After signing in, everyone now sees the workspace chooser (*Regular Jobs* or *Freelance & Contractor*); *Next time, open the workspace I was in* skips it. Regular Jobs is unchanged.
- A freelance workspace needs the Turso platform token on Vercel (`TURSO_PLATFORM_TOKEN`, `TURSO_ORG`), as sign-ups do; its database is made when it's set up.
- The scheduled workflow gets a *Freelance & Contractor workspaces* step after the job refresh; it does nothing until a freelance workspace exists, and a problem in it never fails the refresh.
- Rollback: redeploy the previous Vercel deployment (`founderline-51syg46q8`, main `5ce46ca`) and push that `main`. The new tables are additive and only in new databases, so the old code ignores them.
