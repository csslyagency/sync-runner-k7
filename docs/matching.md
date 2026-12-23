# Matching, and "latest first"

How ColdDoor decides what fits, what it leaves out, and the order things are shown in. All of it is
rules you can read: no AI, no network, and the same listing with the same preferences always gives
the same answer with the same reasons. (AI re-scoring of the best Regular Jobs matches stays an extra,
as before.)

## What you look for

| | Regular Jobs | Contractor and Freelance workspaces |
|---|---|---|
| Where you set it | Profile → *What you look for* | *What you look for* in the workspace's menu |
| Kept in | the account's profile (`preferences.wishes`) | the workspace's own database (`work_search`) |
| Code | `lib/wishes.ts`, `lib/score.ts` | `lib/freelance/search.ts`, `match.ts`, `facts.ts` |
| Set | roles, words to leave out, remote / hybrid / on-site, employment, countries, least pay | the same, and time zone, hours a week, contract length, smallest project, person or agency |

- **Roles** are ready-made ones (Software engineer, SDE 1/2, React, AI engineer, RAG, Golang…) and any
  titles of your own, for any profession. They are suggestions, never a limit. "SDE 1" and "Software
  engineer 1", or "Golang" and "Go", count as the same (`lib/roles.ts`).
- **Nothing set, nothing changed.** With an empty form, Regular Jobs scores are what they were before
  this existed: the same number and the same reasons.
- **Unknown costs nothing.** A post that doesn't say its pay, place or kind of employment isn't marked
  down for it. Client work says "check first" where that matters.
- **Pay is compared in its own currency only.** It is never converted, and never sent anywhere.
- **Only a word you leave out removes a role** from Regular Jobs: from the list, the daily apply list,
  alerts, new emails, and emails already approved but not sent (those go back to *To review* with the
  reason). They can still be seen: Jobs → *The ones you leave out*.

### Regular Jobs: points

Starts at 30, ends between 0 and 100. A role you named +26 (close to one +4 on top of the usual
points, none of them −15); an employment type you don't look for −25; a way of working you don't look
for −20; pay under your least −20, at or over it +5. With countries set, the place is judged by them
instead of the built-in India / remote / visa rule: open to you +20 or +22, not said +8, elsewhere
with visa help +6, elsewhere without −12, remote but closed to you −18. Skills, years, company and
freshness count as before. If you go for roles asking 6 years or more, senior titles stop counting
against you. A role you leave out scores −1, below every other, so a list can skip it from the
database index alone.

### Client work: may you take it, and how well does it fit?

*Yes*, *no* or *check first*, each with its reasons. *No* only when the post itself says so ("US only",
"on site in Berlin", "agencies only") or your own limit does. The fit is half the role, half your
skills. *N not open to you, and why* on Opportunities shows what was set aside.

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

Google for Jobs (JSearch, a workspace's own key) allows 200 free searches a month. With roles set and
no words typed, up to 12 searches take turns, two at a time and twice a day, so each comes round within
the 3 days a search looks back.

## How accurate the reading of posts is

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
