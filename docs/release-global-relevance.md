# Release report: whose job is it, and may they take it?

**Released on 25 December 2026**, after the owner's OK, and corrected the same day by what
[its first runs showed](#what-the-first-runs-showed). Built and tested on the branch `feat/global-relevance`,
from `main` 6935da9. In all its tests no real email, application or message was sent, no outside account was
used, and nothing was paid.

On this page: [in short](#in-short) · [why the wrong jobs came](#why-the-wrong-jobs-came) ·
[why closed jobs came](#why-closed-jobs-came) · [how it's built now](#how-its-built-now) ·
[measured](#measured) · [what's new, page by page](#whats-new-page-by-page) · [sources](#sources) ·
[what goes out by itself](#what-goes-out-by-itself) · [AI and what it costs](#ai-and-what-it-costs) ·
[speed](#speed) · [old data](#old-data) · [tests](#tests) · [requirement by requirement](#requirement-by-requirement) ·
[limits](#limits) · [settings](#settings) · [release and the way back](#release-and-the-way-back)

## In short

| | Released version | This version |
|---|---|---|
| Of jobs shown as a match to a software engineer in India: right | 30% | 78% and 73% in two blind rounds |
| …closed to somebody in India | 50% | 2% and 4% |
| Of client work shown: right | 0 of 35 | 80% and 76% |
| What decides | A score. A fresh post or many matching words could outweigh the wrong profession or the wrong country | First: is it your work, and may you take it? Only then a score |
| "Remote" | Counted as open to you | Something to check, until the listing says where |
| When nothing is certain | Shown like the rest, and written to | Under *Check first*, with what to check. Nothing goes out |
| Professions | Built around software in India | 23, any country; nothing is assumed for anybody |
| Companies that hire abroad | Not known | A directory with the words, the listing and the day for every point; companies and lists to watch |

*Right* means: the work this person looks for, and open to them. How it was measured, and how far to trust
it: [below](#measured).

## Why the wrong jobs came

"Social Studies Assessment Item Writer/Editor (CONTRACT)" reached a software engineer's list like this:

1. **Himalayas was asked for the newest contracts of any profession.** The request had no title and no
   country in it. Other feeds were read whole too.
2. **The only thing checked was the kind of employment.** "Contract" made it contractor work. Nothing asked
   what the work is.
3. **The match was a number, and a low number still showed.** "None of the roles you look for" cost points,
   no more. Client work was sorted by newest first, so a new writing job stood above an old software job.
4. **Skills were looked for anywhere in the text.** "Software", "AI tools" and "contract" in a writer's
   advertisement counted for it.
5. **Without preferences, defaults stood in.** Every account once began with "full stack", "React" and so on,
   whoever it belonged to, so nobody could tell what a person had really said.

Old results weren't to blame: every refresh compared all jobs again, and client listings were compared again
whenever preferences changed. The rules themselves had no place for "this isn't your work". So no title was
blocked; the missing decision was made.

## Why closed jobs came

- **"Remote" was read as "open to me".** A remote job that named no country got 8 to 12 points for it.
- **A board's label was believed.** We Work Remotely files most of its jobs under "Anywhere in the World";
  the first line of the text then says "Headquarters: Remote - US". Half of what the released version showed
  as a match was closed to somebody in India.
- **A closed job only lost points** (18 of about 100), and a good title made up for them.
- **The country lists had India written into them**, in the job boards' readers, the filters and the alerts.
  Somebody in another country got India's jobs.
- **Two faults in the place names, both live today:** "France" (and Serbia, Russia, Benin, Burkina Faso, the
  Congos, Timor-Leste) had a code no longer in use, so a job open to Europe counted as closed to somebody in
  France. And after a town it doesn't know, "CA" was Canada and "VA" the Vatican, so a job in Carlsbad,
  California looked open to a Canadian.

## How it's built now

One decision for all three products (`lib/relevance/`), made on the server before anything is shown or done:

```
  source ─► read once for everybody ─► compared with each person ─► for you      lists, emails, alerts, extension
            what work is it?            your profession?              check first  shown with what to check
            who may take it?            open to you?                  not for you  kept, with the reason
            with the listing's words    what you leave out, pay…      
                                        then a fit, 0 to 100
```

- **Profession** (`fields.ts`): 23 of them, 18 corners within software. The title first, then the source's
  category, then what the text says somebody will do. A role's own name decides: "Android developer, AI
  finance app" is mobile work.
- **Who may take it** (`open.ts`): where you must be, a right to work or a passport it asks for, visa help,
  and on what terms people abroad are taken on, each with the listing's own words.
- **The fit** (`weights.ts`): only for what passed. The weights are yours to change, and every card shows them.
- **Learning** (`learning.ts`): what brought good answers may move a fit by up to 5 points, once at least 20
  finished tries stand on both sides and chance would hardly explain the difference. It never changes whom a
  listing is for.

The whole of it, with every rule: [matching.md](matching.md).

**International hiring** isn't guessed from a company's name, size or customers. It's what its own public
listings say, kept with the quote, the address and the day: hires worldwide, remote-first, people in many
countries, contractors or freelancers abroad, agencies welcome, an employer of record, visa help, or none.
Beside a job that doesn't say who may apply, that's shown as something to know. It never decides for the job.
[companies.md](companies.md)

## Measured

Two blind rounds on 24 December 2026, for a software engineer in India. Both versions read the same public
answers of the same sources (2,063 jobs and listings in all). Random parts of what each showed were mixed and
numbered, and judged by independent AI readers (Claude Sonnet) who read each whole listing without knowing
which version it came from or what was said of it. On 88 listings judged twice, two readers agreed on 87.

| | Before | Round 1 | Round 2 |
|---|---|---|---|
| Jobs shown as a match: right | 15 of 50 (30%) | 39 of 50 (78%) | 33 of 45 (73%) |
| …closed to them | 25 of 50 (50%) | 1 of 50 (2%) | 2 of 45 (4%) |
| …another profession | 4 of 50 (8%) | 0 of 50 | 3 of 45 (7%) |
| Client work shown: right | 0 of 35 | 20 of 25 (80%) | 19 of 25 (76%) |
| …closed to them | 7 of 35 (20%) | 1 of 25 (4%) | 0 of 25 |
| …another profession | 34 of 35 (97%) | 3 of 25 (12%) | 1 of 25 (4%) |

- After round 1 its causes were corrected; round 2 used listings nobody had judged. Of what the corrections
  newly left out, 0 of 20 would have been right. Round 2's causes were corrected as well; that result wasn't
  measured again, so the numbers above are the ones to go by.
- Samples of 25 to 50 can be off by 12 to 20 points either way. The two rounds agree with each other.
- Most of what's wrong now is another corner of the same field. The readers counted platform engineers as
  that, though the brief lists them: counted its way, round 2 has 35 of 45.
- **What's missed.** Of the right jobs there were, round 1 put about 56% *for you*, 21% under *Check first*
  and 24% under *Not for you* (from 2 of 40 judged, so roughly); the released version showed 53%. Those left
  out were one employer's, which files worldwide roles under single countries; that's read now. Of the right
  client listings 97% were *for you*, 15% in the released version.
- One profession, one country, one day. For other professions and countries the rules are tested with made-up
  listings, not measured on real ones.

## What's new, page by page

| Where | What |
|---|---|
| **Preferences** (all three, and a card in Settings) | Field, titles, how close (strict, balanced, broad), countries you live and may work in, moving, hours, level, years, skills required and preferred, pay, what you leave out, lowest fit, weights, your own search words |
| **High-fit** (all three) | Only what passed every check and has a high fit, with company country, pay, who may apply, hours, skills, how to apply and what you've done with it. What's to be checked has a list of its own there |
| **Jobs, Matches, Opportunities** | How many are for you, to check, and not, and why; every card says why it fits, with the listing's words behind each label |
| **Companies abroad** (all three) | The directory, search by country and terms, *Watch* and lists that fill themselves |
| **Numbers** (all three; new in Regular Jobs) | Whom listings were for, why the rest was left out, by country and source, what came of what you sent, what brought good answers |
| **Daily searches** | Whole searches for sites ColdDoor may not read: your title, the kind of work, the place, who hires |
| **Regular Jobs** | A contract says it's one, and is left to the Contractor workspace when there is one |
| **Contractor** | Rate, hours, length, who may apply (you or a company), payroll-only roles are left out |
| **Freelance** | Projects, budget, whether agencies are welcome, your past work with the same skills |
| **Emails and proposals** | Say where you work from, how far apart the hours are and whether you're a contractor, only when your profile and the listing back it. A listing that doesn't say who may apply isn't told you're eligible |

## Sources

Same sources as before, with the same permissions ([sources.md](sources.md)); no new one, no scraping. What
changed is what they're asked: everybody's titles, professions and countries together, with the source's own
filters where its documentation has them, and what comes back that is nobody's isn't kept.

| Source | Asked before | Asked now |
|---|---|---|
| Himalayas | Jobs: 8 software words, worldwide and India. Client work: the newest contracts of any profession | People's titles; worldwide and their own countries; contract and part-time for client work; without AI-training work unless wanted |
| Jobicy | 50 developer jobs; 100 contracts of any kind | Up to 100 in people's categories and regions |
| We Work Remotely | Three programming categories; everything for client work | The categories people look for |
| Workable, Adzuna, Jooble | Software words, India | People's titles and countries |
| 4 Day Week | Everything | Engineering only, while that's all anybody looks for |
| Company boards, Hacker News, Remote OK, Working Nomads, Arbeitnow, RemoteJobs.org | Read whole | Read whole (they have no such filter), and sorted at once |
| OpenTrain, AI Trainer | Always | Only while somebody wants AI-training work, or hasn't said what they look for |
| Google for Jobs (JSearch) | Your titles | Your titles, where and how you'd work, and searches of your own, in turns |

**Need a key or permission first, unchanged:** JSearch (free key), Jooble (free key), Adzuna (commercial
licence), LinkedIn's alert emails (your mailbox). **Not built, because each needs an account, a paid plan or
permission:** Upwork, Freelancer.com, Fiverr, Reddit, Discord, X. For those there are ready-made searches you
open yourself.

## What goes out by itself

Only about a role that passed every check, or one to check first that you saved. Checked when it's picked,
when it's approved, and just before it leaves:

| | Released version | Now |
|---|---|---|
| First emails | Any role with 45 points | A role that's for you |
| Emails already approved or planned | Go, unless their role closed or got old | Looked at again on every run, also at Google and Brevo and while the autopilot is paused. One ColdDoor approved has to pass that day's check; one you approved comes back only if its role closed, got old or isn't for you, and goes once you approve it again |
| …from before this version | Go | Nobody wrote down who approved them, so they're treated as ColdDoor's |
| A company with fresh money and no role listed | Written to | Written, and waits for your OK (a switch lets it go) |
| Somebody who hasn't said where they live | Everything counted as open to them | Only jobs open to people anywhere |
| Client letters written by themselves | By score | Written, planned and sent only while the listing is for you |
| Client letters you approved, still waiting | Go | Looked at once after the update; one whose listing isn't for you comes back, and goes if you approve it again |
| The extension's list and its *submit by itself* | By score | Refused on the server unless it's for you |
| Telegram | Any match | For you; from companies you watch also ones to check, marked so |
| Follow-ups | As before | As before |

Limits, warm-up, duplicate guard, stops, CAPTCHA rules and the 100 a day are unchanged. Fewer companies
qualify, so on some days fewer than 30 new emails go out. That's the point: they go where you can be hired.

## AI and what it costs

- **Sorting listings costs nothing.** Profession, country, fit, directory and learning are rules, no AI.
- **Unclear listings, only if you switch it on:** at most 12 a day per account or workspace, each once, asked
  of Gemini's small model. One question is about 2,300 tokens and its answer about 450: nothing on the free
  plan, about 0.2 cents on a paid one, so at most 2 to 3 cents a day. Worked out from the texts' lengths and
  Google's prices; **not tried with a real key.**
- The answer has a fixed shape, and a point counts only with words that really stand in the listing. Then the
  rules decide. It can't add a policy, a country or a pay. [ai.md](ai.md)
- Emails and proposals: one short block more in each request (60 to 100 tokens). None are written by
  themselves any more for listings that don't suit.

## Speed

One laptop (8 cores, 8 GB, Node 22). Good for comparing versions, not a promise about Vercel or GitHub.

| | |
|---|---|
| Reading what 17,000 jobs say, once for everybody after a release | 50 to 70 s (on GitHub's machine about 3 minutes) |
| Comparing them with one person | 5 s the first time, 3 s in every later run; 5 to 8 s after changed preferences |
| Kept per job | about 400 characters |
| Building the directory from them: 3,400 companies | 3 s, 1 s a day later |
| Memory | about 300 MB |
| Client work, five workspaces, nothing due | 8 s, as before |
| …all sources, everything new | 91 s (58 before), and a third of the listings to write |
| …all sources, nothing new | 31 s (20 before) |

The client-work run is slower because each workspace is asked what it looks for and what it watches. It has
ten minutes. [freelance-pipeline.md](freelance-pipeline.md#measured)

The first run after a release sends what it worked out about every job. That goes in requests of about a
megabyte, and jobs are read a thousand at a time, each page on from the last row, so the databases also count
fewer rows read than before.

**Pages**, answered whole by the server, 20 requests each, on made-up data (12,000 jobs, 4,000 listings, 1,800
emails), middle value and 95th of 100:

| | Released version | This version |
|---|---|---|
| Matches | 64 / 72 ms | 65 / 68 ms |
| Dashboard | 142 / 147 ms | 150 / 160 ms |
| Jobs | 56 / 85 ms | 68 / 70 ms |
| One job | 65 / 67 ms | 80 / 84 ms |
| Outbox | 96 / 100 ms | 97 / 101 ms |
| Settings | 73 / 74 ms | 79 / 82 ms |
| Client work: opportunities | 59 / 66 ms | 66 / 68 ms |
| Client work: numbers | 61 / 72 ms | 88 / 143 ms |
| High-fit jobs (new) | – | 82 / 86 ms |
| High-fit work (new) | – | 100 / 102 ms |
| Companies abroad (new) | – | 73 / 76 ms |
| Preferences, Numbers (new) | – | 36, 49 ms |

Of the other ten pages nine are within 8 ms of what they were; client work's settings went from 74 to 88 ms.
Ten people at once: 17.4 pages a second (18.7 before), none failed, at most 227 MB of memory (209).

**A phone** (390 px, slower processor, Fast 4G), first load of eight pages: the main content stands after 0.54 to
0.75 s (0.52 to 0.78 before), nothing jumps, and a press is answered within 40 ms (56). Each card now says why it
fits, so the longest lists travel heavier: Jobs 34 KB (27), client work's opportunities 26 KB (23).

## Old data

Everything is added, nothing is changed or deleted: columns that may be empty (`jobs`: reading, verdict and
its reasons, access; `opportunities`: the same; `drafts`: who approved it, when it was held back), a few
indexes, and new tables (`company_book`, `company_changes` in the accounts database; `watched_companies`, `watch_lists`, `company_news` in each
account's and workspace's own; `arrived_as` for counts). They're made the first time a database is opened; the
scheduled run opens the shared catalogue and every account for that before it reads them.

After a release, in this order and by itself:

1. The next scheduled run reads what all jobs say, once for everybody (three minutes for 16,741 on GitHub),
   and compares them with each account (seconds each). That first run took 19 minutes; the next eleven 5 to 10.
2. Each workspace's listings are read and compared again by the new rules.
3. Emails and letters that were planned are looked at. One that isn't for you, or isn't sure to be, comes back
   with the reason; one whose role isn't compared yet waits for that. What Google already has goes at its time
   until that first run, normally within 20 minutes of the release, has looked at it.
4. The company directory fills.

Until a listing has been compared, nothing is done with it by itself. Applications, sent emails, answers,
saved listings, clients, numbers and settings stay as they are. Preferences somebody had set are kept; words
that once counted against a role are now words you leave out.

## Tests

Made-up people, throwaway databases, stand-ins for every outside service. A guard refuses any connection to a
real one.

| | Result |
|---|---|
| Unit and integration tests in the repository | 657 of 657 |
| Server-side suites (private, not in the public repository) | 26 suites, 633 checks, all pass |
| A real browser: every page of all three products, laptop, phone, dark, keyboard, contrast | 19 suites, 590 checks, all pass. After the last two small corrections the six suites they touch ran again on the final build |
| The extension fills forms on made-up career pages | 101 of 101 |
| The extension from start to finish: its daily list, submitting by itself, client work | 34, 26 and 18 checks, all pass |
| Old databases: released version → this one → back → forward, every table and page | 12 of 12: nothing the released version had is changed or gone, and it shows the very same pages again |
| …and with 17,000 jobs | The released version worked on what this one had made and changed some listings; this one then read those again and answered anew |
| Types, production build, `npm audit` | No type errors, the build is clean, 0 known vulnerabilities |
| Names, addresses, keys in what would become public | None in the 24,000 added lines |

### What a second reader found

On 24 December a reviewer who hadn't written it (an AI agent, with the code to read and nothing to change) went
through the branch and found eleven faults the tests had missed. All were checked against the code and corrected,
each with a test:

1. **The first scheduled run after a release would have failed.** Only the run's own copy of the shared
   catalogue got the new columns, not the catalogue itself, nor an account nobody had opened. The tests had
   prepared both. Now each is brought up to date before it's read, also tried over HTTP as Turso speaks it.
2. Refused visa help ("cannot be provided", "we aren't able to sponsor") counted as offered.
3. Preferences changed while a run was at work could be answered with results from before the change.
4. The last look before sending let through what was only *to check*, and didn't happen while paused or at Brevo.
5. "Not open to candidates from India", "we can't hire globally" were read as places it's open to.
6. An email approved again after it was held back was held back again, when it goes from Gmail.
7. *Also write when a listing doesn't say* also took listings that contradict themselves.
8. In Regular Jobs, everything counted as open to somebody who hadn't said where they live.
9. The AI's word for a profession or a place counted with any words of the listing behind it.
10. The AI's answer could land on a listing that had changed while it was asked.
11. After a way back and forth, listings the older version had changed kept what was read before.

On the 2,792 public listings of both samples these corrections changed what's read in two, both for the
better, and no answer for the engineer in India; so the measured numbers stand. Testing everything again
turned up one more, corrected as well: "Employer of Record" with capitals wasn't recognised, so a company that
employs people abroad that way looked like one that only takes contractors.

### What the first runs showed

The first scheduled run after the release read 16,741 jobs and compared the open ones with all three accounts;
neither it nor the eleven after it failed. Their logs still showed two faults, and looking into those showed two
more. All four are corrected, each with a test that fails on the code before it:

1. **Saving Preferences on the website would most likely have failed.** Jobs that had closed before the release
   were never marked as read, so the website started to read a thousand of them first, inside one transaction.
   Turso gives a transaction [five seconds](https://docs.turso.tech/sdk/http/reference); in a rehearsal by that
   rule it took ten, and the save ended in an error. The preferences would have been kept, but nothing compared
   by them until the next run. Nobody had saved any yet. Closed jobs are left alone there now, and readings go
   back many to a request, with no transaction: the same save takes 0.3 s, and 1.6 s right after a release with
   new rules, when nothing has been read yet.
2. **Every run read the same 5,490 closed jobs again**, because what was read in them wasn't kept. It is now.
   The company directory goes by a closed job for two months, so they are read once.
3. **Himalayas had no client work for anybody** while no workspace had said what it looks for: it was searched
   by titles only, and there were none. (First it was asked for the newest of every kind again; since
   [the default is software work](matching.md#the-profession) it's searched for that.)
4. **An account that couldn't be reached when a job closed never heard of it**, so the job stayed open there.
   This one is older than the release.

The tests had missed the first two because none of their jobs had closed before the release, and the stand-in
for Turso let a transaction take as long as it liked. Both are part of the rehearsal now.

### Software work by default (25 December, second brief)

CAM experts, tutors and insurance sales still showed. The cause was a rule of this release, not a source: for
whoever hadn't said what they do, `suits()` let every profession through (`aim.ts`), the sources were kept
whole for them (`asking.ts`), and none of the client-work workspaces had said. What couldn't be told was shown under
*Check first*. And a listing an older version had let through stayed on show until the next run.

Now it's software work in all three workspaces until somebody picks something else; what can't be told is held
back; and nothing sorted by older rules is shown, counted or acted on until it has been sorted again
([matching.md](matching.md#the-profession)). Of 1,366 real client listings an empty profile was shown all;
now 353, with 23 held back as unclear. Of 838 permanent jobs from sources that mostly list engineers: 675, 70
held back. Read by eye, title by title, what still gets through wrongly is a handful in a hundred: security
analysts and researchers, solution architects who sell, engineers of physical things whose title doesn't say
so. Short posts called "Solutions engineer" or "Systems engineer" may wait as unclear.
Testing and engineering management are left out until named. All of it is tested in `tests/software-only.test.ts`.

Older tests were changed only where the brief changed what's right, each with a comment: made-up jobs are now
marked as compared; a role in another country is refused by the shared rule and no longer by the alerts' own;
sources nobody needs aren't read. None was dropped or loosened to pass. They found five faults in this branch
(an old count shown after saving preferences, for one), and all are corrected.


## Requirement by requirement

*Verified*: tried end to end here, on made-up accounts. *Stand-ins*: tried with local programs that behave like
the service. *Pending*: needs a key, an account or permission. The numbers are the brief's sections.

| | Requirement | State | Tried with |
|---|---|---|---|
| 2 | Root causes, in the code and on real listings | Verified | Two samples of public listings |
| 3 | One engine for all three products; profession and place are gates, not points | Verified | Unit and browser tests |
| 4, 5 | The brief's 64 job titles and project kinds are recognised; unusual titles by what the work is | Verified | All of them; three need the listing's text to be sure |
| 6 | The brief's unrelated professions stay out, also with "AI", "software" or "engineer" in the title | Verified | 30 titles, 30 out |
| 7 | Any profession and country, each workspace for itself | Verified; measured for one profession only | Made-up nurses, designers, accountants, translators in several countries |
| 7 | …from certifications and employment history | **In part**: titles held, years and skills from the résumé; certifications aren't used | – |
| 8 | Preferences with strict, balanced, broad; strict to begin with | Verified | Browser |
| 9 | What companies say about hiring abroad, with quote, address, day | Verified | Real public texts |
| 10 | Where you live, may work, would move; hours, terms | Verified | Browser |
| 10 | …a preference for or against an employer of record | **Not implemented**: shown on cards and searchable in the directory | – |
| 11 | Every kind of eligibility in the brief, with the listing's words; unknown stays unknown | Verified | 571 public listings judged for it, 356 of them blind |
| 12, 13, 14 | Employment, contracts and projects told apart; people or agencies | Verified | Unit and browser tests |
| 15 | Searches from titles, kind, place and who hires; your own | Verified; Google for Jobs with a stand-in | – |
| 16 | All sources already permitted | Verified on the public ones, 24 December | Real answers, read once |
| 16 | JSearch, Jooble, Adzuna, LinkedIn's alert emails | **Pending**: key, licence or mailbox | Stand-ins |
| 16 | Upwork, Freelancer.com, Fiverr, Reddit, Discord, X | **Blocked** by their terms, prices or missing permission; ready-made searches instead | – |
| 17 | Company directory | Verified | Browser; 3,400 made-up companies with real texts |
| 18 | Explained fit, own weights per product | Verified | Unit and browser tests |
| 18 | …project complexity | **Not implemented**: nothing in a post says it reliably | – |
| 19 | AI for what the rules can't place: fixed shape, quotes checked, kept | Stand-ins; **pending** a real key | – |
| 20 | High-fit page in all three | Verified | Browser |
| 21 | Fresh first, but never over profession or place | Verified | Unit tests. The 20 minutes depend on the outside clock, as before |
| 22 | Watching companies and lists, changes, each told once | Verified; Telegram with a stand-in | – |
| 23 | Letters that know where you stand, never invent it | Stand-ins for the AI; the check afterwards verified | – |
| 24, 25 | Learning from your own results, only with enough of them | Verified with made-up histories; no real ones yet | 200 without any real difference: at most 10 taught anything |
| 26 | Numbers by reason, country, source, role, terms, way of applying | Verified | Browser |
| 27 | The same rule everywhere, on the server | Verified | An independent read of the code as well |
| 28 | Everything there is compared again; planned emails looked at | Verified | 17,000 jobs; workspaces made by the released version |
| 29 | Read once, kept, written in batches | Verified | [Speed](#speed) |
| 30 | Unit, server, browser, security, isolation, speed | Verified | [Tests](#tests) |
| 30 | The extension from start to finish | Verified | Made-up career pages |
| 32 | Own branch, only additions, no secrets, nothing sent, nothing paid | Verified | – |

## Limits

- **About one in four *for you* is still not quite your work**, mostly a neighbouring corner of the field.
  *Strict* and words you leave out narrow it further.
- **A listing that says nothing can't be placed.** About a quarter of the jobs kept don't say who may apply or
  what the work is; they wait under *Check first*.
- The rules read English. A listing in another language is mostly under *Check first*, or left out by its title.
- Towns are known for the larger cities only; an unknown one is something to check.
- The directory knows only companies whose listings ColdDoor has read. It says when each point was last seen.
- Learning needs time: 20 finished tries of one kind take weeks. Until then nothing moves.
- Pay is compared in its own currency only.
- Not tried against the real services: Gemini with a real key, Google for Jobs, Telegram, Gmail.
- GitHub's free runners, Vercel's free plan (personal use only) and the sources' own terms are as they were
  ([scheduling.md](scheduling.md), [sources.md](sources.md)).

## Settings

Nothing has to be set for a release: no new key, no new environment variable, no paid service.

Worth doing afterwards, each person for themselves: open **Preferences**, look at what it goes by ("Read as:
India, from your profile"), add titles, leave words out, choose *strict*, *balanced* or *broad*. Optional
switches: *Ask my AI about unclear listings* (off), *Learn from my results* (on), *Also write by itself when a
listing doesn't say who may apply* (off), *Companies you watch* in the Telegram alerts (on).

## Release and the way back

What a release takes, each only after the owner's yes to it:

1. `git fetch`; stop if `origin/main` isn't 6935da9 any more. Merge `feat/global-relevance` into `main`
   (`--no-ff`).
2. Type check, unit tests, `npm audit`, build, and the scan for names, addresses and keys over everything that
   would become public.
3. Deploy the merged `main` to Vercel; look at the sign-in page, a job list and the function logs.
4. Push `main` (and only `main`) to the public repository; watch the next scheduled run: it should say how
   many listings it read, and every account "matches scored".

**Way back:** promote the previous Vercel deployment and push a revert of the merge. The databases stay: the
released version runs on them, ignores the new columns, and works its own scores out again with its next run.
What people entered in the new preferences stays stored for later. Emails that came back to *To review* wait
there, as any other. Should this version return after that, it reads again whatever listing changed meanwhile.
