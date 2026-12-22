# Sending: what limits it, and what happens to each email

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
| Companies ready for a first email | Ran out on three days: a role from the last weeks, a trusted address, nobody written to there yet |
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
- You: Pause on the autopilot card.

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
outages, two runs at once, a changed sender, bounces, and the sums above. Nothing in the tests can
reach a real mail server (`tests/guard.mjs`).
