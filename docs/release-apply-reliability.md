# Reliable applying, and one honest count of emails (30 December 2026)

Branch `feat/apply-reliability`. No database change. Extension 1.5.0.

## Causes and fixes

| What was seen | Cause | Fix |
|---|---|---|
| Endless OK pop-ups | The file was uploaded up to five times; Keka reads each copy and alerts once per skill it has already | One upload; pop-ups are held back while filling; skills are never entered twice |
| Five resumes in one form | The site shortens the file's name, so the upload wasn't recognized | Shortened names, and names shown in read-only boxes, are recognized |
| Two fills on one page | A fill that took over three minutes was started again beside the first | One at a time per page; given up after eight minutes; one second try |
| Pages left open | Only applications the extension submitted by itself closed their page | Every confirmed one does, if the extension opened it |
| Empty birth dates, schools, jobs, addresses | No place to keep them, date pickers were passed over, one wording of a question was known | `lib/personal.ts`, `history()` in `lib/extension.ts`, all common date formats |
| "This field is required" under a chosen answer | The site checked the list while it was open | The field is entered and left again; if that doesn't help it's shown to you |
| 26 of 50 "today" | The count was any 24 hours, and included client work from the same Gmail | `lib/day.ts`: from your midnight; only what went out, once. Gmail's 24 hours are a separate limit |
| Emails counted that Gmail doesn't have | Nothing compared the two | `lib/sent-tally.ts` reads today's Sent mail with every reply check |
| "No resume" beside uploaded ones | Pages looked at the main resume only, or at the versions only | `lib/resumes-here.ts` answers for all of them, and checks the files |
| A CATIA job on a software list | "Design engineer" alone was read as web design | Read with the rest of the title and the post |
| 15 of 40 jobs never started | The extension took 25 at a time | 60 |

## To know

- With a limit of 50 a day that starts again at midnight, one night can send up to 100: 50 before and 50 after.
  100 in any 24 hours from one Gmail is still never passed.
- Listings are read again once after the release (`READING` 4, client work `RULES` 6): that run takes longer.
- Way back: the version before (main c676428). It ignores the new settings; nothing has to be undone.
