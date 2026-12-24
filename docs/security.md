# Security and privacy: who gets in, what's kept, how it's taken out

What protects an account, where the weak spots were, what's left, and how data leaves again.

Code: `lib/auth.ts` (cookies, safe addresses, form origin), `proxy.ts` (the gate), `lib/session.ts`
(who's asking, in which workspace), `lib/accounts.ts` (passwords, lockout, sessions, deletion),
`lib/google-auth.ts`, `lib/password-reset.ts`, `lib/secrets.ts` (keys), `lib/extension-keys.ts`,
`lib/cron-key.ts`, `lib/http.ts` (reading other people's pages), `lib/my-data.ts` (a copy of your
data), `next.config.ts` (headers). Tests: `tests/doors.test.ts` (every button and every address),
`tests/at-once.test.ts` (the same thing asked for twice in one moment), `tests/sign-in.test.ts`,
`tests/workspaces.test.ts`, `tests/session.test.ts`, `tests/http.test.ts`, `tests/extension-api.test.ts`.

## Signing in

- **Passwords** are scrypt hashes. After 8 wrong ones in a row the account waits 15 minutes.
- **The session** is a signed cookie (HMAC-SHA-256 with `FOUNDERLINE_SESSION_SECRET`), HttpOnly,
  for 30 days. It holds a user number, a version and an end date, nothing else. The version is checked
  against the account, so changing the password, a reset, "Sign out everywhere else" (Account), or the
  owner switching the account off ends the others at once.
- **Forms from other websites are refused.** Signing in, signing up, asking for a code, using one and
  signing out check where the browser says the form came from. Buttons inside the app are server
  actions, whose origin Next checks itself.
- **After signing in you only ever land on a page of ColdDoor.** The address asked for is read the way
  a browser reads it. Before, `/%09/another-site` slipped through after signing in with Google.
- **"Forgot password" answers the same for everyone**, and right away, whether or not there's an
  account. The code is emailed after the answer is out; it works for 15 minutes and 5 tries. If it
  couldn't be emailed, Admin says so.

### Google and an account that already has a password

"Continue with Google" joins an existing account on the spot only if Google is the authority for that
address (Gmail or Google Workspace) **and** the address of the account was proved before: by a code
sent to it, or by a Google sign-in. Otherwise somebody could sign up with your address first and wait
for you to come in through Google. Anyone else signs in with the password and connects Google on the
Account page, or uses "Forgot password", which proves the address. The first reset by email also
disconnects a Google account with a different address.

`users.email_proved_at` holds the moment. Accounts from before have none until their next proof.

## Who sees what

- Every account has a database of its own, and so has every contractor or freelance workspace.
  Requests run inside `runAs(tenant)`; without one, `db()` refuses to open anything.
- Preferences, watched companies, watch lists, news and what was learned from somebody's results are in
  that account's or workspace's own database. The directory of companies is one for everybody and holds
  nothing about a user, only what public listings say.
- Job sources are asked for everybody's job titles and countries put together, never for a person. That
  sum is kept in the accounts database, for when a workspace's database doesn't answer, without saying
  whose it is.
- A workspace can be opened only by its members. The number in an address or a cookie grants nothing:
  it's looked up among the person's own memberships each time (`tests/workspaces.test.ts`).
- A button does its work in the workspace of the page it's on, not in the one opened last.
- The extension has keys of its own, per browser, stored as SHA-256 fingerprints. They end after 90
  unused days, with a password change, or in Settings.
- The schedulers' routes want a secret, compared in constant time, and the run itself takes a lease, so
  calling one twice doesn't do the work twice.
- Admin sees names, addresses and sign-in dates. Password hashes never leave the server.
- What only the owner may do is refused on the server, whoever sends it. The buttons for this Mac's own
  schedule work only in a copy without accounts.
- **Every door is tried** (`tests/doors.test.ts`): each page, address and button without signing in;
  each button pressed by an ordinary member, on every kind of page and with the owner's numbers in it.
  Nothing of anybody else's may change or show. A new button is in the test by itself.
- An error's own text never reaches the browser, only sentences written for the person (`lib/told.ts`).

### Limits hold when everything arrives at once

The last free seat, three workspaces per person, 8 wrong passwords, 5 tries at a code, one code a
minute, what the AI may cost: each is counted and decided in one step in the database, not read first
and counted afterwards. Twenty wrong passwords in the same moment lock the account like eight in a row.

## Keys you connect

Encrypted with AES-256-GCM, each with its own random number and bound to the account or workspace it
belongs to: copied into another database, it can't be opened. The pages get the last four characters
at most.

**A second lock (optional).** The key that opens them is derived from the database credentials. Set
`COLDDOOR_KEY_SECRET` (32 characters or more) and what's saved from then on also needs that secret, so
a leaked database token alone opens nothing. Rules:

1. Put the **same** value in Vercel (Production) and in the GitHub repository's secrets. If one of the
   two misses it, that one reports the key as unreadable: nothing is lost, and nothing is overwritten.
2. Keys saved earlier keep working. Save a key again to give it the second lock.
3. Keep a copy somewhere safe. Without it, keys saved with it have to be connected again.

To revoke a key: Disconnect in Settings deletes it here; delete it at the provider too.

## Reading other people's pages

Job posts, company sites, alert emails and search results are written by strangers.

- Everything goes through `lib/http.ts`: http and https only, no logins in addresses, no private,
  local or cloud-internal addresses, checked again at every redirect; at most 5 redirects, a time limit
  and a size limit. Sites whose terms keep programs out are never opened.
- Text is shown as text. HTML is reduced to plain text first, links must be http(s), and nothing in a
  post or an email is followed as an instruction: the AI gets it marked as somebody else's text, and
  what comes back is checked against your profile (docs/ai.md).
- Uploaded PDFs: 4 MB at most on the live site (Vercel refuses larger requests; 10 MB elsewhere), must
  start like a PDF, and are read up to 40 pages. One that's damaged, locked with a password or only
  pictures is refused with a sentence that says so, and the resume from before stays.
- In a CSV, a cell that starts like a formula gets an apostrophe, so a spreadsheet shows it as text.

**What's left:** the address check and the request ask for the address separately. A name server that
answers differently within that moment could point a request at an internal address. What it could
reach there is little (Vercel's functions and GitHub's machines have no internal service of ours), and
the answer is only ever kept as text of a job post. Closing it needs a connection library of our own.

## What the browser is told

Every page: a Content-Security-Policy (scripts, images, connections and forms only from ColdDoor
itself; no plug-ins; no showing it inside another site), `nosniff`, `Referrer-Policy`, a closed
`Permissions-Policy`, and `noindex` (vercel.json). Next needs one inline script per page, so
`'unsafe-inline'` stays for scripts; a nonce would make every page uncacheable for little gain while
no page prints foreign HTML. Personal answers (`/api/export`, `/api/resume…`, `/api/runs`) are
`private, no-store`.

## How long things are kept

| What | How long |
|---|---|
| Profile, emails, proposals, clients, submitted forms | until you delete them, or the account goes |
| Previews of answers in client work | 180 days, or 30, 90 or 365 (Settings) |
| Answers of the AI kept for reuse | 30 days |
| The log of AI calls (counts and cost, no text) | 120 days |
| The log of runs | the latest 400 |
| Answers you typed on forms and asked to remember | the latest 300; each can be deleted |
| Listings you did nothing with | tidied as they close and age |
| What your AI read in an unclear listing | with the listing, until it changes |
| News of companies you watch | 120 days once seen |
| What changed at companies, in the directory | 180 days |
| A password code | 15 minutes, as a fingerprint |

The run logs on GitHub are public. They name accounts by number and hold counts, never addresses,
names, search words or keys.

## Taking a copy, disconnecting, deleting

- **A copy:** Account, "Take a copy": one JSON file per workspace with everything of yours in it. Keys
  are left out (whoever finds the file could use them), and so are the PDFs, which open from Profile.
  Job lists also save as CSV.
- **Disconnecting:** each connection has its own Disconnect in Settings. Reading a mailbox for client
  work also has a button that deletes every preview, and switching it off stops it at once.
- **A workspace:** closing one hides it and stops its automation. Its database stays until the account
  is deleted.
- **An account:** the owner deletes it in Admin and confirms. That closes it first, then deletes
  its databases, those of the workspaces it owns, its keys, sessions, codes and list entries.
  It can't be undone. If the database service stops half-way, the account stays listed, switched off,
  and Delete can be pressed again.

Turso keeps its own short backups, which run out by themselves.

## Checked on 23 December 2026

- `npm audit`: nothing known. Next.js is at 16.5.3 because of December's advisories.
- A scan of everything that's new on this branch, for keys, addresses and names: nothing.
- Nothing here was tried on the live service. The findings above are fixed on the branch and are live
  only after a release.
