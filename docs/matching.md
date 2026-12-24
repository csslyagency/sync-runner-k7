# Matching, and "latest first"

How ColdDoor decides whom a listing is for, how well it suits them, and the order things are shown in.
One set of rules decides for permanent jobs, contracts and projects alike (`lib/relevance/`): no
network, and the same listing with the same preferences always gets the same answer with the same
reasons. AI has a small part, off unless switched on: [listings the rules can't place](#your-ai-for-unclear-listings).

On this page: [the decision](#the-decision) · [the profession](#the-profession) ·
[who may take it](#who-may-take-it) · [the fit](#the-fit) · [preferences](#opportunity-preferences) ·
[where it counts](#where-it-counts) · [your AI](#your-ai-for-unclear-listings) ·
[your own results](#your-own-results) · [what sources are asked](#what-the-sources-are-asked) ·
[latest first](#latest-first) · [searches](#searches-you-open-yourself) · [how right it is](#how-right-it-is)

## The decision

Every listing gets one of three answers, and reasons for it:

| | Shown as | What ColdDoor does with it by itself |
|---|---|---|
| **fit** | For you | may write, apply, alert, within your settings |
| **review** | Check first: … | shows it with what to check; nothing is written or sent. Save it, and it counts as checked |
| **out** | Not for you: … | nothing. Still there under *Not for you*, with the reason |

What can't be made up for comes first: your profession, whether you may take it at all, what you leave
out. Only a listing that gets past those is scored. So a new posting, a good salary or a high score
never lifts another profession, or a job closed to where you are, over your own.

```
  a source ──► read once for everybody          ──► compared per person        ──► a list, an email,
               lib/relevance/read.ts                 lib/relevance/judge.ts         an alert, the extension
               fields.ts  what work it is            seeker.ts  who you are         only "fit", or one
               open.ts    who may take it            aim.ts     your kind of work   you saved yourself
               kept beside the job                   weights.ts what the fit is
```

What a listing says of itself doesn't depend on who looks, so it's read once, in the shared catalogue,
and every account gets that reading with the job (about 420 characters each). Comparing uses the
reading, not the text: about 0.02 ms a job.

## The profession

`fields.ts` knows 23 professions and, within software, 18 corners (frontend, backend, AI, mobile,
testing…). It goes by the title first, then the source's own category, then what the text says somebody
will *do*; a word in passing counts for nothing. "Social Studies Assessment Item Writer/Editor" is
writing, though its text says "software", "AI tools" and "contract"; a "Mechanical Engineer" is no
software engineer; a "Curriculum Developer" develops no software. When it isn't sure, the listing is
put under *Check first*.

Your own side (`aim.ts`) comes from the titles you look for; without any, from your profile; without
that either, nothing is left out for its profession. Three ways to match:

| | What counts as your kind of work |
|---|---|
| **Strict** (as it starts) | your field, and the corners of it your titles name; a title that names a language or framework you have |
| **Balanced** | also the other corners of your field, such as testing or data engineering for a developer |
| **Broad** | also the fields next to yours |

What you leave out, and places closed to you, stay out in all three. Any profession works the same way:
nothing in the code assumes a developer, or India.

## Who may take it

`open.ts` reads where you must be, what right to work is asked for, visa help, and on what terms people
abroad are taken, and keeps the listing's own words for each. The labels on a card open those words.

- "Remote" alone doesn't say where you may be: *Check first*, labelled *Eligibility unverified*.
- "Work from anywhere in the world" is worldwide. "Our customers are anywhere in the world" is not.
- "US only", "must be based in…", "authorized to work in the US", "U.S. citizens" rule somebody out who
  isn't there, unless the country is among those where they may work.
- An office abroad needs visa help, or your wish to see such jobs all the same.
- A board's own "Anywhere" counts until the post says otherwise.

What one company says in its other listings is shown beside a job that doesn't say
([companies.md](companies.md)), and never decides for it.

## The fit

0 to 100, for listings that passed. It says how well a listing suits what you said, never your chance of
getting it; no nationality or other personal trait is in it. Every card shows the parts and their
reasons (*Why 84 of 100*). The usual weights, which you can change:

| Part | Regular Jobs | Contractor | Freelance |
|---|---|---|---|
| Open to you | 25 | 25 | 15 |
| The work itself, and your skills in it | 25 | 25 | 30 |
| Experience | 15 | 10 | 5 |
| How new it is | 15 | 15 | 15 |
| Hires across borders | 10 | 5 | 5 |
| Working hours | 5 | 5 | 5 |
| How to apply | 5 | 5 | 5 |
| Pay | – | 5 | 10 |
| Terms | – | 5 | 5 |
| Your past work | – | – | 5 |

*High fit* starts at 72 (yours to change): the *High-fit* page of each workspace shows those, and the
ones to check in a list of their own.

## Opportunity preferences

| | Regular Jobs | Contractor and Freelance workspaces |
|---|---|---|
| Where you set it | *Preferences* in the menu (`/preferences`) | *Preferences* in the workspace's menu |
| Kept in | the account's own database: `preferences.wishes`, `opportunity_prefs` | the workspace's own: `work_search`, `opportunity_prefs` |

Titles, your field and others you want, how close it must be; the country you live in and where else you
may work, whether you'd move, your time zone; countries whose companies you'd like; years, levels,
skills a listing must name or is raised by; employment, pay, hours and length; words, titles, companies
and industries to leave out; the lowest fit, where a high fit starts, the weights; words and whole
searches of your own. Everything is optional, each workspace has its own, and an empty field says what
it goes by instead ("Read as: India, from your profile").

- **Unknown costs nothing**, or is something to check. It's never read as a yes.
- **Pay is compared in its own currency only.** It is never converted, and never sent anywhere.
- Old defaults that every account once started with ("full stack", "React"…) count as never said.

## Where it counts

The same answer, at the server, before anything is done: every list and page, counts, High-fit, the
apply list, today's emails and their approval, emails planned before the rules changed (held once and
checked again), proposals and their automation, job alerts on Telegram, LinkedIn's alert emails, the
browser extension (it isn't given a listing that isn't for you), and companies you watch. A listing that
hasn't been compared yet counts as not for you until it is.

## Your AI for unclear listings

Off until you switch it on in Preferences. Up to 12 a day, each once, only those the rules can't place:
what the work is isn't clear, or the text speaks of places in a way they didn't understand. Your Gemini
key is asked (Claude only if you made it your paid backup), and sees the listing, the titles you look
for and your country, nothing else of you.

An answer is used only point by point: each has to come with the listing's exact words, those words
have to be in the listing, and they have to be about that point (`ai-reading.ts`). Then the rules decide,
as for every listing. It is kept with the listing until the listing changes. [ai.md](ai.md)

## Your own results

On until you switch it off. Every application, email and proposal that went out is sorted by source,
country, role, employment, who could apply, how you applied, how new it was, years, industry and skills
(`learning.ts`). Where one kind clearly brought more good answers than the rest, listings of that kind
gain a point or a few, and lose them where it brought clearly fewer:

- at least 20 finished tries on both sides, and 5 good answers altogether. A try is finished once it's
  answered, or after 14 days for an email or proposal and 30 for a form;
- a difference that chance would hardly make, corrected for how many kinds are compared at once (of 200
  made-up histories without any real difference, at most 10 may teach something; tested);
- 5 points at most, shown on the card with the numbers behind them, and never a change of whom a listing
  is for.

The *Numbers* page shows all of it, also what isn't clear yet. Two things that go together needn't cause
each other, and it says so. Nothing is shared between accounts or workspaces.

## What the sources are asked

Everybody's titles, fields and countries together (`asking.ts`), with each source's own filters where
its documentation has them; what comes back that is nobody's kind of work, or closed to everybody here,
isn't kept. Only titles and countries ever leave ColdDoor. Two sources that hold nothing but AI-training
work are read only while somebody wants it; Health then says *Not needed*.

## Latest first

- The order is **when a listing was posted**, whichever source it is from; the better match first when
  two were posted together. It is never when ColdDoor found it.
- Shown in bands: 20 minutes, 1 hour, 6 hours, 24, 48 and 72 hours, older. "Posting time unknown" is a
  band of its own, last, and says when it was found.
- "Posted in the last day" counts only listings that say when they were posted.
- Some sources only give the time of the last **change** (Comeet, Jooble, a few Greenhouse and Workable
  listings). A change in the last 3 days says nothing about the posting, so the time is unknown; an
  older change puts the listing among the older ones.
- A posting time in the future by up to a day is a time zone or a clock: it counts as now. Later than
  that, it is unknown.
- The same role from two places shows once: the copy that says when it was posted, then the newest.
- Jobs older than your limit are hidden (7 days unless you change it), and the limits for writing
  emails are unchanged (3 weeks; 45 days for a company's own board). *Only roles posted within (hours)*
  in Settings → *Latest jobs first* narrows automatic writing and sending, for example to 72.
- The Jobs page opens with the newest first. Settings → *Latest jobs first* can make it the best match.

## Searches you open yourself

Sites that don't allow automated reading (LinkedIn, Naukri, Indeed, Wellfound, X, Reddit…) are links,
made from your roles, your country and the words people hiring use. Nothing else about you is in them.
ColdDoor never opens them. Which site allows what: [sources.md](sources.md).

Whole searches combine a title, the kind of work, a place and who hires ("US company hiring Backend
developer in India", "worldwide remote React developer contractor"). The words titles are searched with,
and whole searches of your own, are under Preferences → *Searches*. One with an address, a link or a
long number in it isn't kept.

Google for Jobs (JSearch, a workspace's own key) allows 200 free searches a month. Your own searches,
your titles, and titles with where and how take turns, up to 12, two at a time and twice a day, so each
comes round within the 3 days a search looks back.

## How right it is

MEASURED-HERE

### Pay, length and terms of client work

Client-work posts are read by rules (`lib/freelance/facts.ts`, `classify.ts`). They were measured once,
on 70 made-up but realistic posts written after the rules were finished and never used to improve them:

| What is read | Right | Left open ("doesn't say") | Wrong |
|---|---|---|---|
| Kind of work (contract, freelance, agency, full-time…) | 60 of 70 | 7 | 3 |
| Shown in the right workspace | 61 of 70 | 7 | 2 |
| Remote, hybrid or on-site | 47 of 64 | 15 | 2 |
| Pay | 57 of 64 | 3 | 4 |
| Length | 57 of 64 | 5 | 2 |
| Hours a week | 61 of 64 | 1 | 2 |
| Years asked | 59 of 64 | 4 | 1 |
| "Only open to people in…" | 59 of 64 | 0 | 5 |
| Time zone | 61 of 64 | 2 | 1 |
| Person or agency | 61 of 64 | 2 | 1 |
| Warning signs | 63 of 64 | 1 | 0 |

So about one post in twenty is put in the wrong kind or shown where it doesn't belong, which is why the
kind can be corrected on every card and nothing is ruled out silently. Real posts will differ from
made-up ones; these numbers say how the rules behave, not what a source contains.
