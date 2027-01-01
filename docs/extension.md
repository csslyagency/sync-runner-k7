# Apply Helper: what the browser extension does by itself, and what waits for you

The extension fills job applications in your own browser with your ColdDoor details. Version 1.6.0
works for all three kinds of workspace, says where each answer came from, and counts an application
only when the site has confirmed it.

Code, in the browser: `extension/background.js` (the worker: the list, Submit, what's told to
ColdDoor), `extension/shared.js` (one fill from start to finish), `extension/form.js` (reads and fills
a page), `extension/panel.js` (the box in the page), `extension/popup.*`, `extension/options.*`,
`extension/states.js` (what may follow what), `extension/received.js` (the words that count as "it
arrived"), `extension/watch.js` (notices when you send a form on the page yourself),
`extension/sites.js` (the rule for each site).

Code, on the server: `app/api/ext/[op]/route.ts`, `lib/extension-keys.ts` and
`lib/extension-permissions.ts` (connecting), `lib/extension-desk.ts`, `lib/extension.ts` and
`lib/freelance/extension.ts` (which details a workspace gives), `lib/form-answers.ts` and
`lib/form-rules.ts` (answers), `lib/experience.ts`, `lib/skills.ts` and `lib/skill-facts.ts` (years),
`lib/saved-answers.ts`, `lib/apply-attempts.ts` (each press of Submit).

What each site's terms leave room for is in [extension-sites.md](extension-sites.md).

## Connecting

- You connect in Settings, "Browser extension": tick the workspaces it may use and what it may do.
  ColdDoor gives the extension a code that works once, for ten minutes, and the extension swaps it for
  a key of its own.
- ColdDoor keeps only a fingerprint of the key. The key is swapped for a new one every week, and ends
  after 90 days without use. Five browsers at most; the one used longest ago makes room.
- Every call names its workspace, and the server checks both the workspace and the permission each
  time. A workspace that was archived, or taken off the list, stops working at once.
- Changing your password, blocking an account and deleting it end every connection.
- If the page is signed in as somebody else than the extension, it does nothing and says so.
- AI keys never leave ColdDoor. The extension has none.

| Permission | What it's for |
| --- | --- |
| Fill forms | Always on |
| Attach your résumé | The PDF that fits the job, or the workspace's own file |
| Have answers written | Uses your own AI key, inside ColdDoor |
| Press Submit | When you press it, or for your list if you switched that on |
| Remember | Keeps answers you typed, and marks jobs applied |

In the browser it asks for the hosted form services named in the manifest. A company's own careers
site needs your permission, given once in the extension's settings.

## Where an answer comes from

In this order. The first one that has something wins:

1. **Your profile**: name, contact details, links, address, employers, schools.
2. **A sum of your dates**, for "how many years of…" (next section).
3. **What you answered before**, when it's the same question and your profile hasn't changed since. If
   it has changed, or the answer was about another company, it's offered and not filled in.
4. **The AI**, for the rest, all in one call. It gets the questions, the facts they need, and nothing
   else. Each answer has to name the facts it rests on. A number, skill or link that isn't among them,
   a pay figure you never gave, or a choice the form doesn't have, is not filled in as an answer.

Under the job you see each answer, where it's from and why.

### Years of experience

The sum is ColdDoor's, never the AI's. It takes the roles on your résumé that name the skill, joins
those that overlap, and counts the months. 24 months and 6 more are 2.5 years. A field that only takes
whole numbers gets 2, and a list of ranges gets the one it falls in: nothing is rounded up.

- Java isn't JavaScript, and React.js, ReactJS and React are one skill.
- A skill that's on your résumé without dates gets no number. You're asked once, and your word goes
  before the résumé from then on (Profile, "Skills").
- A skill nothing of yours mentions is offered as 0, for you to check.
- "Professional" leaves personal projects out.
- What you said yourself is asked again after 180 days.

### What only you can say

The right to work and visas, legal and disciplinary matters, who referred you, and whether you've
worked or applied there before. The field stays empty until you answer. If you've said it before in
your own words, that is offered, and still waits for your yes. If you haven't, the AI isn't even asked.

Gender, disability, religion and the like never go to the AI, and never into the record of what was
sent. An ID or bank number is never filled in. Consent boxes are never ticked for you, unless you
switched on "Choose everything for me" on the Dashboard: then the boxes about privacy and your data for
this application are ticked and "prefer not to say" is picked. An agreement that gives rights away
still waits for you.

### When it isn't sure

A guess goes into the field with an amber edge, and shows up as an open question in the box, the popup
and the list. It stays a guess however often the page is read again, until you say yes or change it.
Clear it, and the field is emptied.

## What happens to an application

| State | Meaning | What can follow |
| --- | --- | --- |
| waiting, opening, filling | It's being worked on | |
| needs you | Something required is open | Answer it |
| ready | Everything is in | Submit |
| submitting | Submit was pressed. This was written down first | |
| submitted | The site said so in its own words, or you did | |
| not sure | Submit was pressed and nobody knows | You say whether it arrived |
| blocked, failed, closed | It stopped before Submit | It can start again |

**What counts as arrived**: a sentence like "we've received your application", which wasn't on the page
before Submit. ColdDoor's server checks the words again. An address like /thanks, a form that went
away, a new page or silence don't count, and neither does "thanks for your interest".

**Not sure** means it's never pressed again by itself. The Dashboard and the job's page ask "Did it
arrive?". If it didn't, it can be sent again. What was filled in, the site, the file and what the page
showed are kept with it.

**Interruptions.** The browser may stop the extension at any time. So the press is written down, here
and in ColdDoor, before it happens. If it stops right after that, the application is "not sure". If it
stops while filling, the form is filled again, once. After a restart of the browser the list is still
there. When ColdDoor can't be reached, nothing is pressed.

## Submitting by itself

Off until you switch it on in Settings. Even then, a form waits for you when:

- the site's terms don't clearly leave room for it, or nobody has read them;
- it has a CAPTCHA or wants you to sign in;
- something required is empty, or your résumé didn't go in;
- it asks something only you can say, even if the field may stay empty;
- ColdDoor isn't sure of an answer, required or not;
- the AI couldn't be reached and questions stand open;
- it asks for an ID or bank number;
- it has further steps (the last one can be sent);
- the form opened on another page and may be for another job;
- Submit was pressed for this job before and nobody knows whether it arrived.

CAPTCHAs are never solved, passed on or got around.

**Every day**: from the hour you set, once a day, for the job search only. It runs while your browser is
open. A closed browser fills nothing.

## Forms with steps

"Next step" fills the next one, and answers from all steps are kept together. In the extension's
settings you can let your list go on by itself. It stops at the first thing that needs you, after
twelve steps, or when a form leads back to a step it has been on.

## Tailored resumes (1.4.1)

Where "Tailor my resume by itself" is on (Settings, AI), the file attached is the one made for that job, the
same one its email would carry. ColdDoor says which job a file is for, and the extension attaches it only when
that is the job on the page. Without one it attaches nothing and tells you why, or your own resume if you
chose that. The extension never holds your Claude key.

## What changed in 1.5.0

- **One upload.** A file name the site shortens ("Asha_Iyer...pdf") or shows in a box you can't type in is
  recognized, so the file isn't sent again. Before, it could go up five times, and a site that reads each
  copy (Keka) then showed one "Skill already added" pop-up for every skill.
- **Pop-ups.** While a form is being filled or submitted, the page's own `alert`, `confirm` and `prompt` are
  written down instead of shown, and given back right after. "Are you sure?" is answered with no and comes to
  you. What a pop-up said stands in the job's log when it matters.
- **One fill at a time** on a page. A second one waits and finds the work done.
- **Finished pages close** once the site has said the application arrived. Only pages the extension opened,
  only while they're still on that site, and after five seconds when you're looking at them. Switch it off in
  the extension's settings.
- **Pause, Resume, Skip, Stop.** Stop also ends a form that's being filled. A page that doesn't open or stops
  answering is tried once more after two minutes, then left; the rest of the list goes on.
- **After a restart** of the browser, jobs that were still in line go on for up to 12 hours. Whatever may have
  been sent is never sent again.
- **More fields**: birth date (one box in any format, a date picker, or three lists), gender, current and
  permanent address, state, PIN code, and a block for each school and job from your resume data. A month,
  day or subject that isn't written down is left for you.
- **Up to 60 jobs** in one go. It was 25, so a day's list of 40 was cut short.

Your birth date, gender and addresses come from Profile, "Personal details some forms insist on". They are
never given to an AI.

## What changed in 1.6.0

- **Which tab belongs to which application** is written down on disk (`extension/tabs.js`): the job, the workspace,
  the ColdDoor page it was started from, and the sites it has been on. It used to live in memory, so an update of the
  extension forgot it and the tabs stayed open.
- **When a tab closes.** Only after the application is confirmed and recorded: the site said so in its own words, or
  you said so (in the page's box, with "It arrived", or with "Mark applied" in ColdDoor, which the extension now
  hears). In front of you it waits five seconds, and then ColdDoor's page comes back to the front. If the browser
  stops the extension in those seconds, the next start closes it.
- **When it stays.** A CAPTCHA, a sign-in, an open question, an error, no clear answer; a tab you opened yourself; one
  that has gone to another site since; one whose address the browser doesn't show the extension (a site you haven't
  allowed). "Close a page once its application is confirmed" in its settings switches closing off.
- **Apply that opens a tab of its own**: the form there is filled, and both tabs close at the end. A page you open
  from there to read (a privacy policy) stays.
- **A form only you could fill**: when the site then says thank you on the same opening's pages, it counts.
- **Sign-up and sign-in pages are never filled.** Himalayas shows its applications only to members, so its jobs say
  "Sign in there first" and the tab stays for you. Sign in once in that browser, then fill again.
- **A last step with nothing but the resume** can be submitted. Before, it ended as "not sure it arrived" although
  nothing had been pressed.

## Updating to 1.6.0

1. ColdDoor, Settings, "Browser extension": download it and unzip it.
2. Put the new `colddoor-extension` folder in the place of the old one.
3. Open `chrome://extensions` (in Brave `brave://extensions`) and press the round arrow on ColdDoor's
   card. Not there yet? Switch on Developer mode, press "Load unpacked" and choose the folder.
4. Reload the career pages you have open.
5. Your old connection keeps working for the job search. To use it for client work, connect again in
   Settings and tick those workspaces.

Until you do this, the older version keeps working as it did. Version 1.3.0 still fills forms and still submits when you press the button, but it no
longer submits by itself: it can't tell ColdDoor which site it's on, so the site's rule can't be checked.

To make the file: `npm run pack-extension` writes `public/colddoor-extension.zip`.

## What changed since 1.3.0

New:

- Workspaces, permissions, and codes that work once.
- Answers with their source; years from dates; skills you can correct on your profile.
- Each press of Submit has a record of its own, apart from "applied".
- Forms with steps, a list that survives a restart, a box that page scripts can't read or press.
- A rule for each site, from its terms.

Wrong in 1.3.0, and put right:

| What happened | Now |
| --- | --- |
| An address like /thanks, or "thank you for your interest", counted as sent | Only the site's words about your application count |
| An unclear press was never told to ColdDoor | It's kept, and you're asked |
| Years were rounded up, and the total came from an AI's reading of the résumé | Counted from dates, never rounded up |
| An answer about one company was used at the next | It's only offered there |
| Letters and answers stayed the same after your profile changed | They're written again |
| A guess could be sent by itself when the question was optional, or drawn as buttons with the star only in the site's styles | Any guess waits |
| The most likely answer to right-to-work and legal questions was put into the page | Left empty until you've said it |
| Changing a guess to a group's first choice did nothing on the page; ticks you took away stayed; an answer you cleared stayed | The page gets exactly what you chose |
| The record of what was sent left out what you typed | It's in there, except personal questions |
| The list was lost when the browser restarted | It's kept |
| A company's site you hadn't allowed was reported as "didn't open" | It says what to allow |
| "Max. 2 KB" and "10MB max" weren't read as limits | They are |

## How it's tested

- `tests/experience.test.ts`, `tests/extension-rules.test.ts`: the sums and the rules alone.
- `tests/extension-api.test.ts`: the API with made-up accounts and a stand-in for the AI.
- `tests/extension-worker.test.ts`: the real worker against the real API, in a stand-in browser. It's
  stopped halfway, cut off, pressed twice and restarted there.
- Outside this repository, because they need an installed Chrome or Brave: the form reader on made-up career
  pages, and the whole extension with the whole app. The pages are built to look like the usual
  hosting services and live on this computer only.

No real application was sent, and no employer's form was opened, to test any of this. How it behaves
on real career sites is yours to see first: start with Submit in your own hands.
