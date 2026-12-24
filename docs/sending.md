# Sending: what limits it, and what happens to each email

The job search comes first; contractor and freelance letters are under [Client work](#client-work),
and what stops everything under [The three stops](#the-three-stops).

Code: `lib/mailer.ts` (planning, limits), `lib/send-state.ts` (one hand-over per email, unknown
outcomes), `lib/gas.ts` + `lib/gas-script.ts` (Google's own sender), `lib/capacity.ts` (the numbers
in Settings), `lib/repeat-guard.ts` (nobody gets two), `lib/email-check.ts` (is the address usable),
`lib/delivery.ts` (bounces), `lib/gmail-limit.ts` (Gmail's own limit).

## Why about 50 a day

Measured on a week of real runs (16–22 December 2026, 163 autopilot runs). On an ordinary weekday
30 new emails were written plus 22 to 24 follow-ups, and that is what went out. The 100 cap was
never reached.

| What could limit a day | What it did that week |
| --- | --- |
| New emails a day (`auto_drafts_per_day`, 30) | **The limit on normal weekdays.** Used up by the first run of the day; every later run said "already written" |
| The AI's free quota | Refused almost everything on two days |
| Companies ready for a first email | Ran out on three days: a role from the last weeks, a trusted address, nobody written to there yet. Since then the role also has to be for you, so this ends more days than before |
| Weekends | Next to nothing goes out to places whose working days are known |
| 100 in any 24 hours | Never reached |
| Google's sender (up to 4 emails every 10 minutes) | Never the limit: 24 an hour |
| Bounces | None reported that week |

Each new email can lead to one follow-up, and both count in the 100. With `n` new emails a day and a
share `f` of them followed up later, about `n × (1 + f)` go out. To fill a cap: `n = cap ÷ (1 + f)`.
With f around 0.8 that is about 55 new emails a day for 100.

Settings → "What decides how many go out a day" makes the same sum from the account's own last two
weeks and names the step that ends the day. It never changes a setting by itself, and never suggests
more than twice today's number at once.

Things that don't raise the number: a paid AI plan (it writes when the free one is used up; how many
may be sent stays the same), a higher daily limit while the number of new emails stays the same, and
a second Gmail to get around the first one's limit, which ColdDoor doesn't support on purpose.

## Limits, and who sets them

| Limit | Value | Set by |
| --- | --- | --- |
| Any 24 hours from one Gmail | 100 | ColdDoor, always. It's what Apps Script lets a personal account send (1,500 for Google Workspace) |
| Gmail itself | over 500 a day and Google blocks sending for up to 24 hours (Workspace: 2,000) | Google |
| Brevo's free plan | 300 a day | Brevo |
| A new sender | Gmail 20 a day, 10 more each day; Brevo 30, 30 more each day | ColdDoor, `warmup` |
| New emails a day | 30 | you |
| Working hours, weekdays | 9 to 17 where the reader is, when the company or role says where that is | you |

After Gmail says its limit is reached, nothing is tried from that Gmail for 24 hours.

## The states of an email

| State | Means |
| --- | --- |
| To review | Written, waiting for you |
| Approved | May go. Bound to the address it was approved for: if another Gmail is connected later, it comes back to you |
| Scheduled | Has a time. With Brevo it's already at Brevo; with Gmail it's sent at that time |
| Sending | Handed over a moment ago, no answer yet |
| Not sure it went out | The connection broke, or the answer never came. **Never sent again by itself** |
| Sent | Gmail or Brevo accepted it, or it's in your Sent mail |
| Failed | Refused, bounced, or certainly never left |

"Sent" means accepted for delivery. It isn't "delivered" (a bounce can still come back, usually
within a day), and ColdDoor doesn't know whether anyone read it: there are no tracking pixels.

### When the answer never comes

1. Before an email is handed over it gets its own Message-ID (or Brevo batch id), written down first,
   together with a claim that only one run can hold.
2. A clear "no" (a 4xx or 5xx answer) or a server that was never reached: certain that nothing left.
3. Anything else, such as a line that drops after the message was handed over: not sure.
4. The next look asks Sent mail for that Message-ID, then for that address since that minute. For
   Brevo it asks Brevo's own records.
5. Found: Sent. Not there after 10 minutes: Failed, and you can approve it again. Can't be asked: it
   stays "Not sure", with the buttons **It went out** and **It didn't go out**.

A run that dies with an email in hand is treated the same way after 15 minutes. Two unanswered
hand-overs in a row stop the run, so an outage can't leave a whole day's emails unsure. If Brevo
refuses because of the account (key, credits, too many calls), the emails keep their approval.

## What pauses sending

- Bounces in the last 7 days. Brevo: 3, or more than 8% once 10 went out. Your Gmail: 3 that are also
  more than 5%, or more than 8% once 10 went out. Switching automation back on starts the count anew.
- Gmail's own limit notice: 24 hours.
- You: Pause on the autopilot card. Nothing new is written or planned. What was planned before still goes at
  its time, and every run still looks whether it should ([below](#which-roles-it-writes-about-by-itself));
  *take back* on the card stops those too.

## Which roles it writes about by itself

Only about a role that's *for you* by your preferences ([matching.md](matching.md)), or one to check
first that you saved, so you looked at it. That's asked three times: when a company is picked, when its
email is approved, and just before it leaves. Whatever fails waits for you, with the reason; a role that
hasn't been compared with your preferences yet waits until it is.

The last look (`lib/freshness.ts`, `lastLook` in `lib/mailer.ts`) goes by whose yes an email has, which is
written down with it:

| Approved by | Comes back to *To review* when |
| --- | --- |
| ColdDoor | its role closed, is too old, isn't for you, or is now one to check first; or it names no role and what the company lists no longer shows that it hires you |
| you | its role closed, is too old, or isn't for you by your preferences. Approve it again and it goes: you looked |
| nobody knows (approved before that was written down) | as if ColdDoor had |

It happens on every run, also while the autopilot is paused or no AI is connected, and wherever the email
waits: here, at Google (told at once) or at Brevo (asked to give it back; if Brevo can't, it stays *Scheduled*,
because it will go out). One that Google sends within 15 minutes is left alone.

A company that just raised money and lists no role at all may be written to as before, but its email
waits for your OK, because nothing says whom it hires. A company whose every open role isn't for you
isn't written to, however fresh its money is.

The switch *Also write by itself when a listing doesn't say who may apply* in Preferences lets two kinds
go without your look: a remote role that names no place at all, and that company without a role. A role
that names a town elsewhere, or says it's closed to you, never goes by it.

So on some days fewer companies are ready than new emails are allowed. What you write yourself, to
anybody, is up to you.

## Which addresses are used

An address found on a public page or confirmed by its mail server can be used automatically. A
pattern guess is never sent automatically unless you allow it. A domain that takes email isn't proof
that the person's address exists, so that check only rules addresses out. If a mail server doesn't
answer, the email is tried again for two days and then waits for you.

## Google's own sender (Apps Script)

ColdDoor hands the next three days of emails to a small script in your Google account, which sends
each one at its time. Version 2 looks in Sent mail right before each email.

To move from version 1 to 2 without losing or repeating anything:

1. Settings → Your Gmail → **Sync with Google now**, and wait for "last in step: just now".
2. **Show the setup script**, then **Copy script**.
3. Open the same project at script.google.com, select everything in the editor, paste, save.
4. **Deploy → Manage deployments → pencil → Version: New version → Deploy.** Keep the same
   deployment: a new one gets another address and the old one would go on with its own queue.
5. Back in ColdDoor, **Sync with Google now** again. The notice about the old version goes away.

The queue lives in the script's own storage and stays through the update. Don't create a second
project next to the old one: two projects would hold two queues.

## Client work

Code, all in `lib/freelance/`: `channel.ts` (where a letter goes), `outbox.ts` (approve, plan, send,
settle), `sends.ts` (one row per approval), `mailbox.ts` (which address), `automation.ts` (working by
itself), `outbox-list.ts` (the Outbox page). Shared with the job search: `lib/mailbox-ledger.ts`.

### Where a letter goes

| The listing says | What ColdDoor does |
| --- | --- |
| "Send your application to work@…", in its own words | By email, to that address |
| An address, without asking for applications there | You see the address; whether to use it is yours to say |
| An application form or a careers page | Prepares the text. You open the page and submit it |
| Upwork, Freelancer and other marketplaces | Prepares the text. Bids, credits and terms are always yours |
| Nothing usable | Prepares the text and opens the listing |

Opening a page is never counted as having applied. "Sent by you" means you said so; "Submitted,
confirmed" means you said they confirmed it.

### What an approval holds on to

Pressing **Send now** or **Send at a good time** writes down an exact copy: from which address, the
name shown, where answers go, to whom, subject, text, and the PDF (by its fingerprint). That copy is
what goes, once. If something it relies on changes before its time, it comes back to Drafts with the
reason: another address was chosen, the PDF was replaced, the listing was taken down, the
person was written to meanwhile, or it waited more than four days.

| State | Means |
| --- | --- |
| Planned | Approved, with a time. **Take it back** works until it leaves |
| Being sent | Handed to Gmail a moment ago |
| Sent | Gmail accepted it |
| Sent, confirmed | Its copy is in Sent mail |
| Not sure it went out | The line broke before Gmail answered. Never sent again by itself; Sent mail or you settle it |
| Didn't go out | Refused, or certainly never left |
| Came back | The address doesn't take email; it isn't written to again |
| Sent by you / Submitted, confirmed | You sent it / they confirmed it |
| Trial run | It would have gone. Nothing was sent |

Planned letters leave with the first scheduled run after their time (about every 20 minutes), not
from Google's script. The time is within 9 to 17 on a weekday where the client is when the listing
says where that is; otherwise in your own day. The editor and the Outbox say which of the two it was.

### One mailbox, one count

A workspace sends from the address you pick for it, and from no other: your personal Gmail (the one
connected in Regular Jobs, only if you choose it, and only you can) or an address of its own. If the
same Gmail serves the job search and one or more workspaces, they share

- the 100 in any 24 hours, planned emails included,
- the 24-hour pause after Gmail's own limit notice,
- the rule that nobody gets a second first email, and
- bounces.

For that, the accounts database keeps one line per email: a keyed fingerprint of the mailbox and of
the recipient, the time and the state. No address, name, subject or workspace can be read from it. A
workspace is told "me@… has written to them before", never which workspace did.

### Working by itself

**Automation** in each workspace's menu. Off until its owner switches it on, for that workspace only.

| Setting | Does |
| --- | --- |
| Off | Nothing by itself |
| Write drafts | Writes for the best new matches; you do the rest |
| Write, check, and wait for my OK | Runs every check too, and lists the ones that are ready |
| Trial run | Everything sending by itself would do, except send. The Outbox shows to whom and when |
| Send by itself | Needs one more yes, for that one address. Another address needs a new yes |

It starts at 5 written and 5 sent a day (20 is the most), matches of 60 or more, posted in the last
72 hours, 9 to 17, weekdays. It writes only what could go by itself, and these always wait for you:
an address that isn't given for applications, a form or marketplace, a match or kind of work it isn't
sure about, pay or terms that look wrong, a request for something your profile doesn't have, a note
or test planted for applicants, figures that are in neither your profile nor the post, a very short
text, an address whose mail server refuses it. It never writes follow-ups.

When the AI's free quota is used up it rests for three hours and says so; what's planned still goes.

### The three stops

| Stop | Where | Stops |
| --- | --- | --- |
| Take it back | The letter | That one |
| Stop everything here | Automation | Writing and sending by itself in that workspace. What's planned waits. A run at work hears it within seconds |
| Emergency stop | Admin, the owner only | All automatic writing, planning and sending in every account and workspace, the job search's autopilot included. Emails already waiting at Google or Brevo are taken back |

After any of them you can still write and send single letters by hand. Finding listings and reading
replies go on.

## Business addresses (contractor and freelance pages)

For a domain of your own, mailbox providers look for these DNS records before they trust an email.
Your email provider shows the exact values.

- **SPF**: one TXT record on the domain that lists who may send for it. Only one is allowed; add
  providers to the existing one.
- **DKIM**: the provider's signing key, then "start authentication" in its admin page. For Google
  Workspace: Admin console → Apps → Gmail → Authenticate email.
- **DMARC**: a TXT record at `_dmarc`, starting with `v=DMARC1; p=none; rua=mailto:…`, tightened once
  the reports look right.

Google asks every sender for SPF or DKIM, and asks those who send more than 5,000 a day to Gmail for
all three plus one-click unsubscribe. A plain @gmail.com address needs none of this: Google signs it.

## Checks

`npm test` runs `tests/sending.test.ts` against stand-ins for a mail server, a mailbox, Google's
script and Brevo: lines that drop before and after the message was taken, answers that never come,
outages, two runs at once, a changed sender, bounces, and the sums above. `tests/work-sending.test.ts`
does the same for client work: exact copies, one email per approval, the shared mailbox, what waits
for you and why, trial runs, consent per address, and all three stops, also half-way through a run.
Nothing in the tests can reach a real mail server (`tests/guard.mjs`).
