# The interface: what each figure means, shortcuts, and how it's kept readable and fast

Code: `components/AppChrome.tsx` (menu), `app/(app)/numbers/page.tsx`, `app/(app)/f/numbers/page.tsx`,
`components/NumbersParts.tsx`, `lib/relevance/numbers.ts` and `lib/freelance/numbers.ts` (Numbers), `components/Columns.tsx` and `components/Funnel.tsx` (charts), `components/Shortcuts.tsx`,
`components/PageError.tsx` and `components/PageMissing.tsx`, `components/press.tsx`,
`components/SaveForm.tsx` and `components/Problem.tsx` (what a button says when it didn't work),
`lib/draft-sql.ts` (what counts as sent, answered, an interview).

## The Numbers page

`/numbers`, `/c/numbers` and `/f/numbers` count what's in that account's or workspace's own database.
Nothing is estimated, and an empty one shows an empty page, not an example. The period is 30 days, 90
days or 12 months: whole days, today included. A country can be picked too; then only listings that
belong to it are counted.

**In all three:**

| Part | What it counts |
|---|---|
| Whom they were for | Of the listings that came in: your kind of work; of those, open to you or not saying; of those, for you; of those, a high fit |
| Why the rest was left out | By the first reason each was left out for ([matching.md](matching.md)) |
| How they're open to you | To people anywhere, to your country by name, at an office in your country, abroad with a move, doesn't say, not open to you |
| By country | The country a listing belongs to: its company's, by the company's own details; without those, the only country the listing names; "not said" when neither is known |
| What each source brings | Listings, your kind of work, for you, high fit |
| What came of what you sent | Sent, answered by a person, good answers, interviews or calls, won; and the same month by month |
| What brought good answers | What your own results show, also what isn't clear yet ([your own results](matching.md#your-own-results)) |

Listings that came before the update that began this count are included as far as they were still there;
the page says from which day the numbers are complete.

**Contractor and freelance workspaces also have:**

| Figure | What it counts |
|---|---|
| To look at now | Listings still new, without those that aren't for you (another kind of work, only for people in another country, more hours a week than you can give, and so on: [matching.md](matching.md)) |
| Sent | Letters handed over by the mail service, and applications you marked as sent by hand |
| Answered | Those of them a person answered. Automatic replies and bounces don't count |
| Won so far | Clients in the "won" stage, with the confirmed amounts per currency. Different currencies are never added up |
| From listing to client | Of the listings that came in during the period: kept, written, sent, answered, won. Each step is part of the one before |
| By source | The same per source, plus what you wrote without a listing |

**What came in** is counted when it comes in, in a small table (`arrivals`: day, source, number). The
listings themselves can't tell afterwards: unused ones are deleted after 30 days, and expired ones at
the next look. A workspace that's older than this table starts with the listings still there, and the
page says from which day on the number is complete. **Clients now** isn't about the period: it counts
the clients in each stage today, and what is quoted and still open.

The columns are in your own time zone: a day is your day, a week starts on Monday. Every chart can be
read with the arrow keys and has the same numbers as a table under it.

## The Dashboard (Regular Jobs)

The funnel counts startups, not emails. "Written to" stands apart from the steps around it: a startup
can be written to without being scored. **Sources** adds two columns for the last 30 days: how many
companies were written to because of a job from that source, and how many of those replied.

## One meaning for each number

*To review*, *approved*, *planned*, *sent*, *answered* and *interview* are written down once, in
`lib/draft-sql.ts`. Matches, the Dashboard and its sending panel, the menu, the Outbox's tabs, Replies
and Health all count with it, so they can't disagree (`tests/sending.test.ts` compares them).

- **To review** also holds emails that came back and emails that may or may not have gone out.
- **Answered** is a person's answer, found in the mailbox or marked by hand. Automatic replies,
  out-of-office notes and bounces don't count.
- **Interviews** counts companies: through an email, or marked on one of their jobs.

Times and dates are in the time zone of whoever is looking, not the server's (`tests/clocks.test.ts`).

## The Outbox

It shows 40 emails and brings the next 40 when you ask. "Select these 40" ticks what's on screen;
"Select all" then takes the whole tab. The search looks at company, person, address and subject,
letter for letter, in the tab that's open.

## Keyboard shortcuts

`?` lists them. `/` goes to the page's search. `g` and then a letter opens a page.

| Regular Jobs | | Client work | |
|---|---|---|---|
| Dashboard | `d` | Overview | `v` |
| High-fit jobs | `i` | High-fit work | `i` |
| Matches | `m` | Opportunities | `w` |
| Jobs | `j` | Companies abroad | `b` |
| All startups | `t` | Proposals or applications | `p` or `a` |
| Companies abroad | `c` | Outbox | `o` |
| Outbox | `o` | Replies | `r` |
| Replies | `r` | Clients | `c` |
| Job alerts | `a` | Numbers | `n` |
| Numbers | `n` | Automation | `m` |
| Best fit | `b` | Preferences | `l` |
| Daily searches | `y` | Job sources | `j` |
| Preferences | `p` | Profile | `f` |
| Profile | `f` | Settings | `s` |
| Guides | `g` | Health | `h` |
| Settings | `s` | | |
| Health | `h` | | |

They rest while you type, while a list or question is open, and with Ctrl, Cmd or Alt. The switch in
the list turns them off on that device (some speech and switch software types single letters).

## When a page can't be shown

A page that couldn't be made says so inside the app, with **Try again** and a code that finds the
error in the server's log. It never shows the error itself. If you had just pressed something, it asks
you to look whether that was done before you press it again. An address that isn't there, or belongs to
another workspace or account, gets one and the same answer: it doesn't tell which of the two it is.

## When a button or a form gets no answer

The line drops, or ColdDoor is updated while a page is open. The page stays as it is, what was typed
stays, a card or tick that had moved ahead goes back to what's true, and one sentence says why:

| What happened | What it says |
|---|---|
| ColdDoor turned it down | its own sentence, such as "Connect Gemini in Settings first" |
| no connection | ColdDoor couldn't be reached. Look whether you're online, then try again. |
| an update came in between | ColdDoor was updated after this page was opened. Reload the page, then try again. |
| anything else | That didn't work. Look whether it was done before you try again. |

Pressing Send twice is safe either way: an email that went out is never sent again, and one whose
answer got lost waits in To review instead of being tried again.

The rule for new code: a form uses `SaveForm` or `useAnswer`, a button uses `usePress`
(`tests/forms.test.ts` finds the ones that don't). A server function that wants the person to read its
sentence throws `Told` (`lib/told.ts`): in the finished app Next hides the text of every other error.

## Readable for everyone

Checked on every page (57, before and after signing in, all three workspaces), in light and dark, on a
desktop, a tablet and a phone, in a real browser:

- text stands out from what's really behind it by 4.5 to 1 (large text 3 to 1), measured in a picture
  of the page, so also on gradients;
- every button, field, picture and link has a name, and references between them lead somewhere;
- headings follow each other, with one main heading per page;
- what you press is at least 24 × 24 pixels, or has that much room around it;
- the keyboard reaches everything, and you can see where it is; a chart takes one stop, then arrows;
- no cut words, no words on top of other words or running out of their own box, nothing wider than the
  screen (tables scroll in their own box), no error in the browser's console.

The rules that keep it so: small grey text uses `text-muted` or `text-faint`, on dark surfaces
`text-white/65` or stronger; a colour's dark twin goes into `app/theme-dark.css`
(`tests/theme.test.ts` finds the missing ones); lists sent with a form use `components/Select.tsx`.

## Fast

Measured on 23 December 2026 on one laptop (8 cores, 8 GB, Node 22), both versions as finished builds
on the same made-up data: 12,000 jobs, 2,500 companies, 1,800 emails, 4,000 listings. The databases
answered over HTTP with 5 ms added to each question, about what Vercel's Mumbai region sees. Good for
comparing the two versions with each other; not a promise about anybody's phone or network.

**The server** (20 requests per page; middle and slowest-but-one, in milliseconds):

| Page | Before | Now | Questions to the database | Size, KB |
|---|---|---|---|---|
| Matches | 77 / 81 | 63 / 83 | 7 → 5 | 450 → 456 |
| Dashboard | 182 / 196 | 161 / 177 | 20 → 17 | 180 → 130 |
| Jobs | 53 / 54 | 56 / 58 | 4 → 4 | 277 → 283 |
| One job | 82 / 87 | 73 / 78 | 9 → 8 | 63 → 65 |
| All startups | 49 / 53 | 42 / 49 | 4 → 3 | 231 → 236 |
| One startup | 60 / 63 | 49 / 55 | 6 → 5 | 80 → 85 |
| Outbox | 164 / 177 | 99 / 109 | 8 → 7 | 2,219 → 353 |
| Replies | 69 / 74 | 82 / 89 | 7 → 8 | 50 → 56 |
| Profile | 43 / 44 | 42 / 44 | 4 → 4 | 54 → 75 |
| Settings | 87 / 95 | 73 / 82 | 9 → 8 | 145 → 168 |
| Client work: overview | 83 / 89 | 56 / 58 | 8 → 5 | 49 → 54 |
| Client work: opportunities | 81 / 119 | 62 / 68 | 7 → 4 | 222 → 214 |
| Client work: proposals | 33 / 35 | 27 / 30 | 3 → 2 | 44 → 43 |
| Client work: outbox | – | 42 / 45 | 4 | 46 |
| Client work: clients | 33 / 35 | 28 / 33 | 4 → 2 | 46 → 43 |
| Client work: numbers | – | 64 / 70 | 6 | 71 |
| Client work: profile | 26 / 27 | 42 / 45 | 2 → 4 | 50 → 53 |
| Client work: settings | 44 / 51 | 84 / 93 | 4 → 9 | 66 → 97 |

Three pages got slower because they do more: client-work Settings (mailboxes, AI plan, costs, the
extension), the client-work profile (skills with their years, answers saved from forms) and Replies.
The database questions are the cost; that's why the menu, the day's limit and what AI cost were each
put into one.

**Several people at once** (16 pages in turn, no pause): 10 people got 16.4 pages a second before and
19.6 now, the middle page in 562 ms instead of 622; nothing failed. The server used up to 222 MB,
as before (225).

**A phone** (390 pixels wide, processor slowed 4 times, a 9 Mbit/s line; 5 loads, each in a browser
process of its own: the middle one for the text, the slowest for the press):

| Page | Main text there: before | Now | A press answers: before | Now |
|---|---|---|---|---|
| Matches | 0.57 s | 0.58 s | 56 ms | 32 ms |
| Dashboard | 0.58 s | 0.56 s | 32 ms | 32 ms |
| Jobs | 0.57 s | 0.58 s | 16 ms | 24 ms |
| One job | 0.53 s | 0.52 s | under 16 ms | under 16 ms |
| Outbox | 1.34 s | 0.72 s | 200 ms | 80 ms |
| Settings | 0.60 s | 0.66 s | 24 ms | 24 ms |
| Client work: overview | 0.50 s | 0.51 s | 16 ms | under 16 ms |
| Client work: opportunities | 0.54 s | 0.62 s | under 16 ms | 32 ms |

Nothing moves while a page loads (layout shift 0 everywhere). All of it is well inside the usual
limits (2.5 s, 200 ms, 0.1). Every page brings about 19 to 32 KB more script than before: the
workspace switcher, the shortcuts, and the settings that came with them.

What keeps it so:

- A page is painted once, finished: the hint in `app/(app)/layout.tsx` stops a slow phone from
  painting the outline first and then waiting for React's 0.3 s.
- The Outbox draws 40 emails, not all, and a tick redraws one card.
- What's rarely needed (the shortcuts list, the other pages of a long list) is made when it's asked for.
- The Jobs list reads only the index `idx_jobs_list`; a new filter has to stay inside it.
