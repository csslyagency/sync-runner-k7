# Workspaces: Regular Jobs and Freelance & Contractor

The brief: one ColdDoor, two separate products. *Regular Jobs* is today's personal job search. *Freelance & Contractor* finds projects, contracts, consulting and agency work, writes proposals from a business profile, sends from a business mailbox and tracks clients. Any account can have both; nothing passes between them.

## Audit (22 Dec 2026, before this work)

What exists and is reused:

- **Accounts:** a home database (`FOUNDERLINE_HOME_DB_URL`) with users, Google sign-in links, extension keys and password resets. Every account has its **own database** in one Turso group (`fl-u-…`), opened with the group key; `lib/db.ts` refuses to run without a tenant, and every in-memory cache is keyed by database (`tenantBag`). That gives the strongest isolation available here, so workspaces build on it.
- **Discovery:** a shared job catalogue (`FOUNDERLINE_CATALOG_DB_URL`) filled every 20 minutes on GitHub Actions (`scripts/refresh-all.ts`) from Hacker News, YC, ~56,000 company boards (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, Teamtailor and others), job APIs and funding news; then each account's database gets the new jobs, scored against that account's profile. Freshness bands, deduplication of the same role across sources, and the one-email-per-person rule already exist.
- **AI:** Gemini (free or paid, per account) with Claude as an optional backup, budgets, structured outputs, a timeout ladder for the extension.
- **Email:** the account's own Gmail through a Google Apps Script sender (or Brevo), with checks before sending, freshness holds, daily caps, Telegram/Gmail reply tracking. The "about 50 emails" question was diagnosed in `docs/december-2026-upgrades.md` (Gmail's per-day limits and the sender script's quota, not a code cap).
- **Extension:** keys per account in the home database; fills forms, attaches the résumé, answers questions, submits when allowed (1.3.0).
- **Baseline:** 15 suites pass, `tsc` clean, production build passes, real-extension end-to-end passes (see `docs/december-2026-upgrades.md`). There's no ESLint config in the repository.

Risks found: everything assumed one product per database (pages, actions, scheduled runs, the extension); a freelance flow on the same database would have mixed history, senders and AI budgets. Hence one database per workspace.

## Architecture

- **Regular Jobs** is the account's own database, unchanged and with no migration: id 0, no row anywhere. Existing data, URLs, APIs, the extension and the scheduled runs keep working exactly as before.
- **A Freelance & Contractor workspace** is a new database (`fl-w-…`, created empty through Turso's API, as accounts are) plus a row in `workspaces` and its people in `workspace_members` (home database, additive tables). Up to 3 per account.
- **Which workspace a request runs in** comes from the `cd_ws` cookie, but only as a hint: `lib/session.ts` opens it only if `openableWorkspace(user, id)` says this person is a member and it isn't archived; anything else falls back to Regular Jobs. The browser never chooses data it isn't allowed.
- **Pages and actions belong to one kind.** Regular Jobs pages redirect to `/f` inside a freelance workspace; freelance pages (`/f/…`) redirect to the chooser elsewhere. Server actions default to Regular Jobs and refuse the other kind (`withUser(fn, { workspace })`); account-level ones (password, Google, admin) run anywhere, and so do the AI key forms, which save into the current workspace's own database.
- **Keys, sender, settings, budgets, caches:** per database, so per workspace by construction. A Gemini key added in a freelance workspace is never used by the job search and the other way round.
- **Scheduled runs:** `refresh-all.ts` still updates accounts (Regular Jobs). Freelance workspaces get their own pass when their pipeline exists (`allFreelanceWorkspaces()` is there for it); archived ones are skipped.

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

## Platform capability matrix

Being researched from the platforms' own developer documentation and terms; added here when checked. Until a source is built and tested it's listed as *not integrated*.
