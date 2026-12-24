# Companies that hire abroad

A directory of companies that hire in other countries, by what their own public listings say, and a way
to watch them. In every workspace's menu: *Companies abroad* (`/companies`, `/c/companies`,
`/f/companies`). Code: `lib/companies/`.

## Where it comes from

Nothing is looked up for it and no site is asked: it's made from listings the scheduled runs have read
already, on companies' careers boards, the job boards and the feeds of client work. So it can only know
what a listing said, and it says so.

| Point | Read from words like |
|---|---|
| Hires worldwide | "work from anywhere in the world", without a right to work somewhere being asked for |
| Remote-first | "we're a remote-first company" |
| Team in many countries | "we have people in 30 countries" |
| Contractors abroad, freelancers anywhere, agencies and outside teams | "international contractors", "agencies welcome" |
| Employer of Record | "employ people abroad through an employer of record", Deel, Remote.com… |
| Visa help, help with moving, no visa help | "we will sponsor your visa", "no sponsorship" |
| Remote roles for people in… | the countries a remote role names |
| Offices, and which have technical roles | where its on-site roles are |

Every point keeps the words, the listing they stand in with its address, and the day it was last seen.
Where a company is from, its industry, YC batch, last round and size come from its own details; when
they aren't known, that's what it says. A company whose listings say nothing about other countries isn't
in it. Staffing firms are marked.

**It never decides for a job.** Beside a job that doesn't say who may apply, *What this company's
listings say about hiring abroad* is something to know. The job stays under *Check first*.

## Watching

- **Watch** on a company: its careers board, when it has one ColdDoor may read, is read in every run
  instead of about daily (100 companies at most per account or workspace).
- **A list that fills itself**: any filter, such as *Startups, from United States, with roles for people
  in India*, kept with *Watch this list* (10 at most).
- **News**, each thing once: a new role that's for you (at a company you picked, also one to check
  first), a company that joins a list, and a change in what a company says about hiring. "No longer"
  means no listing has said it for two months while the company does have open roles; a company with
  nothing open is never said to have changed.
- Shown on the page and the overview. In Regular Jobs also on Telegram, when it's connected and *Companies
  you watch* is on: changes in one message, roles as job alerts.

Watched companies, lists and news are in the account's or workspace's own database; nobody else sees
them. The directory itself is in the accounts database, one for everybody, since nothing in it is about
a user.

## How it's kept

| Table | Where | What |
|---|---|---|
| `company_book` | accounts database | one line a company; what boards said and what client work said are kept apart, so neither wipes the other |
| `company_changes` | accounts database | what changed, for the news |
| `watched_companies`, `watch_lists`, `company_news` | each account's and workspace's own | what they watch, and what they were told |

After a refresh, the companies whose listings changed are worked out again, and all of them once a day.
Unchanged ones aren't written. If it fails, the jobs are in all the same, and the run's log says
*Company directory: not updated this time*. The log has counts only, never a company's name.
