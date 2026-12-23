# Replies: what comes back, and what it changes

Regular Jobs has had its Replies page for a while. Contractor and Freelance each have their own now,
with their own permission, their own answers and their own numbers.

Code: `lib/freelance/reply-settings.ts` (which mailbox may be read, how far it got),
`lib/freelance/reply-reader.ts` (looking in Gmail), `lib/freelance/reply-rules.ts` (which letter an
email answers, and what kind of answer it is), `lib/freelance/replies.ts` (what's kept, what you can
do with it, the numbers), `lib/freelance/timeline.ts` (a client's story),
`components/WorkReplies.tsx` and `components/ReadingForms.tsx` (the pages). The job search:
`lib/gmail.ts`, `lib/replies.ts`. Shared: `lib/gmail-imap.ts`, `lib/reply-headers.ts`.

## Permission comes first

- **Off until someone allows it**, per workspace and per address. Signing in with Google never gave
  it, and neither does sending from that address.
- Only you can allow your own Gmail. Another member of the workspace sees whose Gmail is read, not a
  switch for it.
- It's bound to that address. If another one is connected later, the new one isn't read, the old
  permission shows what's wrong, and no mailbox ever stands in for another.
- Blocked (work) addresses are never read.
- **Only Gmail and Google Workspace mailboxes can be read.** For anything else the page says which
  address the answers go to, and an answer can be written down by hand.

## What is read

Read-only, over IMAP with the app password that's already there. In each allowed mailbox:

1. The copy of each letter in Sent mail, once, for Gmail's number of its conversation. A letter you
   sent yourself is found this way too.
2. Headers of messages from the people and companies those letters went to, of the letters' own
   conversations, and of Gmail's own notices about mail that came back.
3. The text only of messages that certainly answer a letter, at most 120 a look. When it isn't
   certain, the text stays unread until you say which letter it's about.

Nothing is marked as read, moved or deleted. Letters are watched for 90 days.

It goes on where it stopped: only messages with a higher number (UID) than the last look are
searched. When Gmail starts its numbers over (another UIDVALIDITY), or the mailbox was connected
anew, it looks back to the day each letter was sent, and what was already taken isn't taken twice.

| When | How often |
| --- | --- |
| Something was sent in the last 14 days | about every 30 minutes, with the scheduled run |
| The newest letter is older than that | every 3 hours |
| Gmail refused or didn't answer | after 2 hours; every 12 once that has gone on for 3 days |
| Nothing was sent in the last 90 days | not at all |
| "Check now" on the page | at once |

The workspace's own stop doesn't end this, because it sends nothing. The owner's emergency stop does,
and the page says so; Check now still works.

## Which letter it answers

In this order, and the first that holds decides:

1. It names the letter: its In-Reply-To or References hold the letter's Message-ID.
2. It's in the same Gmail conversation.
3. It comes from the address you wrote to, and nothing says it's about something else.
4. It comes from the same company (never a free mail address) with the same subject.

What else comes from the people you wrote to, or from their company without a clear subject, is **to
sort**: you pick the letter, or remove it. A removed one leaves only a fingerprint, so it isn't taken
in again. What nobody sorted is let go after 45 days. Newsletters, and a colleague's answer to some
other email, are left alone.

One mailbox can serve the job search and several workspaces. Each only takes answers to its own
letters: the shared record of what went out of a mailbox (`mailbox_sends`) holds a keyed fingerprint
of every client-work letter's Message-ID, and no address, name or subject. If somebody was written to
from two places and their email names neither letter, it goes to "to sort", never to a guess.

Your own emails are never answers, whatever address they show: Gmail keeps them under Sent. Written in
the same conversation, they mark what they answered as answered.

## What kind of answer

`meeting`, `accepted`, `interested`, `info`, `pricing`, `negotiation`, `declined`, `auto`, `ooo`,
`other`. Contractor pages say Interview, Offer, Rejection. Rules sort them; you can change any, and
your choice stays.

**AI sorting is off** until switched on under Settings → Looking for answers. Then it sees only the
answers the rules left unsorted, at most 10 a look, with the workspace's own key and within its
limits, and without email addresses, phone numbers and links. What the text says is treated as
material to sort, never as an instruction (`docs/ai.md`).

Automatic answers and out-of-office notes are kept and shown, but they aren't answers from a person:
they count nowhere, and move nothing. An automatic "no" is a no.

## What it changes, and what it doesn't

- The first answer from a person moves the client's card to **Client replied**, if it wasn't that far
  yet. Never back, and never from Won, Lost or Archived.
- A meeting, a negotiation or a no is only **offered** as a button. A sentence that reads like a
  meeting isn't a meeting, and nothing is ever marked won, or given a value, by itself.
- Put right by you: if the email wasn't their answer after all, the card goes back to where it was,
  and the client's timeline says why. Every move is on that timeline.
- An answer proves that a letter went out, so one that was "not sure" becomes sent.
- An address that takes no email: the letter is "Came back", and nobody is written to there again. A
  notice that delivery is only delayed changes nothing.
- No answer is ever written or sent by ColdDoor, and there are no automatic follow-ups in client work.

## The numbers

Per workspace, for 30 days, 90 days or everything, by the day the letter went:

| Number | Counts |
| --- | --- |
| Sent | Letters that went out: seen in Sent mail, accepted by Gmail, or sent by you, each shown apart |
| Answered by a person | Letters with at least one answer from a person, out of "Sent". Ten emails in one conversation are one |
| Meeting, positive, said no | Letters with an answer of that kind |
| Came back, didn't go out, not sure | Not part of "Sent" |
| Planned | On their way now, whatever the period |

"Sent" is Gmail's word for it, or yours. Nobody can confirm that an email reached the inbox, and
opens aren't tracked, so neither is shown.

## What's kept, and deleting it

Kept: who wrote, the subject, the date, the kind, and a preview of at most 1,200 characters without
the quoted letter below it. Links and pictures in it are plain text. Everyone in the workspace sees
it.

- Previews are deleted after 180 days, or 30, 90 or 365 as you choose. "Delete every preview now" does
  it at once. Who answered and what kind of answer it was stays: the numbers are made of that.
- "Stop looking here" ends the reading. "Stop and delete what was found" also deletes every answer
  from that mailbox. Clients' cards stay as they are, and so do the emails in your mailbox.

## The job search

Its reading is older and stays as it was: read-only, the same Gmail it sends from, with every run.
New on 23 December 2026:

- Gmail's "delayed, will try again" notices aren't taken for bounces any more. Before, a good address
  could be blocked by one.
- A rejection sent by a machine counts as a rejection, so its follow-up doesn't go out.
- An email you sent from another address of yours isn't taken for a reply.
- Answers to client work from the same mailbox are left to that workspace.
- The page can be searched by where the job was listed, and by when the answer came.

## Tests

`tests/work-replies.test.ts`: 33 tests on a stand-in mailbox with Gmail's conversations, labels and
numbers, including hostile text, a mailbox that refuses, numbers that start over, one mailbox for
three workspaces, and every button's answer. Not tried yet: a real Gmail. That needs an owner to allow
one after the release.
